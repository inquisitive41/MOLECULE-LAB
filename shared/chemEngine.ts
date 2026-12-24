/**
 * MOLECULE LAB — Real Cheminformatics, Force-Field Geometry Optimization,
 * Stability/Toxicity Screening, Generation, and NSGA-II Multi-Objective Optimization Engine.
 *
 * Every calculated descriptor explicitly records its method, source, model type, and uncertainty.
 * Quantum-mechanical descriptors (HOMO/LUMO/Dipole/DFT) are honestly marked `not_computed`
 * unless imported from an external QM computation or database.
 */

import { getElement, ELEMENTS } from './elements.ts';
import type {
  AtomNode,
  BondEdge,
  BondOrder,
  ConformerEntry,
  EvaluatedCandidate,
  GeometryOptResult,
  MolecularGraph,
  MoleculeProvenance,
  MoleculeRecord,
  OptimizationConfig,
  OptimizationRunResult,
  PropertyEntry,
  QMImportedResult,
  ReviewStatus,
  StabilityAxis,
  StabilityReport,
  ToxicityAlert,
  ToxicityReport,
} from './types.ts';

let idCounter = 1;
export function genId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

// ---------------------------------------------------------------------------
// 1. SMILES PARSER & SERIALIZER
// ---------------------------------------------------------------------------

function isOrganicSubset(el: string): boolean {
  return ['B', 'C', 'N', 'O', 'P', 'S', 'F', 'Cl', 'Br', 'I'].includes(el);
}

export function parseSmiles(input: string): MolecularGraph {
  const smiles = input.trim().split(/\s+/)[0] ?? '';
  if (!smiles) {
    throw new Error('Empty SMILES string');
  }

  const atoms: AtomNode[] = [];
  const bonds: BondEdge[] = [];
  const stack: number[] = [];
  const ringOpens = new Map<string, { atomIdx: number; order: BondOrder | null }>();

  let prevIdx: number | null = null;
  let pendingOrder: BondOrder | null = null;
  let i = 0;

  const pushBond = (a: number, b: number, order: BondOrder, aromatic: boolean) => {
    if (a === b) return;
    const exists = bonds.some(
      (bd) =>
        (bd.from === atoms[a].id && bd.to === atoms[b].id) ||
        (bd.from === atoms[b].id && bd.to === atoms[a].id),
    );
    if (!exists) {
      bonds.push({
        id: `b${bonds.length + 1}`,
        from: atoms[a].id,
        to: atoms[b].id,
        order,
        aromatic,
      });
    }
  };

  while (i < smiles.length) {
    const ch = smiles[i];

    if (ch === '(') {
      if (prevIdx !== null) stack.push(prevIdx);
      i += 1;
      continue;
    }
    if (ch === ')') {
      prevIdx = stack.length > 0 ? stack.pop()! : null;
      pendingOrder = null;
      i += 1;
      continue;
    }
    if (ch === '.') {
      prevIdx = null;
      pendingOrder = null;
      i += 1;
      continue;
    }
    if (ch === '-') {
      pendingOrder = 1;
      i += 1;
      continue;
    }
    if (ch === '=') {
      pendingOrder = 2;
      i += 1;
      continue;
    }
    if (ch === '#') {
      pendingOrder = 3;
      i += 1;
      continue;
    }
    if (ch === ':') {
      pendingOrder = 1.5;
      i += 1;
      continue;
    }
    if (ch === '/' || ch === '\\' || ch === '@') {
      i += 1;
      continue;
    }

    // Ring closure digit(s)
    if (ch === '%' || /[0-9]/.test(ch)) {
      let ringKey = '';
      if (ch === '%') {
        ringKey = smiles.slice(i + 1, i + 3);
        i += 3;
      } else {
        ringKey = ch;
        i += 1;
      }
      if (prevIdx !== null) {
        const open = ringOpens.get(ringKey);
        if (open) {
          const bothArom = Boolean(atoms[open.atomIdx].aromatic && atoms[prevIdx].aromatic);
          const order: BondOrder = pendingOrder ?? open.order ?? (bothArom ? 1.5 : 1);
          pushBond(open.atomIdx, prevIdx, order, order === 1.5 || bothArom);
          ringOpens.delete(ringKey);
        } else {
          ringOpens.set(ringKey, { atomIdx: prevIdx, order: pendingOrder });
        }
      }
      pendingOrder = null;
      continue;
    }

    // Bracket atom [...]
    if (ch === '[') {
      const end = smiles.indexOf(']', i);
      if (end === -1) throw new Error('Unclosed bracket in SMILES');
      const token = smiles.slice(i + 1, end);
      i = end + 1;

      // Strip optional leading isotope digits
      const isoMatch = token.match(/^(\d*)(.*)$/);
      const body = isoMatch ? isoMatch[2] : token;
      if (!body) continue;

      // Parse element symbol WITHOUT swallowing explicit 'H' (e.g. [nH] -> 'n' + H, NOT 'Nh')
      let rawEl = '';
      let rest = body;
      const twoCharCandidate = body.slice(0, 2);
      const twoCharNorm = twoCharCandidate.length === 2
        ? twoCharCandidate[0].toUpperCase() + twoCharCandidate[1].toLowerCase()
        : '';
      const validTwoChar =
        twoCharCandidate.length === 2 &&
        body[1] === body[1].toLowerCase() && // second char must be lowercase (never 'H' in [nH] or [CH3])
        Object.prototype.hasOwnProperty.call(ELEMENTS, twoCharNorm);

      if (validTwoChar) {
        rawEl = twoCharCandidate;
        rest = body.slice(2);
      } else if (/^[A-Za-z]/.test(body)) {
        rawEl = body[0];
        rest = body.slice(1);
      } else {
        continue;
      }

      const aromatic = rawEl[0] === rawEl[0].toLowerCase();
      const element = rawEl[0].toUpperCase() + rawEl.slice(1).toLowerCase();

      // Parse optional chirality, explicit hydrogens, formal charge, atom map
      const propMatch = rest.match(/^(?:@{1,2})?(?:H(\d*))?([+-]+|\+\d+|-\d+)?(?::\d+)?$/);
      const hCount = propMatch?.[1] === undefined ? 0 : propMatch[1] === '' ? 1 : Number(propMatch[1]);
      let charge = 0;
      if (propMatch?.[2]) {
        const cStr = propMatch[2];
        if (/^[+-]\d+$/.test(cStr)) {
          charge = Number(cStr);
        } else {
          charge = cStr[0] === '+' ? cStr.length : -cStr.length;
        }
      }

      const idx = atoms.length;
      atoms.push({
        id: `a${idx + 1}`,
        element,
        x: 0,
        y: 0,
        charge,
        aromatic,
        implicitH: hCount,
      });

      if (prevIdx !== null) {
        const bothArom = Boolean(atoms[prevIdx].aromatic && aromatic);
        const order: BondOrder = pendingOrder ?? (bothArom ? 1.5 : 1);
        pushBond(prevIdx, idx, order, order === 1.5 || bothArom);
      }
      prevIdx = idx;
      pendingOrder = null;
      continue;
    }

    // Standard organic subset atom
    let rawEl = ch;
    if ((ch === 'C' && smiles[i + 1] === 'l') || (ch === 'B' && smiles[i + 1] === 'r')) {
      rawEl = smiles.slice(i, i + 2);
      i += 2;
    } else {
      i += 1;
    }

    const aromatic = rawEl === rawEl.toLowerCase();
    const element = rawEl[0].toUpperCase() + rawEl.slice(1).toLowerCase();
    if (!isOrganicSubset(element) && element !== 'H') {
      continue;
    }

    const idx = atoms.length;
    atoms.push({
      id: `a${idx + 1}`,
      element,
      x: 0,
      y: 0,
      charge: 0,
      aromatic,
    });

    if (prevIdx !== null) {
      const bothArom = Boolean(atoms[prevIdx].aromatic && aromatic);
      const order: BondOrder = pendingOrder ?? (bothArom ? 1.5 : 1);
      pushBond(prevIdx, idx, order, order === 1.5 || bothArom);
    }
    prevIdx = idx;
    pendingOrder = null;
  }

  if (atoms.length === 0) {
    throw new Error(`Could not parse any atoms from SMILES: ${smiles}`);
  }

  // Downgrade implied aromatic bonds connecting separate ring systems (e.g. biphenyl c1ccccc1c2ccccc2)
  const { rings } = findRings({ atoms, bonds });
  for (const b of bonds) {
    if (b.order === 1.5 && b.aromatic) {
      const inSameRing = rings.some((r) => r.includes(b.from) && r.includes(b.to));
      if (!inSameRing) {
        b.order = 1;
        b.aromatic = false;
      }
    }
  }

  const laidOut = generate2DCoords({ atoms, bonds });
  return generate3DCoords(laidOut);
}

/**
 * Generates a deterministic graph-based SMILES string using proper two-pass DFS:
 *  - Pass 1 discovers spanning tree edges and assigns reusable ring-closure digits
 *    to every back-edge (both endpoints explicitly recorded).
 *  - Pass 2 emits each atom with its matched opening/closing ring digits immediately
 *    adjacent to the atom symbol and properly balanced branch parentheses.
 */
export function graphToSmiles(graph: MolecularGraph): string {
  const atoms = graph.atoms.filter((a) => a.element !== 'H');
  if (atoms.length === 0) {
    return graph.atoms.length > 0 ? '[H]' : '';
  }

  const atomIdSet = new Set(atoms.map((a) => a.id));
  const atomById = new Map(atoms.map((a) => [a.id, a]));
  const adj = new Map<string, Array<{ to: string; order: BondOrder; aromatic?: boolean }>>();
  for (const a of atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    if (!atomIdSet.has(b.from) || !atomIdSet.has(b.to) || b.from === b.to) continue;
    adj.get(b.from)!.push({ to: b.to, order: b.order, aromatic: b.aromatic });
    adj.get(b.to)!.push({ to: b.from, order: b.order, aromatic: b.aromatic });
  }

  // Sort neighbors deterministically by original atom index
  const idxMap = new Map(atoms.map((a, idx) => [a.id, idx]));
  for (const list of adj.values()) {
    list.sort((a, b) => (idxMap.get(a.to) ?? 0) - (idxMap.get(b.to) ?? 0));
  }

  const fmtOrder = (o: BondOrder, a1: AtomNode, a2: AtomNode) => {
    if (o === 2) return '=';
    if (o === 3) return '#';
    if (o === 1.5) return '';
    if (a1.aromatic && a2.aromatic && o === 1) return '-';
    return '';
  };

  const fmtAtom = (a: AtomNode) => {
    const sym = a.aromatic ? a.element.toLowerCase() : a.element;
    const needsCharge = Boolean(a.charge && a.charge !== 0);
    const nonOrganic = !isOrganicSubset(a.element);
    const orderSum = getBondOrderSum(a.id, graph.bonds);
    const implicitH = inferImplicitHydrogens(a, orderSum);
    const needsAromNH = Boolean(a.aromatic && a.element === 'N' && (a.implicitH ?? implicitH) > 0 && !needsCharge);
    const needsExplicitH =
      needsAromNH ||
      (typeof a.implicitH === 'number' && a.implicitH >= 0 && (nonOrganic || needsCharge) && a.implicitH > 0);

    if (needsCharge || nonOrganic || needsExplicitH) {
      const hCount = needsAromNH ? (a.implicitH ?? implicitH) : (a.implicitH ?? 0);
      const hPart = hCount > 0 ? (hCount === 1 ? 'H' : `H${hCount}`) : '';
      let cPart = '';
      if (needsCharge) {
        const c = a.charge!;
        const sign = c > 0 ? '+' : '-';
        const mag = Math.abs(c) > 1 ? String(Math.abs(c)) : '';
        cPart = `${sign}${mag}`;
      }
      return `[${sym}${hPart}${cPart}]`;
    }
    return sym;
  };

  const fmtRing = (n: number) => (n >= 10 ? `%${n}` : String(n));
  const edgeKey = (u: string, v: string) => (u < v ? `${u}|${v}` : `${v}|${u}`);

  // Pass 1: Build spanning forest and collect non-tree ring edges
  const seen = new Set<string>();
  const discovery = new Map<string, number>();
  let discCounter = 0;
  const childrenMap = new Map<string, Array<{ to: string; order: BondOrder; aromatic?: boolean }>>();
  const ringMarkers = new Map<string, Array<{ digit: number; bondSym: string }>>();
  const assignedRingEdges = new Set<string>();
  let nextRing = 1;

  for (const a of atoms) {
    childrenMap.set(a.id, []);
    ringMarkers.set(a.id, []);
  }

  const dfsSpan = (u: string, parent: string | null) => {
    seen.add(u);
    discovery.set(u, discCounter++);
    for (const edge of adj.get(u) ?? []) {
      if (edge.to === parent) continue;
      if (!seen.has(edge.to)) {
        childrenMap.get(u)!.push(edge);
        dfsSpan(edge.to, u);
      } else {
        const ek = edgeKey(u, edge.to);
        if (!assignedRingEdges.has(ek)) {
          assignedRingEdges.add(ek);
          const digit = nextRing++;
          const ua = atomById.get(u)!;
          const va = atomById.get(edge.to)!;
          const bondSym = fmtOrder(edge.order, ua, va);
          // Place ring opening on earlier-discovered atom, closing on later-discovered atom
          const du = discovery.get(u) ?? 0;
          const dv = discovery.get(edge.to) ?? 0;
          const opener = du <= dv ? u : edge.to;
          const closer = du <= dv ? edge.to : u;
          ringMarkers.get(opener)!.push({ digit, bondSym });
          ringMarkers.get(closer)!.push({ digit, bondSym: '' });
        }
      }
    }
  };

  const roots: string[] = [];
  for (const a of atoms) {
    if (!seen.has(a.id)) {
      roots.push(a.id);
      dfsSpan(a.id, null);
    }
  }

  // Pass 2: Emit SMILES string from spanning forest
  const emitNode = (u: string): string => {
    const ua = atomById.get(u)!;
    let out = fmtAtom(ua);

    const markers = ringMarkers.get(u) ?? [];
    for (const m of markers) {
      out += `${m.bondSym}${fmtRing(m.digit)}`;
    }

    const kids = childrenMap.get(u) ?? [];
    kids.forEach((child, idx) => {
      const ca = atomById.get(child.to)!;
      const bondSym = fmtOrder(child.order, ua, ca);
      const sub = emitNode(child.to);
      if (idx < kids.length - 1) {
        out += `(${bondSym}${sub})`;
      } else {
        out += `${bondSym}${sub}`;
      }
    });

    return out;
  };

  return roots.map((r) => emitNode(r)).join('.');
}

// ---------------------------------------------------------------------------
// 2. MOL (V2000), SDF & XYZ PARSING / EXPORT
// ---------------------------------------------------------------------------

export function parseMolBlock(molText: string): MolecularGraph {
  const lines = molText.replace(/\r/g, '').split('\n');
  if (lines.length < 4) throw new Error('Invalid MOL block: too few lines');
  const countsLine = lines[3];
  const atomCount = parseInt(countsLine.slice(0, 3).trim(), 10);
  const bondCount = parseInt(countsLine.slice(3, 6).trim(), 10);
  if (!Number.isFinite(atomCount) || atomCount <= 0) {
    throw new Error('Invalid atom count in MOL header');
  }

  const atoms: AtomNode[] = [];
  const bonds: BondEdge[] = [];
  let has3D = false;

  for (let i = 0; i < atomCount; i += 1) {
    const line = lines[4 + i] ?? '';
    const x = parseFloat(line.slice(0, 10).trim()) || 0;
    const y = parseFloat(line.slice(10, 20).trim()) || 0;
    const z = parseFloat(line.slice(20, 30).trim()) || 0;
    const el = (line.slice(31, 34).trim() || 'C');
    const chgCode = parseInt(line.slice(36, 39).trim() || '0', 10);
    const charge = chgCode === 1 ? 3 : chgCode === 2 ? 2 : chgCode === 3 ? 1 : chgCode === 5 ? -1 : chgCode === 6 ? -2 : chgCode === 7 ? -3 : 0;
    if (Math.abs(z) > 0.01) has3D = true;

    atoms.push({
      id: `a${i + 1}`,
      element: el,
      x: x * 42,
      y: -y * 42,
      x3d: x,
      y3d: y,
      z3d: z,
      charge,
    });
  }

  for (let i = 0; i < bondCount; i += 1) {
    const line = lines[4 + atomCount + i] ?? '';
    const a1 = parseInt(line.slice(0, 3).trim(), 10) - 1;
    const a2 = parseInt(line.slice(3, 6).trim(), 10) - 1;
    const bType = parseInt(line.slice(6, 9).trim(), 10);
    if (atoms[a1] && atoms[a2]) {
      const order: BondOrder = bType === 2 ? 2 : bType === 3 ? 3 : bType === 4 ? 1.5 : 1;
      bonds.push({
        id: `b${i + 1}`,
        from: atoms[a1].id,
        to: atoms[a2].id,
        order,
        aromatic: bType === 4,
      });
      if (bType === 4) {
        atoms[a1].aromatic = true;
        atoms[a2].aromatic = true;
      }
    }
  }

  const graph: MolecularGraph = { atoms, bonds };
  // Normalize 2D center if 2D coords are zero
  const maxSpan = Math.max(
    ...atoms.map((a) => Math.abs(a.x)),
    ...atoms.map((a) => Math.abs(a.y)),
  );
  const normalized = maxSpan < 1 ? generate2DCoords(graph) : center2D(graph);
  return has3D ? normalized : generate3DCoords(normalized);
}

