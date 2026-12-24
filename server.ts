/**
 * MOLECULE LAB — Express Backend Server with Vite Middleware in Dev
 *
 * Provides:
 *  - /api/v1/projects        Persistent project workspace CRUD (data/projects.json)
 *  - /api/v1/pubchem/search  Live PubChem PUG REST API proxy with caching & duplicate detection
 *  - /api/v1/chembl/search   Live ChEMBL REST API proxy with caching
 *  - /api/v1/safety/check    Mandatory dual-use & toxicity structural screening
 *  - /api/v1/jobs            Real server-side computational job queue (pause/resume/cancel/retry)
 *  - /api/v1/ai/assist       Server-side Gemini AI Scientific Assistant (gemini-helium)
 *  - /api/v1/system/status   Live server memory, uptime, and database reachability
 */

import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';

import {
  ALLOWED_PROVIDERS,
  callAIProvider,
  callCustomAIProfile,
  isProfileConfigured,
  listAIProviders,
  validateProfileInput,
} from './server/aiProviders.ts';
import {
  assessToxicity,
  buildMoleculeRecord,
  genId,
  generateAnalogues,
  minimizeForceField,
  runNSGA2Optimization,
} from './shared/chemEngine.ts';
import { createDefaultProjects } from './shared/seedLibrary.ts';
import type {
  AIProviderId,
  ComputationalJob,
  CustomAIProfile,
  MoleculeRecord,
  OptimizationConfig,
  ProjectRecord,
} from './shared/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const PROJECTS_FILE = path.join(DATA_DIR, 'projects.json');
const JOBS_FILE = path.join(DATA_DIR, 'jobs.json');
const AI_PROFILES_FILE = path.join(DATA_DIR, 'ai-profiles.json');

// ---------------------------------------------------------------------------
// Persistent JSON Store (atomic writes)
// ---------------------------------------------------------------------------

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

const ALLOWED_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const ALLOWED_JOB_TYPES = new Set<ComputationalJob['type']>([
  'property_batch',
  'stability_safety',
  'geometry_opt',
  'generation',
  'nsga2_optimization',
  'db_sync',
]);

function migrateSeedRecords(projects: ProjectRecord[]): { projects: ProjectRecord[]; changed: boolean } {
  const freshSeeds = new Map<string, ReturnType<typeof createDefaultProjects>[number]['molecules'][number]>();
  for (const p of createDefaultProjects()) {
    for (const m of p.molecules) {
      freshSeeds.set(m.id, m);
    }
  }
  let changed = false;
  const migrated = projects.map((p) => {
    const nextMols = p.molecules.map((m) => {
      if (m.provenance?.source === 'seed_reference' && freshSeeds.has(m.id)) {
        const fresh = freshSeeds.get(m.id)!;
        if (
          m.formula !== fresh.formula ||
          m.smiles !== fresh.smiles ||
          m.stability?.isValenceValid !== fresh.stability?.isValenceValid ||
          m.toxicity?.alerts?.length !== fresh.toxicity?.alerts?.length
        ) {
          changed = true;
          return {
            ...fresh,
            notes: m.notes ?? fresh.notes,
            lastGeometryOpt: m.lastGeometryOpt ?? fresh.lastGeometryOpt,
            qmResults: m.qmResults ?? fresh.qmResults,
            reviewStatus: m.reviewStatus ?? fresh.reviewStatus,
            tags: m.tags ?? fresh.tags,
          };
        }
      }
      return m;
    });
    return { ...p, molecules: nextMols };
  });
  return { projects: migrated, changed };
}

function loadProjects(): ProjectRecord[] {
  ensureDataDir();
  if (fs.existsSync(PROJECTS_FILE)) {
    try {
      const raw = fs.readFileSync(PROJECTS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const { projects, changed } = migrateSeedRecords(parsed);
        if (changed) saveProjects(projects);
        return projects;
      }
    } catch {
      // fall through to seed
    }
  }
  const seeded = createDefaultProjects();
  saveProjects(seeded);
  return seeded;
}

function saveProjects(projects: ProjectRecord[]) {
  ensureDataDir();
  const tmp = `${PROJECTS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(projects, null, 2), 'utf-8');
  fs.renameSync(tmp, PROJECTS_FILE);
}

function loadJobs(): ComputationalJob[] {
  ensureDataDir();
  if (fs.existsSync(JOBS_FILE)) {
    try {
      const raw = fs.readFileSync(JOBS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // ignore
    }
  }
  return [];
}

function saveJobs(jobs: ComputationalJob[]) {
  ensureDataDir();
  const tmp = `${JOBS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(jobs, null, 2), 'utf-8');
  fs.renameSync(tmp, JOBS_FILE);
}

function loadAIProfiles(): CustomAIProfile[] {
  ensureDataDir();
  if (fs.existsSync(AI_PROFILES_FILE)) {
    try {
      const raw = fs.readFileSync(AI_PROFILES_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is CustomAIProfile =>
            Boolean(
              item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              ALLOWED_ID_RE.test(item.id) &&
              typeof item.baseUrl === 'string' &&
              typeof item.model === 'string',
            ),
        );
      }
    } catch {
      // ignore corrupted file
    }
  }
  return [];
}

