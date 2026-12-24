/**
 * Verified safe scientific reference molecules (pharmaceuticals, natural products,
 * amino acids, metabolites, and model scaffolds) with authentic SMILES and PubChem CIDs.
 * Every record is built through the real cheminformatics engine — zero hardcoded computed values.
 */

import { buildMoleculeRecord } from './chemEngine.ts';
import type { MoleculeRecord, ProjectRecord } from './types.ts';

interface SeedDef {
  id: string;
  cid: string;
  name: string;
  smiles: string;
  notes: string;
}

const SEED_DEFS: SeedDef[] = [
  { id: 'REF-2244', cid: '2244', name: 'Aspirin', smiles: 'CC(=O)Oc1ccccc1C(=O)O', notes: 'Acetylsalicylic acid · NSAID reference scaffold' },
  { id: 'REF-2519', cid: '2519', name: 'Caffeine', smiles: 'Cn1cnc2c1c(=O)n(C)c(=O)n2C', notes: 'Methylxanthine alkaloid · CNS reference' },
  { id: 'REF-1983', cid: '1983', name: 'Paracetamol', smiles: 'CC(=O)Nc1ccc(O)cc1', notes: 'Acetaminophen · analgesic reference' },
  { id: 'REF-3672', cid: '3672', name: 'Ibuprofen', smiles: 'CC(C)Cc1ccc(C(C)C(=O)O)cc1', notes: 'Propionic acid derivative · anti-inflammatory' },
  { id: 'REF-338', cid: '338', name: 'Salicylic Acid', smiles: 'O=C(O)c1ccccc1O', notes: 'Beta-hydroxy acid · aspirin precursor scaffold' },
  { id: 'REF-681', cid: '681', name: 'Dopamine', smiles: 'NCCc1ccc(O)c(O)c1', notes: 'Catecholamine neurotransmitter' },
  { id: 'REF-5202', cid: '5202', name: 'Serotonin', smiles: 'NCCc1c[nH]c2ccc(O)cc12', notes: 'Indoleamine neurotransmitter' },
  { id: 'REF-896', cid: '896', name: 'Melatonin', smiles: 'COc1ccc2[nH]cc(CCNC(C)=O)c2c1', notes: 'Indole hormone · circadian regulator' },
  { id: 'REF-1183', cid: '1183', name: 'Vanillin', smiles: 'COc1cc(C=O)ccc1O', notes: 'Phenolic aldehyde natural product' },
  { id: 'REF-445154', cid: '445154', name: 'Resveratrol', smiles: 'Oc1ccc(C=Cc2cc(O)cc(O)c2)cc1', notes: 'Stilbenoid polyphenol antioxidant' },
  { id: 'REF-54670067', cid: '54670067', name: 'Ascorbic Acid', smiles: 'OCC(O)C1OC(=O)C(O)=C1O', notes: 'Vitamin C · water-soluble antioxidant' },
  { id: 'REF-311', cid: '311', name: 'Citric Acid', smiles: 'O=C(O)CC(O)(CC(=O)O)C(=O)O', notes: 'Tricarboxylic acid metabolite' },
  { id: 'REF-936', cid: '936', name: 'Nicotinamide', smiles: 'NC(=O)c1cccnc1', notes: 'Vitamin B3 amide · NAD+ precursor' },
  { id: 'REF-4091', cid: '4091', name: 'Metformin', smiles: 'CN(C)C(=N)NC(=N)N', notes: 'Biguanide metabolic reference' },
  { id: 'REF-3676', cid: '3676', name: 'Lidocaine', smiles: 'CCN(CC)CC(=O)Nc1c(C)cccc1C', notes: 'Amino amide anesthetic reference' },
  { id: 'REF-16666', cid: '16666', name: 'Menthol', smiles: 'CC(C)C1CCC(C)CC1O', notes: 'Monoterpenoid alcohol' },
  { id: 'REF-6305', cid: '6305', name: 'L-Tryptophan', smiles: 'NC(Cc1c[nH]c2ccccc12)C(=O)O', notes: 'Essential aromatic amino acid' },
  { id: 'REF-1174', cid: '1174', name: 'Uracil', smiles: 'O=c1cc[nH]c(=O)[nH]1', notes: 'Pyrimidine nucleobase' },
  { id: 'REF-702', cid: '702', name: 'Ethanol', smiles: 'CCO', notes: 'Small polar protic solvent reference' },
  { id: 'REF-1049', cid: '1049', name: 'Pyridine', smiles: 'c1ccncc1', notes: 'Six-membered heteroaromatic ring' },
  { id: 'REF-241', cid: '241', name: 'Benzene', smiles: 'c1ccccc1', notes: 'Parent aromatic hydrocarbon' },
  { id: 'REF-1176', cid: '1176', name: 'Urea', smiles: 'NC(=O)N', notes: 'Carbamide reference compound' },
  { id: 'REF-176', cid: '176', name: 'Acetic Acid', smiles: 'CC(=O)O', notes: 'Carboxylic acid reference' },
  { id: 'REF-5793', cid: '5793', name: 'D-Glucose', smiles: 'OCC1OC(O)C(O)C(O)C1O', notes: 'Monosaccharide hexose ring' },
];