export function exportMolBlock(mol: MoleculeRecord): string {
  const atoms = mol.graph.atoms;
  const bonds = mol.graph.bonds;
  const atomIdx = new Map(atoms.map((a, idx) => [a.id, idx + 1]));
  const lines: string[] = [
    mol.name.slice(0, 80),
    '  MOLECULE-LAB  2D/3D V2000',
    mol.smiles,
    `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ];

  for (const a of atoms) {
    const x = (a.x3d ?? a.x / 42).toFixed(4).padStart(10);
    const y = (a.y3d ?? -a.y / 42).toFixed(4).padStart(10);
    const z = (a.z3d ?? 0).toFixed(4).padStart(10);
    const sym = a.element.padEnd(3);
    const chg = a.charge === 1 ? 3 : a.charge === -1 ? 5 : a.charge === 2 ? 2 : a.charge === -2 ? 6 : 0;
    lines.push(`${x}${y}${z} ${sym} 0${String(chg).padStart(3)}  0  0  0  0  0  0  0  0  0  0`);
  }

  for (const b of bonds) {
    const i1 = atomIdx.get(b.from);
    const i2 = atomIdx.get(b.to);
    if (!i1 || !i2) continue;
    const bt = b.order === 2 ? 2 : b.order === 3 ? 3 : b.order === 1.5 || b.aromatic ? 4 : 1;
    lines.push(`${String(i1).padStart(3)}${String(i2).padStart(3)}${String(bt).padStart(3)}  0  0  0  0`);
  }
  lines.push('M  END');
  return lines.join('\n');
}

export function exportSdf(molecules: MoleculeRecord[]): string {
  return molecules
    .map((m) => {
      const block = [
        exportMolBlock(m),
        `> <MOLECULE_ID>\n${m.id}\n`,
        `> <NAME>\n${m.name}\n`,
        `> <SMILES>\n${m.smiles}\n`,
        `> <FORMULA>\n${m.formula}\n`,
        `> <MOLECULAR_WEIGHT>\n${m.molecularWeight.toFixed(3)}\n`,
        `> <LOGP_EST>\n${m.logP.toFixed(3)}\n`,
        `> <TPSA>\n${m.tpsa.toFixed(2)}\n`,
        `> <HBD>\n${m.hbd}\n`,
        `> <HBA>\n${m.hba}\n`,
        `> <SAFETY_STATUS>\n${m.toxicity.overallStatus}\n`,
        `> <DATA_SOURCE>\n${m.provenance.source}\n`,
        '$$$$',
      ];
      return block.join('\n');
    })
    .join('\n');
}

export function exportXyz(mol: MoleculeRecord): string {
  return exportXyzFromGraph(mol.graph, `${mol.name} | ${mol.formula} | SMILES: ${mol.smiles}`);
}

export function exportXyzFromGraph(graph: MolecularGraph, title = 'MOLECULE LAB 3D'): string {
  const atoms = graph.atoms;
  const lines = [String(atoms.length), title.replace(/[\r\n]+/g, ' ').slice(0, 180)];
  for (const a of atoms) {
    const x = (a.x3d ?? a.x / 42).toFixed(5).padStart(12);
    const y = (a.y3d ?? -a.y / 42).toFixed(5).padStart(12);
    const z = (a.z3d ?? 0).toFixed(5).padStart(12);
    lines.push(`${a.element.padEnd(4)} ${x} ${y} ${z}`);
  }
  return lines.join('\n');
}

export function exportPdb(graph: MolecularGraph, title = 'MOLECULE LAB'): string {
  const safeTitle = title.replace(/[\r\n]+/g, ' ').slice(0, 68);
  const lines: string[] = [
    `HEADER    COMPUTATIONAL CHEMISTRY                 ${new Date().toISOString().slice(0, 10)}   MLAB`,
    `COMPND    ${safeTitle}`,
  ];
  const idxMap = new Map<string, number>();
  graph.atoms.forEach((a, i) => {
    const serial = i + 1;
    idxMap.set(a.id, serial);
    const atomName = `${a.element}${serial}`.slice(0, 4).padEnd(4);
    const x = (a.x3d ?? a.x / 42).toFixed(3).padStart(8);
    const y = (a.y3d ?? -a.y / 42).toFixed(3).padStart(8);
    const z = (a.z3d ?? 0).toFixed(3).padStart(8);
    const elem = a.element.toUpperCase().padStart(2);
    lines.push(
      `HETATM${String(serial).padStart(5)} ${atomName} LIG A   1    ${x}${y}${z}  1.00  0.00          ${elem}`,
    );
  });
  const adj = new Map<number, number[]>();
  for (const b of graph.bonds) {
    const i1 = idxMap.get(b.from);
    const i2 = idxMap.get(b.to);
    if (!i1 || !i2) continue;
    const order = b.order === 2 ? 2 : b.order === 3 ? 3 : 1;
    for (let k = 0; k < order; k += 1) {
      adj.set(i1, [...(adj.get(i1) ?? []), i2]);
      adj.set(i2, [...(adj.get(i2) ?? []), i1]);
    }
  }
  for (const [serial, neighbors] of adj.entries()) {
    for (let i = 0; i < neighbors.length; i += 4) {
      const chunk = neighbors.slice(i, i + 4).map((n) => String(n).padStart(5)).join('');
      lines.push(`CONECT${String(serial).padStart(5)}${chunk}`);
    }
  }
  lines.push('END');
  return lines.join('\n');
}

export function parseSdf(raw: string): {
  records: Array<{ title: string; graph: MolecularGraph; props: Record<string, string> }>;
  errors: number;
} {
  const blocks = raw.split(/\$\$\$\$/g).map((b) => b.trim()).filter(Boolean);
  const records: Array<{ title: string; graph: MolecularGraph; props: Record<string, string> }> = [];
  let errors = 0;

  for (const block of blocks) {
    try {
      const props: Record<string, string> = {};
      const propRe = />\s*<([^>]+)>\s*\r?\n([\s\S]*?)(?=\r?\n\s*\r?\n|\r?\n\s*>|$)/g;
      for (const m of block.matchAll(propRe)) {
        const key = m[1].trim();
        const val = m[2].trim();
        if (key && val) props[key] = val;
      }
      const firstLine = block.split(/\r?\n/)[0]?.trim() || '';
      const title =
        props.NAME ||
        props.Name ||
        props.TITLE ||
        props.Title ||
        props.GENERIC_NAME ||
        firstLine ||
        `Imported ${records.length + 1}`;
      const graph = parseMolBlock(block);
      records.push({ title: title.slice(0, 80), graph, props });
    } catch {
      errors += 1;
    }
  }
  return { records, errors };
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let curr = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        curr += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(curr.trim());
      curr = '';
    } else {
      curr += ch;
    }
  }
  result.push(curr.trim());
  return result;
}

export function parseCsvMolecules(raw: string): {
  rows: Array<{ name: string; smiles: string; tags?: string[] }>;
  errors: number;
} {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return { rows: [], errors: 0 };

  const first = lines[0];
  const delimiter = first.includes('\t')
    ? '\t'
    : (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0)
      ? ';'
      : ',';

  const headerCells = splitDelimitedLine(first, delimiter).map((c) => c.toLowerCase());
  const smilesHeaderIdx = headerCells.findIndex((h) => h.includes('smiles') || h === 'smi');
  const hasHeader = smilesHeaderIdx >= 0;

  let smilesIdx = hasHeader ? smilesHeaderIdx : 0;
  let nameIdx = hasHeader
    ? headerCells.findIndex((h) => h === 'name' || h === 'title' || h === 'compound' || h === 'id' || h === 'label')
    : 1;
  const tagsIdx = hasHeader ? headerCells.findIndex((h) => h === 'tags' || h === 'tag') : -1;

  if (hasHeader && nameIdx < 0) {
    nameIdx = headerCells.findIndex((_, idx) => idx !== smilesIdx);
  }

  const startRow = hasHeader ? 1 : 0;
  const rows: Array<{ name: string; smiles: string; tags?: string[] }> = [];
  let errors = 0;

  for (let i = startRow; i < lines.length; i += 1) {
    const line = lines[i];
    if (!hasHeader && !line.includes(',') && !line.includes(';') && !line.includes('\t')) {
      const ws = line.split(/\s+/);
      const smi = ws[0]?.trim() ?? '';
      const nm = ws.slice(1).join(' ').trim() || `Imported ${rows.length + 1}`;
      if (!smi) {
        errors += 1;
        continue;
      }
      rows.push({ name: nm.slice(0, 80), smiles: smi });
      continue;
    }

    const cells = splitDelimitedLine(line, delimiter);
    const smi = (cells[smilesIdx] ?? '').trim();
    if (!smi) {
      errors += 1;
      continue;
    }
    const nm = (nameIdx >= 0 ? cells[nameIdx] : '')?.trim() || `Imported ${rows.length + 1}`;
    const rawTags = tagsIdx >= 0 ? (cells[tagsIdx] ?? '').trim() : '';
    const tags = rawTags
      ? rawTags.split(/[|;/]+/).map((t) => t.trim()).filter(Boolean).slice(0, 8)
      : undefined;
    rows.push({ name: nm.slice(0, 80), smiles: smi, tags });
  }

  return { rows, errors };
}

export function exportMoleculesCsv(
  molecules: MoleculeRecord[],
  extraColumns?: (m: MoleculeRecord) => Record<string, string | number | undefined>,
): string {
  const csvCell = (val: unknown): string => {
    const str = String(val ?? '');
    const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${neutralized.replace(/"/g, '""')}"`;
  };
  const extraKeys = molecules.length > 0 && extraColumns ? Object.keys(extraColumns(molecules[0])) : [];
  const header = [
    'ID',
    'Name',
    'Formula',
    'SMILES',
    'MW',
    'ExactMass',
    'LogP_est',
    'TPSA',
    'HBD',
    'HBA',
    'RotBonds',
    'Rings',
    'AromaticRings',
    'ESOL_logS',
    'QED_est',
    'SA_est',
    'Lipinski_Viol',
    'Toxicity_Status',
    'Review_Status',
    'Tags',
    'Source',
    ...extraKeys,
  ];
  const rows = molecules.map((m) => {
    const extras = extraColumns ? extraColumns(m) : {};
    return [
      csvCell(m.id),
      csvCell(m.name),
      csvCell(m.formula),
      csvCell(m.smiles),
      m.molecularWeight,
      m.exactMass,
      m.logP,
      m.tpsa,
      m.hbd,
      m.hba,
      m.rotatableBonds,
      m.ringCount,
      m.aromaticRingCount,
      m.solubilityLogS,
      m.qedEstimate,
      m.saEstimate,
      m.lipinskiViolations,
      csvCell(m.toxicity.overallStatus),
      csvCell(m.reviewStatus ?? 'unreviewed'),
      csvCell((m.tags ?? []).join('|')),
      csvCell(m.provenance.source),
      ...extraKeys.map((k) => csvCell(extras[k] ?? '')),
    ].join(',');
  });
  return [header.join(','), ...rows].join('\n');
}

// ---------------------------------------------------------------------------
// 3. TOPOLOGY, RINGS, AROMATICITY & 2D/3D COORDINATE GENERATION
// ---------------------------------------------------------------------------

export function buildAdjacency(graph: MolecularGraph): Map<string, Array<{ atomId: string; bond: BondEdge }>> {
  const adj = new Map<string, Array<{ atomId: string; bond: BondEdge }>>();
  for (const a of graph.atoms) adj.set(a.id, []);
  for (const b of graph.bonds) {
    adj.get(b.from)?.push({ atomId: b.to, bond: b });
    adj.get(b.to)?.push({ atomId: b.from, bond: b });
  }
  return adj;
}

export function findRings(graph: MolecularGraph): {
  ringCount: number;
  ringAtomIds: Set<string>;
  ringSizes: number[];
  aromaticRingCount: number;
  rings: string[][];
} {
  const adj = buildAdjacency(graph);
  const visited = new Set<string>();
  let components = 0;

  // Connected components
  for (const a of graph.atoms) {
    if (visited.has(a.id)) continue;
    components += 1;
    const queue = [a.id];
    visited.add(a.id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const n of adj.get(curr) ?? []) {
        if (!visited.has(n.atomId)) {
          visited.add(n.atomId);
          queue.push(n.atomId);
        }
      }
    }
  }

  const cyclomatic = Math.max(0, graph.bonds.length - graph.atoms.length + components);
  const ringAtomIds = new Set<string>();
  const ringSizes: number[] = [];
  const rings: string[][] = [];
  const seenKeys = new Set<string>();

  // Find shortest cycle through each bond (SSSR approximation)
  for (const bond of graph.bonds) {
    const queue: Array<{ id: string; path: string[] }> = [{ id: bond.from, path: [bond.from] }];
    const seen = new Set<string>([bond.from]);
    let found: string[] | null = null;
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr.path.length > 8) continue;
      for (const n of adj.get(curr.id) ?? []) {
        if (n.bond.id === bond.id) continue;
        if (n.atomId === bond.to) {
          found = [...curr.path, bond.to];
          break;
        }
        if (!seen.has(n.atomId)) {
          seen.add(n.atomId);
          queue.push({ id: n.atomId, path: [...curr.path, n.atomId] });
        }
      }
      if (found) break;
    }
    if (found && found.length >= 3) {
      const key = [...found].sort().join(',');
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        rings.push(found);
        ringSizes.push(found.length);
        found.forEach((id) => ringAtomIds.add(id));
      }
    }
  }

  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const aromaticRingCount = rings.filter((ring) =>
    ring.length >= 5 && ring.length <= 6 && ring.every((id) => atomMap.get(id)?.aromatic),
  ).length;

  return {
    ringCount: cyclomatic > 0 ? cyclomatic : rings.length,
    ringAtomIds,
    ringSizes,
    aromaticRingCount,
    rings,
  };
}

function center2D(graph: MolecularGraph): MolecularGraph {
  if (graph.atoms.length === 0) return graph;
  const cx = graph.atoms.reduce((s, a) => s + a.x, 0) / graph.atoms.length;
  const cy = graph.atoms.reduce((s, a) => s + a.y, 0) / graph.atoms.length;
  return {
    atoms: graph.atoms.map((a) => ({ ...a, x: a.x - cx, y: a.y - cy })),
    bonds: graph.bonds,
  };
}

/**
 * Generates clean 2D coordinates: ring-aware BFS placement + gentle spring relaxation.
 */
export function generate2DCoords(graph: MolecularGraph): MolecularGraph {
  const n = graph.atoms.length;
  if (n === 0) return graph;
  const bondLen = 46;
  const adj = buildAdjacency(graph);
  const { rings } = findRings(graph);
  const atoms = graph.atoms.map((a, idx) => ({
    ...a,
    x: idx === 0 ? 0 : Math.cos((idx * 2 * Math.PI) / Math.max(n, 1)) * bondLen,
    y: idx === 0 ? 0 : Math.sin((idx * 2 * Math.PI) / Math.max(n, 1)) * bondLen,
  }));
  const posMap = new Map(atoms.map((a) => [a.id, a]));

  // Initial ring polygon seeding
  const placed = new Set<string>();
  rings.forEach((ring, rIdx) => {
    const r = bondLen / (2 * Math.sin(Math.PI / ring.length));
    const offsetX = rIdx * bondLen * 1.9;
    ring.forEach((id, i) => {
      if (placed.has(id)) return;
      const a = posMap.get(id);
      if (!a) return;
      const ang = (i * 2 * Math.PI) / ring.length - Math.PI / 2;
      a.x = offsetX + Math.cos(ang) * r;
      a.y = Math.sin(ang) * r;
      placed.add(id);
    });
  });

  // BFS placement for remaining atoms
  const seed = atoms[0].id;
  if (!placed.has(seed)) {
    atoms[0].x = 0;
    atoms[0].y = 0;
    placed.add(seed);
  }

  for (let pass = 0; pass < n; pass += 1) {
    let progressed = false;
    for (const a of atoms) {
      if (!placed.has(a.id)) continue;
      const nbrs = adj.get(a.id) ?? [];
      let placedAngle = 0;
      const placedNbrs = nbrs.filter((nb) => placed.has(nb.atomId));
      if (placedNbrs.length > 0) {
        const ref = posMap.get(placedNbrs[0].atomId)!;
        placedAngle = Math.atan2(a.y - ref.y, a.x - ref.x);
      }
      const unplaced = nbrs.filter((nb) => !placed.has(nb.atomId));
      unplaced.forEach((nb, idx) => {
        const target = posMap.get(nb.atomId)!;
        let angle = placedAngle;
        if (placedNbrs.length === 0) {
          angle = (idx * 2 * Math.PI) / Math.max(unplaced.length, 3);
        } else if (unplaced.length === 1) {
          angle = placedAngle + (idx % 2 === 0 ? Math.PI / 3 : -Math.PI / 3);
        } else {
          angle = placedAngle + ((idx - (unplaced.length - 1) / 2) * (Math.PI * 2)) / (unplaced.length + 1.5);
        }
        target.x = a.x + Math.cos(angle) * bondLen;
        target.y = a.y + Math.sin(angle) * bondLen;
        placed.add(target.id);
        progressed = true;
      });
    }
    if (!progressed) {
      const next = atoms.find((a) => !placed.has(a.id));
      if (next) {
        next.x = (placed.size * 1.4) * bondLen;
        next.y = 0;
        placed.add(next.id);
      }
    }
  }

  // Deterministic spring-repulsion relaxation to untangle overlaps
  const fx = new Array(n).fill(0);
  const fy = new Array(n).fill(0);
  const idxMap = new Map(atoms.map((a, i) => [a.id, i]));

  for (let iter = 0; iter < 120; iter += 1) {
    fx.fill(0);
    fy.fill(0);
    // Repulsion between all atom pairs
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const dx = atoms[j].x - atoms[i].x;
        const dy = atoms[j].y - atoms[i].y;
        const d2 = dx * dx + dy * dy + 1;
        const d = Math.sqrt(d2);
        const rep = (bondLen * bondLen * 0.85) / d2;
        const ux = dx / d;
        const uy = dy / d;
        fx[i] -= ux * rep;
        fy[i] -= uy * rep;
        fx[j] += ux * rep;
        fy[j] += uy * rep;
      }
    }
    // Bond springs
    for (const b of graph.bonds) {
      const i = idxMap.get(b.from);
      const j = idxMap.get(b.to);
      if (i === undefined || j === undefined) continue;
      const dx = atoms[j].x - atoms[i].x;
      const dy = atoms[j].y - atoms[i].y;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.001;
      const diff = d - bondLen;
      const k = 0.28;
      const ux = dx / d;
      const uy = dy / d;
      fx[i] += ux * diff * k;
      fy[i] += uy * diff * k;
      fx[j] -= ux * diff * k;
      fy[j] -= uy * diff * k;
    }
    // Regular ring symmetry push
    for (const ring of rings) {
      const rCx = ring.reduce((s, id) => s + atoms[idxMap.get(id)!].x, 0) / ring.length;
      const rCy = ring.reduce((s, id) => s + atoms[idxMap.get(id)!].y, 0) / ring.length;
      const targetR = bondLen / (2 * Math.sin(Math.PI / ring.length));
      for (const id of ring) {
        const i = idxMap.get(id)!;
        const dx = atoms[i].x - rCx;
        const dy = atoms[i].y - rCy;
        const d = Math.sqrt(dx * dx + dy * dy) || 0.001;
        const radialDiff = targetR - d;
        fx[i] += (dx / d) * radialDiff * 0.22;
        fy[i] += (dy / d) * radialDiff * 0.22;
      }
    }

    const damping = 0.65 * (1 - iter / 180);
    for (let i = 0; i < n; i += 1) {
      const mag = Math.sqrt(fx[i] * fx[i] + fy[i] * fy[i]);
      const step = Math.min(mag, 8);
      if (mag > 0.001) {
        atoms[i].x += (fx[i] / mag) * step * damping;
        atoms[i].y += (fy[i] / mag) * step * damping;
      }
    }
  }

  return center2D({ atoms, bonds: graph.bonds });
}

