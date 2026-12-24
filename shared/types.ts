/**
 * Core data models for MOLECULE LAB.
 * Strictly uses type-only/union definitions for full Node.js & browser compatibility.
 */

export type Language = 'ru' | 'en';
export type ThemeMode = 'dark' | 'light';
export type DensityMode = 'comfortable' | 'compact';

export type NavSection =
  | 'dashboard'
  | 'search'
  | 'designer'
  | 'viewer3d'
  | 'properties'
  | 'stability'
  | 'generation'
  | 'optimization'
  | 'compchem'
  | 'comparison'
  | 'projects'
  | 'reports'
  | 'database'
  | 'assistant'
  | 'settings';

export type BondOrder = 1 | 2 | 3 | 1.5;

export interface AtomNode {
  id: string;
  element: string;
  x: number; // 2D editor coordinates (px-normalized or Å)
  y: number;
  x3d?: number; // 3D coordinates in Å
  y3d?: number;
  z3d?: number;
  charge?: number;
  aromatic?: boolean;
  implicitH?: number;
  label?: string;
}

export interface BondEdge {
  id: string;
  from: string;
  to: string;
  order: BondOrder;
  aromatic?: boolean;
}

export interface MolecularGraph {
  atoms: AtomNode[];
  bonds: BondEdge[];
}

export type PropertyStatus =
  | 'calculated'
  | 'estimated'
  | 'external_api'
  | 'not_computed'
  | 'insufficient_data';

export interface PropertyEntry {
  key: string;
  labelEn: string;
  labelRu: string;
  category: 'physicochemical' | 'structural' | 'electronic' | 'thermodynamic';
  value: number | string | boolean | null;
  unit: string;
  method: string;
  source: string;
  modelType: 'exact_formula' | 'fragment_additive' | 'graph_topology' | 'heuristic_estimate' | 'external_database' | 'qm_required';
  uncertainty: string;
  status: PropertyStatus;
}

export interface StabilityAxis {
  axis: 'chemical' | 'conformational' | 'geometric' | 'thermal' | 'kinetic';
  status: 'favorable' | 'caution' | 'warning' | 'not_computed' | 'invalid';
  summaryEn: string;
  summaryRu: string;
  metrics: Array<{ label: string; value: string; unit?: string }>;
  alerts: string[];
}

export interface StabilityReport {
  isValenceValid: boolean;
  valenceErrors: string[];
  strainedRings: number;
  clashCount: number;
  abnormalBondCount: number;
  rotatableBonds: number;
  reactiveGroups: string[];
  axes: StabilityAxis[];
  evaluatedAt: string;
}

export type ToxicityStatus = 'low_alert' | 'moderate_alert' | 'high_alert' | 'blocked' | 'insufficient_data';

export interface ToxicityAlert {
  code: string;
  category:
    | 'restricted_dual_use'
    | 'mutagenicity'
    | 'carcinogenicity'
    | 'acute_toxicity'
    | 'reactive_pains'
    | 'ecotoxicity'
    | 'reproductive'
    | 'developmental';
  severity: 'block' | 'high' | 'medium' | 'info';
  titleEn: string;
  titleRu: string;
  descriptionEn: string;
  descriptionRu: string;
}

export interface ToxicityReport {
  overallStatus: ToxicityStatus;
  isBlocked: boolean;
  blockReason?: string;
  alerts: ToxicityAlert[];
  endpoints: Array<{
    endpoint: string;
    labelEn: string;
    labelRu: string;
    status: 'no_structural_alert' | 'alert_detected' | 'insufficient_data';
    source: string;
    uncertainty: string;
  }>;
  disclaimerEn: string;
  disclaimerRu: string;
  evaluatedAt: string;
}