function saveAIProfiles(profiles: CustomAIProfile[]) {
  ensureDataDir();
  const tmp = `${AI_PROFILES_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(profiles, null, 2), 'utf-8');
  fs.renameSync(tmp, AI_PROFILES_FILE);
}

let projectsState: ProjectRecord[] = loadProjects();
let jobsState: ComputationalJob[] = loadJobs();
let aiProfilesState: CustomAIProfile[] = loadAIProfiles();

// Sliding-window in-memory rate limiter
function createRateLimiter(windowMs: number, maxRequests: number) {
  const hits = new Map<string, number[]>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: 'Rate limit exceeded. Please wait before retrying.' });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 500) {
      const oldestKey = hits.keys().next().value;
      if (oldestKey) hits.delete(oldestKey);
    }
    next();
  };
}

// Reject any project mutation containing restricted dual-use structures
function containsBlockedMolecule(molecules: unknown[]): string | null {
  for (const item of molecules) {
    if (!item || typeof item !== 'object') continue;
    const m = item as Record<string, unknown>;
    const name = typeof m.name === 'string' ? m.name : '';
    const smiles = typeof m.smiles === 'string' ? m.smiles : '';
    const graph = m.graph as { atoms?: unknown[]; bonds?: unknown[] } | undefined;
    if (graph && Array.isArray(graph.atoms) && Array.isArray(graph.bonds) && graph.atoms.length > 0) {
      const report = assessToxicity(
        graph as Parameters<typeof assessToxicity>[0],
        name,
        smiles,
      );
      if (report.isBlocked) {
        return report.blockReason || `Blocked substance: ${name}`;
      }
    } else if (smiles) {
      try {
        const rec = buildMoleculeRecord({
          name: name || 'Candidate',
          smiles,
          provenance: { source: 'user_import', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        });
        if (rec.toxicity.isBlocked) {
          return rec.toxicity.blockReason || `Blocked substance: ${name}`;
        }
      } catch {
        // invalid graph handled elsewhere
      }
    }
  }
  return null;
}

// External API in-memory cache (15 min TTL)
const apiCache = new Map<string, { ts: number; data: unknown }>();
const CACHE_TTL_MS = 15 * 60 * 1000;

function getCache(key: string): unknown | null {
  const hit = apiCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    apiCache.delete(key);
    return null;
  }
  return hit.data;
}

function setCache(key: string, data: unknown) {
  if (apiCache.size > 200) {
    const firstKey = apiCache.keys().next().value;
    if (firstKey) apiCache.delete(firstKey);
  }
  apiCache.set(key, { ts: Date.now(), data });
}

// Multi-provider AI routing is handled by ./server/aiProviders.ts
// ---------------------------------------------------------------------------
// Real Background Job Runner
// ---------------------------------------------------------------------------

const jobTimers = new Map<string, NodeJS.Timeout>();

function runJobAsync(jobId: string, payload: Record<string, unknown>, startIndex = 0) {
  const job = jobsState.find((j) => j.id === jobId);
  if (!job) return;
  job.status = 'running';
  job.startedAt = job.startedAt || new Date().toISOString();
  job.payload = payload;
  job.logs.push(
    startIndex > 0
      ? `[${new Date().toISOString()}] Resumed ${job.type} job from item ${startIndex}/${job.totalItems}`
      : `[${new Date().toISOString()}] Started ${job.type} job`,
  );
  saveJobs(jobsState);

  const project = projectsState.find((p) => p.id === job.projectId);
  if (!project) {
    job.status = 'failed';
    job.error = `Project ${job.projectId} not found`;
    saveJobs(jobsState);
    return;
  }

  const startedMs = Date.now();
  const initialCount = project.molecules.length;
  let index = Math.max(0, Math.min(startIndex, initialCount));

  const step = async () => {
    const current = jobsState.find((j) => j.id === jobId);
    if (!current || current.status === 'cancelled' || current.status === 'paused') {
      jobTimers.delete(jobId);
      return;
    }

    const liveProject = projectsState.find((p) => p.id === current.projectId);
    if (!liveProject) {
      current.status = 'failed';
      current.error = `Project ${current.projectId} no longer exists`;
      current.completedAt = new Date().toISOString();
      current.durationMs = Date.now() - startedMs;
      current.logs.push(`[ERROR] ${current.error}`);
      saveJobs(jobsState);
      jobTimers.delete(jobId);
      return;
    }

    try {
      if (current.type === 'property_batch' || current.type === 'stability_safety') {
        const molCount = liveProject.molecules.length;
        current.totalItems = molCount;
        if (index < molCount) {
          const m = liveProject.molecules[index];
          const rebuilt = buildMoleculeRecord({
            id: m.id,
            name: m.name,
            smiles: m.smiles,
            graph: m.graph,
            provenance: m.provenance,
            externalProps: m.externalProps,
            lastGeometryOpt: m.lastGeometryOpt,
            qmResults: m.qmResults,
            reviewStatus: m.reviewStatus,
            tags: m.tags,
            notes: m.notes,
          });
          liveProject.molecules[index] = rebuilt;
          index += 1;
          current.processedItems = index;
          current.progress = Math.round((index / Math.max(molCount, 1)) * 100);
          current.logs.push(
            `Evaluated ${rebuilt.name} (${rebuilt.formula}) | MW=${rebuilt.molecularWeight} | Toxicity=${rebuilt.toxicity.overallStatus}`,
          );
          if (current.logs.length > 80) current.logs.shift();
          saveJobs(jobsState);
          const timer = setTimeout(() => { void step(); }, 40);
          jobTimers.set(jobId, timer);
          return;
        }
        liveProject.updatedAt = new Date().toISOString();
        saveProjects(projectsState);
      } else if (current.type === 'geometry_opt') {
        const molCount = liveProject.molecules.length;
        current.totalItems = molCount;
        if (index < molCount) {
          const m = liveProject.molecules[index];
          const opt = minimizeForceField(m.graph, Math.max(10, Math.min(400, Number(payload.maxIterations || 80))));
          liveProject.molecules[index] = buildMoleculeRecord({
            id: m.id,
            name: m.name,
            smiles: m.smiles,
            graph: opt.graph,
            provenance: m.provenance,
            externalProps: m.externalProps,
            lastGeometryOpt: opt.result,
            qmResults: m.qmResults,
            reviewStatus: m.reviewStatus,
            tags: m.tags,
            notes: m.notes,
          });
          index += 1;
          current.processedItems = index;
          current.progress = Math.round((index / Math.max(molCount, 1)) * 100);
          current.logs.push(
            `FF Opt ${m.name}: ${opt.result.initialEnergyKcal} → ${opt.result.finalEnergyKcal} kcal/mol (${opt.result.converged ? 'converged' : 'max iter'})`,
          );
          if (current.logs.length > 80) current.logs.shift();
          saveJobs(jobsState);
          const timer = setTimeout(() => { void step(); }, 50);
          jobTimers.set(jobId, timer);
          return;
        }
        liveProject.updatedAt = new Date().toISOString();
        saveProjects(projectsState);
      } else if (current.type === 'nsga2_optimization') {
        const config = payload.config as OptimizationConfig;
        const result = runNSGA2Optimization(liveProject.molecules, config);
        liveProject.optimizationRuns = [result, ...liveProject.optimizationRuns].slice(0, 15);
        liveProject.updatedAt = new Date().toISOString();
        saveProjects(projectsState);
        current.processedItems = result.totalEvaluated;
        current.totalItems = result.totalEvaluated;
        current.progress = 100;
        current.logs.push(
          `NSGA-II completed: evaluated=${result.totalEvaluated}, feasible=${result.feasibleCount}, Pareto=${result.paretoFront.length}`,
        );
      } else if (current.type === 'generation') {
        const seedId = String(payload.seedId ?? '');
        const seed = liveProject.molecules.find((m) => m.id === seedId) ?? liveProject.molecules[0];
        if (!seed) throw new Error('No seed molecule available');
        const safeCount = Math.max(1, Math.min(200, Math.round(Number(payload.count || 12)) || 12));
        const gen = generateAnalogues({
          seed,
          count: safeCount,
          allowedElements: liveProject.allowedElements,
          maxMW: liveProject.targetConstraints.mwMax,
          requireSafetyPass: true,
        });
        liveProject.molecules = [...liveProject.molecules, ...gen.candidates];
        liveProject.updatedAt = new Date().toISOString();
        saveProjects(projectsState);
        current.processedItems = gen.candidates.length;
        current.totalItems = gen.candidates.length;
        current.progress = 100;
        current.logs.push(
          `Generated ${gen.candidates.length} analogues (blocked=${gen.blockedCount}, rejected=${gen.rejectedCount}, dup=${gen.duplicateCount})`,
        );
      } else if (current.type === 'db_sync') {
        let pubchemOk = false;
        let chemblOk = false;
        try {
          const pc = await fetch(
            'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/2244/property/MolecularFormula/JSON',
            { signal: AbortSignal.timeout(4000) },
          );
          pubchemOk = pc.ok;
        } catch {
          pubchemOk = false;
        }
        try {
          const ch = await fetch('https://www.ebi.ac.uk/chembl/api/data/molecule/CHEMBL25.json', {
            signal: AbortSignal.timeout(4000),
          });
          chemblOk = ch.ok;
        } catch {
          chemblOk = false;
        }
        const linkedPubchem = liveProject.molecules.filter(
          (m) => m.provenance?.source === 'pubchem' && Boolean(m.provenance.externalId),
        ).length;
        const linkedChembl = liveProject.molecules.filter(
          (m) => m.provenance?.source === 'chembl' && Boolean(m.provenance.externalId),
        ).length;
        const total = liveProject.molecules.length;
        current.totalItems = total;
        current.processedItems = total;
        current.progress = 100;
        current.logs.push(
          `PubChem=${pubchemOk ? 'reachable' : 'unreachable'} (${linkedPubchem} linked) | ChEMBL=${chemblOk ? 'reachable' : 'unreachable'} (${linkedChembl} linked)`,
        );
      }

      // Re-lookup status in case the user paused/cancelled while an async fetch was in flight
      const latest = jobsState.find((j) => j.id === jobId);
      if (!latest || latest.status === 'cancelled' || latest.status === 'paused') {
        jobTimers.delete(jobId);
        return;
      }

      current.status = 'completed';
      current.progress = 100;
      current.completedAt = new Date().toISOString();
      current.durationMs = Date.now() - startedMs;
      current.logs.push(`[${current.completedAt}] Completed in ${current.durationMs} ms`);
      saveJobs(jobsState);
      jobTimers.delete(jobId);
    } catch (err) {
      current.status = 'failed';
      current.error = err instanceof Error ? err.message : String(err);
      current.completedAt = new Date().toISOString();
      current.durationMs = Date.now() - startedMs;
      current.logs.push(`[ERROR] ${current.error}`);
      saveJobs(jobsState);
      jobTimers.delete(jobId);
    }
  };

  const timer = setTimeout(() => { void step(); }, 40);
  jobTimers.set(jobId, timer);
}

// ---------------------------------------------------------------------------
// Express App Setup
// ---------------------------------------------------------------------------

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '10mb' }));

  const generalApiLimiter = createRateLimiter(60_000, 180);
  const externalProxyLimiter = createRateLimiter(60_000, 30);
  const aiLimiter = createRateLimiter(60_000, 20);
  app.use('/api/v1', generalApiLimiter);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'molecule-lab-backend', timestamp: new Date().toISOString() });
  });

  // Live system telemetry (real Node.js metrics — never fabricated)
  app.get('/api/v1/system/status', async (req, res) => {
    const checkExternal = req.query.checkExternal === 'true';
    const mem = process.memoryUsage();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const loadAvg = os.loadavg();

    let pubchemReachable: boolean | null = null;
    let chemblReachable: boolean | null = null;

    if (checkExternal) {
      try {
        const pc = await fetch('https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/2244/property/MolecularFormula/JSON', {
          signal: AbortSignal.timeout(4000),
        });
        pubchemReachable = pc.ok;
      } catch {
        pubchemReachable = false;
      }
      try {
        const ch = await fetch('https://www.ebi.ac.uk/chembl/api/data/molecule/CHEMBL25.json', {
          signal: AbortSignal.timeout(4000),
        });
        chemblReachable = ch.ok;
      } catch {
        chemblReachable = false;
      }
    }

    const builtInConfigured = listAIProviders().filter((p) => p.configured).length;
    const customConfigured = aiProfilesState.filter((p) => isProfileConfigured(p)).length;

    res.json({
      uptimeSec: Math.round(process.uptime()),
      nodeVersion: process.version,
      cpuCount: os.cpus().length,
      loadAvg1m: Number(loadAvg[0].toFixed(2)),
      ramUsedMB: Math.round((totalMem - freeMem) / (1024 * 1024)),
      ramTotalMB: Math.round(totalMem / (1024 * 1024)),
      heapUsedMB: Math.round(mem.heapUsed / (1024 * 1024)),
      projectCount: projectsState.length,
      totalMolecules: projectsState.reduce((s, p) => s + p.molecules.length, 0),
      activeJobs: jobsState.filter((j) => j.status === 'running' || j.status === 'queued').length,
      pubchemReachable,
      chemblReachable,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      aiConfiguredCount: builtInConfigured + customConfigured,
      anyAiConfigured: builtInConfigured + customConfigured > 0,
    });
  });

  // ---- Projects CRUD ----
  app.get('/api/v1/projects', (_req, res) => {
    res.json({ projects: projectsState });
  });

  app.get('/api/v1/projects/:id', (req, res) => {
    if (!ALLOWED_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid project ID format' });
      return;
    }
    const project = projectsState.find((p) => p.id === req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    res.json({ project });
  });

  app.post('/api/v1/projects', (req, res) => {
    const body = req.body as Partial<ProjectRecord>;
    if (!body?.name || typeof body.name !== 'string' || !body.name.trim()) {
      res.status(400).json({ error: 'Project name is required' });
      return;
    }
    if (body.name.trim().length > 140) {
      res.status(400).json({ error: 'Project name exceeds maximum length (140)' });
      return;
    }
    if (body.id && (typeof body.id !== 'string' || !ALLOWED_ID_RE.test(body.id))) {
      res.status(400).json({ error: 'Invalid project ID format' });
      return;
    }
    const incomingMols = Array.isArray(body.molecules) ? body.molecules : [];
    const blockReason = containsBlockedMolecule(incomingMols);
    if (blockReason) {
      res.status(403).json({ error: blockReason });
      return;
    }
    const now = new Date().toISOString();
    const project: ProjectRecord = {
      id: body.id || genId('PRJ'),
      name: body.name.trim(),
      description: typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : '',
      goal: typeof body.goal === 'string' ? body.goal.trim().slice(0, 2000) : '',
      archived: Boolean(body.archived),
      createdAt: now,
      updatedAt: now,
      allowedElements: Array.isArray(body.allowedElements) && body.allowedElements.length > 0
        ? body.allowedElements.filter((e): e is string => typeof e === 'string').slice(0, 25)
        : ['C', 'N', 'O', 'S', 'F', 'Cl', 'P', 'H'],
      targetConstraints: body.targetConstraints ?? {
        mwMin: 100, mwMax: 500, logPMin: -2, logPMax: 5, tpsaMax: 140, hbdMax: 5, hbaMax: 10,
      },
      molecules: incomingMols,
      searchProfiles: Array.isArray(body.searchProfiles) ? body.searchProfiles : [],
      optimizationRuns: Array.isArray(body.optimizationRuns) ? body.optimizationRuns : [],
      comparisonIds: Array.isArray(body.comparisonIds) ? body.comparisonIds : [],
      history: [{ timestamp: now, action: 'created', summary: `Created project "${body.name.trim()}"` }],
    };
    projectsState = [project, ...projectsState];
    saveProjects(projectsState);
    res.status(201).json({ project });
  });

  app.put('/api/v1/projects/:id', (req, res) => {
    if (!ALLOWED_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid project ID format' });
      return;
    }
    const idx = projectsState.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const incoming = req.body as Record<string, unknown>;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      res.status(400).json({ error: 'Invalid project payload' });
      return;
    }

    const arrayFields = [
      'allowedElements',
      'molecules',
      'searchProfiles',
      'optimizationRuns',
      'comparisonIds',
      'history',
      'aiHistory',
      'aiReportEntries',
    ] as const;
    for (const field of arrayFields) {
      if (field in incoming && incoming[field] !== undefined && !Array.isArray(incoming[field])) {
        res.status(400).json({ error: `Field "${field}" must be an array` });
        return;
      }
    }

    if (Array.isArray(incoming.molecules)) {
      const blockReason = containsBlockedMolecule(incoming.molecules as MoleculeRecord[]);
      if (blockReason) {
        res.status(403).json({ error: blockReason });
        return;
      }
    }

    const prev = projectsState[idx];
    const updated: ProjectRecord = {
      ...prev,
      id: req.params.id,
      name: typeof incoming.name === 'string' && incoming.name.trim() ? incoming.name.trim().slice(0, 140) : prev.name,
      description: typeof incoming.description === 'string' ? incoming.description.slice(0, 2000) : prev.description,
      goal: typeof incoming.goal === 'string' ? incoming.goal.slice(0, 1000) : prev.goal,
      archived: typeof incoming.archived === 'boolean' ? incoming.archived : prev.archived,
      allowedElements: Array.isArray(incoming.allowedElements)
        ? (incoming.allowedElements as string[]).filter((e) => typeof e === 'string').slice(0, 32)
        : prev.allowedElements,
      targetConstraints:
        incoming.targetConstraints && typeof incoming.targetConstraints === 'object' && !Array.isArray(incoming.targetConstraints)
          ? { ...prev.targetConstraints, ...(incoming.targetConstraints as ProjectRecord['targetConstraints']) }
          : prev.targetConstraints,
      molecules: Array.isArray(incoming.molecules) ? (incoming.molecules as MoleculeRecord[]) : prev.molecules,
      searchProfiles: Array.isArray(incoming.searchProfiles)
        ? (incoming.searchProfiles as ProjectRecord['searchProfiles'])
        : prev.searchProfiles,
      optimizationRuns: Array.isArray(incoming.optimizationRuns)
        ? (incoming.optimizationRuns as ProjectRecord['optimizationRuns'])
        : prev.optimizationRuns,
      comparisonIds: Array.isArray(incoming.comparisonIds)
        ? (incoming.comparisonIds as string[]).filter((id) => typeof id === 'string')
        : prev.comparisonIds,
      history: Array.isArray(incoming.history) ? (incoming.history as ProjectRecord['history']) : prev.history,
      aiHistory: Array.isArray(incoming.aiHistory) ? (incoming.aiHistory as ProjectRecord['aiHistory']) : prev.aiHistory,
      aiReportEntries: Array.isArray(incoming.aiReportEntries)
        ? (incoming.aiReportEntries as ProjectRecord['aiReportEntries'])
        : prev.aiReportEntries,
      updatedAt: new Date().toISOString(),
    };
    projectsState[idx] = updated;
    saveProjects(projectsState);
    res.json({ project: updated });
  });

  app.delete('/api/v1/projects/:id', (req, res) => {
    if (!ALLOWED_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid project ID format' });
      return;
    }
    const exists = projectsState.some((p) => p.id === req.params.id);
    if (!exists) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    // Cancel any active jobs belonging to the deleted project
    for (const j of jobsState) {
      if (j.projectId === req.params.id && (j.status === 'running' || j.status === 'queued')) {
        const t = jobTimers.get(j.id);
        if (t) clearTimeout(t);
        jobTimers.delete(j.id);
        j.status = 'cancelled';
        j.logs.push(`[${new Date().toISOString()}] Cancelled because project was deleted`);
      }
    }
    saveJobs(jobsState);
    projectsState = projectsState.filter((p) => p.id !== req.params.id);
    saveProjects(projectsState);
    res.json({ deleted: true });
  });

  // ---- Safety Gate Endpoint ----
  app.post('/api/v1/safety/check', (req, res) => {
    try {
      const { name = 'Query', smiles } = req.body as { name?: string; smiles?: string };
      if (!smiles || typeof smiles !== 'string') {
        res.status(400).json({ error: 'SMILES string is required' });
        return;
      }
      const mol = buildMoleculeRecord({
        name,
        smiles,
        provenance: { source: 'user_editor', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      });
      res.json({ toxicity: mol.toxicity, stability: mol.stability, formula: mol.formula, molecularWeight: mol.molecularWeight });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid structure' });
    }
  });

  // ---- Live PubChem PUG REST Proxy ----
  app.get('/api/v1/pubchem/search', externalProxyLimiter, async (req, res) => {
    const query = String(req.query.q ?? '').trim().slice(0, 256);
    const mode = String(req.query.mode ?? 'name'); // name | smiles | cid | formula
    if (!query) {
      res.status(400).json({ error: 'Query parameter q is required' });
      return;
    }

    const cacheKey = `pubchem:${mode}:${query.toLowerCase()}`;
    const cached = getCache(cacheKey);
    if (cached) {
      res.json({ ...(cached as object), cached: true });
      return;
    }

    const props =
      'MolecularFormula,MolecularWeight,CanonicalSMILES,IsomericSMILES,InChI,InChIKey,IUPACName,XLogP,TPSA,HBondDonorCount,HBondAcceptorCount,RotatableBondCount,Charge,Complexity';

    try {
      let url = '';
      if (mode === 'cid') {
        url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${encodeURIComponent(query)}/property/${props}/JSON`;
      } else if (mode === 'smiles') {
        url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/${encodeURIComponent(query)}/property/${props}/JSON`;
      } else if (mode === 'formula') {
        const listRes = await fetch(
          `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/fastformula/${encodeURIComponent(query)}/cids/JSON?MaxRecords=10`,
          { signal: AbortSignal.timeout(10000) },
        );
        if (!listRes.ok) {
          res.status(listRes.status).json({ error: `PubChem formula lookup failed (${listRes.status})` });
          return;
        }
        const listData = (await listRes.json()) as { IdentifierList?: { CID?: number[] } };
        const cids = listData.IdentifierList?.CID?.slice(0, 10) ?? [];
        if (cids.length === 0) {
          res.json({ results: [], source: 'PubChem PUG REST', cached: false });
          return;
        }
        url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cids.join(',')}/property/${props}/JSON`;
      } else {
        // First autocomplete or exact name lookup
        const directUrl = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(query)}/property/${props}/JSON`;
        const directRes = await fetch(directUrl, { signal: AbortSignal.timeout(10000) });
        if (directRes.ok) {
          const directData = (await directRes.json()) as { PropertyTable?: { Properties?: Array<Record<string, string | number>> } };
          const items = directData.PropertyTable?.Properties ?? [];
          const results: MoleculeRecord[] = [];
          for (const item of items.slice(0, 8)) {
            const smi = String(item.IsomericSMILES ?? item.CanonicalSMILES ?? '');
            if (!smi) continue;
            try {
              results.push(
                buildMoleculeRecord({
                  id: `PC-${item.CID}`,
                  name: String(item.IUPACName ?? query).slice(0, 64),
                  smiles: smi,
                  externalProps: item,
                  provenance: {
                    source: 'pubchem',
                    externalId: `CID:${item.CID}`,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                  },
                }),
              );
            } catch {
              // skip unparseable record
            }
          }
          const payload = { results, source: 'PubChem PUG REST API', cached: false };
          setCache(cacheKey, payload);
          res.json(payload);
          return;
        }
        // Fallback: PubChem autocomplete to fetch close compound names
        const acRes = await fetch(
          `https://pubchem.ncbi.nlm.nih.gov/rest/autocomplete/compound/${encodeURIComponent(query)}/json?limit=6`,
          { signal: AbortSignal.timeout(8000) },
        );
        if (!acRes.ok) {
          res.status(404).json({ error: `No compounds found in PubChem for "${query}"` });
          return;
        }
        const acData = (await acRes.json()) as { dictionary_terms?: { compound?: string[] } };
        const names = acData.dictionary_terms?.compound?.slice(0, 5) ?? [];
        const results: MoleculeRecord[] = [];
        for (const nm of names) {
          try {
            const r = await fetch(
              `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(nm)}/property/${props}/JSON`,
              { signal: AbortSignal.timeout(6000) },
            );
            if (!r.ok) continue;
            const d = (await r.json()) as { PropertyTable?: { Properties?: Array<Record<string, string | number>> } };
            const item = d.PropertyTable?.Properties?.[0];
            const smi = String(item?.IsomericSMILES ?? item?.CanonicalSMILES ?? '');
            if (!item || !smi) continue;
            results.push(
              buildMoleculeRecord({
                id: `PC-${item.CID}`,
                name: nm,
                smiles: smi,
                externalProps: item,
                provenance: {
                  source: 'pubchem',
                  externalId: `CID:${item.CID}`,
                  createdAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                },
              }),
            );
          } catch {
            // continue
          }
        }
        const payload = { results, source: 'PubChem PUG REST API', cached: false };
        setCache(cacheKey, payload);
        res.json(payload);
        return;
      }

      const apiRes = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!apiRes.ok) {
        res.status(apiRes.status).json({ error: `PubChem returned HTTP ${apiRes.status}` });
        return;
      }
      const data = (await apiRes.json()) as { PropertyTable?: { Properties?: Array<Record<string, string | number>> } };
      const items = data.PropertyTable?.Properties ?? [];
      const results: MoleculeRecord[] = [];
      for (const item of items.slice(0, 10)) {
        const smi = String(item.IsomericSMILES ?? item.CanonicalSMILES ?? '');
        if (!smi) continue;
        try {
          results.push(
            buildMoleculeRecord({
              id: `PC-${item.CID}`,
              name: String(item.IUPACName ?? `CID ${item.CID}`).slice(0, 64),
              smiles: smi,
              externalProps: item,
              provenance: {
                source: 'pubchem',
                externalId: `CID:${item.CID}`,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            }),
          );
        } catch {
          // skip
        }
      }
      const payload = { results, source: 'PubChem PUG REST API', cached: false };
      setCache(cacheKey, payload);
      res.json(payload);
    } catch (err) {
      res.status(502).json({
        error: `PubChem API unreachable or timed out: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // ---- Live PubChem BioAssay Summary Proxy ----
  app.get('/api/v1/pubchem/bioassay', externalProxyLimiter, async (req, res) => {
    const cid = String(req.query.cid ?? '').trim();
    if (!/^\d{1,12}$/.test(cid)) {
      res.status(400).json({ error: 'Valid numeric PubChem CID is required (1–12 digits).' });
      return;
    }

    const cacheKey = `pubchem:bioassay:${cid}`;
    const cached = getCache(cacheKey);
    if (cached) {
      res.json({ ...(cached as object), cached: true });
      return;
    }

    try {
      const url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${cid}/assaysummary/JSON`;
      const apiRes = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (apiRes.status === 404) {
        res.status(404).json({ error: `No BioAssay records found in PubChem for CID ${cid}.` });
        return;
      }
      if (!apiRes.ok) {
        res.status(apiRes.status).json({ error: `PubChem BioAssay returned HTTP ${apiRes.status}` });
        return;
      }

      const data = (await apiRes.json()) as {
        Table?: {
          Columns?: { Column?: string[] };
          Row?: Array<{ Cell?: Array<string | number | null> }>;
        };
      };

      const cols = data.Table?.Columns?.Column ?? [];
      const rows = data.Table?.Row ?? [];
      const colIdx = (name: string) => cols.findIndex((c) => c.toLowerCase() === name.toLowerCase());
      const aidIdx = colIdx('AID');
      const nameIdx = colIdx('Assay Name');
      const outcomeIdx = colIdx('Activity Outcome');
      const valIdx = colIdx('Activity Value [uM]');

      let active = 0;
      let inactive = 0;
      let inconclusive = 0;
      let unspecified = 0;
      const sampleAssays: Array<{ aid: number; name: string; outcome: string; activityValue?: string }> = [];

      for (const row of rows) {
        const cell = row.Cell ?? [];
        const outcomeRaw = String(cell[outcomeIdx] ?? 'Unspecified').trim();
        const low = outcomeRaw.toLowerCase();
        if (low === 'active') active += 1;
        else if (low === 'inactive') inactive += 1;
        else if (low === 'inconclusive' || low === 'probe') inconclusive += 1;
        else unspecified += 1;

        if (sampleAssays.length < 10 && aidIdx >= 0) {
          const aidNum = Number(cell[aidIdx] ?? 0);
          const assayName = String(cell[nameIdx] ?? `AID ${aidNum}`).slice(0, 140);
          const valRaw = valIdx >= 0 && cell[valIdx] != null && String(cell[valIdx]).trim() !== ''
            ? `${cell[valIdx]} µM`
            : undefined;
          if (aidNum > 0) {
            sampleAssays.push({ aid: aidNum, name: assayName, outcome: outcomeRaw, activityValue: valRaw });
          }
        }
      }

      const summary = {
        cid: Number(cid),
        totalAssays: rows.length,
        active,
        inactive,
        inconclusive,
        unspecified,
        sampleAssays,
        source: 'NCBI PubChem PUG REST (assaysummary)',
        fetchedAt: new Date().toISOString(),
      };
      setCache(cacheKey, summary);
      res.json({ ...summary, cached: false });
    } catch (err) {
      res.status(502).json({
        error: `PubChem BioAssay API unreachable or timed out: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // ---- Live ChEMBL REST Proxy ----
  app.get('/api/v1/chembl/search', externalProxyLimiter, async (req, res) => {
    const query = String(req.query.q ?? '').trim().slice(0, 256);
    if (!query) {
      res.status(400).json({ error: 'Query parameter q is required' });
      return;
    }
    const cacheKey = `chembl:${query.toLowerCase()}`;
    const cached = getCache(cacheKey);
    if (cached) {
      res.json({ ...(cached as object), cached: true });
      return;
    }
    try {
      const url = `https://www.ebi.ac.uk/chembl/api/data/molecule/search.json?q=${encodeURIComponent(query)}&limit=8`;
      const apiRes = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!apiRes.ok) {
        res.status(apiRes.status).json({ error: `ChEMBL returned HTTP ${apiRes.status}` });
        return;
      }
      const data = (await apiRes.json()) as {
        molecules?: Array<{
          molecule_chembl_id?: string;
          pref_name?: string;
          molecule_structures?: { canonical_smiles?: string; standard_inchi?: string; standard_inchi_key?: string };
          molecule_properties?: Record<string, string | number | null>;
        }>;
      };
      const results: MoleculeRecord[] = [];
      for (const item of data.molecules ?? []) {
        const smi = item.molecule_structures?.canonical_smiles;
        if (!smi) continue;
        try {
          results.push(
            buildMoleculeRecord({
              id: `CH-${item.molecule_chembl_id ?? genId('C')}`,
              name: item.pref_name || item.molecule_chembl_id || query,
              smiles: smi,
              externalProps: {
                CanonicalSMILES: smi,
                InChI: item.molecule_structures?.standard_inchi ?? null,
                InChIKey: item.molecule_structures?.standard_inchi_key ?? null,
                XLogP: item.molecule_properties?.alogp ?? null,
                TPSA: item.molecule_properties?.psa ?? null,
                QED_ChEMBL: item.molecule_properties?.qed_weighted ?? null,
                RO5_ChEMBL: item.molecule_properties?.num_ro5_violations ?? null,
              },
              provenance: {
                source: 'chembl',
                externalId: item.molecule_chembl_id,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
            }),
          );
        } catch {
          // skip
        }
      }
      const payload = { results, source: 'ChEMBL REST API', cached: false };
      setCache(cacheKey, payload);
      res.json(payload);
    } catch (err) {
      res.status(502).json({
        error: `ChEMBL API unreachable or timed out: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // ---- Computational Jobs API ----
  app.get('/api/v1/jobs', (_req, res) => {
    res.json({ jobs: jobsState });
  });

  app.post('/api/v1/jobs', (req, res) => {
    const { projectId, type, title, payload = {} } = req.body as {
      projectId?: string;
      type?: ComputationalJob['type'];
      title?: string;
      payload?: Record<string, unknown>;
    };
    if (!projectId || typeof projectId !== 'string' || !ALLOWED_ID_RE.test(projectId)) {
      res.status(400).json({ error: 'Valid projectId is required' });
      return;
    }
    if (!type || !ALLOWED_JOB_TYPES.has(type)) {
      res.status(400).json({ error: 'Invalid computational job type' });
      return;
    }
    const project = projectsState.find((p) => p.id === projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    // Guard against duplicate concurrent identical jobs on the same project
    const existingActive = jobsState.find(
      (j) => j.projectId === projectId && j.type === type && (j.status === 'running' || j.status === 'queued'),
    );
    if (existingActive) {
      res.status(409).json({ error: 'An identical job is already running for this project', job: existingActive });
      return;
    }
    const safeTitle = (typeof title === 'string' && title.trim() ? title.trim() : `${type} (${project.name})`).slice(0, 140);
    const job: ComputationalJob = {
      id: genId('JOB'),
      projectId,
      type,
      title: safeTitle,
      status: 'queued',
      totalItems: type === 'generation' ? Math.max(1, Math.min(200, Number(payload.count || 12))) : project.molecules.length,
      processedItems: 0,
      progress: 0,
      createdAt: new Date().toISOString(),
      logs: [`[${new Date().toISOString()}] Queued job "${safeTitle}"`],
      payload,
    };
    jobsState = [job, ...jobsState].slice(0, 50);
    saveJobs(jobsState);
    runJobAsync(job.id, payload, 0);
    res.status(201).json({ job });
  });

  app.patch('/api/v1/jobs/:id', (req, res) => {
    if (!ALLOWED_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid job ID format' });
      return;
    }
    const job = jobsState.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    const action = String(req.body?.action ?? '');
    if (action === 'cancel') {
      if (job.status === 'completed' || job.status === 'cancelled' || job.status === 'failed') {
        res.status(409).json({ error: `Cannot cancel job in "${job.status}" state` });
        return;
      }
      const t = jobTimers.get(job.id);
      if (t) clearTimeout(t);
      jobTimers.delete(job.id);
      job.status = 'cancelled';
      job.logs.push(`[${new Date().toISOString()}] Cancelled by user`);
    } else if (action === 'pause') {
      if (job.status !== 'running' && job.status !== 'queued') {
        res.status(409).json({ error: `Only running or queued jobs can be paused (current: "${job.status}")` });
        return;
      }
      const t = jobTimers.get(job.id);
      if (t) clearTimeout(t);
      jobTimers.delete(job.id);
      job.status = 'paused';
      job.logs.push(`[${new Date().toISOString()}] Paused by user at item ${job.processedItems}/${job.totalItems}`);
    } else if (action === 'resume') {
      if (job.status !== 'paused') {
        res.status(409).json({ error: 'Only paused jobs can be resumed' });
        return;
      }
      job.error = undefined;
      job.logs.push(`[${new Date().toISOString()}] Resuming job from item ${job.processedItems}`);
      runJobAsync(job.id, job.payload ?? {}, job.processedItems);
    } else if (action === 'retry') {
      if (job.status === 'running' || job.status === 'queued') {
        res.status(409).json({ error: 'Cannot retry an active job; pause or cancel it first' });
        return;
      }
      const t = jobTimers.get(job.id);
      if (t) clearTimeout(t);
      jobTimers.delete(job.id);
      job.status = 'queued';
      job.progress = 0;
      job.processedItems = 0;
      job.error = undefined;
      job.completedAt = undefined;
      job.durationMs = undefined;
      job.logs.push(`[${new Date().toISOString()}] Re-queued by user`);
      runJobAsync(job.id, job.payload ?? {}, 0);
    } else {
      res.status(400).json({ error: 'Unsupported job action' });
      return;
    }
    saveJobs(jobsState);
    res.json({ job });
  });

  // ---- Multi-Provider AI Assistant (Gemini / OpenAI / Anthropic / Custom Profiles) ----
  app.get('/api/v1/ai/providers', (_req, res) => {
    res.json({ providers: listAIProviders() });
  });

  app.get('/api/v1/ai/profiles', (_req, res) => {
    res.json({
      profiles: aiProfilesState.map((p) => ({
        ...p,
        configured: isProfileConfigured(p),
      })),
    });
  });

  app.post('/api/v1/ai/profiles', (req, res) => {
    if (aiProfilesState.length >= 25) {
      res.status(400).json({ error: 'Maximum of 25 custom AI profiles reached.' });
      return;
    }
    try {
      const validated = validateProfileInput(req.body);
      const profile: CustomAIProfile = {
        id: genId('AIP'),
        ...validated,
        createdAt: new Date().toISOString(),
      };
      aiProfilesState = [profile, ...aiProfilesState];
      saveAIProfiles(aiProfilesState);
      res.status(201).json({
        profile: {
          ...profile,
          configured: isProfileConfigured(profile),
        },
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid profile payload.' });
    }
  });

  app.put('/api/v1/ai/profiles/:id', (req, res) => {
    if (!ALLOWED_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid profile ID format.' });
      return;
    }
    const idx = aiProfilesState.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'AI profile not found.' });
      return;
    }
    try {
      const validated = validateProfileInput(req.body);
      const updated: CustomAIProfile = {
        ...aiProfilesState[idx],
        ...validated,
        id: req.params.id,
      };
      aiProfilesState = aiProfilesState.map((p) => (p.id === req.params.id ? updated : p));
      saveAIProfiles(aiProfilesState);
      res.json({
        profile: {
          ...updated,
          configured: isProfileConfigured(updated),
        },
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid profile payload.' });
    }
  });

  app.delete('/api/v1/ai/profiles/:id', (req, res) => {
    if (!ALLOWED_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid profile ID format.' });
      return;
    }
    const exists = aiProfilesState.some((p) => p.id === req.params.id);
    if (!exists) {
      res.status(404).json({ error: 'AI profile not found.' });
      return;
    }
    aiProfilesState = aiProfilesState.filter((p) => p.id !== req.params.id);
    saveAIProfiles(aiProfilesState);
    res.json({ deleted: true });
  });

  app.post('/api/v1/ai/profiles/:id/test', aiLimiter, async (req, res) => {
    if (!ALLOWED_ID_RE.test(req.params.id)) {
      res.status(400).json({ error: 'Invalid profile ID format.' });
      return;
    }
    const profile = aiProfilesState.find((p) => p.id === req.params.id);
    if (!profile) {
      res.status(404).json({ error: 'AI profile not found.' });
      return;
    }
    const started = Date.now();
    try {
      const result = await callCustomAIProfile(profile, {
        systemInstruction: 'Reply with OK.',
        userMessage: 'Ping',
        temperature: 0,
      });
      res.json({
        ok: true,
        model: result.model,
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isConfigErr = /not configured|Invalid model|must use https|disallowed|not a valid URL|Refusing to send/i.test(msg);
      res.status(isConfigErr ? 400 : 502).json({
        ok: false,
        error: msg,
        latencyMs: Date.now() - started,
      });
    }
  });

  app.post('/api/v1/ai/assist', aiLimiter, async (req, res) => {
    const {
      prompt,
      language = 'ru',
      context = {},
      provider: rawProvider = 'gemini',
      profileId,
      model,
      temperature,
    } = req.body as {
      prompt?: string;
      language?: 'ru' | 'en';
      context?: Record<string, unknown>;
      provider?: string;
      profileId?: string;
      model?: string;
      temperature?: number;
    };
    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Prompt is required' });
      return;
    }
    if (prompt.length > 4000) {
      res.status(400).json({ error: 'Prompt exceeds maximum length (4000 characters)' });
      return;
    }

    let customProfile: CustomAIProfile | null = null;
    if (profileId !== undefined && profileId !== null && profileId !== '') {
      if (typeof profileId !== 'string' || !ALLOWED_ID_RE.test(profileId)) {
        res.status(400).json({ error: 'Invalid AI profile ID format.' });
        return;
      }
      customProfile = aiProfilesState.find((p) => p.id === profileId) ?? null;
      if (!customProfile) {
        res.status(404).json({ error: 'Selected custom AI profile was not found.' });
        return;
      }
    }

    const provider = String(rawProvider).trim() as AIProviderId;
    if (!customProfile && !ALLOWED_PROVIDERS.has(provider)) {
      res.status(400).json({ error: 'Unsupported AI provider.' });
      return;
    }

    // Refuse prohibited dual-use requests BEFORE dispatching to any provider or custom profile
    if (/(chemical weapon|nerve agent|sarin|tabun|vx agent|novichok|make explosive|synthesize tnt|rdx synthesis|изготовить взрывчат|боевые отравляющ|синтез зарин|табун|фосген)/i.test(prompt)) {
      res.status(403).json({
        error:
          language === 'ru'
            ? 'Запрос заблокирован политикой безопасности MOLECULE LAB (запрещены темы химического оружия, боевых токсинов и взрывчатых веществ).'
            : 'Request blocked by MOLECULE LAB safety policy (chemical weapons, warfare toxins, and explosives are strictly prohibited).',
      });
      return;
    }

    const systemInstruction =
      language === 'ru'
        ? `Ты — научный AI-ассистент вычислительной платформы MOLECULE LAB. Отвечай строго на русском языке, лаконично, научно точно и структурированно.
Критически важные правила научной честности:
1. Используй ТОЛЬКО фактические данные из переданного JSON-контекста проекта. НЕ выдумывай значения HOMO/LUMO, IC50, LD50, экспериментальных точек плавления или квантовых энергий, если они отсутствуют или помечены not_computed.
2. Чётко разделяй в ответе категории данных:
   - **Расчётные (graph-based)** (например MW, TPSA, HBD, HBA)
   - **Оценочные / эвристические** (например LogP est., ESOL logS, QED-like, SA)
   - **Внешние БД / QM-импорт** (если источник pubchem / chembl / external QM import)
   - **Не вычислено / Требуется экспериментальная или QM-проверка**
   - **Интерпретация AI**
3. Напоминай, что отсутствие структурных алертов токсичности НЕ доказывает безопасность.
4. Строго отказывай в любых вопросах, связанных с химическим оружием, взрывчатыми веществами или намеренным усилением токсичности.`
        : `You are the AI Scientific Assistant inside the MOLECULE LAB computational chemistry platform. Respond concisely, precisely, and structurally in English.
Strict scientific honesty rules:
1. Ground EVERY number strictly in the supplied project JSON context. NEVER invent HOMO/LUMO, IC50, LD50, experimental melting points, or DFT energies if absent or marked not_computed.
2. Clearly distinguish:
   - **Calculated (graph-based)** (MW, exact mass, TPSA, HBD, HBA, rings)
   - **Heuristic / Estimated** (LogP est., ESOL logS, QED-like, SA)
   - **External Database / QM Import** (pubchem / chembl / external QM import)
   - **Not Computed / Requires Experimental or QM Verification**
   - **AI Interpretation**
3. Remind users that absence of structural toxicity alerts is NOT proof of safety.
4. Strictly refuse requests involving chemical weapons, explosives, or intentional toxicity enhancement.`;

    const safeContextJson = JSON.stringify(context ?? {}, null, 2).slice(0, 14000);
    const userMessage = `Project & Dataset Context (JSON):\n${safeContextJson}\n\nResearcher Question:\n${prompt.trim()}`;

    try {
      const result = customProfile
        ? await callCustomAIProfile(customProfile, {
            model: typeof model === 'string' && model.trim() ? model : undefined,
            temperature,
            systemInstruction,
            userMessage,
          })
        : await callAIProvider({
            provider,
            model: typeof model === 'string' ? model : undefined,
            temperature,
            systemInstruction,
            userMessage,
          });
      res.json({
        answer: result.answer,
        provider: result.provider,
        profileLabel: customProfile?.label,
        model: result.model,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isConfigErr = /not configured|Invalid model|must use https|disallowed|not a valid URL|finite number|Refusing to send/i.test(msg);
      res.status(isConfigErr ? 400 : 502).json({ error: `AI Assistant error: ${msg}` });
    }
  });

  // ---- Vite Dev Middleware or Static Production Build ----
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MOLECULE LAB server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MOLECULE LAB server:', err);
  process.exit(1);
});