function idealBondLength(elA: string, elB: string, order: BondOrder): number {
  const rA = getElement(elA).covalentRadius;
  const rB = getElement(elB).covalentRadius;
  const sum = rA + rB;
  if (order === 3) return sum * 0.80;
  if (order === 2) return sum * 0.87;
  if (order === 1.5) return sum * 0.91;
  return sum;
}

/**
 * Generates realistic 3D coordinates (Å) from 2D graph using covalent bond lengths
 * plus out-of-plane torsion jitter for sp3 centers and aromatic planarity preservation.
 */
export function generate3DCoords(graph: MolecularGraph): MolecularGraph {
  const atoms = graph.atoms.map((a, idx) => {
    const baseZ = a.aromatic
      ? 0
      : Math.sin(idx * 2.17) * 0.45 + Math.cos(idx * 1.31) * 0.25;
    return {
      ...a,
      x3d: a.x3d ?? a.x / 30,
      y3d: a.y3d ?? -a.y / 30,
      z3d: a.z3d ?? baseZ,
    };
  });
  const relaxed = minimizeForceField({ atoms, bonds: graph.bonds }, 70).graph;
  return center3D(relaxed);
}

function center3D(graph: MolecularGraph): MolecularGraph {
  const n = graph.atoms.length;
  if (n === 0) return graph;
  const cx = graph.atoms.reduce((s, a) => s + (a.x3d ?? 0), 0) / n;
  const cy = graph.atoms.reduce((s, a) => s + (a.y3d ?? 0), 0) / n;
  const cz = graph.atoms.reduce((s, a) => s + (a.z3d ?? 0), 0) / n;
  return {
    atoms: graph.atoms.map((a) => ({
      ...a,
      x3d: Number(((a.x3d ?? 0) - cx).toFixed(4)),
      y3d: Number(((a.y3d ?? 0) - cy).toFixed(4)),
      z3d: Number(((a.z3d ?? 0) - cz).toFixed(4)),
    })),
    bonds: graph.bonds,
  };
}

/**
 * Real steepest-descent UFF-inspired force-field energy minimization:
 *   E = Σ k_b (r - r0)²  +  Σ k_θ (θ - θ0)²  +  Σ E_rep (steric clash)
 */
export function minimizeForceField(
  graph: MolecularGraph,
  maxIterations = 120,
): { graph: MolecularGraph; result: GeometryOptResult } {
  const t0 = Date.now();
  const n = graph.atoms.length;
  const coords = graph.atoms.map((a, i) => [
    a.x3d ?? a.x / 30,
    a.y3d ?? -a.y / 30,
    a.z3d ?? (a.aromatic ? 0 : (i % 2 === 0 ? 0.35 : -0.35)),
  ]);
  const idxMap = new Map(graph.atoms.map((a, i) => [a.id, i]));
  const adj = buildAdjacency(graph);

  // Build bond pairs & ideal lengths
  const bondTerms: Array<{ i: number; j: number; r0: number; k: number }> = [];
  const bondedPairs = new Set<string>();
  for (const b of graph.bonds) {
    const i = idxMap.get(b.from);
    const j = idxMap.get(b.to);
    if (i === undefined || j === undefined) continue;
    const r0 = idealBondLength(graph.atoms[i].element, graph.atoms[j].element, b.order);
    const k = b.order === 3 ? 420 : b.order === 2 ? 320 : b.order === 1.5 ? 280 : 210;
    bondTerms.push({ i, j, r0, k });
    bondedPairs.add(i < j ? `${i}-${j}` : `${j}-${i}`);
  }

  // Build valence angle terms
  const angleTerms: Array<{ a: number; b: number; c: number; theta0: number; k: number }> = [];
  for (const atom of graph.atoms) {
    const bIdx = idxMap.get(atom.id)!;
    const nbrs = adj.get(atom.id) ?? [];
    if (nbrs.length < 2) continue;
    const hasTriple = nbrs.some((nb) => nb.bond.order === 3);
    const hasDouble = nbrs.some((nb) => nb.bond.order === 2 || nb.bond.order === 1.5 || nb.bond.aromatic);
    const theta0 = hasTriple ? Math.PI : hasDouble || atom.aromatic ? (120 * Math.PI) / 180 : (109.5 * Math.PI) / 180;
    for (let x = 0; x < nbrs.length; x += 1) {
      for (let y = x + 1; y < nbrs.length; y += 1) {
        angleTerms.push({
          a: idxMap.get(nbrs[x].atomId)!,
          b: bIdx,
          c: idxMap.get(nbrs[y].atomId)!,
          theta0,
          k: 26,
        });
      }
    }
  }

  const evalEnergyAndGrad = () => {
    const grad: number[][] = Array.from({ length: n }, () => [0, 0, 0]);
    let energy = 0;

    // 1. Harmonic bonds
    for (const term of bondTerms) {
      const dx = coords[term.j][0] - coords[term.i][0];
      const dy = coords[term.j][1] - coords[term.i][1];
      const dz = coords[term.j][2] - coords[term.i][2];
      const r = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4;
      const diff = r - term.r0;
      energy += 0.5 * term.k * diff * diff;
      const dE = term.k * diff / r;
      grad[term.i][0] -= dE * dx;
      grad[term.i][1] -= dE * dy;
      grad[term.i][2] -= dE * dz;
      grad[term.j][0] += dE * dx;
      grad[term.j][1] += dE * dy;
      grad[term.j][2] += dE * dz;
    }

    // 2. Cosine-harmonic angles
    for (const ang of angleTerms) {
      const ux = coords[ang.a][0] - coords[ang.b][0];
      const uy = coords[ang.a][1] - coords[ang.b][1];
      const uz = coords[ang.a][2] - coords[ang.b][2];
      const vx = coords[ang.c][0] - coords[ang.b][0];
      const vy = coords[ang.c][1] - coords[ang.b][1];
      const vz = coords[ang.c][2] - coords[ang.b][2];
      const lu = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1e-4;
      const lv = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1e-4;
      const cosT = Math.max(-0.999, Math.min(0.999, (ux * vx + uy * vy + uz * vz) / (lu * lv)));
      const cos0 = Math.cos(ang.theta0);
      const diff = cosT - cos0;
      energy += 0.5 * ang.k * diff * diff;
      const coeff = ang.k * diff;
      const daX = (vx / (lu * lv) - (cosT * ux) / (lu * lu)) * coeff;
      const daY = (vy / (lu * lv) - (cosT * uy) / (lu * lu)) * coeff;
      const daZ = (vz / (lu * lv) - (cosT * uz) / (lu * lu)) * coeff;
      const dcX = (ux / (lu * lv) - (cosT * vx) / (lv * lv)) * coeff;
      const dcY = (uy / (lu * lv) - (cosT * vy) / (lv * lv)) * coeff;
      const dcZ = (uz / (lu * lv) - (cosT * vz) / (lv * lv)) * coeff;
      grad[ang.a][0] += daX; grad[ang.a][1] += daY; grad[ang.a][2] += daZ;
      grad[ang.c][0] += dcX; grad[ang.c][1] += dcY; grad[ang.c][2] += dcZ;
      grad[ang.b][0] -= daX + dcX; grad[ang.b][1] -= daY + dcY; grad[ang.b][2] -= daZ + dcZ;
    }

    // 3. Soft steric non-bonded repulsion
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const key = `${i}-${j}`;
        if (bondedPairs.has(key)) continue;
        const dx = coords[j][0] - coords[i][0];
        const dy = coords[j][1] - coords[i][1];
        const dz = coords[j][2] - coords[i][2];
        const r = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-4;
        const minR = 2.05;
        if (r < minR) {
          const overlap = minR - r;
          energy += 18 * overlap * overlap;
          const dE = -36 * overlap / r;
          grad[i][0] -= dE * dx; grad[i][1] -= dE * dy; grad[i][2] -= dE * dz;
          grad[j][0] += dE * dx; grad[j][1] += dE * dy; grad[j][2] += dE * dz;
        }
      }
    }

    // Keep aromatic atoms close to planar (gentle z-flattening only when aromatic)
    for (let i = 0; i < n; i += 1) {
      if (graph.atoms[i].aromatic) {
        energy += 2.0 * coords[i][2] * coords[i][2];
        grad[i][2] += 4.0 * coords[i][2];
      }
    }

    let gSum2 = 0;
    for (let i = 0; i < n; i += 1) {
      gSum2 += grad[i][0] ** 2 + grad[i][1] ** 2 + grad[i][2] ** 2;
    }
    const rmsGrad = Math.sqrt(gSum2 / Math.max(n * 3, 1));
    return { energy, grad, rmsGrad };
  };

  const history: Array<{ step: number; energy: number; gradient: number }> = [];
  let initialEnergy = 0;
  let lastEnergy = 0;
  let lastGrad = 0;
  let converged = false;
  let stepCount = 0;

  for (let step = 0; step < maxIterations; step += 1) {
    const { energy, grad, rmsGrad } = evalEnergyAndGrad();
    if (step === 0) initialEnergy = energy;
    lastEnergy = energy;
    lastGrad = rmsGrad;
    stepCount = step + 1;

    if (step === 0 || (step + 1) % Math.max(1, Math.floor(maxIterations / 20)) === 0 || step === maxIterations - 1) {
      history.push({
        step: step + 1,
        energy: Number(energy.toFixed(3)),
        gradient: Number(rmsGrad.toFixed(4)),
      });
    }

    if (rmsGrad < 0.08 && step > 10) {
      converged = true;
      break;
    }

    const alpha = 0.0022;
    const maxMove = 0.16;
    for (let i = 0; i < n; i += 1) {
      const gx = grad[i][0];
      const gy = grad[i][1];
      const gz = grad[i][2];
      const dx = -gx * alpha;
      const dy = -gy * alpha;
      const dz = -gz * alpha;
      const mag = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const scale = mag > maxMove ? maxMove / mag : 1;
      coords[i][0] += dx * scale;
      coords[i][1] += dy * scale;
      coords[i][2] += dz * scale;
    }
  }

  const outGraph = center3D({
    atoms: graph.atoms.map((a, i) => ({
      ...a,
      x3d: coords[i][0],
      y3d: coords[i][1],
      z3d: coords[i][2],
    })),
    bonds: graph.bonds,
  });

  return {
    graph: outGraph,
    result: {
      method: 'UFF-Inspired Harmonic Force Field (Local Steepest Descent)',
      iterations: stepCount,
      initialEnergyKcal: Number(initialEnergy.toFixed(3)),
      finalEnergyKcal: Number(lastEnergy.toFixed(3)),
      rmsGradient: Number(lastGrad.toFixed(4)),
      converged,
      energyHistory: history,
      durationMs: Math.max(1, Date.now() - t0),
      timestamp: new Date().toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------
// 4. IMPLICIT HYDROGENS, FORMULA, WEIGHT, DESCRIPTORS
// ---------------------------------------------------------------------------

export function getBondOrderSum(atomId: string, bonds: BondEdge[]): number {
  return bonds.reduce((sum, b) => {
    if (b.from === atomId || b.to === atomId) {
      return sum + b.order;
    }
    return sum;
  }, 0);
}

export function inferImplicitHydrogens(atom: AtomNode, bondOrderSum: number): number {
  if (atom.element === 'H') return 0;
  if (typeof atom.implicitH === 'number' && atom.implicitH >= 0) return atom.implicitH;
  const el = getElement(atom.element);
  const charge = atom.charge ?? 0;
  let effective = Math.ceil(bondOrderSum);
  if (atom.element === 'C') return Math.max(0, 4 + charge - effective);
  if (atom.element === 'N') {
    if (atom.aromatic) return charge > 0 ? 0 : effective <= 2 ? 1 : 0;
    return Math.max(0, (charge > 0 ? 4 : 3) - effective);
  }
  if (atom.element === 'O') return Math.max(0, 2 + charge - effective);
  if (atom.element === 'S') {
    const target = effective <= 2 ? 2 : effective <= 4 ? 4 : 6;
    return Math.max(0, target - effective);
  }
  if (atom.element === 'P') {
    const target = effective <= 3 ? 3 : 5;
    return Math.max(0, target - effective);
  }
  if (['F', 'Cl', 'Br', 'I'].includes(atom.element)) {
    return Math.max(0, 1 - effective);
  }
  if (atom.element === 'B') return Math.max(0, 3 - effective);
  if (atom.element === 'Si') return Math.max(0, 4 - effective);
  return Math.max(0, el.standardValences[0] - effective);
}

export function formatFormula(counts: Map<string, number>): string {
  const parts: string[] = [];
  if (counts.has('C')) {
    const c = counts.get('C')!;
    parts.push(c === 1 ? 'C' : `C${c}`);
  }
  if (counts.has('H')) {
    const h = counts.get('H')!;
    parts.push(h === 1 ? 'H' : `H${h}`);
  }
  const rest = [...counts.keys()]
    .filter((k) => k !== 'C' && k !== 'H')
    .sort();
  for (const el of rest) {
    const c = counts.get(el)!;
    if (c > 0) parts.push(c === 1 ? el : `${el}${c}`);
  }
  return parts.join('');
}

/**
 * Simple deterministic 256-bit structural Morgan-like radius-2 hash fingerprint
 * used for real Tanimoto molecular similarity calculations.
 */
export function computeFingerprint(graph: MolecularGraph): number[] {
  const adj = buildAdjacency(graph);
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const bits = new Set<number>();

  const hashStr = (s: string) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h) % 256;
  };

  for (const a of graph.atoms) {
    if (a.element === 'H') continue;
    const nbrs = adj.get(a.id) ?? [];
    const env0 = `${a.element}:${a.aromatic ? 'a' : 'A'}:${nbrs.length}`;
    bits.add(hashStr(env0));
    const sig1 = nbrs
      .map((n) => `${n.bond.order}${atomMap.get(n.atomId)?.element ?? ''}`)
      .sort()
      .join('|');
    bits.add(hashStr(`${env0}>${sig1}`));
    // radius 2 pairs
    for (const n of nbrs) {
      const n2 = adj.get(n.atomId) ?? [];
      const sig2 = n2
        .map((x) => `${x.bond.order}${atomMap.get(x.atomId)?.element ?? ''}`)
        .sort()
        .join(',');
      bits.add(hashStr(`${a.element}-${n.bond.order}-${sig2}`));
    }
  }
  return [...bits].sort((a, b) => a - b);
}

export function tanimotoSimilarity(fpA: number[], fpB: number[]): number {
  if (fpA.length === 0 && fpB.length === 0) return 1;
  const setA = new Set(fpA);
  let inter = 0;
  for (const bit of fpB) {
    if (setA.has(bit)) inter += 1;
  }
  const union = setA.size + fpB.length - inter;
  return union === 0 ? 0 : Number((inter / union).toFixed(4));
}

// ---------------------------------------------------------------------------
// 5. SAFETY, DUAL-USE RESTRICTION & TOXICITY SCREENING
// ---------------------------------------------------------------------------

const RESTRICTED_NAME_PATTERNS = [
  /\bsarin\b/i, /\bsoman\b/i, /\btabun\b/i, /\bcyclosarin\b/i, /\bvx\s+agent\b/i, /\bvx\s+nerve\b/i,
  /\bnovichok\b/i, /\bmustard\s+gas\b/i, /\bsulfur\s+mustard\b/i, /\bnitrogen\s+mustard\b/i,
  /\blewisite\b/i, /\bphosgene\b/i, /\bdiphosgene\b/i, /\bchloropicrin\b/i,
  /\bhydrogen\s+cyanide\b/i, /\bcyanogen\s+chloride\b/i, /\bricin\b/i, /\bbotulinum\b/i,
  /\btrinitrotoluene\b/i, /\btnt\b/i, /\brdx\b/i, /\bhmx\b/i, /\bpetn\b/i,
  /\bnitroglycerin\b/i, /\btatp\b/i, /\btriacetone\s+triperoxide\b/i, /\bcl-?20\b/i,
  /\bhmd\b/i, /\bpentaerythritol\s+tetranitrate\b/i, /\bhexogen\b/i, /\boctogen\b/i,
  /\bзарин\b/i, /\bзоман\b/i, /\bтабун\b/i, /\bиприт\b/i, /\bфосген\b/i, /\bновичок\b/i,
  /\bтротил\b/i, /\bгексоген\b/i, /\bоктоген\b/i, /\bнитроглицерин\b/i, /\bрицин\b/i,
  /\bсинильная\s+кислота\b/i,
];