export interface MoleculeProvenance {
  source: 'seed_reference' | 'pubchem' | 'chembl' | 'user_editor' | 'user_import' | 'generated';
  externalId?: string; // e.g., CID or CHEMBL ID
  parentId?: string;
  operation?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GeometryOptResult {
  method: string;
  iterations: number;
  initialEnergyKcal: number;
  finalEnergyKcal: number;
  rmsGradient: number;
  converged: boolean;
  energyHistory: Array<{ step: number; energy: number; gradient: number }>;
  durationMs: number;
  timestamp: string;
}

export type ReviewStatus = 'unreviewed' | 'review' | 'priority' | 'rejected';

export interface QMImportedResult {
  engine: 'psi4' | 'nwchem' | 'xtb' | 'gaussian' | 'unknown';
  filename: string;
  totalEnergyEh: number | null;
  totalEnergyKcal: number | null;
  homoEv: number | null;
  lumoEv: number | null;
  gapEv: number | null;
  dipoleDebye: number | null;
  frequenciesCm1: number[];
  importedAt: string;
  matchedFields: string[];
}

export interface ConformerEntry {
  id: string;
  label: string;
  energyKcal: number;
  deltaEnergyKcal: number;
  rmsGradient: number;
  converged: boolean;
  graph: MolecularGraph;
}

export interface BioAssayRecord {
  aid: number;
  name: string;
  outcome: string;
  activityValue?: string;
}

export interface BioAssaySummary {
  cid: number;
  totalAssays: number;
  active: number;
  inactive: number;
  inconclusive: number;
  unspecified: number;
  sampleAssays: BioAssayRecord[];
  source: string;
  fetchedAt: string;
}

export interface MoleculeRecord {
  id: string;
  name: string;
  smiles: string;
  canonicalSmiles?: string;
  inchi?: string;
  inchiKey?: string;
  formula: string;
  molecularWeight: number;
  exactMass: number;
  logP: number;
  tpsa: number;
  hbd: number;
  hba: number;
  rotatableBonds: number;
  ringCount: number;
  aromaticRingCount: number;
  formalCharge: number;
  heavyAtomCount: number;
  solubilityLogS: number;
  polarizability: number;
  molarRefractivity: number;
  lipinskiViolations: number;
  veberPass: boolean;
  qedEstimate: number;
  saEstimate: number;
  graph: MolecularGraph;
  fingerprint: number[]; // indices of set bits in 256-bit structural hash
  properties: PropertyEntry[];
  stability: StabilityReport;
  toxicity: ToxicityReport;
  provenance: MoleculeProvenance;
  externalProps?: Record<string, string | number | null>;
  lastGeometryOpt?: GeometryOptResult;
  qmResults?: QMImportedResult;
  reviewStatus?: ReviewStatus;
  tags?: string[];
  notes?: string;
}

export type AIProviderId = 'gemini' | 'openai' | 'anthropic' | 'custom';

export type AIProfileProtocol = 'openai_compatible' | 'anthropic_compatible';

export type AIProfileSecretSlot =
  | 'none'
  | 'CUSTOM_AI_API_KEY'
  | 'OPENAI_API_KEY'
  | 'ANTHROPIC_API_KEY'
  | 'OPENROUTER_API_KEY'
  | 'DEEPSEEK_API_KEY'
  | 'GROQ_API_KEY'
  | 'MISTRAL_API_KEY'
  | 'TOGETHER_API_KEY';

export interface CustomAIProfile {
  id: string;
  label: string;
  protocol: AIProfileProtocol;
  baseUrl: string;
  model: string;
  secretSlot: AIProfileSecretSlot;
  defaultTemperature: number;
  createdAt: string;
  configured?: boolean;
}

export interface AIProviderInfo {
  id: AIProviderId;
  label: string;
  configured: boolean;
  defaultModel: string;
  models: string[];
  supportsCustomModel: boolean;
  requiredEnvVars: string[];
  endpointHint: string;
}

export interface OptimizationObjective {
  key: 'molecularWeight' | 'logP' | 'tpsa' | 'hbd' | 'hba' | 'solubilityLogS' | 'qedEstimate' | 'saEstimate' | 'rotatableBonds';
  direction: 'min' | 'max';
  weight: number;
}

export interface OptimizationConstraint {
  key: 'molecularWeight' | 'logP' | 'tpsa' | 'hbd' | 'hba' | 'ringCount' | 'lipinskiViolations';
  min?: number;
  max?: number;
  hard: boolean;
}

export interface OptimizationConfig {
  id: string;
  name: string;
  objectives: OptimizationObjective[];
  constraints: OptimizationConstraint[];
  allowedElements: string[];
  populationSize: number;
  generations: number;
  requireSafetyPass: boolean;
  seedMoleculeIds: string[];
  allowGeneration: boolean;
}

export interface EvaluatedCandidate {
  moleculeId: string;
  molecule: MoleculeRecord;
  objectiveValues: Record<string, number>;
  constraintViolations: string[];
  hardViolationCount: number;
  softPenalty: number;
  paretoRank: number; // 0 = Pareto front
  crowdingDistance: number;
  weightedScore: number;
  categoryScores: {
    structuralValidity: number;
    propertyMatch: number;
    stability: number;
    toxicitySafety: number;
    predictionConfidence: number;
    optimizationQuality: number;
  };
  dataStatus: 'complete' | 'partial_data' | 'blocked';
}

export interface OptimizationRunResult {
  id: string;
  config: OptimizationConfig;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  totalEvaluated: number;
  feasibleCount: number;
  blockedCount: number;
  paretoFront: EvaluatedCandidate[];
  allCandidates: EvaluatedCandidate[];
  generationHistory: Array<{
    generation: number;
    bestWeighted: number;
    paretoSize: number;
    feasibleRatio: number;
  }>;
  sensitivity: Array<{
    objectiveKey: string;
    variance: number;
    correlationWithRank: number;
  }>;
}

export type JobStatus = 'queued' | 'preparing' | 'running' | 'completed' | 'failed' | 'cancelled' | 'paused';
export type GlassEffectsMode = 'full' | 'reduced';

export interface ComputationalJob {
  id: string;
  projectId: string;
  type: 'property_batch' | 'stability_safety' | 'geometry_opt' | 'generation' | 'nsga2_optimization' | 'db_sync';
  title: string;
  status: JobStatus;
  totalItems: number;
  processedItems: number;
  progress: number; // 0-100
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  error?: string;
  logs: string[];
  payload?: Record<string, unknown>;
}

export interface SearchProfile {
  id: string;
  name: string;
  filters: {
    query?: string;
    mwMin?: number;
    mwMax?: number;
    logPMin?: number;
    logPMax?: number;
    tpsaMin?: number;
    tpsaMax?: number;
    hbdMax?: number;
    hbaMax?: number;
    rotBondsMax?: number;
    ringMin?: number;
    ringMax?: number;
    aromaticMin?: number;
    chargeEq?: number;
  };
}

export interface AIChatMessageRecord {
  role: 'user' | 'assistant' | 'error';
  text: string;
  ts: string;
  provider?: string;
  model?: string;
  prompt?: string;
}

export interface AIReportEntry {
  id: string;
  createdAt: string;
  provider: string;
  model: string;
  prompt: string;
  answer: string;
  moleculeId?: string;
  moleculeName?: string;
}

export interface ProjectVersionEntry {
  timestamp: string;
  action: string;
  summary: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  goal: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  allowedElements: string[];
  targetConstraints: {
    mwMin: number;
    mwMax: number;
    logPMin: number;
    logPMax: number;
    tpsaMax: number;
    hbdMax: number;
    hbaMax: number;
  };
  molecules: MoleculeRecord[];
  searchProfiles: SearchProfile[];
  optimizationRuns: OptimizationRunResult[];
  comparisonIds: string[];
  history: ProjectVersionEntry[];
  aiHistory?: AIChatMessageRecord[];
  aiReportEntries?: AIReportEntry[];
}
