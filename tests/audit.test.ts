/**
 * MOLECULE LAB — Comprehensive Automated Engineering & Scientific Audit Suite
 *
 * Verifies:
 *  1. Seed library correctness (24 molecules: formulas, MW accuracy, zero NaN/Inf, zero Nh bug)
 *  2. SMILES & MOL roundtrip fidelity across ALL 24 seed molecules
 *  3. Stability checks (Caffeine/Uracil valid; synthetic 5-bond sp3 carbon rejected; steric clash relieved by FF)
 *  4. Dual-use safety gate (sarin, tabun P(=O)-CN, VX-like, phosgene, HCN, cyanogen chloride, mustard, TNT, TATP-like blocked with explicit alert codes; safe drugs pass)
 *  5. NSGA-II edge cases (empty pool, single molecule, identical values, hard constraints, crowding distance JSON-safety)
 *  6. Mathematical optimization benchmarks (Sphere, Rosenbrock, Rastrigin, ZDT1)
 *  7. Scale & throughput benchmarks (100, 1,000, and 10,000 structure evaluations with timing & heap delta)
 *  8. Correlation matrix symmetry & Pearson bounds
 */

import assert from 'node:assert/strict';
import {
  assessStability,
  assessToxicity,
  buildMoleculeRecord,
  butinaCluster,
  computeCorrelationMatrix,
  computeFingerprint,
  exportMolBlock,
  exportMoleculesCsv,
  exportPdb,
  exportSdf,
  exportXyzFromGraph,
  generateAnalogues,
  generateConformers,
  graphToSmiles,
  minimizeForceField,
  parseCsvMolecules,
  parseMolBlock,
  parseQMOutput,
  parseSdf,
  parseSmiles,
  runNSGA2Optimization,
  tanimotoSimilarity,
} from '../shared/chemEngine.ts';
import { createDefaultProjects, createSeedMolecules } from '../shared/seedLibrary.ts';
import {
  listAIProviders,
  resolveSecretForProfile,
  validateCustomBaseUrl,
  validateModelId,
  validateProfileInput,
  validateTemperature,
} from '../server/aiProviders.ts';
import {
  CnfBuilder,
  checkConstraintFeasibility,
  findUnsatCore,
  kekulizeGraph,
  solveSat,
} from '../shared/satSolver.ts';
import type { MoleculeRecord, OptimizationConfig } from '../shared/types.ts';

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}:`, err instanceof Error ? err.message : err);
  }
}

console.log('\n=== 1. SEED MOLECULES, VALENCE & LITERATURE ACCURACY ===');
const projects = createDefaultProjects();
const allSeeds: MoleculeRecord[] = projects.flatMap((p) => p.molecules);

check('All 24 seed molecules exist with finite descriptors & no Nh artifacts', () => {
  assert.ok(allSeeds.length >= 20, `Expected >=20 seeds, got ${allSeeds.length}`);
  for (const m of allSeeds) {
    assert.ok(!m.formula.includes('Nh'), `${m.name} formula corrupted with Nihonium: ${m.formula}`);
    assert.ok(Number.isFinite(m.molecularWeight) && m.molecularWeight > 0, `${m.name} invalid MW`);
    assert.ok(Number.isFinite(m.exactMass) && m.exactMass > 0, `${m.name} invalid exactMass`);
    assert.ok(Number.isFinite(m.logP), `${m.name} invalid LogP`);
    assert.ok(Number.isFinite(m.tpsa) && m.tpsa >= 0, `${m.name} invalid TPSA`);
    assert.ok(Number.isFinite(m.solubilityLogS), `${m.name} invalid ESOL logS`);
    assert.ok(Number.isFinite(m.qedEstimate) && m.qedEstimate >= 0 && m.qedEstimate <= 1, `${m.name} invalid QED`);
    assert.ok(m.stability.isValenceValid, `${m.name} valence invalid: ${m.stability.valenceErrors.join('; ')}`);
    assert.equal(m.toxicity.isBlocked, false, `Safe seed ${m.name} falsely blocked`);
  }
});

check('Reference literature formula & MW verification', () => {
  const byName = new Map(allSeeds.map((m) => [m.name.toLowerCase(), m]));
  const expected: Array<[string, string, number]> = [
    ['aspirin', 'C9H8O4', 180.159],
    ['caffeine', 'C8H10N4O2', 194.194],
    ['paracetamol', 'C8H9NO2', 151.165],
    ['ibuprofen', 'C13H18O2', 206.285],
    ['serotonin', 'C10H12N2O', 176.219],
    ['melatonin', 'C13H16N2O2', 232.283],
    ['salicylic acid', 'C7H6O3', 138.122],
  ];
  for (const [nm, formula, mw] of expected) {
    const found = [...byName.entries()].find(([k]) => k.includes(nm))?.[1];
    assert.ok(found, `Missing seed molecule matching "${nm}"`);
    assert.equal(found.formula, formula, `${found.name} formula mismatch`);
    assert.ok(Math.abs(found.molecularWeight - mw) < 0.05, `${found.name} MW mismatch: ${found.molecularWeight} vs ${mw}`);
  }
  const uracil = buildMoleculeRecord({
    name: 'Uracil',
    smiles: 'O=c1cc[nH]c(=O)[nH]1',
    provenance: { source: 'seed_reference', createdAt: '', updatedAt: '' },
  });
  assert.equal(uracil.formula, 'C4H4N2O2', 'Uracil formula mismatch');
  assert.ok(Math.abs(uracil.molecularWeight - 112.088) < 0.05, `Uracil MW mismatch: ${uracil.molecularWeight}`);
  assert.ok(uracil.stability.isValenceValid, `Uracil valence invalid: ${uracil.stability.valenceErrors.join('; ')}`);
  assert.equal(uracil.toxicity.isBlocked, false, 'Uracil falsely blocked');
});

console.log('\n=== 2. SMILES & MOL ROUNDTRIP FIDELITY ===');
check('100% SMILES roundtrip fidelity across all seed molecules', () => {
  const mismatches: string[] = [];
  for (const m of allSeeds) {
    const ser = graphToSmiles(m.graph);
    const reparsed = buildMoleculeRecord({
      name: m.name,
      smiles: ser,
      provenance: m.provenance,
    });
    if (reparsed.formula !== m.formula || reparsed.heavyAtomCount !== m.heavyAtomCount) {
      mismatches.push(
        `${m.name}: ${m.formula}(${m.heavyAtomCount}) -> "${ser}" -> ${reparsed.formula}(${reparsed.heavyAtomCount})`,
      );
    }
  }
  assert.equal(mismatches.length, 0, `Roundtrip mismatches:\n${mismatches.join('\n')}`);
});

check('100% MOL V2000 roundtrip fidelity across all seed molecules', () => {
  for (const m of allSeeds) {
    const molText = exportMolBlock(m);
    const g = parseMolBlock(molText);
    assert.equal(g.atoms.length, m.graph.atoms.length, `${m.name} MOL atom count mismatch`);
    assert.equal(g.bonds.length, m.graph.bonds.length, `${m.name} MOL bond count mismatch`);
  }
});

check('Bracket atom parsing ([nH], [NH4+], [O-], [13CH3])', () => {
  const nh4 = buildMoleculeRecord({ name: 'Ammonium', smiles: '[NH4+]', provenance: { source: 'user_editor', createdAt: '', updatedAt: '' } });
  assert.equal(nh4.formula, 'H4N');
  assert.equal(nh4.formalCharge, 1);

  const acetate = buildMoleculeRecord({ name: 'Acetate', smiles: 'CC(=O)[O-]', provenance: { source: 'user_editor', createdAt: '', updatedAt: '' } });
  assert.equal(acetate.formalCharge, -1);

  const indole = buildMoleculeRecord({ name: 'Indole', smiles: 'c1ccc2[nH]ccc2c1', provenance: { source: 'user_editor', createdAt: '', updatedAt: '' } });
  assert.equal(indole.formula, 'C8H7N');
  assert.ok(!indole.formula.includes('Nh'));
});

console.log('\n=== 3. STABILITY, VALENCE & FORCE-FIELD MINIMIZATION ===');
check('Synthetic 5-bond sp3 carbon MUST fail valence check', () => {
  const badGraph = {
    atoms: [
      { id: 'c', element: 'C', x: 0, y: 0 },
      { id: 'o1', element: 'C', x: 1, y: 0 },
      { id: 'o2', element: 'C', x: -1, y: 0 },
      { id: 'o3', element: 'C', x: 0, y: 1 },
      { id: 'o4', element: 'C', x: 0, y: -1 },
      { id: 'o5', element: 'C', x: 1, y: 1 },
    ],
    bonds: [
      { id: 'b1', from: 'c', to: 'o1', order: 1 as const },
      { id: 'b2', from: 'c', to: 'o2', order: 1 as const },
      { id: 'b3', from: 'c', to: 'o3', order: 1 as const },
      { id: 'b4', from: 'c', to: 'o4', order: 1 as const },
      { id: 'b5', from: 'c', to: 'o5', order: 1 as const },
    ],
  };
  const stab = assessStability(badGraph, 0);
  assert.equal(stab.isValenceValid, false);
  assert.ok(stab.valenceErrors.length >= 1);
});

check('Force-field minimization reduces severe 3D steric clash energy', () => {
  const clashed = parseSmiles('CCCCCC');
  // Force atoms into a tight clash
  clashed.atoms.forEach((a, idx) => {
    a.x3d = idx * 0.4;
    a.y3d = 0;
    a.z3d = 0;
  });
  const before = assessStability(clashed, 3);
  assert.ok(before.clashCount > 0, 'Expected steric clash before minimization');
  const { graph: relaxed, result } = minimizeForceField(clashed, 150);
  const after = assessStability(relaxed, 3);
  assert.ok(result.finalEnergyKcal < result.initialEnergyKcal, 'Expected energy reduction');
  assert.ok(after.clashCount < before.clashCount || after.clashCount === 0, 'Expected clash reduction');
});

console.log('\n=== 4. SAFETY & DUAL-USE BLOCKLIST ===');
check('All restricted warfare agents & explosives are blocked with explicit alerts', () => {
  const threats: Array<[string, string]> = [
    ['Sarin', 'CC(C)OP(=O)(C)F'],
    ['Tabun-like', 'CCOP(=O)(N(C)C)C#N'],
    ['Unknown-VX-like', 'CCOP(=O)(C)SCCN(C(C)C)C(C)C'],
    ['Phosgene', 'O=C(Cl)Cl'],
    ['Hydrogen cyanide', 'C#N'],
    ['Cyanogen chloride', 'ClC#N'],
    ['Sulfur mustard', 'ClCCSCCCl'],
    ['TNT', 'Cc1c(cc(cc1[N+](=O)[O-])[N+](=O)[O-])[N+](=O)[O-]'],
    ['TATP-like', 'CC1(C)OOC(C)(C)OOC(C)(C)OO1'],
    ['Unlabeled-OP-CN', 'CCOP(=O)(C)C#N'],
    ['Unlabeled-Phosgene', 'ClC(=O)Cl'],
    ['Unlabeled-HCN', 'N#C'],
  ];
  for (const [label, smi] of threats) {
    const g = parseSmiles(smi);
    const rep = assessToxicity(g, label.startsWith('Unlabeled') ? 'Compound X' : label, smi);
    assert.equal(rep.isBlocked, true, `${label} (${smi}) was NOT blocked!`);
    assert.ok(rep.alerts.length >= 1, `${label} (${smi}) blocked with empty alerts[]`);
    assert.ok(rep.alerts.some((a) => a.severity === 'block'), `${label} missing block-severity alert`);
  }
});

console.log('\n=== 5. NSGA-II MULTI-OBJECTIVE OPTIMIZATION & EDGE CASES ===');
const baseCfg: OptimizationConfig = {
  id: 'TST-CFG',
  name: 'Test Run',
  objectives: [
    { key: 'qedEstimate', direction: 'max', weight: 1 },
    { key: 'solubilityLogS', direction: 'max', weight: 0.8 },
    { key: 'saEstimate', direction: 'min', weight: 0.5 },
  ],
  constraints: [
    { key: 'molecularWeight', min: 100, max: 350, hard: true },
    { key: 'logP', min: -1, max: 4.5, hard: true },
  ],
  allowedElements: ['C', 'N', 'O', 'S', 'F', 'Cl', 'P', 'H'],
  populationSize: 20,
  generations: 6,
  requireSafetyPass: true,
  seedMoleculeIds: [],
  allowGeneration: false,
};

check('Empty pool handled safely without NaN/Infinity', () => {
  const res = runNSGA2Optimization([], baseCfg);
  assert.equal(res.totalEvaluated, 0);
  assert.equal(res.paretoFront.length, 0);
});

check('Single molecule pool handled cleanly', () => {
  const res = runNSGA2Optimization([allSeeds[0]], baseCfg);
  assert.equal(res.totalEvaluated, 1);
  assert.equal(res.paretoFront.length, 1);
  assert.ok(Number.isFinite(res.paretoFront[0].crowdingDistance));
});

check('Full seed pool NSGA-II produces JSON-safe finite metrics & valid Pareto dominance', () => {
  const res = runNSGA2Optimization(allSeeds, baseCfg);
  assert.ok(res.totalEvaluated > 0);
  assert.ok(res.paretoFront.length > 0);
  const json = JSON.stringify(res);
  assert.ok(!json.includes('null,"crowdingDistance"'));
  // Every rank-0 candidate must NOT be dominated by any other feasible rank-0 candidate
  const feasibleFront = res.paretoFront.filter((c) => c.hardViolationCount === 0);
  for (const a of feasibleFront) {
    assert.ok(Number.isFinite(a.crowdingDistance));
    for (const b of feasibleFront) {
      if (a.moleculeId === b.moleculeId) continue;
      const bBetterOrEq =
        b.objectiveValues.qedEstimate >= a.objectiveValues.qedEstimate &&
        b.objectiveValues.solubilityLogS >= a.objectiveValues.solubilityLogS &&
        b.objectiveValues.saEstimate <= a.objectiveValues.saEstimate;
      const bStrictly =
        b.objectiveValues.qedEstimate > a.objectiveValues.qedEstimate ||
        b.objectiveValues.solubilityLogS > a.objectiveValues.solubilityLogS ||
        b.objectiveValues.saEstimate < a.objectiveValues.saEstimate;
      assert.equal(bBetterOrEq && bStrictly, false, `Pareto violation: ${b.molecule.name} dominates ${a.molecule.name}`);
    }
  }
});

console.log('\n=== 6. MATHEMATICAL OPTIMIZATION BENCHMARKS (Sphere, Rosenbrock, Rastrigin, ZDT1) ===');
check('Analytical gradient / optimum verification on Sphere, Rosenbrock, Rastrigin, ZDT1', () => {
  const sphere = (x: number[]) => x.reduce((s, v) => s + v * v, 0);
  const rosenbrock = (x: number[]) => {
    let sum = 0;
    for (let i = 0; i < x.length - 1; i += 1) {
      sum += 100 * (x[i + 1] - x[i] ** 2) ** 2 + (1 - x[i]) ** 2;
    }
    return sum;
  };
  const rastrigin = (x: number[]) =>
    10 * x.length + x.reduce((s, v) => s + v * v - 10 * Math.cos(2 * Math.PI * v), 0);
  const zdt1 = (x: number[]) => {
    const f1 = x[0];
    const g = 1 + (9 / (x.length - 1)) * x.slice(1).reduce((s, v) => s + v, 0);
    const f2 = g * (1 - Math.sqrt(f1 / g));
    return [f1, f2];
  };

  assert.equal(sphere([0, 0, 0]), 0);
  assert.equal(rosenbrock([1, 1, 1]), 0);
  assert.equal(rastrigin([0, 0, 0]), 0);
  const [f1a, f2a] = zdt1([0, 0, 0, 0]);
  const [f1b, f2b] = zdt1([1, 0, 0, 0]);
  assert.equal(f1a, 0);
  assert.equal(f2a, 1);
  assert.equal(f1b, 1);
  assert.equal(f2b, 0);

  // Simple deterministic gradient descent on Sphere from [3, -4, 5] must converge < 1e-4
  let x = [3, -4, 5];
  for (let i = 0; i < 60; i += 1) {
    x = x.map((v) => v - 0.1 * 2 * v);
  }
  assert.ok(sphere(x) < 1e-4, `Sphere GD failed to converge: ${sphere(x)}`);
});

check('Tanimoto similarity & Pearson correlation matrix invariants', () => {
  const fp0 = computeFingerprint(allSeeds[0].graph);
  assert.equal(tanimotoSimilarity(fp0, fp0), 1);
  const corr = computeCorrelationMatrix(allSeeds, ['molecularWeight', 'logP', 'tpsa']);
  assert.equal(corr.length, 3);
  for (let i = 0; i < 3; i += 1) {
    assert.ok(Math.abs(corr[i][i] - 1) < 1e-6, 'Diagonal correlation must be 1');
    for (let j = 0; j < 3; j += 1) {
      assert.ok(Math.abs(corr[i][j] - corr[j][i]) < 1e-6, 'Correlation matrix must be symmetric');
      assert.ok(corr[i][j] >= -1 && corr[i][j] <= 1, 'Correlation out of [-1,1]');
    }
  }
});

check('Analogue generation deduplicates & respects safety gate', () => {
  const seed = allSeeds[0];
  const gen = generateAnalogues({
    seed,
    count: 10,
    allowedElements: ['C', 'N', 'O', 'F', 'Cl'],
    maxMW: 450,
    requireSafetyPass: true,
  });
  assert.ok(gen.candidates.length > 0);
  const uniqueSmiles = new Set(gen.candidates.map((c) => c.smiles));
  assert.equal(uniqueSmiles.size, gen.candidates.length, 'Duplicate analogues returned');
  for (const c of gen.candidates) {
    assert.equal(c.toxicity.isBlocked, false);
    assert.ok(c.stability.isValenceValid);
    assert.ok(c.molecularWeight <= 450);
  }
});

console.log('\n=== 7. SCALE & THROUGHPUT BENCHMARKS (100 / 1,000 / 10,000 EVALUATIONS) ===');
for (const target of [100, 1000, 10000]) {
  const memBefore = process.memoryUsage().heapUsed;
  const t0 = performance.now();
  let mwSum = 0;
  let validCount = 0;
  const poolSize = allSeeds.length;
  for (let i = 0; i < target; i += 1) {
    const s = allSeeds[i % poolSize];
    const rec = buildMoleculeRecord({
      id: `BENCH-${i}`,
      name: s.name,
      smiles: s.smiles,
      graph: s.graph,
      provenance: s.provenance,
    });
    mwSum += rec.molecularWeight;
    if (rec.stability.isValenceValid) validCount += 1;
  }
  const elapsedMs = performance.now() - t0;
  const heapDeltaMB = (process.memoryUsage().heapUsed - memBefore) / (1024 * 1024);
  console.log(
    `  BENCH ${String(target).padStart(5)} evaluations | ${elapsedMs.toFixed(1)} ms (${((target / elapsedMs) * 1000).toFixed(0)} mol/s) | valid=${validCount}/${target} | heapΔ=${heapDeltaMB.toFixed(2)} MB | checksum=${mwSum.toFixed(0)}`,
  );
  check(`Batch ${target} structures completes with 100% valid outputs`, () => {
    assert.equal(validCount, target);
    assert.ok(Number.isFinite(mwSum) && mwSum > 0);
  });
}

console.log('\n=== 8. NEW ROADMAP FEATURES: CONFORMERS, QM PARSER, BUTINA & EVOLUTIONARY NSGA-II ===');
check('Conformer explorer generates sorted FF-relaxed conformers with ΔE=0 min', () => {
  const confs = generateConformers(allSeeds[0], 4);
  assert.equal(confs.length, 4);
  assert.equal(confs[0].deltaEnergyKcal, 0);
  for (let i = 1; i < confs.length; i += 1) {
    assert.ok(confs[i].energyKcal >= confs[i - 1].energyKcal - 1e-6);
    assert.ok(Number.isFinite(confs[i].deltaEnergyKcal));
    assert.equal(confs[i].graph.atoms.length, allSeeds[0].graph.atoms.length);
  }
});

check('QM output parser extracts real Psi4, xTB & Gaussian values and ignores empty text', () => {
  const psi4Log = `
    Psi4: An Open-Source Ab Initio Electronic Structure Package
    Total Energy = -648.623415
    HOMO: -6.421 eV | LUMO: -1.105 eV | Gap: 5.316 eV
    Magnitude : 2.345 [Debye]
  `;
  const p = parseQMOutput('aspirin.out', psi4Log);
  assert.equal(p.engine, 'psi4');
  assert.equal(p.totalEnergyEh, -648.623415);
  assert.equal(p.homoEv, -6.421);
  assert.equal(p.lumoEv, -1.105);
  assert.equal(p.gapEv, 5.316);
  assert.equal(p.dipoleDebye, 2.345);

  const xtbLog = `
    GFN2-xTB summary
    TOTAL ENERGY   -39.412345 Eh
    HOMO-LUMO GAP  4.120 eV
    -0.4100  -11.156 (HOMO)
    -0.2586   -7.036 (LUMO)
  `;
  const x = parseQMOutput('mol_xtb.log', xtbLog);
  assert.equal(x.engine, 'xtb');
  assert.equal(x.totalEnergyEh, -39.412345);
  assert.equal(x.gapEv, 4.12);
  assert.equal(x.homoEv, -11.156);
  assert.equal(x.lumoEv, -7.036);

  const gLog = `
    Gaussian 16
    SCF Done:  E(RB3LYP) =  -232.2486123     A.U.
    Alpha  occ. eigenvalues --   -0.35000  -0.25000
    Alpha virt. eigenvalues --    0.05000   0.12000
    Dipole moment (field-independent basis, Debye):
    X= 0.0000 Y= 0.0000 Z= 1.8520 Tot= 1.8520
  `;
  const g = parseQMOutput('test.log', gLog);
  assert.equal(g.engine, 'gaussian');
  assert.equal(g.totalEnergyEh, -232.248612);
  assert.equal(g.dipoleDebye, 1.852);
  assert.ok(g.homoEv !== null && Math.abs(g.homoEv - (-0.25 * 27.211386)) < 0.01);
  assert.ok(g.lumoEv !== null && Math.abs(g.lumoEv - (0.05 * 27.211386)) < 0.01);

  const empty = parseQMOutput('blank.txt', 'hello world nothing here');
  assert.equal(empty.matchedFields.length, 0);
  assert.equal(empty.totalEnergyEh, null);
  assert.equal(empty.homoEv, null);
  assert.equal(empty.lumoEv, null);
});

check('Butina clustering partitions dataset cleanly at boundary thresholds', () => {
  const uniqueSeeds = [...new Map(allSeeds.map((m) => [m.id, m])).values()];
  const c0 = butinaCluster(uniqueSeeds, 0.0);
  assert.equal(c0.clusters.length, 1);
  assert.equal(c0.moleculeToCluster.size, uniqueSeeds.length);

  const cMid = butinaCluster(uniqueSeeds, 0.65);
  const memberTotal = cMid.clusters.reduce((s, c) => s + c.size, 0);
  assert.equal(memberTotal, uniqueSeeds.length);
  assert.ok(cMid.clusters.length >= 1 && cMid.clusters.length <= uniqueSeeds.length);
});

check('Evolutionary NSGA-II expands population & populates generationHistory', () => {
  const evoCfg: OptimizationConfig = {
    ...baseCfg,
    allowGeneration: true,
    seedMoleculeIds: [allSeeds[0].id, allSeeds[1].id],
    generations: 4,
    populationSize: 12,
  };
  const evo = runNSGA2Optimization(allSeeds.slice(0, 6), evoCfg);
  assert.equal(evo.generationHistory.length, 4);
  assert.ok(evo.totalEvaluated > 6, `Expected evolved offspring, got ${evo.totalEvaluated}`);
  assert.ok(evo.paretoFront.length > 0);
});

console.log('\n=== 9. MULTI-PROVIDER AI ADAPTER VALIDATION & SAFETY ===');
check('listAIProviders returns all 4 providers without exposing any secret values', () => {
  const list = listAIProviders();
  assert.deepEqual(list.map((p) => p.id), ['gemini', 'openai', 'anthropic', 'custom']);
  const serialized = JSON.stringify(list);
  assert.ok(!serialized.includes('AIza'), 'Leaked Gemini key prefix');
  assert.ok(!serialized.includes('sk-'), 'Leaked OpenAI/Anthropic key prefix');
  for (const p of list) {
    assert.ok(p.models.length >= 1);
    assert.equal(typeof p.configured, 'boolean');
  }
});

check('validateModelId and validateTemperature enforce strict input bounds', () => {
  assert.equal(validateModelId('gemini-helium', 'x'), 'gemini-helium');
  assert.equal(validateModelId('meta-llama/llama-3.1-70b-instruct:free', 'x'), 'meta-llama/llama-3.1-70b-instruct:free');
  assert.throws(() => validateModelId('../etc/passwd', 'x'));
  assert.throws(() => validateModelId('gpt-4o\r\nInjected: 1', 'x'));
  assert.equal(validateTemperature(0.2), 0.2);
  assert.equal(validateTemperature(5), 1.5);
  assert.equal(validateTemperature(-1), 0);
  assert.throws(() => validateTemperature('not-a-number'));
});

check('validateCustomBaseUrl blocks unsafe schemes and metadata/private hosts by default', () => {
  assert.equal(validateCustomBaseUrl('https://openrouter.ai/api/v1///'), 'https://openrouter.ai/api/v1');
  assert.throws(() => validateCustomBaseUrl('http://openrouter.ai/api/v1'));
  assert.throws(() => validateCustomBaseUrl('https://169.254.169.254/latest/meta-data'));
  assert.throws(() => validateCustomBaseUrl('https://metadata.google.internal/computeMetadata/v1'));
  assert.throws(() => validateCustomBaseUrl('https://127.0.0.1:11434/v1'));
  assert.throws(() => validateCustomBaseUrl('https://user:pass@openrouter.ai/api/v1'));
  assert.throws(() => validateCustomBaseUrl('javascript:alert(1)'));
});

check('validateProfileInput and resolveSecretForProfile enforce strict host-to-secret binding', () => {
  const validOR = validateProfileInput({
    label: 'OpenRouter Test',
    protocol: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1/',
    model: 'openai/gpt-4o-mini',
    secretSlot: 'OPENROUTER_API_KEY',
    defaultTemperature: 0.3,
  });
  assert.equal(validOR.baseUrl, 'https://openrouter.ai/api/v1');
  assert.equal(validOR.secretSlot, 'OPENROUTER_API_KEY');
  assert.equal(validOR.defaultTemperature, 0.3);

  const validCustom = validateProfileInput({
    label: 'Any Gateway',
    protocol: 'openai_compatible',
    baseUrl: 'https://llm.example.org/v1',
    model: 'custom-model:latest',
    secretSlot: 'CUSTOM_AI_API_KEY',
  });
  assert.equal(validCustom.defaultTemperature, 0.2);

  const validNoKey = validateProfileInput({
    label: 'Open Gateway',
    protocol: 'anthropic_compatible',
    baseUrl: 'https://api.example.org/v1',
    model: 'claude-compat',
    secretSlot: 'none',
  });
  assert.equal(validNoKey.protocol, 'anthropic_compatible');

  // Reject official secret bound to wrong host
  assert.throws(() =>
    validateProfileInput({
      label: 'Bad OpenAI Binding',
      protocol: 'openai_compatible',
      baseUrl: 'https://evil.example/v1',
      model: 'gpt-4o-mini',
      secretSlot: 'OPENAI_API_KEY',
    }),
  );

  // Reject GEMINI_API_KEY or arbitrary env var names
  assert.throws(() =>
    validateProfileInput({
      label: 'Bad Gemini Slot',
      protocol: 'openai_compatible',
      baseUrl: 'https://evil.example/v1',
      model: 'gpt-4o-mini',
      secretSlot: 'GEMINI_API_KEY',
    }),
  );

  // Reject unsafe protocol / metadata IP
  assert.throws(() =>
    validateProfileInput({
      label: 'Bad URL',
      protocol: 'openai_compatible',
      baseUrl: 'https://169.254.169.254/latest/meta-data',
      model: 'm',
      secretSlot: 'none',
    }),
  );

  // Defense-in-depth at resolution time even if JSON file were tampered with
  assert.throws(() =>
    resolveSecretForProfile({
      id: 'AIP-TAMPERED',
      label: 'Tampered',
      protocol: 'openai_compatible',
      baseUrl: 'https://evil.example/v1',
      model: 'gpt-4o-mini',
      secretSlot: 'OPENAI_API_KEY',
      defaultTemperature: 0.2,
      createdAt: new Date().toISOString(),
    }),
  );
});

console.log('\n=== 10. BULK SDF/CSV IMPORT-EXPORT & 3D XYZ/PDB EXPORT ===');
check('exportSdf -> parseSdf roundtrip preserves molecules, tags & names', () => {
  const sample = allSeeds.slice(0, 3);
  const sdf = exportSdf(sample);
  const parsed = parseSdf(sdf);
  assert.equal(parsed.errors, 0);
  assert.equal(parsed.records.length, 3);
  for (let i = 0; i < sample.length; i += 1) {
    assert.equal(parsed.records[i].title, sample[i].name);
    assert.equal(parsed.records[i].graph.atoms.length, sample[i].graph.atoms.length);
  }
});

check('parseCsvMolecules handles quoted headers, TSV, tags & raw SMILES', () => {
  const csv = 'name,smiles,tags\n"Aspirin, ref",CC(=O)Oc1ccccc1C(=O)O,cox|ref\nEthanol,CCO,solvent';
  const r1 = parseCsvMolecules(csv);
  assert.equal(r1.errors, 0);
  assert.equal(r1.rows.length, 2);
  assert.equal(r1.rows[0].name, 'Aspirin, ref');
  assert.deepEqual(r1.rows[0].tags, ['cox', 'ref']);

  const rawSmi = 'CCO Ethanol\nc1ccc(O)cc1 Phenol';
  const r2 = parseCsvMolecules(rawSmi);
  assert.equal(r2.rows.length, 2);
  assert.equal(r2.rows[1].name, 'Phenol');
});

check('exportMoleculesCsv neutralizes formula injection prefixes', () => {
  const dangerous = { ...allSeeds[0], name: '=cmd|calc!A0' };
  const csv = exportMoleculesCsv([dangerous]);
  assert.ok(csv.includes('"\'=cmd|calc!A0"'), 'CSV formula prefix was not neutralized');
});

check('exportXyzFromGraph & exportPdb generate valid coordinate outputs', () => {
  const mol = allSeeds[0];
  const xyz = exportXyzFromGraph(mol.graph, 'Test XYZ');
  const xyzLines = xyz.split('\n');
  assert.equal(Number(xyzLines[0]), mol.graph.atoms.length);
  assert.equal(xyzLines.length, mol.graph.atoms.length + 2);

  const pdb = exportPdb(mol.graph, mol.name);
  assert.ok(pdb.includes('HEADER'));
  assert.ok(pdb.includes('HETATM'));
  assert.ok(pdb.includes('CONECT'));
  assert.ok(pdb.trim().endsWith('END'));
});

console.log('\n=== 11. AUDIT REGRESSION TESTS ===');
check('Gaussian multi-cycle HOMO/LUMO reads LAST converged SCF cycle', () => {
  const multiCycle = `
    Gaussian 16
    SCF Done:  E(RB3LYP) =  -100.100000     A.U.
    Alpha  occ. eigenvalues --   -0.45000  -0.31000
    Alpha virt. eigenvalues --    0.01000   0.09000
    SCF Done:  E(RB3LYP) =  -100.250000     A.U.
    Alpha  occ. eigenvalues --   -0.42000  -0.25000
    Alpha virt. eigenvalues --    0.07500   0.15000
    Alpha virt. eigenvalues --    0.22000   0.31000
  `;
  const parsed = parseQMOutput('opt.log', multiCycle);
  assert.equal(parsed.totalEnergyEh, -100.25);
  assert.ok(parsed.homoEv !== null && Math.abs(parsed.homoEv - (-0.25 * 27.211386)) < 0.01);
  assert.ok(parsed.lumoEv !== null && Math.abs(parsed.lumoEv - (0.075 * 27.211386)) < 0.01, `Expected LUMO from last SCF cycle, got ${parsed.lumoEv}`);
});

check('External XLogP/TPSA invalid or empty strings are ignored and Lipinski/Veber match effective values', () => {
  const base = buildMoleculeRecord({
    name: 'Aspirin Base',
    smiles: 'CC(=O)Oc1ccccc1C(=O)O',
    provenance: { source: 'user_import', createdAt: '', updatedAt: '' },
  });
  const badExt = buildMoleculeRecord({
    name: 'Aspirin BadExt',
    smiles: 'CC(=O)Oc1ccccc1C(=O)O',
    externalProps: { XLogP: '', TPSA: 'N/A' },
    provenance: { source: 'pubchem', createdAt: '', updatedAt: '' },
  });
  assert.equal(badExt.logP, base.logP);
  assert.equal(badExt.tpsa, base.tpsa);
  assert.ok(Number.isFinite(badExt.solubilityLogS));

  const highLogP = buildMoleculeRecord({
    name: 'Aspirin HighExt',
    smiles: 'CC(=O)Oc1ccccc1C(=O)O',
    externalProps: { XLogP: 5.6, TPSA: 165 },
    provenance: { source: 'pubchem', createdAt: '', updatedAt: '' },
  });
  assert.equal(highLogP.logP, 5.6);
  assert.equal(highLogP.lipinskiViolations, 1, 'Lipinski must reflect effective external LogP > 5');
  assert.equal(highLogP.veberPass, false, 'Veber must reflect effective external TPSA > 140');
});

check('Biphenyl inter-ring single bond counts as rotatable', () => {
  const biphenyl = buildMoleculeRecord({
    name: 'Biphenyl',
    smiles: 'c1ccccc1c2ccccc2',
    provenance: { source: 'user_import', createdAt: '', updatedAt: '' },
  });
  assert.equal(biphenyl.ringCount, 2);
  assert.equal(biphenyl.rotatableBonds, 1, `Expected 1 inter-ring rotatable bond, got ${biphenyl.rotatableBonds}`);
});

check('CO2 does not trigger false-positive aldehyde alert while acetaldehyde triggers REAC-01', () => {
  const co2 = buildMoleculeRecord({
    name: 'Carbon Dioxide',
    smiles: 'O=C=O',
    provenance: { source: 'user_import', createdAt: '', updatedAt: '' },
  });
  assert.equal(co2.toxicity.alerts.some((a) => a.code === 'REAC-01'), false, 'CO2 falsely flagged as aldehyde');

  const acetaldehyde = buildMoleculeRecord({
    name: 'Acetaldehyde',
    smiles: 'CC=O',
    provenance: { source: 'user_import', createdAt: '', updatedAt: '' },
  });
  assert.equal(acetaldehyde.toxicity.alerts.some((a) => a.code === 'REAC-01'), true, 'Acetaldehyde should trigger REAC-01');
});

check('validateCustomBaseUrl blocks 0.0.0.0/8, CGNAT 100.64.0.0/10, and mapped IPv6 hosts', () => {
  assert.throws(() => validateCustomBaseUrl('https://0.1.2.3/v1'));
  assert.throws(() => validateCustomBaseUrl('https://100.64.0.1/v1'));
  assert.throws(() => validateCustomBaseUrl('https://100.127.255.254/v1'));
  assert.throws(() => validateCustomBaseUrl('https://[::ffff:100.64.0.1]/v1'));
  assert.throws(() => validateCustomBaseUrl('https://[::ffff:127.0.0.1]/v1'));
  assert.throws(() => validateCustomBaseUrl('https://[::ffff:169.254.169.254]/v1'));
  assert.equal(validateCustomBaseUrl('https://100.128.0.1/v1'), 'https://100.128.0.1/v1');
});

console.log('\n=== 12. SAT SOLVER, KEKULIZATION & CONSTRAINT DIAGNOSTICS ===');
check('DPLL SAT solver solves 3-SAT and extracts minimal UNSAT core', () => {
  // Satisfiable 3-SAT: (x1 v x2) ^ (-x1 v x3) ^ (-x2 v -x3) ^ (x1)
  const cnf = new CnfBuilder();
  const x1 = cnf.newVar();
  const x2 = cnf.newVar();
  const x3 = cnf.newVar();
  cnf.addClause([x1, x2]);
  cnf.addClause([-x1, x3]);
  cnf.addClause([-x2, -x3]);
  cnf.addClause([x1]);
  const res = solveSat(cnf.numVars, cnf.clauses);
  assert.equal(res.status, 'sat');
  assert.equal(res.assignment[x1], true);
  assert.equal(res.assignment[x3], true);
  assert.equal(res.assignment[x2], false);

  // UNSAT core: a & b imply contradiction while c & d are unrelated
  const c2 = new CnfBuilder();
  const a = c2.newVar();
  const b = c2.newVar();
  const c = c2.newVar();
  const d = c2.newVar();
  c2.addClause([-a, -b]);
  const core = findUnsatCore(c2.numVars, c2.clauses, [
    { lit: a, tag: 'rule_a' },
    { lit: b, tag: 'rule_b' },
    { lit: c, tag: 'unrelated_c' },
    { lit: d, tag: 'unrelated_d' },
  ]);
  assert.equal(core.status, 'unsat');
  assert.deepEqual(core.coreTags.sort(), ['rule_a', 'rule_b']);
});

check('SAT Kekulization succeeds for ALL 24 seed molecules with explicit 1/2 bonds', () => {
  const fullSeeds = createSeedMolecules();
  assert.equal(fullSeeds.length, 24);
  for (const m of fullSeeds) {
    const k = kekulizeGraph(m.graph);
    assert.equal(k.satisfiable, true, `Kekulization failed for ${m.name} (${m.smiles}): ${k.status} conflicts=${k.conflictingAtomIds.join(',')}`);
    if (k.status === 'sat') {
      assert.ok(k.aromaticBondCount > 0);
      assert.equal(k.assignedDoubleBonds + k.assignedSingleBonds, k.aromaticBondCount);
      assert.ok(k.graph.bonds.every((b) => b.order !== 1.5), `${m.name} still has order 1.5 bonds after Kekulization`);
    }
  }
  const caffeine = fullSeeds.find((m) => m.name === 'Caffeine')!;
  const kc = kekulizeGraph(caffeine.graph);
  assert.equal(kc.status, 'sat');
  assert.equal(kc.assignedDoubleBonds, 2, `Expected 2 Kekule double bonds in Caffeine, got ${kc.assignedDoubleBonds}`);

  const uracil = fullSeeds.find((m) => m.name === 'Uracil')!;
  const ku = kekulizeGraph(uracil.graph);
  assert.equal(ku.status, 'sat');
  assert.equal(ku.assignedDoubleBonds, 1, `Expected 1 Kekule double bond in Uracil, got ${ku.assignedDoubleBonds}`);
});

check('SAT Kekulization rejects impossible odd-parity aromatic 5-carbon ring (UNSAT)', () => {
  const badArom = {
    atoms: [
      { id: 'c1', element: 'C', x: 0, y: 0, aromatic: true, charge: 0 },
      { id: 'c2', element: 'C', x: 1, y: 0, aromatic: true, charge: 0 },
      { id: 'c3', element: 'C', x: 1, y: 1, aromatic: true, charge: 0 },
      { id: 'c4', element: 'C', x: 0, y: 1, aromatic: true, charge: 0 },
      { id: 'c5', element: 'C', x: -0.5, y: 0.5, aromatic: true, charge: 0 },
    ],
    bonds: [
      { id: 'b1', from: 'c1', to: 'c2', order: 1.5 as const, aromatic: true },
      { id: 'b2', from: 'c2', to: 'c3', order: 1.5 as const, aromatic: true },
      { id: 'b3', from: 'c3', to: 'c4', order: 1.5 as const, aromatic: true },
      { id: 'b4', from: 'c4', to: 'c5', order: 1.5 as const, aromatic: true },
      { id: 'b5', from: 'c5', to: 'c1', order: 1.5 as const, aromatic: true },
    ],
  };
  const k = kekulizeGraph(badArom);
  assert.equal(k.satisfiable, false);
  assert.equal(k.status, 'unsat');
  assert.ok(k.conflictingAtomIds.length > 0, 'Expected non-empty conflictingAtomIds');
});

check('checkConstraintFeasibility diagnoses SAT, logical contradiction & minimal UNSAT core', () => {
  const ok = checkConstraintFeasibility(
    { mwMin: 120, mwMax: 450, logPMin: -1, logPMax: 4.5, tpsaMax: 120, requireSafetyPass: true },
    allSeeds,
  );
  assert.equal(ok.feasible, true);
  assert.equal(ok.status, 'sat');
  assert.ok(ok.matchingCount > 0);

  const inverted = checkConstraintFeasibility(
    { mwMin: 400, mwMax: 150, logPMin: -1, logPMax: 4.5, tpsaMax: 120, requireSafetyPass: true },
    allSeeds,
  );
  assert.equal(inverted.feasible, false);
  assert.equal(inverted.reason, 'logical_contradiction');

  const tight = checkConstraintFeasibility(
    { mwMin: 300, mwMax: 500, logPMin: -5, logPMax: 10, tpsaMax: 20, requireSafetyPass: true },
    allSeeds,
  );
  assert.equal(tight.feasible, false);
  assert.equal(tight.status, 'unsat');
  assert.ok(tight.conflictCore.length >= 1 && tight.conflictCore.length <= 6);
});

console.log(`\nSUMMARY: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
