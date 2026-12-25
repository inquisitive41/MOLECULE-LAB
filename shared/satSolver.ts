/**
 * MOLECULE LAB — CNF SAT Solver & Discrete Chemistry Constraint Engines
 *
 * Implements:
 *  1. Compact DPLL SAT solver with unit propagation, shortest-clause branching,
 *     hard decision/time budgets, and assumption-based minimal UNSAT core extraction.
 *  2. Exact SAT-based aromatic Kekulization (resolves order-1.5 aromatic bonds into
 *     explicit alternating single (1) and double (2) bonds respecting valence rules).
 *  3. Constraint feasibility & minimal conflict (UNSAT core) diagnostics for
 *     multi-objective optimization windows over a molecular dataset.
 */

import type { BondEdge, BondOrder, MolecularGraph, MoleculeRecord } from './types.ts';

// ---------------------------------------------------------------------------
// 1. Core CNF SAT Solver
// ---------------------------------------------------------------------------

export interface SatClause {
  /** Signed 1-indexed literals (+v = true, -v = false). */
  literals: number[];
  /** Optional rule identifier for diagnostics. */
  tag?: string;
}

export interface SatAssumption {
  /** Signed 1-indexed literal asserted temporarily as a unit constraint. */
  lit: number;
  /** Human-readable rule key returned in unsatCore when conflicting. */
  tag: string;
}

export interface SatOptions {
  maxDecisions?: number;
  timeoutMs?: number;
}

export interface SatResult {
  status: 'sat' | 'unsat' | 'unknown';
  /** 1-indexed boolean assignment (index 0 unused) when status === 'sat'. */
  assignment: boolean[];
  decisions: number;
  propagations: number;
  durationMs: number;
}

export interface UnsatCoreResult {
  status: 'sat' | 'unsat' | 'unknown';
  assignment?: boolean[];
  /** Minimal subset of assumption tags that cannot hold simultaneously. */
  coreTags: string[];
  durationMs: number;
}

/**
 * Helper to encode clauses cleanly with 1-indexed variables.
 */
export class CnfBuilder {
  private varCount = 0;
  readonly clauses: SatClause[] = [];

  newVar(): number {
    this.varCount += 1;
    return this.varCount;
  }

  get numVars(): number {
    return this.varCount;
  }

  addClause(literals: number[], tag?: string) {
    // Drop tautologies (v and -v in same clause) and deduplicate
    const seen = new Set<number>();
    const clean: number[] = [];
    for (const lit of literals) {
      if (lit === 0) continue;
      if (seen.has(-lit)) return;
      if (!seen.has(lit)) {
        seen.add(lit);
        clean.push(lit);
      }
    }
    this.clauses.push({ literals: clean, tag });
  }

  addAtMostOne(vars: number[], tag?: string) {
    for (let i = 0; i < vars.length; i += 1) {
      for (let j = i + 1; j < vars.length; j += 1) {
        this.addClause([-vars[i], -vars[j]], tag);
      }
    }
  }

  addAtLeastOne(vars: number[], tag?: string) {
    this.addClause([...vars], tag);
  }

  addExactlyOne(vars: number[], tag?: string) {
    this.addAtLeastOne(vars, tag);
    this.addAtMostOne(vars, tag);
  }

  /**
   * Forces exactly `k` literals in `vars` to be true (direct binomial encoding,
   * ideal for small degree constraints such as atomic valences <= 6).
   */
  addExactlyK(vars: number[], k: number, tag?: string) {
    const n = vars.length;
    if (k < 0 || k > n) {
      this.addClause([], tag); // immediately UNSAT
      return;
    }
    if (k === 0) {
      for (const v of vars) this.addClause([-v], tag);
      return;
    }
    if (k === n) {
      for (const v of vars) this.addClause([v], tag);
      return;
    }
    if (k === 1) {
      this.addExactlyOne(vars, tag);
      return;
    }

    // At most k: every subset of size (k + 1) cannot all be true
    const forbidCombos = (start: number, picked: number[], size: number, negate: boolean) => {
      if (picked.length === size) {
        this.addClause(
          picked.map((v) => (negate ? -v : v)),
          tag,
        );
        return;
      }
      for (let i = start; i <= n - (size - picked.length); i += 1) {
        picked.push(vars[i]);
        forbidCombos(i + 1, picked, size, negate);
        picked.pop();
      }
    };
    forbidCombos(0, [], k + 1, true);
    // At least k: every subset of size (n - k + 1) must have at least one true
    forbidCombos(0, [], n - k + 1, false);
  }
}