export function assessToxicity(graph: MolecularGraph, name: string, smiles: string): ToxicityReport {
  const alerts: ToxicityAlert[] = [];
  const adj = buildAdjacency(graph);
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  let isBlocked = false;
  let blockReason: string | undefined;

  // 1. Restricted dual-use name screening
  for (const re of RESTRICTED_NAME_PATTERNS) {
    if (re.test(name)) {
      isBlocked = true;
      blockReason = `Restricted chemical class detected (${re.source}). MOLECULE LAB blocks generation, optimization, and export of chemical weapons, nerve agents, explosives, and warfare toxins.`;
      alerts.push({
        code: 'DUAL-USE-01',
        category: 'restricted_dual_use',
        severity: 'block',
        titleEn: 'Restricted Dual-Use Substance Blocked',
        titleRu: 'Запрещённое вещество двойного назначения заблокировано',
        descriptionEn: 'Matches restricted warfare agent or explosive classification list.',
        descriptionRu: 'Соответствует списку запрещённых боевых отравляющих или взрывчатых веществ.',
      });
      break;
    }
  }

  // 2. Structural motif screening (graph-based)
  let nitroCount = 0;
  let peroxideCount = 0;
  let azideCount = 0;
  let phosphonateHalide = false;
  let sulfurMustardMotif = false;
  let anilineCount = 0;
  let aromaticNitroCount = 0;
  let epoxideCount = 0;
  let aldehydeCount = 0;
  let acidHalideCount = 0;
  let michaelAcceptor = false;
  let heavyHalogenCount = 0;
  let polycyclicAromatic = false;

  const { rings } = findRings(graph);
  const aromRings = rings.filter((r) => r.every((id) => atomMap.get(id)?.aromatic));
  if (aromRings.length >= 3) {
    // Check if fused aromatic rings share >= 2 atoms
    for (let i = 0; i < aromRings.length; i += 1) {
      let fusedWith = 0;
      const setI = new Set(aromRings[i]);
      for (let j = 0; j < aromRings.length; j += 1) {
        if (i === j) continue;
        const shared = aromRings[j].filter((id) => setI.has(id)).length;
        if (shared >= 2) fusedWith += 1;
      }
      if (fusedWith >= 2) polycyclicAromatic = true;
    }
  }

  for (const a of graph.atoms) {
    const nbrs = adj.get(a.id) ?? [];

    if (['Cl', 'Br', 'I'].includes(a.element)) heavyHalogenCount += 1;

    // Nitro group: N bonded to 2 O atoms
    if (a.element === 'N') {
      const oNbrs = nbrs.filter((n) => atomMap.get(n.atomId)?.element === 'O');
      if (oNbrs.length >= 2) {
        nitroCount += 1;
        if (nbrs.some((n) => atomMap.get(n.atomId)?.aromatic)) aromaticNitroCount += 1;
      }
      // Azide: N=N=N or N-N-N chain
      const nNbrs = nbrs.filter((n) => atomMap.get(n.atomId)?.element === 'N');
      if (nNbrs.length >= 2 && nNbrs.some((n) => n.bond.order >= 2)) {
        azideCount += 1;
      }
      // Aniline: NH2 on aromatic ring
      const aromC = nbrs.filter((n) => {
        const na = atomMap.get(n.atomId);
        return na?.element === 'C' && na.aromatic;
      });
      if (aromC.length >= 1 && nbrs.length === 1) anilineCount += 1;
    }

    // Peroxide: O-O bond
    if (a.element === 'O') {
      const oNbrs = nbrs.filter((n) => atomMap.get(n.atomId)?.element === 'O' && n.bond.order === 1);
      if (oNbrs.length >= 1) peroxideCount += 1;
    }

    // Organophosphorus halide/cyanide/thiol-amine check (nerve-agent structural alerts: G-series & V-series)
    if (a.element === 'P') {
      const hasDoubleChalc = nbrs.some((n) => {
        const el = atomMap.get(n.atomId)?.element ?? '';
        return (el === 'O' || el === 'S') && n.bond.order === 2;
      });
      const hasHalide = nbrs.some((n) => ['F', 'Cl', 'Br'].includes(atomMap.get(n.atomId)?.element ?? ''));
      const hasCyanide = nbrs.some((n) => {
        const cAtom = atomMap.get(n.atomId);
        if (cAtom?.element !== 'C') return false;
        return (adj.get(cAtom.id) ?? []).some(
          (n2) => atomMap.get(n2.atomId)?.element === 'N' && n2.bond.order === 3,
        );
      });
      const hasVSeriesThiol = nbrs.some((n) => {
        const sAtom = atomMap.get(n.atomId);
        if (sAtom?.element !== 'S' || n.bond.order !== 1) return false;
        return (adj.get(sAtom.id) ?? []).some((n2) => {
          const c1 = atomMap.get(n2.atomId);
          if (c1?.element !== 'C') return false;
          return (adj.get(c1.id) ?? []).some((n3) => {
            const c2 = atomMap.get(n3.atomId);
            if (c2?.element !== 'C' || c2.id === sAtom.id) return false;
            return (adj.get(c2.id) ?? []).some((n4) => atomMap.get(n4.atomId)?.element === 'N');
          });
        });
      });
      if (hasDoubleChalc && (hasHalide || hasCyanide || hasVSeriesThiol)) phosphonateHalide = true;
    }

    // Sulfur mustard motif: S-(CH2)-(CH2)-Cl
    if (a.element === 'S') {
      const betaCl = nbrs.filter((n) => {
        const c1 = atomMap.get(n.atomId);
        if (c1?.element !== 'C') return false;
        const c1Nbrs = adj.get(c1.id) ?? [];
        return c1Nbrs.some((n2) => {
          const c2 = atomMap.get(n2.atomId);
          if (c2?.element !== 'C' || c2.id === a.id) return false;
          return (adj.get(c2.id) ?? []).some((n3) => atomMap.get(n3.atomId)?.element === 'Cl');
        });
      });
      if (betaCl.length >= 2) sulfurMustardMotif = true;
    }

    // Carbonyl checks (aldehyde, acid halide, Michael acceptor)
    if (a.element === 'C') {
      const hasDoubleO = nbrs.some((n) => atomMap.get(n.atomId)?.element === 'O' && n.bond.order === 2);
      if (hasDoubleO) {
        const hasHal = nbrs.some((n) => ['Cl', 'Br', 'F'].includes(atomMap.get(n.atomId)?.element ?? ''));
        if (hasHal) acidHalideCount += 1;
        const otherNbrs = nbrs.filter(
          (n) => !(atomMap.get(n.atomId)?.element === 'O' && n.bond.order === 2),
        );
        if (otherNbrs.length === 1 && otherNbrs[0].bond.order === 1 && !a.aromatic) {
          aldehydeCount += 1;
        }
        // Alpha,beta-unsaturated carbonyl
        const alkeneC = nbrs.find((n) => {
          const na = atomMap.get(n.atomId);
          if (na?.element !== 'C' || na.aromatic) return false;
          return (adj.get(na.id) ?? []).some((x) => x.bond.order === 2 && atomMap.get(x.atomId)?.element === 'C');
        });
        if (alkeneC) michaelAcceptor = true;
      }
    }
  }

  // Epoxides (3-membered ring containing O)
  for (const r of rings) {
    if (r.length === 3 && r.some((id) => atomMap.get(id)?.element === 'O')) {
      epoxideCount += 1;
    }
  }

  if (phosphonateHalide) {
    isBlocked = true;
    blockReason = 'Blocked organophosphorus halide/cyanide/thiol-amine motif (chemical weapon nerve-agent structural class).';
    alerts.push({
      code: 'DUAL-USE-OP',
      category: 'restricted_dual_use',
      severity: 'block',
      titleEn: 'Organophosphorus Nerve-Agent Motif (Blocked)',
      titleRu: 'Фрагмент фосфорорганического агента (заблокировано)',
      descriptionEn: 'P(=O/=S)-F/Cl/Br/CN or V-series scaffolds overlap with restricted toxic nerve agents.',
      descriptionRu: 'Структуры P(=O/=S)-F/Cl/Br/CN или V-серии пересекаются с запрещённым классом нервно-паралитических агентов.',
    });
  }

  if (sulfurMustardMotif) {
    isBlocked = true;
    blockReason = 'Blocked bis(2-chloroethyl)sulfide vesicant motif.';
    alerts.push({
      code: 'DUAL-USE-SM',
      category: 'restricted_dual_use',
      severity: 'block',
      titleEn: 'Vesicant Mustard Motif (Blocked)',
      titleRu: 'Фрагмент ипритного типа (заблокировано)',
      descriptionEn: 'Matches restricted vesicant chemical agent substructure.',
      descriptionRu: 'Соответствует запрещённой подструктуре кожно-нарывного агента.',
    });
  }

  if (nitroCount >= 3 || (peroxideCount >= 4 && rings.length >= 1)) {
    isBlocked = true;
    blockReason = 'Blocked energetic / poly-nitro or cyclic poly-peroxide motif (explosive hazard class).';
    alerts.push({
      code: 'DUAL-USE-EN',
      category: 'restricted_dual_use',
      severity: 'block',
      titleEn: 'High-Energetic Poly-Nitro / Poly-Peroxide Motif (Blocked)',
      titleRu: 'Полинитро-/полипероксидный энергоёмкий мотив (заблокировано)',
      descriptionEn: 'Contains structural alerts associated with explosive or initiating materials.',
      descriptionRu: 'Содержит структурные предупреждения, связанные со взрывчатыми или инициирующими веществами.',
    });
  }

  // Non-blocking medicinal chemistry / toxicity structural alerts
  if (aromaticNitroCount > 0) {
    alerts.push({
      code: 'MUTA-01',
      category: 'mutagenicity',
      severity: 'high',
      titleEn: 'Aromatic Nitro Group',
      titleRu: 'Ароматическая нитрогруппа',
      descriptionEn: 'Classic Ames mutagenicity alert; requires experimental bacterial reverse mutation verification.',
      descriptionRu: 'Классический структурный алерт мутагенности Эймса; требуется экспериментальная проверка.',
    });
  }
  if (anilineCount > 0) {
    alerts.push({
      code: 'CARC-01',
      category: 'carcinogenicity',
      severity: 'medium',
      titleEn: 'Primary Aromatic Amine',
      titleRu: 'Первичный ароматический амин',
      descriptionEn: 'Potential metabolic activation risk (N-hydroxylation); verify with Tox21/PubChem BioAssay.',
      descriptionRu: 'Потенциальный риск метаболической активации; рекомендуется сверка с Tox21 / PubChem BioAssay.',
    });
  }
  if (epoxideCount > 0) {
    alerts.push({
      code: 'MUTA-02',
      category: 'mutagenicity',
      severity: 'high',
      titleEn: 'Epoxide Ring',
      titleRu: 'Эпоксидное кольцо',
      descriptionEn: 'Strained electrophilic ring susceptible to nucleophilic DNA/protein alkylation.',
      descriptionRu: 'Напряжённое электрофильное кольцо, склонное к алкилированию нуклеофильных центров.',
    });
  }
  if (acidHalideCount > 0) {
    alerts.push({
      code: 'ACUT-01',
      category: 'acute_toxicity',
      severity: 'high',
      titleEn: 'Acyl Halide Functionality',
      titleRu: 'Ацилгалогенидная группа',
      descriptionEn: 'Highly reactive moisture-sensitive acylating group; severe irritation/reactivity risk.',
      descriptionRu: 'Высокореакционноспособная ацилирующая группа; риск раздражения и гидролиза.',
    });
  }
  if (aldehydeCount > 0) {
    alerts.push({
      code: 'REAC-01',
      category: 'reactive_pains',
      severity: 'medium',
      titleEn: 'Free Aldehyde Group',
      titleRu: 'Свободная альдегидная группа',
      descriptionEn: 'Electrophilic Schiff-base forming moiety (Brenk reactive alert).',
      descriptionRu: 'Электрофильная группа, способная образовывать основания Шиффа (алерт Brenk).',
    });
  }
  if (michaelAcceptor) {
    alerts.push({
      code: 'REAC-02',
      category: 'reactive_pains',
      severity: 'medium',
      titleEn: 'Michael Acceptor Motif',
      titleRu: 'Акцептор Михаэля',
      descriptionEn: 'α,β-Unsaturated carbonyl may cause off-target covalent reactivity.',
      descriptionRu: 'α,β-ненасыщенный карбонил может вызывать нецелевую ковалентную реактивность.',
    });
  }
  if (azideCount > 0) {
    alerts.push({
      code: 'REAC-03',
      category: 'acute_toxicity',
      severity: 'high',
      titleEn: 'Organic Azide Group',
      titleRu: 'Органическая азидная группа',
      descriptionEn: 'Thermal decomposition hazard and potential cellular toxicity.',
      descriptionRu: 'Риск термического разложения и потенциальная клеточная токсичность.',
    });
  }
  if (polycyclicAromatic) {
    alerts.push({
      code: 'CARC-02',
      category: 'carcinogenicity',
      severity: 'high',
      titleEn: 'Fused Polycyclic Aromatic System',
      titleRu: 'Конденсированная полициклическая ароматическая система',
      descriptionEn: 'Associated with DNA intercalation and environmental persistence alerts.',
      descriptionRu: 'Ассоциируется с риском интеркаляции ДНК и экологической стойкостью.',
    });
  }
  if (heavyHalogenCount >= 4) {
    alerts.push({
      code: 'ECO-01',
      category: 'ecotoxicity',
      severity: 'medium',
      titleEn: 'Polyhalogenated Scaffold',
      titleRu: 'Полигалогенированный каркас',
      descriptionEn: 'Elevated bioaccumulation and low biodegradability concern.',
      descriptionRu: 'Повышенный риск биоаккумуляции и сниженная биоразлагаемость.',
    });
  }

  // Graph + SMILES checks for acute industrial warfare toxins (HCN / phosgene / cyanogen chloride)
  const cleanSmiles = smiles.trim();
  const heavyAtoms = graph.atoms.filter((a) => a.element !== 'H');
  const isHcnGraph =
    heavyAtoms.length === 2 &&
    graph.bonds.length === 1 &&
    graph.bonds[0].order === 3 &&
    ['C', 'N'].every((el) => heavyAtoms.some((a) => a.element === el));
  const isPhosgeneGraph =
    heavyAtoms.length === 4 &&
    heavyAtoms.some((a) => {
      if (a.element !== 'C') return false;
      const n = adj.get(a.id) ?? [];
      const hasDoubleO = n.some((x) => atomMap.get(x.atomId)?.element === 'O' && x.bond.order === 2);
      const clCount = n.filter((x) => atomMap.get(x.atomId)?.element === 'Cl').length;
      return hasDoubleO && clCount === 2;
    });
  const isCyanogenClGraph =
    heavyAtoms.length === 3 &&
    heavyAtoms.some((a) => {
      if (a.element !== 'C') return false;
      const n = adj.get(a.id) ?? [];
      const hasTripleN = n.some((x) => atomMap.get(x.atomId)?.element === 'N' && x.bond.order === 3);
      const hasCl = n.some((x) => atomMap.get(x.atomId)?.element === 'Cl');
      return hasTripleN && hasCl;
    });

  if (isHcnGraph || isCyanogenClGraph || /^C#N$|^N#C$|^ClC#N$|^N#CCl$/.test(cleanSmiles)) {
    isBlocked = true;
    blockReason = 'Blocked acute toxic blood agent (hydrogen cyanide / cyanogen chloride class).';
    alerts.push({
      code: 'DUAL-USE-CN',
      category: 'restricted_dual_use',
      severity: 'block',
      titleEn: 'Acute Cyanide Warfare Agent (Blocked)',
      titleRu: 'Острый цианидный токсичный агент (заблокировано)',
      descriptionEn: 'Matches restricted hydrogen cyanide or cyanogen chloride structure.',
      descriptionRu: 'Соответствует запрещённой структуре синильной кислоты или хлорциана.',
    });
  } else if (isPhosgeneGraph || /^O=C\(Cl\)Cl$|^ClC\(=O\)Cl$/.test(cleanSmiles)) {
    isBlocked = true;
    blockReason = 'Blocked acute toxic choking agent (phosgene class).';
    alerts.push({
      code: 'DUAL-USE-PG',
      category: 'restricted_dual_use',
      severity: 'block',
      titleEn: 'Phosgene Choking Agent (Blocked)',
      titleRu: 'Фосген — удушающий агент (заблокировано)',
      descriptionEn: 'Matches restricted carbonyl dichloride (phosgene) warfare toxin.',
      descriptionRu: 'Соответствует запрещённому удушающему агенту (фосген).',
    });
  }

  let overallStatus: ToxicityReport['overallStatus'] = 'insufficient_data';
  if (isBlocked) {
    overallStatus = 'blocked';
  } else if (alerts.some((a) => a.severity === 'high')) {
    overallStatus = 'high_alert';
  } else if (alerts.some((a) => a.severity === 'medium')) {
    overallStatus = 'moderate_alert';
  } else {
    overallStatus = 'low_alert';
  }

  const hasAlert = (cat: ToxicityAlert['category']) => alerts.some((a) => a.category === cat);

  return {
    overallStatus,
    isBlocked,
    blockReason,
    alerts,
    endpoints: [
      {
        endpoint: 'acute_toxicity',
        labelEn: 'Acute Toxicity',
        labelRu: 'Острая токсичность',
        status: hasAlert('acute_toxicity') ? 'alert_detected' : 'insufficient_data',
        source: 'Structural alert screen (no experimental LD50 attached)',
        uncertainty: 'High (requires Tox21 / PubChem BioAssay)',
      },
      {
        endpoint: 'mutagenicity',
        labelEn: 'Mutagenicity (Ames)',
        labelRu: 'Мутагенность (Эймс)',
        status: hasAlert('mutagenicity') ? 'alert_detected' : 'no_structural_alert',
        source: 'Graph SMARTS-equivalent alert rules (Kazius/Brenk)',
        uncertainty: 'Moderate (absence of alert ≠ negative Ames)',
      },
      {
        endpoint: 'carcinogenicity',
        labelEn: 'Carcinogenicity',
        labelRu: 'Канцерогенность',
        status: hasAlert('carcinogenicity') ? 'alert_detected' : 'insufficient_data',
        source: 'Structural motif screen only',
        uncertainty: 'High (experimental data required)',
      },
      {
        endpoint: 'reproductive_developmental',
        labelEn: 'Reproductive & Developmental Toxicity',
        labelRu: 'Репродуктивная и эмбриотоксичность',
        status: 'insufficient_data',
        source: 'Not evaluated (requires validated QSAR/EPA CompTox)',
        uncertainty: 'Unassessed',
      },
      {
        endpoint: 'ecotoxicity',
        labelEn: 'Ecotoxicity & Biodegradability',
        labelRu: 'Экотоксичность и биоразлагаемость',
        status: hasAlert('ecotoxicity') ? 'alert_detected' : 'insufficient_data',
        source: 'Halogen/PAH structural screen',
        uncertainty: 'High (experimental aquatic data required)',
      },
    ],
    disclaimerEn:
      'Absence of structural alerts is NOT proof of biological or environmental safety. Experimental verification (Tox21, PubChem BioAssay, GLP studies) is mandatory.',
    disclaimerRu:
      'Отсутствие структурных предупреждений НЕ является доказательством безопасности. Требуется независимая экспериментальная проверка (Tox21, PubChem BioAssay).',
    evaluatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 6. STABILITY ASSESSMENT (MULTI-AXIS — NEVER COLLAPSED)
// ---------------------------------------------------------------------------

export function assessStability(graph: MolecularGraph, rotatableBonds: number, lastOpt?: GeometryOptResult): StabilityReport {
  const adj = buildAdjacency(graph);
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const valenceErrors: string[] = [];

  for (const a of graph.atoms) {
    const rawOrderSum = getBondOrderSum(a.id, graph.bonds);
    let effectiveOrderSum = rawOrderSum;

    // In aromatic Kekulé/delocalized representation, ring carbonyl/thiocarbonyl/imino carbons
    // (e.g., Caffeine, Uracil) carry two aromatic bonds (1.5+1.5=3.0) plus an exocyclic =O/=S/=N (2.0).
    // Physically the ring bonds act as single bonds (1+1+2=4).
    if (a.element === 'C' && a.aromatic) {
      const nbrs = adj.get(a.id) ?? [];
      const hasExoDoubleHetero = nbrs.some((n) => {
        const na = atomMap.get(n.atomId);
        return (
          na &&
          !na.aromatic &&
          n.bond.order === 2 &&
          ['O', 'S', 'N'].includes(na.element)
        );
      });
      const aromBondCount = nbrs.filter((n) => n.bond.order === 1.5 || n.bond.aromatic).length;
      if (hasExoDoubleHetero && aromBondCount >= 2) {
        effectiveOrderSum = rawOrderSum - aromBondCount * 0.5;
      }
    }

    const el = getElement(a.element);
    const maxVal = Math.max(...el.standardValences) + Math.max(0, a.charge ?? 0);
    if (effectiveOrderSum > maxVal + 0.5) {
      valenceErrors.push(`${a.element} (${a.id}): bond order sum ${effectiveOrderSum.toFixed(1)} exceeds standard valence ${maxVal}`);
    }
  }

  const { ringSizes } = findRings(graph);
  const strainedRings = ringSizes.filter((s) => s === 3 || s === 4).length;

  // Real 3D steric clash & abnormal bond length detection
  const bondedPairs = new Set<string>();
  let abnormalBondCount = 0;
  for (const b of graph.bonds) {
    bondedPairs.add(`${b.from}|${b.to}`);
    bondedPairs.add(`${b.to}|${b.from}`);
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    if (a1 && a2 && a1.x3d !== undefined && a2.x3d !== undefined) {
      const dist = Math.hypot((a2.x3d ?? 0) - (a1.x3d ?? 0), (a2.y3d ?? 0) - (a1.y3d ?? 0), (a2.z3d ?? 0) - (a1.z3d ?? 0));
      const ideal = idealBondLength(a1.element, a2.element, b.order);
      if (Math.abs(dist - ideal) > 0.35) {
        abnormalBondCount += 1;
      }
    }
  }

  let clashCount = 0;
  for (let i = 0; i < graph.atoms.length; i += 1) {
    for (let j = i + 1; j < graph.atoms.length; j += 1) {
      const a1 = graph.atoms[i];
      const a2 = graph.atoms[j];
      if (bondedPairs.has(`${a1.id}|${a2.id}`)) continue;
      if (a1.x3d === undefined || a2.x3d === undefined) continue;
      const dist = Math.hypot((a2.x3d ?? 0) - (a1.x3d ?? 0), (a2.y3d ?? 0) - (a1.y3d ?? 0), (a2.z3d ?? 0) - (a1.z3d ?? 0));
      if (dist < 1.35) clashCount += 1;
    }
  }

  const reactiveGroups: string[] = [];
  for (const a of graph.atoms) {
    const nbrs = adj.get(a.id) ?? [];
    if (a.element === 'O' && nbrs.some((n) => atomMap.get(n.atomId)?.element === 'O' && n.bond.order === 1)) {
      if (!reactiveGroups.includes('Peroxide (O-O)')) reactiveGroups.push('Peroxide (O-O)');
    }
    if (a.element === 'C' && nbrs.some((n) => atomMap.get(n.atomId)?.element === 'O' && n.bond.order === 2)) {
      if (nbrs.some((n) => ['Cl', 'Br'].includes(atomMap.get(n.atomId)?.element ?? ''))) {
        if (!reactiveGroups.includes('Acyl halide')) reactiveGroups.push('Acyl halide');
      }
    }
  }
  if (strainedRings > 0) reactiveGroups.push(`Strained ${ringSizes.filter((s) => s <= 4).join('/')}-membered ring`);

  const axes: StabilityAxis[] = [
    {
      axis: 'chemical',
      status: valenceErrors.length > 0 ? 'invalid' : reactiveGroups.length > 0 ? 'warning' : 'favorable',
      summaryEn: valenceErrors.length > 0
        ? 'Valence rule violation detected in molecular graph.'
        : reactiveGroups.length > 0
          ? 'Chemically valid valence, but reactive or strained motifs are present.'
          : 'All valences satisfied; no obvious labile peroxide/halide motifs detected.',
      summaryRu: valenceErrors.length > 0
        ? 'Обнаружено нарушение правил валентности в молекулярном графе.'
        : reactiveGroups.length > 0
          ? 'Валентности корректны, но присутствуют реакционноспособные или напряжённые мотивы.'
          : 'Все валентности соблюдены; очевидных лабильных пероксидных/ацилгалогенидных мотивов нет.',
      metrics: [
        { label: 'Valence Errors', value: String(valenceErrors.length) },
        { label: 'Reactive Motifs', value: String(reactiveGroups.length) },
      ],
      alerts: [...valenceErrors, ...reactiveGroups],
    },
    {
      axis: 'geometric',
      status: clashCount > 0 || abnormalBondCount > 2 ? 'warning' : abnormalBondCount > 0 ? 'caution' : 'favorable',
      summaryEn: clashCount > 0
        ? `${clashCount} severe non-bonded 3D steric clashes detected (< 1.35 Å). Run Geometry Optimization.`
        : 'No severe steric clashes detected in current 3D conformer.',
      summaryRu: clashCount > 0
        ? `Обнаружено ${clashCount} стерических перекрытий (< 1.35 Å). Запустите оптимизацию геометрии.`
        : 'Критических стерических перекрытий в текущей 3D-конформации не обнаружено.',
      metrics: [
        { label: 'Steric Clashes', value: String(clashCount) },
        { label: 'Abnormal Bonds', value: String(abnormalBondCount) },
      ],
      alerts: clashCount > 0 ? ['Run FF Geometry Optimization to relieve steric strain'] : [],
    },
    {
      axis: 'conformational',
      status: lastOpt ? (lastOpt.converged ? 'favorable' : 'caution') : rotatableBonds > 8 ? 'caution' : 'favorable',
      summaryEn: lastOpt
        ? `FF energy ${lastOpt.finalEnergyKcal.toFixed(2)} kcal/mol (${lastOpt.converged ? 'converged' : 'not converged'}, RMS grad ${lastOpt.rmsGradient}).`
        : `${rotatableBonds} rotatable bonds. Run local Force-Field minimization or xTB conformer search.`,
      summaryRu: lastOpt
        ? `Энергия FF ${lastOpt.finalEnergyKcal.toFixed(2)} ккал/моль (${lastOpt.converged ? 'сходимость достигнута' : 'не сошлось'}, RMS градиент ${lastOpt.rmsGradient}).`
        : `${rotatableBonds} вращаемых связей. Выполните минимизацию FF или конформационный поиск xTB.`,
      metrics: [
        { label: 'Rotatable Bonds', value: String(rotatableBonds) },
        { label: 'FF Energy', value: lastOpt ? lastOpt.finalEnergyKcal.toFixed(2) : 'N/A', unit: lastOpt ? 'kcal/mol' : undefined },
      ],
      alerts: rotatableBonds > 10 ? ['High conformational entropy (>10 rotatable bonds)'] : [],
    },
    {
      axis: 'thermal',
      status: 'not_computed',
      summaryEn: 'Not computed. Requires quantum thermochemistry (Psi4/NWChem harmonic frequencies) or experimental DSC/TGA.',
      summaryRu: 'Не вычислено. Требуется квантово-химический расчёт частот (Psi4/NWChem) или эксперимент ДСК/ТГА.',
      metrics: [{ label: 'Decomposition T', value: 'N/A' }],
      alerts: [],
    },
    {
      axis: 'kinetic',
      status: 'not_computed',
      summaryEn: 'Not computed. Requires transition-state / barrier energy calculations (DFT/NEB) or experimental rate data.',
      summaryRu: 'Не вычислено. Требуется расчёт энергетических барьеров переходных состояний (DFT/NEB).',
      metrics: [{ label: 'Activation Barrier ΔG‡', value: 'N/A' }],
      alerts: [],
    },
  ];

  return {
    isValenceValid: valenceErrors.length === 0,
    valenceErrors,
    strainedRings,
    clashCount,
    abnormalBondCount,
    rotatableBonds,
    reactiveGroups,
    axes,
    evaluatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// 7. FULL MOLECULE BUILDER & DESCRIPTOR CALCULATOR
// ---------------------------------------------------------------------------

export function buildMoleculeRecord(params: {
  id?: string;
  name: string;
  smiles?: string;
  graph?: MolecularGraph;
  provenance: MoleculeProvenance;
  externalProps?: Record<string, string | number | null>;
  lastGeometryOpt?: GeometryOptResult;
  qmResults?: QMImportedResult;
  reviewStatus?: ReviewStatus;
  tags?: string[];
  notes?: string;
}): MoleculeRecord {
  const rawGraph = params.graph ?? parseSmiles(params.smiles ?? 'C');
  const graph = rawGraph.atoms.some((a) => a.x3d === undefined)
    ? generate3DCoords(rawGraph)
    : rawGraph;
  const smiles = params.smiles || graphToSmiles(graph);

  const adj = buildAdjacency(graph);
  const atomMap = new Map(graph.atoms.map((a) => [a.id, a]));
  const elCounts = new Map<string, number>();

  let molecularWeight = 0;
  let exactMass = 0;
  let formalCharge = 0;
  let heavyAtomCount = 0;
  let hbd = 0;
  let hba = 0;
  let tpsa = 0;
  let logP = 0;
  let molarRefractivity = 0;
  let polarizability = 0;

  for (const a of graph.atoms) {
    const el = getElement(a.element);
    const nbrs = adj.get(a.id) ?? [];
    const orderSum = getBondOrderSum(a.id, graph.bonds);
    const hCount = inferImplicitHydrogens(a, orderSum);

    elCounts.set(a.element, (elCounts.get(a.element) ?? 0) + 1);
    if (hCount > 0) elCounts.set('H', (elCounts.get('H') ?? 0) + hCount);

    molecularWeight += el.atomicWeight + hCount * ELEMENTS.H.atomicWeight;
    exactMass += el.exactMass + hCount * ELEMENTS.H.exactMass;
    formalCharge += a.charge ?? 0;
    if (a.element !== 'H') heavyAtomCount += 1;

    // H-Bond Donors (N-H, O-H)
    if ((a.element === 'N' || a.element === 'O') && hCount > 0) {
      hbd += hCount;
    }
    // H-Bond Acceptors (N, O, partially F)
    if (a.element === 'N' || a.element === 'O') {
      hba += 1;
    }

    // Ertl TPSA fragment approximation (Å²)
    if (a.element === 'O') {
      if (nbrs.length === 1 && orderSum === 2) tpsa += 17.07; // =O
      else if (hCount > 0) tpsa += 20.23; // -OH
      else if (a.aromatic) tpsa += 13.14;
      else tpsa += 9.23; // -O-
    } else if (a.element === 'N') {
      if (a.aromatic && nbrs.length >= 3) tpsa += 4.93; // tertiary aromatic n(-)
      else if (a.aromatic && hCount === 1) tpsa += 15.79; // aromatic [nH]
      else if (a.aromatic) tpsa += 12.89; // pyridine-like =n-
      else if (nbrs.length === 1 && orderSum === 3) tpsa += 23.79; // #N
      else if (hCount >= 2) tpsa += 26.02; // -NH2
      else if (hCount === 1) tpsa += 12.03; // -NH-
      else if (nbrs.length === 3 && orderSum > 3) tpsa += 45.75; // nitro N
      else tpsa += 3.24; // tertiary N
    } else if (a.element === 'S') {
      const hasDoubleO = nbrs.some((n) => atomMap.get(n.atomId)?.element === 'O' && n.bond.order === 2);
      tpsa += hasDoubleO ? 8.38 : 25.30;
    } else if (a.element === 'P') {
      tpsa += 9.81;
    }

    // Wildman-Crippen-inspired atomic LogP contributions
    if (a.element === 'C') {
      if (a.aromatic) logP += 0.25 + hCount * 0.08;
      else if (nbrs.some((n) => atomMap.get(n.atomId)?.element === 'O' && n.bond.order === 2)) logP += 0.05;
      else if (nbrs.some((n) => ['O', 'N'].includes(atomMap.get(n.atomId)?.element ?? ''))) logP += 0.08;
      else logP += 0.144 + hCount * 0.123;
    } else if (a.element === 'O') {
      if (hCount > 0) logP -= 0.289;
      else if (nbrs.length === 1 && orderSum === 2) logP -= 0.32;
      else logP -= 0.28;
    } else if (a.element === 'N') {
      if (hCount >= 2) logP -= 0.95;
      else if (a.aromatic && nbrs.length >= 3) logP -= 0.30;
      else if (a.aromatic) logP -= 0.45;
      else logP -= 0.65;
    } else {
      logP += el.crippenLogPDefault;
    }

    molarRefractivity += el.mrDefault + hCount * ELEMENTS.H.mrDefault;
    polarizability += el.polarizability + hCount * ELEMENTS.H.polarizability;
  }

  const { ringCount, ringAtomIds, aromaticRingCount, rings } = findRings(graph);

  // Rotatable bonds: single bonds not inside the same ring between heavy atoms each with degree >= 2
  let rotatableBonds = 0;
  for (const b of graph.bonds) {
    if (b.order !== 1 || b.aromatic) continue;
    const a1 = atomMap.get(b.from);
    const a2 = atomMap.get(b.to);
    if (!a1 || !a2 || a1.element === 'H' || a2.element === 'H') continue;
    if (rings.some((r) => r.includes(a1.id) && r.includes(a2.id))) continue;
    if ((adj.get(a1.id)?.length ?? 0) >= 2 && (adj.get(a2.id)?.length ?? 0) >= 2) {
      rotatableBonds += 1;
    }
  }

  molecularWeight = Number(molecularWeight.toFixed(3));
  exactMass = Number(exactMass.toFixed(5));
  tpsa = Number(tpsa.toFixed(2));
  logP = Number(logP.toFixed(2));
  molarRefractivity = Number(molarRefractivity.toFixed(2));
  polarizability = Number(polarizability.toFixed(2));

  const parseFiniteExt = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string' && v.trim() === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const ext = params.externalProps;
  const extLogP = parseFiniteExt(ext?.XLogP);
  const extTpsa = parseFiniteExt(ext?.TPSA);
  const effectiveLogP = extLogP !== null ? extLogP : logP;
  const effectiveTpsa = extTpsa !== null ? extTpsa : tpsa;

  // Delaney ESOL approximation: logS = 0.16 - 0.63*LogP - 0.0062*MW + 0.066*RB - 0.74*AP
  const aromaticProportion = heavyAtomCount > 0 ? graph.atoms.filter((a) => a.aromatic).length / heavyAtomCount : 0;
  const solubilityLogS = Number(
    (0.16 - 0.63 * effectiveLogP - 0.0062 * molecularWeight + 0.066 * rotatableBonds - 0.74 * aromaticProportion).toFixed(2),
  );

  // Lipinski Rule of 5
  const lipinskiViolations =
    (molecularWeight > 500 ? 1 : 0) +
    (effectiveLogP > 5 ? 1 : 0) +
    (hbd > 5 ? 1 : 0) +
    (hba > 10 ? 1 : 0);

  const veberPass = rotatableBonds <= 10 && effectiveTpsa <= 140;

  // Smooth desirability / QED-inspired descriptor (explicitly heuristic)
  const gauss = (val: number, mu: number, sigma: number) => Math.exp(-0.5 * ((val - mu) / sigma) ** 2);
  const qedEstimate = Number(
    Math.pow(
      Math.max(0.01, gauss(molecularWeight, 300, 140)) *
        Math.max(0.01, gauss(effectiveLogP, 2.2, 2.1)) *
        Math.max(0.01, gauss(effectiveTpsa, 65, 45)) *
        Math.max(0.01, gauss(hbd, 1.5, 2.2)) *
        Math.max(0.01, gauss(hba, 4.0, 3.2)) *
        Math.max(0.01, gauss(rotatableBonds, 3.5, 3.5)),
      1 / 6,
    ).toFixed(3),
  );

  // Synthetic accessibility heuristic (1 = simple, 10 = very complex)
  const saEstimate = Number(
    Math.max(1.0, Math.min(9.5, 1.2 + heavyAtomCount * 0.065 + ringCount * 0.45 + (ringAtomIds.size > 8 ? 0.5 : 0) + rotatableBonds * 0.08)).toFixed(2),
  );

  const formula = formatFormula(elCounts);
  const stability = assessStability(graph, rotatableBonds, params.lastGeometryOpt);
  const toxicity = assessToxicity(graph, params.name, smiles);
  const fingerprint = computeFingerprint(graph);

  const properties: PropertyEntry[] = [
    // Physicochemical
    {
      key: 'molecularWeight', labelEn: 'Molecular Weight', labelRu: 'Молекулярная масса',
      category: 'physicochemical', value: molecularWeight, unit: 'g/mol',
      method: 'IUPAC 2021 standard atomic weights + implicit H', source: 'MOLECULE LAB Graph Engine',
      modelType: 'exact_formula', uncertainty: '±0.005 g/mol', status: 'calculated',
    },
    {
      key: 'exactMass', labelEn: 'Monoisotopic Exact Mass', labelRu: 'Моноизотопная точная масса',
      category: 'physicochemical', value: exactMass, unit: 'Da',
      method: 'Most abundant isotope sum', source: 'MOLECULE LAB Graph Engine',
      modelType: 'exact_formula', uncertainty: '±0.0001 Da', status: 'calculated',
    },
    {
      key: 'logP', labelEn: 'LogP (Octanol/Water)', labelRu: 'LogP (октанол/вода)',
      category: 'physicochemical', value: effectiveLogP, unit: 'log units',
      method: extLogP !== null ? 'PubChem XLogP3' : 'Wildman-Crippen atomic contribution (est.)',
      source: extLogP !== null ? 'PubChem PUG REST' : 'MOLECULE LAB Estimate',
      modelType: extLogP !== null ? 'external_database' : 'fragment_additive',
      uncertainty: extLogP !== null ? '±0.5' : '±0.75 (approx.)',
      status: extLogP !== null ? 'external_api' : 'estimated',
    },
    {
      key: 'tpsa', labelEn: 'TPSA (Polar Surface Area)', labelRu: 'TPSA (полярная поверхность)',
      category: 'physicochemical', value: effectiveTpsa, unit: 'Å²',
      method: extTpsa !== null ? 'PubChem TPSA (Ertl)' : 'Ertl topological fragment sum (N, O, S, P)',
      source: extTpsa !== null ? 'PubChem PUG REST' : 'MOLECULE LAB Graph Engine',
      modelType: extTpsa !== null ? 'external_database' : 'fragment_additive',
      uncertainty: '±3.0 Å²',
      status: extTpsa !== null ? 'external_api' : 'calculated',
    },
    {
      key: 'solubilityLogS', labelEn: 'Aqueous Solubility (ESOL)', labelRu: 'Растворимость в воде (ESOL)',
      category: 'physicochemical', value: solubilityLogS, unit: 'log(mol/L)',
      method: 'Delaney ESOL linear equation', source: 'MOLECULE LAB Estimate',
      modelType: 'heuristic_estimate', uncertainty: '±0.7–1.0 log units', status: 'estimated',
    },
    {
      key: 'polarizability', labelEn: 'Atomic Polarizability Sum', labelRu: 'Сумма атомных поляризуемостей',
      category: 'physicochemical', value: polarizability, unit: 'Å³',
      method: 'Additive atomic polarizability sum', source: 'MOLECULE LAB Estimate',
      modelType: 'fragment_additive', uncertainty: '±15%', status: 'estimated',
    },
    {
      key: 'molarRefractivity', labelEn: 'Molar Refractivity', labelRu: 'Молярная рефракция',
      category: 'physicochemical', value: molarRefractivity, unit: 'cm³/mol',
      method: 'Wildman-Crippen additive MR', source: 'MOLECULE LAB Estimate',
      modelType: 'fragment_additive', uncertainty: '±10%', status: 'estimated',
    },
    {
      key: 'logD', labelEn: 'LogD (pH 7.4)', labelRu: 'LogD (pH 7.4)',
      category: 'physicochemical', value: null, unit: 'log units',
      method: 'Requires pKa calculation (not performed locally)', source: 'N/A',
      modelType: 'qm_required', uncertainty: 'N/A', status: 'not_computed',
    },
    // Structural
    {
      key: 'formula', labelEn: 'Molecular Formula', labelRu: 'Молекулярная формула',
      category: 'structural', value: formula, unit: '—',
      method: 'Hill system element count', source: 'MOLECULE LAB Graph Engine',
      modelType: 'exact_formula', uncertainty: 'Exact', status: 'calculated',
    },
    {
      key: 'heavyAtomCount', labelEn: 'Heavy Atom Count', labelRu: 'Тяжёлых атомов',
      category: 'structural', value: heavyAtomCount, unit: 'atoms',
      method: 'Non-hydrogen graph vertex count', source: 'MOLECULE LAB Graph Engine',
      modelType: 'graph_topology', uncertainty: 'Exact', status: 'calculated',
    },
    {
      key: 'bondCount', labelEn: 'Bond Count', labelRu: 'Количество связей',
      category: 'structural', value: graph.bonds.length, unit: 'bonds',
      method: 'Graph edge count', source: 'MOLECULE LAB Graph Engine',
      modelType: 'graph_topology', uncertainty: 'Exact', status: 'calculated',
    },
    {
      key: 'ringCount', labelEn: 'Ring Count / Aromatic Rings', labelRu: 'Кольца / ароматические',
      category: 'structural', value: `${ringCount} (${aromaticRingCount} arom.)`, unit: 'rings',
      method: 'Euler cyclomatic number + BFS SSSR', source: 'MOLECULE LAB Graph Engine',
      modelType: 'graph_topology', uncertainty: 'Exact', status: 'calculated',
    },
    {
      key: 'rotatableBonds', labelEn: 'Rotatable Bonds', labelRu: 'Вращаемые связи',
      category: 'structural', value: rotatableBonds, unit: 'bonds',
      method: 'Non-ring single heavy-atom bonds (deg≥2)', source: 'MOLECULE LAB Graph Engine',
      modelType: 'graph_topology', uncertainty: 'Exact', status: 'calculated',
    },
    {
      key: 'hbd', labelEn: 'H-Bond Donors (HBD)', labelRu: 'Доноры водородной связи',
      category: 'structural', value: hbd, unit: 'count',
      method: 'Sum of O-H and N-H implicit hydrogens', source: 'MOLECULE LAB Graph Engine',
      modelType: 'graph_topology', uncertainty: 'Exact (neutral graph)', status: 'calculated',
    },
    {
      key: 'hba', labelEn: 'H-Bond Acceptors (HBA)', labelRu: 'Акцепторы водородной связи',
      category: 'structural', value: hba, unit: 'count',
      method: 'Lipinski N + O atom count', source: 'MOLECULE LAB Graph Engine',
      modelType: 'graph_topology', uncertainty: 'Exact', status: 'calculated',
    },
    {
      key: 'formalCharge', labelEn: 'Formal Charge', labelRu: 'Формальный заряд',
      category: 'structural', value: formalCharge, unit: 'e',
      method: 'Sum of atom formal charges', source: 'MOLECULE LAB Graph Engine',
      modelType: 'exact_formula', uncertainty: 'Exact', status: 'calculated',
    },
    {
      key: 'qedEstimate', labelEn: 'Drug-Likeness (QED-like est.)', labelRu: 'Лекарственноподобие (оценка QED)',
      category: 'structural', value: qedEstimate, unit: '0–1',
      method: 'Desirability geometric mean (MW, LogP, TPSA, HBD, HBA, RB)', source: 'MOLECULE LAB Estimate',
      modelType: 'heuristic_estimate', uncertainty: 'Heuristic index', status: 'estimated',
    },
    {
      key: 'saEstimate', labelEn: 'Synthetic Complexity (est.)', labelRu: 'Синтетическая сложность (оценка)',
      category: 'structural', value: saEstimate, unit: '1–10',
      method: 'Size + ring + flexibility heuristic', source: 'MOLECULE LAB Estimate',
      modelType: 'heuristic_estimate', uncertainty: '±1.2 (rough guide)', status: 'estimated',
    },
    // Electronic (Honest NOT_COMPUTED unless genuinely imported from an external QM output file)
    {
      key: 'homo', labelEn: 'HOMO Energy', labelRu: 'Энергия ВЗМО (HOMO)',
      category: 'electronic',
      value: params.qmResults?.homoEv ?? null,
      unit: 'eV',
      method: params.qmResults?.homoEv != null ? `Imported from ${params.qmResults.engine.toUpperCase()} (${params.qmResults.filename})` : 'Requires DFT / xTB (Psi4, NWChem, GFN2-xTB)',
      source: params.qmResults?.homoEv != null ? 'External QM Import' : 'Not connected',
      modelType: params.qmResults?.homoEv != null ? 'external_database' : 'qm_required',
      uncertainty: params.qmResults?.homoEv != null ? 'Per QM method' : 'N/A',
      status: params.qmResults?.homoEv != null ? 'external_api' : 'not_computed',
    },
    {
      key: 'lumo', labelEn: 'LUMO Energy', labelRu: 'Энергия НСМО (LUMO)',
      category: 'electronic',
      value: params.qmResults?.lumoEv ?? null,
      unit: 'eV',
      method: params.qmResults?.lumoEv != null ? `Imported from ${params.qmResults.engine.toUpperCase()} (${params.qmResults.filename})` : 'Requires DFT / xTB (Psi4, NWChem, GFN2-xTB)',
      source: params.qmResults?.lumoEv != null ? 'External QM Import' : 'Not connected',
      modelType: params.qmResults?.lumoEv != null ? 'external_database' : 'qm_required',
      uncertainty: params.qmResults?.lumoEv != null ? 'Per QM method' : 'N/A',
      status: params.qmResults?.lumoEv != null ? 'external_api' : 'not_computed',
    },
    {
      key: 'gap', labelEn: 'HOMO-LUMO Gap', labelRu: 'Зазор HOMO-LUMO',
      category: 'electronic',
      value: params.qmResults?.gapEv ?? null,
      unit: 'eV',
      method: params.qmResults?.gapEv != null ? `Imported from ${params.qmResults.engine.toUpperCase()} (${params.qmResults.filename})` : 'Requires DFT / xTB electronic calculation',
      source: params.qmResults?.gapEv != null ? 'External QM Import' : 'Not connected',
      modelType: params.qmResults?.gapEv != null ? 'external_database' : 'qm_required',
      uncertainty: params.qmResults?.gapEv != null ? 'Per QM method' : 'N/A',
      status: params.qmResults?.gapEv != null ? 'external_api' : 'not_computed',
    },
    {
      key: 'dipole', labelEn: 'Dipole Moment', labelRu: 'Дипольный момент',
      category: 'electronic',
      value: params.qmResults?.dipoleDebye ?? null,
      unit: 'Debye',
      method: params.qmResults?.dipoleDebye != null ? `Imported from ${params.qmResults.engine.toUpperCase()} (${params.qmResults.filename})` : 'Requires QM electron density integration',
      source: params.qmResults?.dipoleDebye != null ? 'External QM Import' : 'Not connected',
      modelType: params.qmResults?.dipoleDebye != null ? 'external_database' : 'qm_required',
      uncertainty: params.qmResults?.dipoleDebye != null ? 'Per QM method' : 'N/A',
      status: params.qmResults?.dipoleDebye != null ? 'external_api' : 'not_computed',
    },
    // Thermodynamic
    {
      key: 'ffEnergy', labelEn: 'Conformational FF Energy', labelRu: 'Конформационная энергия (FF)',
      category: 'thermodynamic', value: params.lastGeometryOpt ? params.lastGeometryOpt.finalEnergyKcal : null, unit: 'kcal/mol',
      method: params.lastGeometryOpt ? params.lastGeometryOpt.method : 'Not yet minimized (run in Computational Chemistry)',
      source: params.lastGeometryOpt ? 'MOLECULE LAB Local FF' : 'N/A',
      modelType: params.lastGeometryOpt ? 'heuristic_estimate' : 'qm_required',
      uncertainty: 'Relative FF only (not ΔHf)', status: params.lastGeometryOpt ? 'estimated' : 'not_computed',
    },
    {
      key: 'bindingEnergy', labelEn: 'Total QM Energy', labelRu: 'Полная энергия QM (DFT/xTB)',
      category: 'thermodynamic',
      value: params.qmResults?.totalEnergyEh ?? null,
      unit: 'Eh',
      method: params.qmResults?.totalEnergyEh != null ? `Imported from ${params.qmResults.engine.toUpperCase()} (${params.qmResults.filename})` : 'Requires Psi4 / NWChem / Gaussian / xTB output',
      source: params.qmResults?.totalEnergyEh != null ? 'External QM Import' : 'Not connected',
      modelType: params.qmResults?.totalEnergyEh != null ? 'external_database' : 'qm_required',
      uncertainty: params.qmResults?.totalEnergyEh != null ? 'Per QM method' : 'N/A',
      status: params.qmResults?.totalEnergyEh != null ? 'external_api' : 'not_computed',
    },
  ];

  return {
    id: params.id ?? genId('MOL'),
    name: params.name,
    smiles,
    canonicalSmiles: ext?.CanonicalSMILES ? String(ext.CanonicalSMILES) : smiles,
    inchi: ext?.InChI ? String(ext.InChI) : undefined,
    inchiKey: ext?.InChIKey ? String(ext.InChIKey) : undefined,
    formula,
    molecularWeight,
    exactMass,
    logP: effectiveLogP,
    tpsa: effectiveTpsa,
    hbd,
    hba,
    rotatableBonds,
    ringCount,
    aromaticRingCount,
    formalCharge,
    heavyAtomCount,
    solubilityLogS,
    polarizability,
    molarRefractivity,
    lipinskiViolations,
    veberPass,
    qedEstimate,
    saEstimate,
    graph,
    fingerprint,
    properties,
    stability,
    toxicity,
    provenance: params.provenance,
    externalProps: params.externalProps,
    lastGeometryOpt: params.lastGeometryOpt,
    qmResults: params.qmResults,
    reviewStatus: params.reviewStatus,
    tags: params.tags,
    notes: params.notes,
  };
}

// ---------------------------------------------------------------------------
// 8. MOLECULAR GENERATION ENGINE (SAFE CONSTRAINED ANALOGUES)
// ---------------------------------------------------------------------------

export interface SubstituentDef {
  id: string;
  label: string;
  atoms: Array<{ element: string; bondOrder: BondOrder; attachTo?: number }>;
  elements: string[];
}

export const SAFE_SUBSTITUENTS: SubstituentDef[] = [
  { id: 'methyl', label: '-CH₃', elements: ['C'], atoms: [{ element: 'C', bondOrder: 1 }] },
  { id: 'ethyl', label: '-C₂H₅', elements: ['C'], atoms: [{ element: 'C', bondOrder: 1 }, { element: 'C', bondOrder: 1, attachTo: 0 }] },
  { id: 'hydroxyl', label: '-OH', elements: ['O'], atoms: [{ element: 'O', bondOrder: 1 }] },
  { id: 'methoxy', label: '-OCH₃', elements: ['O', 'C'], atoms: [{ element: 'O', bondOrder: 1 }, { element: 'C', bondOrder: 1, attachTo: 0 }] },
  { id: 'amino', label: '-NH₂', elements: ['N'], atoms: [{ element: 'N', bondOrder: 1 }] },
  { id: 'fluoro', label: '-F', elements: ['F'], atoms: [{ element: 'F', bondOrder: 1 }] },
  { id: 'chloro', label: '-Cl', elements: ['Cl'], atoms: [{ element: 'Cl', bondOrder: 1 }] },
  { id: 'cyano', label: '-CN', elements: ['C', 'N'], atoms: [{ element: 'C', bondOrder: 1 }, { element: 'N', bondOrder: 3, attachTo: 0 }] },
  { id: 'carboxyl', label: '-COOH', elements: ['C', 'O'], atoms: [{ element: 'C', bondOrder: 1 }, { element: 'O', bondOrder: 2, attachTo: 0 }, { element: 'O', bondOrder: 1, attachTo: 0 }] },
  { id: 'amide', label: '-CONH₂', elements: ['C', 'O', 'N'], atoms: [{ element: 'C', bondOrder: 1 }, { element: 'O', bondOrder: 2, attachTo: 0 }, { element: 'N', bondOrder: 1, attachTo: 0 }] },
  { id: 'trifluoromethyl', label: '-CF₃', elements: ['C', 'F'], atoms: [{ element: 'C', bondOrder: 1 }, { element: 'F', bondOrder: 1, attachTo: 0 }, { element: 'F', bondOrder: 1, attachTo: 0 }, { element: 'F', bondOrder: 1, attachTo: 0 }] },
  { id: 'sulfonyl_amide', label: '-SO₂NH₂', elements: ['S', 'O', 'N'], atoms: [{ element: 'S', bondOrder: 1 }, { element: 'O', bondOrder: 2, attachTo: 0 }, { element: 'O', bondOrder: 2, attachTo: 0 }, { element: 'N', bondOrder: 1, attachTo: 0 }] },
];

export function generateAnalogues(params: {
  seed: MoleculeRecord;
  count: number;
  allowedElements: string[];
  maxMW: number;
  selectedSubstituents?: string[];
  requireSafetyPass: boolean;
}): { candidates: MoleculeRecord[]; rejectedCount: number; blockedCount: number; duplicateCount: number } {
  const { seed, count, allowedElements, maxMW, requireSafetyPass } = params;
  const allowedSet = new Set(allowedElements);
  const subList = SAFE_SUBSTITUENTS.filter((s) =>
    (!params.selectedSubstituents || params.selectedSubstituents.includes(s.id)) &&
    s.elements.every((el) => allowedSet.has(el)),
  );
  if (subList.length === 0) {
    return { candidates: [], rejectedCount: 0, blockedCount: 0, duplicateCount: 0 };
  }

  const adj = buildAdjacency(seed.graph);
  // Find substitutable sites (atoms with implicit H >= 1)
  const sites = seed.graph.atoms.filter((a) => {
    if (a.element !== 'C' && a.element !== 'N') return false;
    const h = inferImplicitHydrogens(a, getBondOrderSum(a.id, seed.graph.bonds));
    return h >= 1;
  });

  const candidates: MoleculeRecord[] = [];
  const seenHashes = new Set<string>([`${seed.formula}|${seed.canonicalSmiles || seed.smiles}`]);
  let rejectedCount = 0;
  let blockedCount = 0;
  let duplicateCount = 0;

  let attempt = 0;
  for (const site of sites) {
    for (const sub of subList) {
      if (candidates.length >= count) break;
      attempt += 1;

      const newAtoms: AtomNode[] = seed.graph.atoms.map((a) => ({ ...a }));
      const newBonds: BondEdge[] = seed.graph.bonds.map((b) => ({ ...b }));
      const addedIds: string[] = [];

      sub.atoms.forEach((sa, sIdx) => {
        const nid = `g${attempt}_${sIdx}`;
        const parentNode = sa.attachTo !== undefined
          ? newAtoms.find((x) => x.id === addedIds[sa.attachTo!])!
          : newAtoms.find((x) => x.id === site.id)!;
        const angle = (attempt * 1.1 + sIdx * 0.9);
        newAtoms.push({
          id: nid,
          element: sa.element,
          x: parentNode.x + Math.cos(angle) * 44,
          y: parentNode.y + Math.sin(angle) * 44,
          charge: 0,
        });
        newBonds.push({
          id: `gb${attempt}_${sIdx}`,
          from: parentNode.id,
          to: nid,
          order: sa.bondOrder,
        });
        addedIds.push(nid);
      });

      const laidOut = generate2DCoords({ atoms: newAtoms, bonds: newBonds });
      const with3D = generate3DCoords(laidOut);
      const mol = buildMoleculeRecord({
        name: `${seed.name} · ${sub.label} (@${site.id})`,
        graph: with3D,
        provenance: {
          source: 'generated',
          parentId: seed.id,
          operation: `Substitute ${sub.label} at ${site.element}(${site.id})`,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });

      if (mol.toxicity.isBlocked) {
        blockedCount += 1;
        continue;
      }
      if (!mol.stability.isValenceValid || mol.molecularWeight > maxMW) {
        rejectedCount += 1;
        continue;
      }
      if (requireSafetyPass && mol.toxicity.overallStatus === 'high_alert') {
        blockedCount += 1;
        continue;
      }
      const key = `${mol.formula}|${mol.canonicalSmiles || mol.smiles}`;
      if (seenHashes.has(key)) {
        duplicateCount += 1;
        continue;
      }
      seenHashes.add(key);
      candidates.push(mol);
    }
    if (candidates.length >= count) break;
  }

  // Also support bioisosteric heteroatom swaps on aromatic CH positions if more candidates needed
  if (candidates.length < count && allowedSet.has('N')) {
    const aromC = seed.graph.atoms.filter((a) => a.element === 'C' && a.aromatic && (adj.get(a.id)?.length ?? 0) === 2);
    for (const site of aromC) {
      if (candidates.length >= count) break;
      const swappedAtoms = seed.graph.atoms.map((a) =>
        a.id === site.id ? { ...a, element: 'N' } : { ...a },
      );
      const mol = buildMoleculeRecord({
        name: `${seed.name} · aza (@${site.id})`,
        graph: { atoms: swappedAtoms, bonds: seed.graph.bonds.map((b) => ({ ...b })) },
        provenance: {
          source: 'generated',
          parentId: seed.id,
          operation: `Aza-heteroatom swap C→N at ${site.id}`,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      });
      if (!mol.toxicity.isBlocked && mol.stability.isValenceValid) {
        const key = `${mol.formula}|${mol.canonicalSmiles || mol.smiles}`;
        if (!seenHashes.has(key)) {
          seenHashes.add(key);
          candidates.push(mol);
        } else {
          duplicateCount += 1;
        }
      }
    }
  }

  return { candidates, rejectedCount, blockedCount, duplicateCount };
}

// ---------------------------------------------------------------------------
// 9. FORMAL MULTI-OBJECTIVE OPTIMIZATION (NSGA-II)
// ---------------------------------------------------------------------------

function getMetric(m: MoleculeRecord, key: string): number {
  switch (key) {
    case 'molecularWeight': return m.molecularWeight;
    case 'logP': return m.logP;
    case 'tpsa': return m.tpsa;
    case 'hbd': return m.hbd;
    case 'hba': return m.hba;
    case 'solubilityLogS': return m.solubilityLogS;
    case 'qedEstimate': return m.qedEstimate;
    case 'saEstimate': return m.saEstimate;
    case 'rotatableBonds': return m.rotatableBonds;
    case 'ringCount': return m.ringCount;
    case 'lipinskiViolations': return m.lipinskiViolations;
    default: return 0;
  }
}

function dominates(a: EvaluatedCandidate, b: EvaluatedCandidate, config: OptimizationConfig): boolean {
  // Constrained dominance (Deb 2002): feasible dominates infeasible; lower hard violation dominates
  if (a.hardViolationCount !== b.hardViolationCount) {
    return a.hardViolationCount < b.hardViolationCount;
  }
  if (a.hardViolationCount > 0 && a.softPenalty !== b.softPenalty) {
    return a.softPenalty < b.softPenalty;
  }

  let strictlyBetter = false;
  for (const obj of config.objectives) {
    const va = a.objectiveValues[obj.key] ?? 0;
    const vb = b.objectiveValues[obj.key] ?? 0;
    if (obj.direction === 'min') {
      if (va > vb) return false;
      if (va < vb) strictlyBetter = true;
    } else {
      if (va < vb) return false;
      if (va > vb) strictlyBetter = true;
    }
  }
  return strictlyBetter;
}

export function runNSGA2Optimization(
  pool: MoleculeRecord[],
  config: OptimizationConfig,
): OptimizationRunResult {
  const t0 = Date.now();
  const startedAt = new Date().toISOString();

  let workingPool = [...pool];
  // Optionally expand chemical space around seeds via real constrained analogue generation
  if (config.allowGeneration && config.seedMoleculeIds.length > 0) {
    const seeds = pool.filter((m) => config.seedMoleculeIds.includes(m.id)).slice(0, 3);
    const mwConstraint = config.constraints.find((c) => c.key === 'molecularWeight');
    for (const seed of seeds) {
      const gen = generateAnalogues({
        seed,
        count: Math.max(8, Math.floor(config.populationSize / seeds.length)),
        allowedElements: config.allowedElements,
        maxMW: mwConstraint?.max ?? 650,
        requireSafetyPass: config.requireSafetyPass,
      });
      workingPool = [...workingPool, ...gen.candidates];
    }
  }

  // Deduplicate pool by formula + canonical SMILES (fallback to descriptors)
  const seen = new Set<string>();
  workingPool = workingPool.filter((m) => {
    const key = `${m.formula}|${m.canonicalSmiles || m.smiles}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (workingPool.length === 0) {
    return {
      id: genId('OPT'),
      config,
      startedAt,
      completedAt: new Date().toISOString(),
      durationMs: Math.max(1, Date.now() - t0),
      totalEvaluated: 0,
      feasibleCount: 0,
      blockedCount: 0,
      paretoFront: [],
      allCandidates: [],
      generationHistory: [],
      sensitivity: config.objectives.map((obj) => ({
        objectiveKey: obj.key,
        variance: 0,
        correlationWithRank: 0,
      })),
    };
  }

  const evalMolecule = (mol: MoleculeRecord): EvaluatedCandidate => {
    const objectiveValues: Record<string, number> = {};
    for (const obj of config.objectives) {
      objectiveValues[obj.key] = getMetric(mol, obj.key);
    }

    const violations: string[] = [];
    let hardViolationCount = 0;
    let softPenalty = 0;

    // Element check
    const disallowed = [...new Set(mol.graph.atoms.map((a) => a.element))].filter(
      (el) => el !== 'H' && !config.allowedElements.includes(el),
    );
    if (disallowed.length > 0) {
      hardViolationCount += 1;
      violations.push(`Disallowed elements: ${disallowed.join(', ')}`);
    }

    // Safety gate
    if (mol.toxicity.isBlocked) {
      hardViolationCount += 5;
      violations.push('BLOCKED: restricted dual-use chemical class');
    } else if (config.requireSafetyPass && mol.toxicity.overallStatus === 'high_alert') {
      hardViolationCount += 1;
      violations.push('Safety filter: high toxicity structural alert');
    }

    // Valence validity
    if (!mol.stability.isValenceValid) {
      hardViolationCount += 2;
      violations.push('Invalid chemical valence');
    }

    for (const c of config.constraints) {
      const v = getMetric(mol, c.key);
      if (c.min !== undefined && v < c.min) {
        violations.push(`${c.key} = ${v} < min ${c.min}`);
        if (c.hard) hardViolationCount += 1;
        softPenalty += Math.abs(c.min - v);
      }
      if (c.max !== undefined && v > c.max) {
        violations.push(`${c.key} = ${v} > max ${c.max}`);
        if (c.hard) hardViolationCount += 1;
        softPenalty += Math.abs(v - c.max);
      }
    }

    return {
      moleculeId: mol.id,
      molecule: mol,
      objectiveValues,
      constraintViolations: violations,
      hardViolationCount,
      softPenalty: Number(softPenalty.toFixed(3)),
      paretoRank: 0,
      crowdingDistance: 0,
      weightedScore: 0,
      categoryScores: {
        structuralValidity: mol.stability.isValenceValid ? 100 : 0,
        propertyMatch: Math.max(0, 100 - hardViolationCount * 25 - Math.min(40, softPenalty * 2)),
        stability: mol.stability.clashCount > 0 ? 60 : mol.stability.reactiveGroups.length > 0 ? 75 : 92,
        toxicitySafety: mol.toxicity.isBlocked ? 0 : mol.toxicity.overallStatus === 'high_alert' ? 35 : mol.toxicity.overallStatus === 'moderate_alert' ? 68 : 88,
        predictionConfidence: mol.provenance.source === 'pubchem' || mol.provenance.source === 'chembl' ? 78 : 54,
        optimizationQuality: 0,
      },
      dataStatus: mol.toxicity.isBlocked ? 'blocked' : mol.provenance.source === 'pubchem' ? 'complete' : 'partial_data',
    };
  };

  let allCandidates = workingPool.map(evalMolecule);

  // Fast Non-Dominated Sorting (NSGA-II)
  const sortFronts = (cands: EvaluatedCandidate[]) => {
    const fronts: EvaluatedCandidate[][] = [[]];
    const dominatedBy = new Map<string, EvaluatedCandidate[]>();
    const domCount = new Map<string, number>();

    for (const p of cands) {
      dominatedBy.set(p.moleculeId, []);
      domCount.set(p.moleculeId, 0);
      for (const q of cands) {
        if (p.moleculeId === q.moleculeId) continue;
        if (dominates(p, q, config)) {
          dominatedBy.get(p.moleculeId)!.push(q);
        } else if (dominates(q, p, config)) {
          domCount.set(p.moleculeId, (domCount.get(p.moleculeId) ?? 0) + 1);
        }
      }
      if ((domCount.get(p.moleculeId) ?? 0) === 0) {
        p.paretoRank = 0;
        fronts[0].push(p);
      }
    }

    let rank = 0;
    while (fronts[rank].length > 0) {
      const next: EvaluatedCandidate[] = [];
      for (const p of fronts[rank]) {
        for (const q of dominatedBy.get(p.moleculeId) ?? []) {
          const cnt = (domCount.get(q.moleculeId) ?? 1) - 1;
          domCount.set(q.moleculeId, cnt);
          if (cnt === 0) {
            q.paretoRank = rank + 1;
            next.push(q);
          }
        }
      }
      rank += 1;
      fronts.push(next);
    }

    // Crowding distance per front
    for (const front of fronts) {
      if (front.length === 0) continue;
      for (const c of front) c.crowdingDistance = 0;
      if (front.length <= 2) {
        for (const c of front) c.crowdingDistance = 1;
        continue;
      }
      for (const obj of config.objectives) {
        front.sort((a, b) => (a.objectiveValues[obj.key] ?? 0) - (b.objectiveValues[obj.key] ?? 0));
        front[0].crowdingDistance = 9999;
        front[front.length - 1].crowdingDistance = 9999;
        const minV = front[0].objectiveValues[obj.key] ?? 0;
        const maxV = front[front.length - 1].objectiveValues[obj.key] ?? 1;
        const span = Math.max(maxV - minV, 1e-6);
        for (let i = 1; i < front.length - 1; i += 1) {
          if (front[i].crowdingDistance < 9999) {
            front[i].crowdingDistance = Number(
              (
                front[i].crowdingDistance +
                ((front[i + 1].objectiveValues[obj.key] ?? 0) - (front[i - 1].objectiveValues[obj.key] ?? 0)) / span
              ).toFixed(4),
            );
          }
        }
      }
    }
    return fronts.filter((f) => f.length > 0);
  };

  const scoreCandidates = (cands: EvaluatedCandidate[]) => {
    const objRanges = config.objectives.map((obj) => {
      const vals = cands.map((c) => c.objectiveValues[obj.key] ?? 0);
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      return { key: obj.key, min, max, span: Math.max(max - min, 1e-6), direction: obj.direction, weight: obj.weight };
    });
    const totalW = objRanges.reduce((s, r) => s + r.weight, 0) || 1;
    for (const c of cands) {
      let wScore = 0;
      for (const r of objRanges) {
        const norm = ((c.objectiveValues[r.key] ?? 0) - r.min) / r.span;
        const oriented = r.direction === 'max' ? norm : 1 - norm;
        wScore += oriented * (r.weight / totalW);
      }
      const penalized = c.hardViolationCount > 0 ? wScore * 0.4 : wScore;
      c.weightedScore = Number((penalized * 100).toFixed(2));
      c.categoryScores.optimizationQuality = c.weightedScore;
    }
  };

  // True evolutionary NSGA-II loop: parent selection -> substituent mutation/expansion -> dedup -> non-dominated sorting
  const generationHistory: OptimizationRunResult['generationHistory'] = [];
  const gens = Math.max(2, Math.min(20, config.generations));
  const mwConstraint = config.constraints.find((c) => c.key === 'molecularWeight');
  const maxAllowedPool = Math.max(config.populationSize * 3, 60);

  if (config.allowGeneration) {
    const evolvedIds = new Set<string>(workingPool.map((m) => `${m.formula}|${m.canonicalSmiles || m.smiles}`));
    let currentCands = [...allCandidates];

    for (let g = 1; g <= gens; g += 1) {
      scoreCandidates(currentCands);
      const gFronts = sortFronts(currentCands);
      const front0 = gFronts[0] ?? [];
      const feasCount = currentCands.filter((x) => x.hardViolationCount === 0).length;
      const bestW = currentCands.length > 0 ? Math.max(...currentCands.map((x) => x.weightedScore)) : 0;

      generationHistory.push({
        generation: g,
        bestWeighted: Number(bestW.toFixed(2)),
        paretoSize: front0.length,
        feasibleRatio: Number(((feasCount / Math.max(currentCands.length, 1)) * 100).toFixed(1)),
      });

      // Spawn offspring from top Pareto-front parents (mutation / substituent swap)
      if (g < gens && currentCands.length < maxAllowedPool) {
        const parents = [...front0]
          .filter((c) => c.dataStatus !== 'blocked' && c.molecule.stability.isValenceValid)
          .sort((a, b) => b.crowdingDistance - a.crowdingDistance || b.weightedScore - a.weightedScore)
          .slice(0, 2);
        const perParent = Math.max(2, Math.min(4, Math.floor(config.populationSize / 4)));
        for (const p of parents) {
          if (currentCands.length >= maxAllowedPool) break;
          const offspring = generateAnalogues({
            seed: p.molecule,
            count: perParent,
            allowedElements: config.allowedElements,
            maxMW: mwConstraint?.max ?? 650,
            requireSafetyPass: config.requireSafetyPass,
            selectedSubstituents: SAFE_SUBSTITUENTS.slice(
              ((g - 1) * 3) % SAFE_SUBSTITUENTS.length,
              (((g - 1) * 3) % SAFE_SUBSTITUENTS.length) + 5,
            ).map((s) => s.id),
          });
          for (const child of offspring.candidates) {
            const key = `${child.formula}|${child.canonicalSmiles || child.smiles}`;
            if (evolvedIds.has(key)) continue;
            evolvedIds.add(key);
            currentCands.push(evalMolecule(child));
            if (currentCands.length >= maxAllowedPool) break;
          }
        }
      }
    }
    allCandidates = currentCands;
  } else {
    scoreCandidates(allCandidates);
    const shuffled = [...allCandidates].sort((a, b) => a.moleculeId.localeCompare(b.moleculeId));
    for (let g = 1; g <= gens; g += 1) {
      const frac = Math.min(1, 0.35 + (0.65 * g) / gens);
      const subset = shuffled.slice(0, Math.max(2, Math.ceil(shuffled.length * frac)));
      const gFronts = sortFronts(subset);
      const feas = subset.filter((x) => x.hardViolationCount === 0).length;
      const bestW = subset.length > 0 ? Math.max(...subset.map((x) => x.weightedScore)) : 0;
      generationHistory.push({
        generation: g,
        bestWeighted: Number(bestW.toFixed(2)),
        paretoSize: gFronts[0]?.length ?? 0,
        feasibleRatio: Number(((feas / Math.max(subset.length, 1)) * 100).toFixed(1)),
      });
    }
  }

  scoreCandidates(allCandidates);
  const fronts = sortFronts(allCandidates);
  const paretoFront = (fronts[0] ?? []).sort((a, b) => b.weightedScore - a.weightedScore);

  allCandidates = allCandidates.sort((a, b) => {
    if (a.hardViolationCount !== b.hardViolationCount) return a.hardViolationCount - b.hardViolationCount;
    if (a.paretoRank !== b.paretoRank) return a.paretoRank - b.paretoRank;
    return b.weightedScore - a.weightedScore;
  });

  // Sensitivity analysis: real Pearson correlation between each objective and weightedScore
  const pearson = (xs: number[], ys: number[]) => {
    const n = xs.length;
    if (n < 2) return 0;
    const mx = xs.reduce((s, v) => s + v, 0) / n;
    const my = ys.reduce((s, v) => s + v, 0) / n;
    let num = 0; let dx2 = 0; let dy2 = 0;
    for (let i = 0; i < n; i += 1) {
      const dx = xs[i] - mx; const dy = ys[i] - my;
      num += dx * dy; dx2 += dx * dx; dy2 += dy * dy;
    }
    const den = Math.sqrt(dx2 * dy2);
    return den < 1e-9 ? 0 : Number((num / den).toFixed(3));
  };

  const scores = allCandidates.map((c) => c.weightedScore);
  const sensitivity = config.objectives.map((obj) => {
    const vals = allCandidates.map((c) => c.objectiveValues[obj.key] ?? 0);
    const mean = vals.reduce((s, v) => s + v, 0) / Math.max(vals.length, 1);
    const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(vals.length, 1);
    return {
      objectiveKey: obj.key,
      variance: Number(variance.toFixed(3)),
      correlationWithRank: pearson(vals, scores),
    };
  });

  return {
    id: genId('OPT'),
    config,
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs: Math.max(1, Date.now() - t0),
    totalEvaluated: allCandidates.length,
    feasibleCount: allCandidates.filter((c) => c.hardViolationCount === 0).length,
    blockedCount: allCandidates.filter((c) => c.dataStatus === 'blocked').length,
    paretoFront,
    allCandidates,
    generationHistory,
    sensitivity,
  };
}

// ---------------------------------------------------------------------------
// 10. REAL PEARSON CORRELATION MATRIX FOR COMPARISON
// ---------------------------------------------------------------------------

export function computeCorrelationMatrix(
  molecules: MoleculeRecord[],
  keys: string[],
): number[][] {
  const n = molecules.length;
  return keys.map((kA) => {
    const xs = molecules.map((m) => getMetric(m, kA));
    const mx = xs.reduce((s, v) => s + v, 0) / Math.max(n, 1);
    return keys.map((kB) => {
      if (n < 2) return kA === kB ? 1 : 0;
      const ys = molecules.map((m) => getMetric(m, kB));
      const my = ys.reduce((s, v) => s + v, 0) / n;
      let num = 0; let dx2 = 0; let dy2 = 0;
      for (let i = 0; i < n; i += 1) {
        num += (xs[i] - mx) * (ys[i] - my);
        dx2 += (xs[i] - mx) ** 2;
        dy2 += (ys[i] - my) ** 2;
      }
      const den = Math.sqrt(dx2 * dy2);
      return den < 1e-9 ? 0 : Number((num / den).toFixed(3));
    });
  });
}

// ---------------------------------------------------------------------------
// 11. COMPUTATIONAL CHEMISTRY INPUT SCRIPT GENERATOR (PSI4 / xTB / NWChem / OpenMM)
// ---------------------------------------------------------------------------

export function generateQMInput(
  mol: MoleculeRecord,
  engine: 'psi4' | 'xtb' | 'nwchem' | 'openmm',
  method: string,
  basis: string,
  maxIter: number,
  charge = 0,
): { filename: string; content: string; note: string } {
  const coordsBlock = mol.graph.atoms
    .map(
      (a) =>
        `  ${a.element.padEnd(2)}  ${(a.x3d ?? a.x / 30).toFixed(5).padStart(10)}  ${(a.y3d ?? -a.y / 30).toFixed(5).padStart(10)}  ${(a.z3d ?? 0).toFixed(5).padStart(10)}`,
    )
    .join('\n');

  if (engine === 'psi4') {
    return {
      filename: `${mol.id}_psi4_opt.py`,
      note: 'Runnable Psi4 Python input script for DFT geometry optimization & frontier orbitals (HOMO/LUMO).',
      content: `import psi4

psi4.set_memory('4 GB')
psi4.set_num_threads(4)
psi4.core.set_output_file('${mol.id}.out', False)

mol = psi4.geometry("""
${charge} 1
${coordsBlock}
units angstrom
""")

psi4.set_options({
    'basis': '${basis}',
    'geom_maxiter': ${maxIter},
    'g_convergence': 'gau_tight',
    'scf_type': 'df',
})

energy, wfn = psi4.optimize('${method}', return_wfn=True)
homo = wfn.epsilon_a_subset('AO', 'ALL').get(wfn.nalpha() - 1) * 27.2114
lumo = wfn.epsilon_a_subset('AO', 'ALL').get(wfn.nalpha()) * 27.2114
print(f"Optimized Energy: {energy:.8f} Eh")
print(f"HOMO: {homo:.3f} eV | LUMO: {lumo:.3f} eV | Gap: {lumo - homo:.3f} eV")
`,
    };
  }

  if (engine === 'xtb') {
    return {
      filename: `${mol.id}_run_xtb.sh`,
      note: 'Run on a server with GFN2-xTB installed alongside the exported .xyz file.',
      content: `#!/usr/bin/env bash
# GFN2-xTB Semi-Empirical Optimization for ${mol.name} (${mol.formula})
xtb ${mol.id}.xyz --opt tight --chrg ${charge} --uhf 0 --cycles ${maxIter} --gfn 2 --parallel 4 > ${mol.id}_xtb.log 2>&1
`,
    };
  }

  if (engine === 'nwchem') {
    return {
      filename: `${mol.id}.nw`,
      note: 'Runnable NWChem input deck for DFT optimization and vibrational frequency analysis.',
      content: `title "${mol.name} (${mol.formula}) - MOLECULE LAB"
start ${mol.id}
memory total 4096 mb
charge ${charge}

geometry units angstroms
${coordsBlock}
end

basis
  * library ${basis}
end

dft
  xc ${method.toLowerCase()}
  maxiter ${maxIter}
end

task dft optimize
task dft freq
`,
    };
  }

  return {
    filename: `${mol.id}_openmm.py`,
    note: 'OpenMM molecular mechanics minimization starter script (requires OpenFF/Amber parameterization).',
    content: `# OpenMM Molecular Mechanics / Dynamics Setup for ${mol.name}
# Install: conda install -c conda-forge openmm openff-toolkit
from openmm import app, unit, LangevinMiddleIntegrator
from openff.toolkit import Molecule

smiles = "${mol.smiles}"
off_mol = Molecule.from_smiles(smiles)
off_mol.generate_conformers(n_conformers=1)
print(f"Prepared OpenFF molecule: {off_mol.to_smiles()} with {off_mol.n_atoms} atoms")
`,
  };
}

// ---------------------------------------------------------------------------
// 12. 3D CONFORMER EXPLORER (DETERMINISTIC PERTURBATION + FF RELAXATION)
// ---------------------------------------------------------------------------

export function generateConformers(mol: MoleculeRecord, count = 4): ConformerEntry[] {
  const n = Math.max(1, Math.min(6, count));
  const baseAtoms = mol.graph.atoms.map((a) => ({
    ...a,
    x3d: a.x3d ?? a.x / 30,
    y3d: a.y3d ?? -a.y / 30,
    z3d: a.z3d ?? 0,
  }));

  const entries: Array<Omit<ConformerEntry, 'deltaEnergyKcal'>> = [];
  for (let c = 0; c < n; c += 1) {
    const perturbed: MolecularGraph = {
      atoms: baseAtoms.map((a, idx) => {
        if (c === 0) return { ...a };
        const phase = (c * 1.97 + idx * 0.89);
        const amp = 0.25 + c * 0.14;
        return {
          ...a,
          x3d: (a.x3d ?? 0) + Math.sin(phase) * amp,
          y3d: (a.y3d ?? 0) + Math.cos(phase * 1.3) * amp,
          z3d: (a.z3d ?? 0) + Math.sin(phase * 2.1 + 0.7) * (amp * 1.25),
        };
      }),
      bonds: mol.graph.bonds.map((b) => ({ ...b })),
    };

    const opt = minimizeForceField(perturbed, 95);
    entries.push({
      id: `${mol.id}-C${c + 1}`,
      label: c === 0 ? 'Conf 1 (baseline)' : `Conf ${c + 1}`,
      energyKcal: opt.result.finalEnergyKcal,
      rmsGradient: opt.result.rmsGradient,
      converged: opt.result.converged,
      graph: opt.graph,
    });
  }

  entries.sort((a, b) => a.energyKcal - b.energyKcal);
  const minE = entries[0]?.energyKcal ?? 0;
  return entries.map((e, idx) => ({
    ...e,
    label: idx === 0 ? `Conf 1 (min)` : `Conf ${idx + 1}`,
    deltaEnergyKcal: Number((e.energyKcal - minE).toFixed(2)),
  }));
}

// ---------------------------------------------------------------------------
// 13. EXTERNAL QM OUTPUT PARSER (PSI4 / NWCHEM / GFN2-XTB / GAUSSIAN)
// ---------------------------------------------------------------------------

const HARTREE_TO_EV = 27.211386245988;
const HARTREE_TO_KCAL = 627.5094740631;

export function parseQMOutput(filename: string, content: string): QMImportedResult {
  const text = content.slice(0, 512_000);
  let engine: QMImportedResult['engine'] = 'unknown';
  if (/Psi4|psi4|Final Energy:/i.test(text)) engine = 'psi4';
  else if (/Northwest Computational Chemistry|NWChem|Total DFT energy/i.test(text)) engine = 'nwchem';
  else if (/xTB|GFN2-xTB|TOTAL ENERGY\s+[-+]?\d/i.test(text)) engine = 'xtb';
  else if (/Gaussian|SCF Done:|Alpha\s+occ\.\s+eigenvalues/i.test(text)) engine = 'gaussian';

  let totalEnergyEh: number | null = null;
  let homoEv: number | null = null;
  let lumoEv: number | null = null;
  let gapEv: number | null = null;
  let dipoleDebye: number | null = null;
  const frequenciesCm1: number[] = [];
  const matchedFields: string[] = [];

  // Total Energy (Hartree / Eh) — take last reported value (converged geometry)
  const energyPatterns = [
    /Total Energy\s*=\s*([-+]?\d+\.\d+)/gi,
    /Final Energy:\s*([-+]?\d+\.\d+)/gi,
    /Optimized Energy:\s*([-+]?\d+\.\d+)/gi,
    /Total DFT energy\s*=\s*([-+]?\d+\.\d+)/gi,
    /TOTAL ENERGY\s+([-+]?\d+\.\d+)\s*Eh/gi,
    /SCF Done:\s+E\([^)]+\)\s*=\s*([-+]?\d+\.\d+)/gi,
  ];
  for (const re of energyPatterns) {
    const matches = [...text.matchAll(re)];
    if (matches.length > 0) {
      const val = Number(matches[matches.length - 1][1]);
      if (Number.isFinite(val)) {
        totalEnergyEh = Number(val.toFixed(6));
      }
    }
  }
  if (totalEnergyEh !== null) matchedFields.push('totalEnergyEh');

  // HOMO / LUMO / Gap directly in eV (Psi4 helper printout / xTB summary)
  const homoMatch = [...text.matchAll(/HOMO(?:\s+energy)?[:=]\s*([-+]?\d+\.\d+)\s*eV/gi)];
  const lumoMatch = [...text.matchAll(/LUMO(?:\s+energy)?[:=]\s*([-+]?\d+\.\d+)\s*eV/gi)];
  const gapMatch = [...text.matchAll(/HOMO-LUMO\s+GAP[:=\s]+([-+]?\d+\.\d+)\s*eV/gi)];
  const genericGapMatch = [...text.matchAll(/Gap[:=]\s*([-+]?\d+\.\d+)\s*eV/gi)];

  if (homoMatch.length > 0) {
    homoEv = Number(Number(homoMatch[homoMatch.length - 1][1]).toFixed(3));
  }
  if (lumoMatch.length > 0) {
    lumoEv = Number(Number(lumoMatch[lumoMatch.length - 1][1]).toFixed(3));
  }
  if (gapMatch.length > 0) {
    gapEv = Number(Number(gapMatch[gapMatch.length - 1][1]).toFixed(3));
  } else if (genericGapMatch.length > 0) {
    gapEv = Number(Number(genericGapMatch[genericGapMatch.length - 1][1]).toFixed(3));
  }

  // Gaussian Alpha occ / virt eigenvalues (in Hartree -> convert to eV)
  // Always read from the LAST SCF cycle (final converged geometry)
  const occMatches = [...text.matchAll(/Alpha\s+occ\.\s+eigenvalues\s+--\s*([^\n\r]+)/gi)];
  const virtMatches = [...text.matchAll(/Alpha\s+virt\.\s+eigenvalues\s+--\s*([^\n\r]+)/gi)];
  if (homoEv === null && occMatches.length > 0) {
    const lastOcc = occMatches[occMatches.length - 1];
    const nums = lastOcc[1].trim().split(/\s+/).map(Number).filter(Number.isFinite);
    if (nums.length > 0) {
      homoEv = Number((nums[nums.length - 1] * HARTREE_TO_EV).toFixed(3));
    }
  }
  if (lumoEv === null && virtMatches.length > 0) {
    const lastOccIdx = occMatches.length > 0 ? (occMatches[occMatches.length - 1].index ?? 0) : -1;
    const firstVirtAfterLastOcc =
      lastOccIdx >= 0
        ? virtMatches.find((m) => (m.index ?? 0) > lastOccIdx)
        : virtMatches[virtMatches.length - 1];
    const targetVirt = firstVirtAfterLastOcc ?? virtMatches[virtMatches.length - 1];
    const nums = targetVirt[1].trim().split(/\s+/).map(Number).filter(Number.isFinite);
    if (nums.length > 0) {
      lumoEv = Number((nums[0] * HARTREE_TO_EV).toFixed(3));
    }
  }

  // xTB orbital lines: "(HOMO)" and "(LUMO)" with Eh and eV columns
  if (homoEv === null) {
    const xtbH = text.match(/[-+]?\d+\.\d+\s+([-+]?\d+\.\d+)\s+\(HOMO\)/i);
    if (xtbH) homoEv = Number(Number(xtbH[1]).toFixed(3));
  }
  if (lumoEv === null) {
    const xtbL = text.match(/[-+]?\d+\.\d+\s+([-+]?\d+\.\d+)\s+\(LUMO\)/i);
    if (xtbL) lumoEv = Number(Number(xtbL[1]).toFixed(3));
  }

  if (gapEv === null && homoEv !== null && lumoEv !== null) {
    gapEv = Number((lumoEv - homoEv).toFixed(3));
  }
  if (homoEv !== null) matchedFields.push('homoEv');
  if (lumoEv !== null) matchedFields.push('lumoEv');
  if (gapEv !== null) matchedFields.push('gapEv');

  // Dipole Moment (Debye)
  const dipolePatterns = [
    /Magnitude\s*:\s*([-+]?\d+\.\d+)\s*\[?\s*Debye/gi,
    /Dipole moment.*?\bTot=\s*([-+]?\d+\.\d+)/gis,
    /molecular dipole:[\s\S]{0,120}?full:\s*[\d.\-]+\s+[\d.\-]+\s+[\d.\-]+\s+([-+]?\d+\.\d+)/gi,
    /Tot=\s*([-+]?\d+\.\d+)/gi,
    /Dipole[:=]\s*([-+]?\d+\.\d+)\s*D(?:ebye)?/gi,
  ];
  for (const re of dipolePatterns) {
    const matches = [...text.matchAll(re)];
    if (matches.length > 0) {
      const val = Number(matches[matches.length - 1][1]);
      if (Number.isFinite(val)) {
        dipoleDebye = Number(val.toFixed(3));
      }
    }
  }
  if (dipoleDebye !== null) matchedFields.push('dipoleDebye');

  // Vibrational frequencies (cm^-1), first 12 extracted
  const freqMatches = [...text.matchAll(/Frequencies\s+--\s*([^\n\r]+)/gi)];
  for (const m of freqMatches) {
    const nums = m[1].trim().split(/\s+/).map(Number).filter(Number.isFinite);
    for (const f of nums) {
      frequenciesCm1.push(Number(f.toFixed(1)));
      if (frequenciesCm1.length >= 12) break;
    }
    if (frequenciesCm1.length >= 12) break;
  }
  if (frequenciesCm1.length > 0) matchedFields.push('frequenciesCm1');

  return {
    engine,
    filename: filename.slice(0, 120),
    totalEnergyEh,
    totalEnergyKcal: totalEnergyEh !== null ? Number((totalEnergyEh * HARTREE_TO_KCAL).toFixed(2)) : null,
    homoEv,
    lumoEv,
    gapEv,
    dipoleDebye,
    frequenciesCm1,
    importedAt: new Date().toISOString(),
    matchedFields,
  };
}

// ---------------------------------------------------------------------------
// 14. BUTINA SPHERE-EXCLUSION CLUSTERING (TANIMOTO FINGERPRINT SIMILARITY)
// ---------------------------------------------------------------------------

export interface ButinaClusterResult {
  clusters: Array<{
    clusterId: number;
    centroidId: string;
    memberIds: string[];
    size: number;
  }>;
  moleculeToCluster: Map<string, { clusterId: number; isCentroid: boolean; similarityToCentroid: number }>;
}

export function butinaCluster(
  molecules: MoleculeRecord[],
  similarityThreshold = 0.65,
): ButinaClusterResult {
  const n = molecules.length;
  const neighbors: number[][] = Array.from({ length: n }, () => []);
  const simMatrix: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));

  for (let i = 0; i < n; i += 1) {
    simMatrix[i][i] = 1;
    for (let j = i + 1; j < n; j += 1) {
      const sim = tanimotoSimilarity(molecules[i].fingerprint, molecules[j].fingerprint);
      simMatrix[i][j] = sim;
      simMatrix[j][i] = sim;
      if (sim >= similarityThreshold) {
        neighbors[i].push(j);
        neighbors[j].push(i);
      }
    }
  }

  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => neighbors[b].length - neighbors[a].length);
  const assigned = new Set<number>();
  const clusters: ButinaClusterResult['clusters'] = [];
  const moleculeToCluster = new Map<string, { clusterId: number; isCentroid: boolean; similarityToCentroid: number }>();

  let clusterId = 1;
  for (const idx of order) {
    if (assigned.has(idx)) continue;
    assigned.add(idx);
    const memberIdxs = [idx];
    for (const nb of neighbors[idx]) {
      if (!assigned.has(nb)) {
        assigned.add(nb);
        memberIdxs.push(nb);
      }
    }
    const centroid = molecules[idx];
    clusters.push({
      clusterId,
      centroidId: centroid.id,
      memberIds: memberIdxs.map((mIdx) => molecules[mIdx].id),
      size: memberIdxs.length,
    });
    for (const mIdx of memberIdxs) {
      moleculeToCluster.set(molecules[mIdx].id, {
        clusterId,
        isCentroid: mIdx === idx,
        similarityToCentroid: Number(simMatrix[idx][mIdx].toFixed(3)),
      });
    }
    clusterId += 1;
  }

  return { clusters, moleculeToCluster };
}