export function createSeedMolecules(): MoleculeRecord[] {
  const now = new Date().toISOString();
  const list: MoleculeRecord[] = [];
  for (const def of SEED_DEFS) {
    try {
      const mol = buildMoleculeRecord({
        id: def.id,
        name: def.name,
        smiles: def.smiles,
        provenance: {
          source: 'seed_reference',
          externalId: `CID:${def.cid}`,
          createdAt: now,
          updatedAt: now,
        },
        notes: def.notes,
      });
      list.push(mol);
    } catch {
      // skip malformed seed
    }
  }
  return list;
}

export function createDefaultProjects(): ProjectRecord[] {
  const now = new Date().toISOString();
  const all = createSeedMolecules();
  const medChem = all.slice(0, 16);
  const naturalProducts = all.filter((m) =>
    ['Vanillin', 'Resveratrol', 'Ascorbic Acid', 'Citric Acid', 'Menthol', 'L-Tryptophan', 'D-Glucose', 'Caffeine'].includes(m.name),
  );

  return [
    {
      id: 'PRJ-001',
      name: 'Bioactive Small Molecules Screening',
      description: 'Reference library for multi-objective property balancing (MW, LogP, TPSA, aqueous solubility, QED-like desirability) with strict safety screening.',
      goal: 'Identify safe, soluble small-molecule scaffolds adhering to Lipinski/Veber guidelines with balanced lipophilicity (LogP 0.5–3.5) and TPSA < 95 Å².',
      archived: false,
      createdAt: now,
      updatedAt: now,
      allowedElements: ['C', 'N', 'O', 'S', 'F', 'Cl', 'P', 'H'],
      targetConstraints: {
        mwMin: 120,
        mwMax: 450,
        logPMin: -1.0,
        logPMax: 4.5,
        tpsaMax: 120,
        hbdMax: 5,
        hbaMax: 8,
      },
      molecules: medChem,
      searchProfiles: [
        {
          id: 'SP-1',
          name: 'Lead-Like Window',
          filters: { mwMin: 150, mwMax: 350, logPMin: -0.5, logPMax: 3.0, tpsaMax: 90, hbdMax: 3 },
        },
        {
          id: 'SP-2',
          name: 'CNS-Compatible Polarity',
          filters: { mwMax: 400, tpsaMax: 75, hbdMax: 2, logPMin: 0.5, logPMax: 4.0 },
        },
      ],
      optimizationRuns: [],
      comparisonIds: medChem.slice(0, 4).map((m) => m.id),
      history: [
        { timestamp: now, action: 'created', summary: 'Initialized project with 16 verified safe reference compounds (IUPAC 2021 descriptors).' },
      ],
    },
    {
      id: 'PRJ-002',
      name: 'Green Natural Products & Antioxidants',
      description: 'Analysis of naturally occurring phenolic, vitamin, and metabolite scaffolds with high aqueous compatibility.',
      goal: 'Evaluate structural diversity, Tanimoto similarity, and solubility profiles across benign bio-derived reference molecules.',
      archived: false,
      createdAt: now,
      updatedAt: now,
      allowedElements: ['C', 'N', 'O', 'H'],
      targetConstraints: {
        mwMin: 100,
        mwMax: 350,
        logPMin: -3.0,
        logPMax: 3.5,
        tpsaMax: 140,
        hbdMax: 6,
        hbaMax: 10,
      },
      molecules: naturalProducts,
      searchProfiles: [
        {
          id: 'SP-3',
          name: 'Water-Soluble Metabolites',
          filters: { logPMax: 1.5, hbdMax: 6 },
        },
      ],
      optimizationRuns: [],
      comparisonIds: naturalProducts.slice(0, 4).map((m) => m.id),
      history: [
        { timestamp: now, action: 'created', summary: 'Initialized project with 8 bio-derived reference compounds.' },
      ],
    },
  ];
}