/**
 * Solves a CNF formula using iterative-trail DPLL with unit propagation,
 * shortest-clause branching, and strict decision/time budgets.
 */
export function solveSat(
  numVars: number,
  clauses: SatClause[],
  assumptionLits: number[] = [],
  options: SatOptions = {},
): SatResult {
  const started = performance.now();
  const maxDecisions = options.maxDecisions ?? 50_000;
  const timeoutMs = options.timeoutMs ?? 500;

  // Immediate check for empty clause
  for (const c of clauses) {
    if (c.literals.length === 0) {
      return {
        status: 'unsat',
        assignment: [],
        decisions: 0,
        propagations: 0,
        durationMs: Number((performance.now() - started).toFixed(2)),
      };
    }
  }

  // 0 = unassigned, 1 = true, -1 = false
  const values = new Int8Array(numVars + 1);
  const trail: number[] = [];
  let decisions = 0;
  let propagations = 0;
  let aborted = false;

  const setLit = (lit: number): boolean => {
    const v = Math.abs(lit);
    const sign = lit > 0 ? 1 : -1;
    if (values[v] === sign) return true;
    if (values[v] === -sign) return false;
    values[v] = sign;
    trail.push(v);
    return true;
  };

  const undoTo = (mark: number) => {
    while (trail.length > mark) {
      values[trail.pop()!] = 0;
    }
  };

  const allClauses = assumptionLits.length > 0
    ? [...clauses, ...assumptionLits.map((lit) => ({ literals: [lit] }))]
    : clauses;

  const propagate = (): 'ok' | 'conflict' => {
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < allClauses.length; i += 1) {
        const lits = allClauses[i].literals;
        let sat = false;
        let unassignedCount = 0;
        let lastUnassigned = 0;

        for (let j = 0; j < lits.length; j += 1) {
          const lit = lits[j];
          const val = values[Math.abs(lit)];
          if (val === 0) {
            unassignedCount += 1;
            lastUnassigned = lit;
            if (unassignedCount > 1) break;
          } else if ((lit > 0 && val === 1) || (lit < 0 && val === -1)) {
            sat = true;
            break;
          }
        }

        if (sat) continue;
        if (unassignedCount === 0) return 'conflict';
        if (unassignedCount === 1) {
          if (!setLit(lastUnassigned)) return 'conflict';
          propagations += 1;
          changed = true;
        }
      }
    }
    return 'ok';
  };

  const chooseBranchVar = (): number => {
    let bestLen = Infinity;
    let bestVar = 0;
    for (let i = 0; i < allClauses.length; i += 1) {
      const lits = allClauses[i].literals;
      let sat = false;
      let openCount = 0;
      let firstOpen = 0;
      for (let j = 0; j < lits.length; j += 1) {
        const lit = lits[j];
        const v = Math.abs(lit);
        const val = values[v];
        if (val === 0) {
          openCount += 1;
          if (firstOpen === 0) firstOpen = v;
        } else if ((lit > 0 && val === 1) || (lit < 0 && val === -1)) {
          sat = true;
          break;
        }
      }
      if (!sat && openCount > 0 && openCount < bestLen) {
        bestLen = openCount;
        bestVar = firstOpen;
        if (bestLen === 2) break;
      }
    }
    return bestVar;
  };

  const dpll = (): boolean => {
    if (propagate() === 'conflict') return false;

    const branchVar = chooseBranchVar();
    if (branchVar === 0) return true; // all clauses satisfied

    if (decisions >= maxDecisions || performance.now() - started > timeoutMs) {
      aborted = true;
      return false;
    }

    decisions += 1;
    const mark = trail.length;

    // Try false first? For chemical Kekule & sparse selections, false (single bond) often converges faster.
    setLit(-branchVar);
    if (dpll()) return true;
    if (aborted) return false;
    undoTo(mark);

    setLit(branchVar);
    if (dpll()) return true;
    if (aborted) return false;
    undoTo(mark);

    return false;
  };

  const sat = dpll();
  const durationMs = Number((performance.now() - started).toFixed(2));

  if (sat) {
    const assignment: boolean[] = new Array(numVars + 1).fill(false);
    for (let v = 1; v <= numVars; v += 1) {
      assignment[v] = values[v] === 1;
    }
    return { status: 'sat', assignment, decisions, propagations, durationMs };
  }

  return {
    status: aborted ? 'unknown' : 'unsat',
    assignment: [],
    decisions,
    propagations,
    durationMs,
  };
}

/**
 * Finds a minimal unsatisfiable subset (MUS) of named assumptions using
 * deletion-based minimization when the full formula is UNSAT.
 */
export function findUnsatCore(
  numVars: number,
  clauses: SatClause[],
  assumptions: SatAssumption[],
  options: SatOptions = {},
): UnsatCoreResult {
  const started = performance.now();
  const full = solveSat(
    numVars,
    clauses,
    assumptions.map((a) => a.lit),
    options,
  );
  if (full.status === 'sat') {
    return {
      status: 'sat',
      assignment: full.assignment,
      coreTags: [],
      durationMs: Number((performance.now() - started).toFixed(2)),
    };
  }
  if (full.status === 'unknown') {
    return {
      status: 'unknown',
      coreTags: [],
      durationMs: Number((performance.now() - started).toFixed(2)),
    };
  }

  // Deletion-based MUS minimization
  let active = [...assumptions];
  for (let i = active.length - 1; i >= 0; i -= 1) {
    const candidate = active.filter((_, idx) => idx !== i);
    const probe = solveSat(
      numVars,
      clauses,
      candidate.map((a) => a.lit),
      options,
    );
    if (probe.status === 'unsat') {
      active = candidate;
    }
  }

  return {
    status: 'unsat',
    coreTags: active.map((a) => a.tag),
    durationMs: Number((performance.now() - started).toFixed(2)),
  };
}

// ---------------------------------------------------------------------------
// 2. SAT-Based Aromatic Kekulization
// ---------------------------------------------------------------------------

export interface KekuleResult {
  satisfiable: boolean;
  status: 'sat' | 'unsat' | 'unknown' | 'not_applicable';
  /** Copy of graph with order-1.5 aromatic bonds resolved to 1 or 2 when SAT. */
  graph: MolecularGraph;
  aromaticBondCount: number;
  assignedDoubleBonds: number;
  assignedSingleBonds: number;
  /** Atom IDs participating in conflicting valence constraints when UNSAT. */
  conflictingAtomIds: string[];
  decisions: number;
  durationMs: number;
}

function getTargetAromaticValence(element: string, charge: number): number | null {
  switch (element) {
    case 'C':
      return Math.max(0, 4 - Math.abs(charge));
    case 'N':
      return charge > 0 ? 4 : 3;
    case 'O':
    case 'S':
    case 'Se':
      return 2;
    case 'P':
      return 3;
    case 'B':
      return 3;
    default:
      return null;
  }
}

/**
 * Uses the CNF SAT solver to assign explicit alternating single (1) and double (2)
 * bond orders to every aromatic bond (order 1.5) in a molecular graph.
 */
export function kekulizeGraph(graph: MolecularGraph, options?: SatOptions): KekuleResult {
  const started = performance.now();
  const aromBondIndices: number[] = [];
  for (let i = 0; i < graph.bonds.length; i += 1) {
    const b = graph.bonds[i];
    if (b.order === 1.5 || b.aromatic) {
      aromBondIndices.push(i);
    }
  }

  if (aromBondIndices.length === 0) {
    return {
      satisfiable: true,
      status: 'not_applicable',
      graph,
      aromaticBondCount: 0,
      assignedDoubleBonds: 0,
      assignedSingleBonds: 0,
      conflictingAtomIds: [],
      decisions: 0,
      durationMs: Number((performance.now() - started).toFixed(2)),
    };
  }

  const cnf = new CnfBuilder();
  const bondVarMap = new Map<number, number>();
  for (const bIdx of aromBondIndices) {
    bondVarMap.set(bIdx, cnf.newVar());
  }

  // Group aromatic and non-aromatic incident bonds by atom
  const aromByAtom = new Map<string, number[]>();
  const nonAromOrderSum = new Map<string, number>();

  for (let i = 0; i < graph.bonds.length; i += 1) {
    const b = graph.bonds[i];
    if (bondVarMap.has(i)) {
      const v = bondVarMap.get(i)!;
      if (!aromByAtom.has(b.from)) aromByAtom.set(b.from, []);
      if (!aromByAtom.has(b.to)) aromByAtom.set(b.to, []);
      aromByAtom.get(b.from)!.push(v);
      aromByAtom.get(b.to)!.push(v);
    } else {
      const ord = b.order === 1.5 ? 1 : b.order;
      nonAromOrderSum.set(b.from, (nonAromOrderSum.get(b.from) ?? 0) + ord);
      nonAromOrderSum.set(b.to, (nonAromOrderSum.get(b.to) ?? 0) + ord);
    }
  }

  const atomById = new Map(graph.atoms.map((a) => [a.id, a]));
  const assumptions: SatAssumption[] = [];
  const atomIdByTag = new Map<string, string>();
  const immediateConflicts: string[] = [];

  for (const [atomId, vars] of aromByAtom.entries()) {
    const atom = atomById.get(atomId);
    if (!atom) continue;
    const charge = atom.charge ?? 0;
    const targetVal = getTargetAromaticValence(atom.element, charge);
    const nonArom = nonAromOrderSum.get(atomId) ?? 0;
    const pinnedH = atom.implicitH ?? 0;
    const k = vars.length;
    const slack = targetVal === null ? 0 : targetVal - (nonArom + pinnedH + k);

    const tag = `atom:${atom.element}:${atomId}`;
    atomIdByTag.set(tag, atomId);

    if (targetVal === null) {
      cnf.addAtMostOne(vars, tag);
      continue;
    }
    if (slack < 0) {
      immediateConflicts.push(atomId);
      continue;
    }

    // Determine exact number of double bonds required for this aromatic atom
    let needed: number | 'at_most_one';
    if (atom.element === 'O' || atom.element === 'S' || atom.element === 'Se') {
      needed = 0; // furan / thiophene / selenophene lone-pair donor
    } else if (atom.element === 'C') {
      needed = slack >= 1 ? 1 : 0;
    } else if (atom.element === 'N') {
      needed = slack >= 1 ? 1 : 0;
    } else {
      needed = slack >= 1 ? 'at_most_one' : 0;
    }

    // Gate each atom's cardinality constraints behind an assumption literal for MUS diagnosis
    const guard = cnf.newVar();
    assumptions.push({ lit: guard, tag });

    const beforeCount = cnf.clauses.length;
    if (needed === 'at_most_one') {
      cnf.addAtMostOne(vars, tag);
    } else {
      cnf.addExactlyK(vars, needed, tag);
    }
    // Turn added clauses into (¬guard ∨ clause) so core extraction can isolate offending atoms
    for (let cIdx = beforeCount; cIdx < cnf.clauses.length; cIdx += 1) {
      cnf.clauses[cIdx].literals.push(-guard);
    }
  }

  if (immediateConflicts.length > 0) {
    return {
      satisfiable: false,
      status: 'unsat',
      graph,
      aromaticBondCount: aromBondIndices.length,
      assignedDoubleBonds: 0,
      assignedSingleBonds: 0,
      conflictingAtomIds: immediateConflicts,
      decisions: 0,
      durationMs: Number((performance.now() - started).toFixed(2)),
    };
  }

  const solved = solveSat(
    cnf.numVars,
    cnf.clauses,
    assumptions.map((a) => a.lit),
    options,
  );

  if (solved.status === 'sat') {
    let doubleCount = 0;
    let singleCount = 0;
    const nextBonds: BondEdge[] = graph.bonds.map((b, i) => {
      const v = bondVarMap.get(i);
      if (v === undefined) return { ...b };
      const isDouble = solved.assignment[v] === true;
      if (isDouble) doubleCount += 1;
      else singleCount += 1;
      const order: BondOrder = isDouble ? 2 : 1;
      return { ...b, order, aromatic: false };
    });

    return {
      satisfiable: true,
      status: 'sat',
      graph: { atoms: graph.atoms.map((a) => ({ ...a })), bonds: nextBonds },
      aromaticBondCount: aromBondIndices.length,
      assignedDoubleBonds: doubleCount,
      assignedSingleBonds: singleCount,
      conflictingAtomIds: [],
      decisions: solved.decisions,
      durationMs: solved.durationMs,
    };
  }

  if (solved.status === 'unsat') {
    const core = findUnsatCore(cnf.numVars, cnf.clauses, assumptions, options);
    const conflictIds = core.coreTags
      .map((t) => atomIdByTag.get(t))
      .filter((id): id is string => Boolean(id));
    return {
      satisfiable: false,
      status: 'unsat',
      graph,
      aromaticBondCount: aromBondIndices.length,
      assignedDoubleBonds: 0,
      assignedSingleBonds: 0,
      conflictingAtomIds: conflictIds,
      decisions: solved.decisions,
      durationMs: Number((performance.now() - started).toFixed(2)),
    };
  }

  return {
    satisfiable: false,
    status: 'unknown',
    graph,
    aromaticBondCount: aromBondIndices.length,
    assignedDoubleBonds: 0,
    assignedSingleBonds: 0,
    conflictingAtomIds: [],
    decisions: solved.decisions,
    durationMs: solved.durationMs,
  };
}

// ---------------------------------------------------------------------------
// 3. SAT-Based Constraint Feasibility & Conflict Diagnostic
// ---------------------------------------------------------------------------

export interface ConstraintCheckInput {
  mwMin: number;
  mwMax: number;
  logPMin: number;
  logPMax: number;
  tpsaMax: number;
  requireSafetyPass: boolean;
  allowedElements?: string[];
}

export interface ConstraintDiagnostic {
  feasible: boolean;
  status: 'sat' | 'unsat' | 'unknown';
  matchingCount: number;
  sampleMatchingIds: string[];
  /** Minimal set of conflicting rule labels when UNSAT. */
  conflictCore: string[];
  reason: 'ok' | 'logical_contradiction' | 'empty_pool' | 'no_matching_candidate' | 'solver_timeout';
  durationMs: number;
}

function getElementsInMolecule(mol: MoleculeRecord): Set<string> {
  const set = new Set<string>();
  for (const a of mol.graph.atoms) {
    set.add(a.element);
  }
  return set;
}

/**
 * Verifies whether a set of design constraints is logically consistent and
 * satisfiable over a molecule pool. When unsatisfiable, returns a minimal
 * conflicting rule core (UNSAT core) explaining which rules eliminate all candidates.
 */
export function checkConstraintFeasibility(
  constraints: ConstraintCheckInput,
  pool: MoleculeRecord[],
  options?: SatOptions,
): ConstraintDiagnostic {
  const started = performance.now();

  // 1. Direct logical contradiction checks on numeric bounds
  const logicalConflicts: string[] = [];
  if (!Number.isFinite(constraints.mwMin) || !Number.isFinite(constraints.mwMax) || constraints.mwMin > constraints.mwMax) {
    logicalConflicts.push(`MW min (${constraints.mwMin}) > MW max (${constraints.mwMax})`);
  }
  if (!Number.isFinite(constraints.logPMin) || !Number.isFinite(constraints.logPMax) || constraints.logPMin > constraints.logPMax) {
    logicalConflicts.push(`LogP min (${constraints.logPMin}) > LogP max (${constraints.logPMax})`);
  }
  if (!Number.isFinite(constraints.tpsaMax) || constraints.tpsaMax < 0) {
    logicalConflicts.push(`TPSA max (${constraints.tpsaMax}) < 0`);
  }
  if (constraints.allowedElements && constraints.allowedElements.length === 0) {
    logicalConflicts.push('Allowed elements list is empty');
  }
  if (logicalConflicts.length > 0) {
    return {
      feasible: false,
      status: 'unsat',
      matchingCount: 0,
      sampleMatchingIds: [],
      conflictCore: logicalConflicts,
      reason: 'logical_contradiction',
      durationMs: Number((performance.now() - started).toFixed(2)),
    };
  }

  if (pool.length === 0) {
    return {
      feasible: false,
      status: 'unsat',
      matchingCount: 0,
      sampleMatchingIds: [],
      conflictCore: ['Molecule pool is empty'],
      reason: 'empty_pool',
      durationMs: Number((performance.now() - started).toFixed(2)),
    };
  }

  // 2. Encode candidate selection (at least one molecule selected) + named rule guards into CNF
  const cnf = new CnfBuilder();
  const molVars = pool.map(() => cnf.newVar());
  cnf.addAtLeastOne(molVars, 'non_empty_selection');

  const allowedSet = constraints.allowedElements?.length
    ? new Set([...constraints.allowedElements, 'H'])
    : null;

  const rules: Array<{ tag: string; passes: (m: MoleculeRecord) => boolean }> = [
    { tag: `MW >= ${constraints.mwMin}`, passes: (m) => m.molecularWeight >= constraints.mwMin },
    { tag: `MW <= ${constraints.mwMax}`, passes: (m) => m.molecularWeight <= constraints.mwMax },
    { tag: `LogP >= ${constraints.logPMin}`, passes: (m) => m.logP >= constraints.logPMin },
    { tag: `LogP <= ${constraints.logPMax}`, passes: (m) => m.logP <= constraints.logPMax },
    { tag: `TPSA <= ${constraints.tpsaMax}`, passes: (m) => m.tpsa <= constraints.tpsaMax },
  ];
  if (constraints.requireSafetyPass) {
    rules.push({
      tag: 'Safety gate (not blocked / high_alert)',
      passes: (m) => !m.toxicity.isBlocked && m.toxicity.overallStatus !== 'high_alert',
    });
  }
  if (allowedSet) {
    rules.push({
      tag: `Allowed elements [${[...allowedSet].filter((e) => e !== 'H').join(', ')}]`,
      passes: (m) => {
        for (const el of getElementsInMolecule(m)) {
          if (!allowedSet.has(el)) return false;
        }
        return true;
      },
    });
  }

  const assumptions: SatAssumption[] = [];
  for (const rule of rules) {
    const guard = cnf.newVar();
    assumptions.push({ lit: guard, tag: rule.tag });
    for (let i = 0; i < pool.length; i += 1) {
      if (!rule.passes(pool[i])) {
        // guard => ¬mol_i  ≡  (¬guard ∨ ¬mol_i)
        cnf.addClause([-guard, -molVars[i]], rule.tag);
      }
    }
  }

  const matchingIds = pool
    .filter((m) => rules.every((r) => r.passes(m)))
    .map((m) => m.id);

  if (matchingIds.length > 0) {
    return {
      feasible: true,
      status: 'sat',
      matchingCount: matchingIds.length,
      sampleMatchingIds: matchingIds.slice(0, 5),
      conflictCore: [],
      reason: 'ok',
      durationMs: Number((performance.now() - started).toFixed(2)),
    };
  }

  const core = findUnsatCore(cnf.numVars, cnf.clauses, assumptions, options);
  return {
    feasible: false,
    status: core.status,
    matchingCount: 0,
    sampleMatchingIds: [],
    conflictCore: core.coreTags,
    reason: core.status === 'unknown' ? 'solver_timeout' : 'no_matching_candidate',
    durationMs: Number((performance.now() - started).toFixed(2)),
  };
}
