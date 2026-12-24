/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Atom,
  BarChart3,
  Bot,
  Box,
  Database,
  FileText,
  FolderKanban,
  GitCompare,
  LayoutDashboard,
  Menu,
  Moon,
  PenTool,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Sun,
  Terminal,
  TrendingUp,
  X,
} from 'lucide-react';

import { buildMoleculeRecord, genId, minimizeForceField } from '../shared/chemEngine.ts';
import { createDefaultProjects } from '../shared/seedLibrary.ts';
import type {
  AIChatMessageRecord,
  AIReportEntry,
  ComputationalJob,
  DensityMode,
  GlassEffectsMode,
  Language,
  MoleculeRecord,
  NavSection,
  OptimizationRunResult,
  ProjectRecord,
  QMImportedResult,
  ReviewStatus,
  SearchProfile,
  ThemeMode,
} from '../shared/types.ts';
import { TRANSLATIONS } from './i18n/translations.ts';

import {
  GlassBottomSheet,
  GlassDialog,
  GlassDropdown,
  GlassIconButton,
  GlassNavigation,
  GlassSearchField,
  GlassSidebar,
  GlassStatusIndicator,
  GlassToolbar,
} from './components/glass/LiquidGlass.tsx';
import { InspectorPanel } from './components/InspectorPanel.tsx';
import { Molecule3DViewer } from './components/Molecule3DViewer.tsx';
import { StructureDesigner } from './components/StructureDesigner.tsx';
import { AIAssistantView } from './components/views/AIAssistantView.tsx';
import { CompChemView } from './components/views/CompChemView.tsx';
import { ComparisonView } from './components/views/ComparisonView.tsx';
import { DashboardView } from './components/views/DashboardView.tsx';
import { DatabaseJobsView } from './components/views/DatabaseJobsView.tsx';
import { GenerationView } from './components/views/GenerationView.tsx';
import { OptimizationView } from './components/views/OptimizationView.tsx';
import { ProjectsView } from './components/views/ProjectsView.tsx';
import { PropertyAnalysisView } from './components/views/PropertyAnalysisView.tsx';
import { ReportsView } from './components/views/ReportsView.tsx';
import { SearchView } from './components/views/SearchView.tsx';
import { SettingsView } from './components/views/SettingsView.tsx';
import { StabilityToxicityView } from './components/views/StabilityToxicityView.tsx';

const NAV_ITEMS: Array<{ id: NavSection; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', icon: LayoutDashboard },
  { id: 'search', icon: Search },
  { id: 'designer', icon: PenTool },
  { id: 'viewer3d', icon: Box },
  { id: 'properties', icon: BarChart3 },
  { id: 'stability', icon: ShieldAlert },
  { id: 'generation', icon: Sparkles },
  { id: 'optimization', icon: TrendingUp },
  { id: 'compchem', icon: Activity },
  { id: 'comparison', icon: GitCompare },
  { id: 'projects', icon: FolderKanban },
  { id: 'reports', icon: FileText },
  { id: 'database', icon: Database },
  { id: 'assistant', icon: Bot },
  { id: 'settings', icon: Settings },
];

export default function App() {
  const [language, setLanguage] = useState<Language>(() => {
    const saved = localStorage.getItem('ml_lang');
    return saved === 'en' || saved === 'ru' ? saved : 'ru';
  });
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('ml_theme');
    return saved === 'light' || saved === 'dark' ? saved : 'dark';
  });
  const [density, setDensity] = useState<DensityMode>(() => {
    const saved = localStorage.getItem('ml_density');
    return saved === 'compact' || saved === 'comfortable' ? saved : 'comfortable';
  });
  const [glassMode, setGlassMode] = useState<GlassEffectsMode>(() => {
    const saved = localStorage.getItem('ml_glass');
    return saved === 'reduced' || saved === 'full' ? saved : 'full';
  });

  const [section, setSection] = useState<NavSection>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [consoleOpen, setConsoleOpen] = useState(false);

  const [projects, setProjects] = useState<ProjectRecord[]>(() => createDefaultProjects());
  const projectsRef = useRef<ProjectRecord[]>(projects);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);
  const [activeProjectId, setActiveProjectId] = useState<string>('PRJ-001');
  const [activeMoleculeId, setActiveMoleculeId] = useState<string | null>(null);
  const [jobs, setJobs] = useState<ComputationalJob[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [serverHeapMB, setServerHeapMB] = useState<number | null>(null);
  const [serverRamMB, setServerRamMB] = useState<{ used: number; total: number } | null>(null);

  const t = TRANSLATIONS[language];
  const dark = theme === 'dark';

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 2800);
  }, []);

  // Sync Tailwind v4 dark class, lang, density & Liquid Glass mode
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    root.lang = language;
    root.setAttribute('data-density', density);
    root.setAttribute('data-glass', glassMode);
    localStorage.setItem('ml_theme', theme);
    localStorage.setItem('ml_lang', language);
    localStorage.setItem('ml_density', density);
    localStorage.setItem('ml_glass', glassMode);
  }, [theme, language, density, glassMode]);

  // Global keyboard shortcuts (Ctrl/Cmd+K for quick search, Escape to close overlays)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Initial load from persistent Express backend
  const loadProjectsFromServer = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/projects');
      if (!res.ok) return;
      const data = (await res.json()) as { projects?: ProjectRecord[] };
      if (Array.isArray(data.projects) && data.projects.length > 0) {
        setProjects(data.projects);
        setActiveProjectId((curr) =>
          data.projects!.some((p) => p.id === curr) ? curr : data.projects![0].id,
        );
      }
    } catch {
      // keep local seed if offline
    }
  }, []);

  const loadJobsFromServer = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/jobs');
      if (!res.ok) return;
      const data = (await res.json()) as { jobs?: ComputationalJob[] };
      if (Array.isArray(data.jobs)) setJobs(data.jobs);
    } catch {
      // ignore
    }
  }, []);

  const loadSystemSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/system/status');
      if (!res.ok) return;
      const s = (await res.json()) as { heapUsedMB?: number; ramUsedMB?: number; ramTotalMB?: number };
      if (typeof s.heapUsedMB === 'number') setServerHeapMB(s.heapUsedMB);
      if (typeof s.ramUsedMB === 'number' && typeof s.ramTotalMB === 'number') {
        setServerRamMB({ used: s.ramUsedMB, total: s.ramTotalMB });
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadProjectsFromServer();
    loadJobsFromServer();
    loadSystemSnapshot();
    const interval = setInterval(loadSystemSnapshot, 30000);
    return () => clearInterval(interval);
  }, [loadProjectsFromServer, loadJobsFromServer, loadSystemSnapshot]);

  // Poll jobs while any job is active
  useEffect(() => {
    const hasActive = jobs.some((j) => j.status === 'running' || j.status === 'queued');
    if (!hasActive) return;
    const timer = setInterval(() => {
      loadJobsFromServer();
      loadProjectsFromServer();
    }, 1200);
    return () => clearInterval(timer);
  }, [jobs, loadJobsFromServer, loadProjectsFromServer]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId],
  );

  const activeMolecule = useMemo(() => {
    if (!activeProject) return null;
    if (activeMoleculeId) {
      const found = activeProject.molecules.find((m) => m.id === activeMoleculeId);
      if (found) return found;
    }
    return activeProject.molecules[0] ?? null;
  }, [activeProject, activeMoleculeId]);

  const quickSearchMatches = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    const matchedNav = NAV_ITEMS.filter(({ id }) => !q || t.nav[id].toLowerCase().includes(q) || id.includes(q));
    const matchedMols = (activeProject?.molecules ?? [])
      .filter((m) => !q || `${m.name} ${m.formula} ${m.smiles} ${m.id}`.toLowerCase().includes(q))
      .slice(0, 8);
    return { matchedNav: matchedNav.slice(0, 6), matchedMols };
  }, [globalQuery, activeProject?.molecules, t.nav]);

  // Persist project update helper (synchronous ref prevents React 19 batching race)
  const updateProject = useCallback(
    async (projectId: string, updater: (p: ProjectRecord) => ProjectRecord) => {
      const current = projectsRef.current.find((p) => p.id === projectId);
      if (!current) return;
      const nextProj: ProjectRecord = { ...updater(current), updatedAt: new Date().toISOString() };
      const nextList = projectsRef.current.map((p) => (p.id === projectId ? nextProj : p));
      projectsRef.current = nextList;
      setProjects(nextList);
      try {
        const res = await fetch(`/api/v1/projects/${projectId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(nextProj),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          if (err.error) notify(err.error);
        }
      } catch {
        notify(language === 'ru' ? 'Не удалось сохранить проект на сервер' : 'Failed to save project to server');
      }
    },
    [notify, language],
  );

  // Actions
  const handleAddMolecules = useCallback(
    (mols: MoleculeRecord[]) => {
      if (!activeProject || mols.length === 0) return;
      const safe = mols.filter((m) => !m.toxicity.isBlocked);
      if (safe.length === 0) {
        notify(language === 'ru' ? 'Заблокировано политикой безопасности.' : 'Blocked by safety policy.');
        return;
      }
      let firstAddedId: string | null = null;
      let addedCount = 0;
      updateProject(activeProject.id, (p) => {
        const existingIds = new Set(p.molecules.map((m) => m.id));
        const existingKeys = new Set(
          p.molecules.map((m) => m.inchiKey || m.canonicalSmiles || m.smiles),
        );
        const deduped = safe.filter((m) => {
          if (existingIds.has(m.id)) return false;
          const k = m.inchiKey || m.canonicalSmiles || m.smiles;
          if (k && existingKeys.has(k)) return false;
          existingIds.add(m.id);
          if (k) existingKeys.add(k);
          return true;
        });
        addedCount = deduped.length;
        if (deduped.length === 0) return p;
        firstAddedId = deduped[0].id;
        return {
          ...p,
          molecules: [...deduped, ...p.molecules],
          history: [
            { timestamp: new Date().toISOString(), action: 'add_molecules', summary: `Added ${deduped.length} molecule(s).` },
            ...p.history.slice(0, 29),
          ],
        };
      });
      if (firstAddedId) setActiveMoleculeId(firstAddedId);
      notify(
        addedCount > 0
          ? language === 'ru'
            ? `Добавлено структур: ${addedCount}`
            : `Added ${addedCount} structure(s)`
          : language === 'ru'
            ? 'Структура уже присутствует в проекте'
            : 'Structure already exists in project',
      );
    },
    [activeProject, language, notify, updateProject],
  );

  const handleDeleteMolecule = useCallback(
    (molId: string) => {
      if (!activeProject) return;
      updateProject(activeProject.id, (p) => ({
        ...p,
        molecules: p.molecules.filter((m) => m.id !== molId),
        comparisonIds: p.comparisonIds.filter((id) => id !== molId),
      }));
      if (activeMoleculeId === molId) setActiveMoleculeId(null);
    },
    [activeProject, activeMoleculeId, updateProject],
  );

  const handleToggleCompare = useCallback(
    (molId: string) => {
      if (!activeProject) return;
      updateProject(activeProject.id, (p) => {
        const exists = p.comparisonIds.includes(molId);
        const nextIds = exists
          ? p.comparisonIds.filter((id) => id !== molId)
          : [...p.comparisonIds.slice(-49), molId];
        return { ...p, comparisonIds: nextIds };
      });
    },
    [activeProject, updateProject],
  );

  const handleSaveProfile = useCallback(
    (profile: SearchProfile) => {
      if (!activeProject) return;
      updateProject(activeProject.id, (p) => ({
        ...p,
        searchProfiles: [profile, ...p.searchProfiles],
      }));
      notify(language === 'ru' ? 'Профиль поиска сохранён' : 'Search profile saved');
    },
    [activeProject, language, notify, updateProject],
  );

  const handleRunFFOpt = useCallback(
    (molId: string, maxIter = 120) => {
      if (!activeProject) return;
      const target = activeProject.molecules.find((m) => m.id === molId);
      if (!target) return;
      const opt = minimizeForceField(target.graph, maxIter);
      const updated = buildMoleculeRecord({
        id: target.id,
        name: target.name,
        smiles: target.smiles,
        graph: opt.graph,
        provenance: target.provenance,
        externalProps: target.externalProps,
        lastGeometryOpt: opt.result,
        qmResults: target.qmResults,
        reviewStatus: target.reviewStatus,
        tags: target.tags,
        notes: target.notes,
      });
      updateProject(activeProject.id, (p) => ({
        ...p,
        molecules: p.molecules.map((m) => (m.id === molId ? updated : m)),
      }));
      setActiveMoleculeId(molId);
      notify(
        language === 'ru'
          ? `3D оптимизация: ${opt.result.initialEnergyKcal} → ${opt.result.finalEnergyKcal} kcal/mol`
          : `FF Opt: ${opt.result.initialEnergyKcal} → ${opt.result.finalEnergyKcal} kcal/mol`,
      );
    },
    [activeProject, language, notify, updateProject],
  );

  const handleUpdateMolecule = useCallback(
    (updated: MoleculeRecord) => {
      if (!activeProject) return;
      if (updated.toxicity.isBlocked) {
        notify(language === 'ru' ? 'Обновление заблокировано политикой безопасности.' : 'Update blocked by safety policy.');
        return;
      }
      updateProject(activeProject.id, (p) => ({
        ...p,
        molecules: p.molecules.map((m) => (m.id === updated.id ? updated : m)),
        history: [
          { timestamp: new Date().toISOString(), action: 'update_molecule', summary: `Updated ${updated.name} (${updated.id})` },
          ...p.history.slice(0, 29),
        ],
      }));
      setActiveMoleculeId(updated.id);
      notify(language === 'ru' ? `Обновлено: ${updated.name}` : `Updated: ${updated.name}`);
    },
    [activeProject, language, notify, updateProject],
  );

  const handleSaveQMResults = useCallback(
    (molId: string, qmResults: QMImportedResult) => {
      if (!activeProject) return;
      const target = activeProject.molecules.find((m) => m.id === molId);
      if (!target) return;
      const updated = buildMoleculeRecord({
        id: target.id,
        name: target.name,
        smiles: target.smiles,
        graph: target.graph,
        provenance: target.provenance,
        externalProps: target.externalProps,
        lastGeometryOpt: target.lastGeometryOpt,
        qmResults,
        reviewStatus: target.reviewStatus,
        tags: target.tags,
        notes: target.notes,
      });
      updateProject(activeProject.id, (p) => ({
        ...p,
        molecules: p.molecules.map((m) => (m.id === molId ? updated : m)),
      }));
      notify(
        language === 'ru'
          ? `Сохранены QM-данные (${qmResults.engine.toUpperCase()}): ${qmResults.matchedFields.length} полей`
          : `Saved QM results (${qmResults.engine.toUpperCase()}): ${qmResults.matchedFields.length} fields`,
      );
    },
    [activeProject, language, notify, updateProject],
  );

  const handleUpdateMeta = useCallback(
    (molId: string, patch: { reviewStatus?: ReviewStatus; tags?: string[]; notes?: string }) => {
      if (!activeProject) return;
      updateProject(activeProject.id, (p) => ({
        ...p,
        molecules: p.molecules.map((m) => (m.id === molId ? { ...m, ...patch } : m)),
      }));
    },
    [activeProject, updateProject],
  );

  const handleSaveOptRun = useCallback(
    (run: OptimizationRunResult) => {
      if (!activeProject) return;
      updateProject(activeProject.id, (p) => ({
        ...p,
        optimizationRuns: [run, ...p.optimizationRuns].slice(0, 15),
        history: [
          { timestamp: new Date().toISOString(), action: 'optimization', summary: `NSGA-II: ${run.paretoFront.length} Pareto candidates` },
          ...p.history.slice(0, 29),
        ],
      }));
      notify(
        language === 'ru'
          ? `NSGA-II завершено: фронт Парето ${run.paretoFront.length}`
          : `NSGA-II complete: ${run.paretoFront.length} Pareto candidates`,
      );
    },
    [activeProject, language, notify, updateProject],
  );

  const handleCreateProject = async (data: { name: string; description: string; goal: string }) => {
    try {
      const res = await fetch('/api/v1/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (res.ok) {
        const { project } = (await res.json()) as { project: ProjectRecord };
        setProjects((prev) => [project, ...prev]);
        setActiveProjectId(project.id);
        notify(language === 'ru' ? `Создан проект «${project.name}»` : `Created "${project.name}"`);
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        notify(err.error || (language === 'ru' ? 'Не удалось создать проект' : 'Failed to create project'));
      }
    } catch {
      notify(language === 'ru' ? 'Ошибка сети при создании проекта' : 'Network error creating project');
    }
  };

  const handleDuplicateProject = async (p: ProjectRecord) => {
    try {
      const copy = { ...p, id: genId('PRJ'), name: `${p.name} (Copy)` };
      const res = await fetch('/api/v1/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(copy),
      });
      if (res.ok) {
        const { project } = (await res.json()) as { project: ProjectRecord };
        setProjects((prev) => [project, ...prev]);
        notify(language === 'ru' ? 'Проект скопирован' : 'Project duplicated');
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        notify(err.error || (language === 'ru' ? 'Не удалось скопировать проект' : 'Failed to duplicate project'));
      }
    } catch {
      notify(language === 'ru' ? 'Ошибка сети при копировании проекта' : 'Network error duplicating project');
    }
  };

  const handleImportProject = async (p: ProjectRecord) => {
    try {
      const res = await fetch('/api/v1/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(p),
      });
      if (res.ok) {
        const { project } = (await res.json()) as { project: ProjectRecord };
        setProjects((prev) => [project, ...prev]);
        setActiveProjectId(project.id);
        notify(language === 'ru' ? 'Проект импортирован' : 'Project imported');
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        notify(err.error || (language === 'ru' ? 'Не удалось импортировать проект' : 'Failed to import project'));
      }
    } catch {
      notify(language === 'ru' ? 'Ошибка сети при импорте проекта' : 'Network error importing project');
    }
  };

  const handleDeleteProject = async (id: string) => {
    if (projects.length <= 1) return;
    try {
      const res = await fetch(`/api/v1/projects/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        notify(err.error || (language === 'ru' ? 'Не удалось удалить проект' : 'Failed to delete project'));
        return;
      }
      setProjects((prev) => {
        const next = prev.filter((p) => p.id !== id);
        if (activeProjectId === id && next[0]) setActiveProjectId(next[0].id);
        return next;
      });
    } catch {
      notify(language === 'ru' ? 'Ошибка сети при удалении проекта' : 'Network error deleting project');
    }
  };

  const handleStartJob = async (type: ComputationalJob['type'], title: string) => {
    if (!activeProject) return;
    const res = await fetch('/api/v1/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: activeProject.id, type, title }),
    });
    if (res.ok) {
      const { job } = (await res.json()) as { job: ComputationalJob };
      setJobs((prev) => [job, ...prev]);
      setConsoleOpen(true);
      notify(language === 'ru' ? `Задание запущено: ${job.id}` : `Job started: ${job.id}`);
    } else {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      if (err.error) notify(err.error);
    }
  };

  const handleJobAction = async (jobId: string, action: 'pause' | 'resume' | 'cancel' | 'retry') => {
    const res = await fetch(`/api/v1/jobs/${jobId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      const { job } = (await res.json()) as { job: ComputationalJob };
      setJobs((prev) => prev.map((j) => (j.id === jobId ? job : j)));
    }
  };

  const handleSelectMolecule = (id: string) => {
    setActiveMoleculeId(id);
  };

  const activeJobsCount = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length;
  const showInspector =
    section !== 'viewer3d' && section !== 'designer' && section !== 'reports' && section !== 'assistant';

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col text-slate-900 dark:text-slate-100">
      {/* Liquid Glass Top Toolbar */}
      <GlassToolbar className="no-print h-14 shrink-0 z-30">
        <div className="flex items-center gap-3 min-w-0">
          <GlassIconButton
            onClick={() => setSidebarOpen((v) => !v)}
            className="lg:hidden"
            aria-label="Toggle menu"
          >
            {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </GlassIconButton>
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-7 h-7 rounded-xl bg-teal-600/20 border border-teal-400/35 flex items-center justify-center">
              <Atom className="w-4 h-4 text-teal-600 dark:text-teal-300" />
            </div>
            <span className="text-sm font-bold tracking-tight whitespace-nowrap">MOLECULE LAB</span>
          </div>
          <span className="hidden sm:inline-block h-4 w-px bg-slate-300/60 dark:bg-white/15" />
          <GlassDropdown
            value={activeProject.id}
            onChange={(e) => {
              setActiveProjectId(e.target.value);
              setActiveMoleculeId(null);
            }}
            className="hidden sm:block max-w-[260px] truncate"
          >
            {projects
              .filter((p) => !p.archived || p.id === activeProject.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </GlassDropdown>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setSearchOpen(true)}
            className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl glass-subtle text-xs text-slate-500 dark:text-slate-300 hover:border-teal-500/45 transition"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{language === 'ru' ? 'Быстрый поиск' : 'Quick search'}</span>
            <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-white/10">⌘K</kbd>
          </button>

          <GlassIconButton
            onClick={() => setConsoleOpen((v) => !v)}
            title={language === 'ru' ? 'Консоль вычислений' : 'Calculation console'}
            className={activeJobsCount > 0 ? 'border-teal-500/50 text-teal-600 dark:text-teal-300' : ''}
          >
            <Terminal className="w-4 h-4" />
          </GlassIconButton>

          <button
            onClick={() => setLanguage((l) => (l === 'ru' ? 'en' : 'ru'))}
            className="px-2.5 py-1.5 text-xs font-mono font-medium rounded-xl glass-subtle text-slate-700 dark:text-slate-200 hover:bg-white/80 dark:hover:bg-white/12 transition whitespace-nowrap"
          >
            {language === 'ru' ? 'RU / EN' : 'EN / RU'}
          </button>

          <GlassIconButton
            onClick={() => setTheme((th) => (th === 'dark' ? 'light' : 'dark'))}
            aria-label="Toggle theme"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </GlassIconButton>
        </div>
      </GlassToolbar>

      {/* Main 3-Pane Liquid Glass Workstation */}
      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {/* Left Navigation Sidebar */}
        <GlassSidebar
          className={`no-print ${
            sidebarOpen ? 'fixed inset-y-14 left-0 z-40 flex' : 'hidden lg:flex'
          } w-56 py-3 px-2.5`}
        >
          <GlassNavigation>
            {NAV_ITEMS.map(({ id, icon: Icon }) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  onClick={() => {
                    setSection(id);
                    setSidebarOpen(false);
                  }}
                  className={`flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-xl transition-all text-left whitespace-nowrap ${
                    active
                      ? 'bg-teal-600/20 text-teal-700 dark:text-teal-200 border border-teal-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'
                      : 'text-slate-600 dark:text-slate-400 border border-transparent hover:bg-white/45 dark:hover:bg-white/8 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-teal-600 dark:text-teal-300' : ''}`} />
                  <span className="truncate">{t.nav[id]}</span>
                </button>
              );
            })}
          </GlassNavigation>
        </GlassSidebar>

        {/* Backdrop for mobile/tablet sidebar */}
        {sidebarOpen && (
          <div
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 top-14 z-30 bg-black/45 backdrop-blur-xs lg:hidden"
          />
        )}

        {/* Central Workspace Stage + Collapsible Bottom Console */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          <main className="flex-1 min-w-0 overflow-y-auto p-4 lg:p-6">
            {section === 'dashboard' && (
              <DashboardView
                project={activeProject}
                projects={projects}
                jobs={jobs}
                serverHeapMB={serverHeapMB}
                serverRamMB={serverRamMB}
                language={language}
                dark={dark}
                onNavigate={setSection}
                onSelectProject={(id) => {
                  setActiveProjectId(id);
                  setActiveMoleculeId(null);
                }}
                onSelectMolecule={(id) => {
                  setActiveMoleculeId(id);
                  setSection('properties');
                }}
              />
            )}

            {section === 'search' && (
              <SearchView
                project={activeProject}
                language={language}
                dark={dark}
                onSelectMolecule={handleSelectMolecule}
                onAddMolecules={handleAddMolecules}
                onSaveProfile={handleSaveProfile}
              />
            )}

            {section === 'designer' && (
              <StructureDesigner
                activeMolecule={activeMolecule}
                language={language}
                dark={dark}
                onSaveMolecule={(mol) => handleAddMolecules([mol])}
                onUpdateMolecule={handleUpdateMolecule}
                onOpen3D={(mol) => {
                  handleAddMolecules([mol]);
                  setActiveMoleculeId(mol.id);
                  setSection('viewer3d');
                }}
              />
            )}

            {section === 'viewer3d' && (
              <div className="h-full min-h-[540px] flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    {t.viewer3d.title}
                  </h1>
                  <GlassDropdown
                    value={activeMolecule?.id ?? ''}
                    onChange={(e) => setActiveMoleculeId(e.target.value)}
                  >
                    {activeProject.molecules.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.formula})
                      </option>
                    ))}
                  </GlassDropdown>
                </div>
                <div className="flex-1 min-h-[480px]">
                  <Molecule3DViewer
                    molecule={activeMolecule}
                    language={language}
                    dark={dark}
                    onRunFFOpt={activeMolecule ? () => handleRunFFOpt(activeMolecule.id) : undefined}
                  />
                </div>
              </div>
            )}

            {section === 'properties' && (
              <PropertyAnalysisView molecule={activeMolecule} language={language} />
            )}

            {section === 'stability' && (
              <StabilityToxicityView
                molecule={activeMolecule}
                language={language}
                onRunFFOpt={(id) => handleRunFFOpt(id)}
              />
            )}

            {section === 'generation' && (
              <GenerationView
                project={activeProject}
                activeMolecule={activeMolecule}
                language={language}
                dark={dark}
                onAddMolecules={handleAddMolecules}
                onSelectMolecule={handleSelectMolecule}
              />
            )}

            {section === 'optimization' && (
              <OptimizationView
                project={activeProject}
                language={language}
                dark={dark}
                onSaveRun={handleSaveOptRun}
                onSelectMolecule={handleSelectMolecule}
              />
            )}

            {section === 'compchem' && (
              <CompChemView
                molecule={activeMolecule}
                language={language}
                dark={dark}
                onRunFFOpt={handleRunFFOpt}
                onSaveQMResults={handleSaveQMResults}
              />
            )}

            {section === 'comparison' && (
              <ComparisonView
                project={activeProject}
                language={language}
                dark={dark}
                onToggleCompare={handleToggleCompare}
                onSelectMolecule={handleSelectMolecule}
              />
            )}

            {section === 'projects' && (
              <ProjectsView
                projects={projects}
                activeProjectId={activeProject.id}
                language={language}
                onSelectProject={(id) => {
                  setActiveProjectId(id);
                  setActiveMoleculeId(null);
                }}
                onCreateProject={handleCreateProject}
                onDuplicateProject={handleDuplicateProject}
                onToggleArchive={(id) =>
                  updateProject(id, (p) => ({ ...p, archived: !p.archived }))
                }
                onDeleteProject={handleDeleteProject}
                onImportProject={handleImportProject}
              />
            )}

            {section === 'reports' && (
              <ReportsView
                project={activeProject}
                language={language}
                dark={dark}
                onDeleteReportEntry={(entryId) =>
                  updateProject(activeProject.id, (p) => ({
                    ...p,
                    aiReportEntries: (p.aiReportEntries ?? []).filter((e) => e.id !== entryId),
                  }))
                }
              />
            )}

            {section === 'database' && (
              <DatabaseJobsView
                project={activeProject}
                jobs={jobs}
                language={language}
                onSelectMolecule={(id) => {
                  setActiveMoleculeId(id);
                  setSection('properties');
                }}
                onDeleteMolecule={handleDeleteMolecule}
                onStartJob={handleStartJob}
                onJobAction={handleJobAction}
                onRefreshJobs={loadJobsFromServer}
              />
            )}

            {section === 'assistant' && (
              <AIAssistantView
                project={activeProject}
                activeMolecule={activeMolecule}
                language={language}
                onUpdateChatHistory={(aiHistory: AIChatMessageRecord[]) =>
                  updateProject(activeProject.id, (p) => ({ ...p, aiHistory }))
                }
                onSaveToReport={(entry: AIReportEntry) => {
                  updateProject(activeProject.id, (p) => ({
                    ...p,
                    aiReportEntries: [entry, ...(p.aiReportEntries ?? [])].slice(0, 40),
                  }));
                  notify(language === 'ru' ? 'Добавлено в отчёт проекта' : 'Added to project report');
                }}
                onAppendToMoleculeNotes={(molId: string, text: string) => {
                  updateProject(activeProject.id, (p) => ({
                    ...p,
                    molecules: p.molecules.map((m) =>
                      m.id === molId
                        ? { ...m, notes: m.notes ? `${m.notes}\n\n${text}` : text }
                        : m,
                    ),
                  }));
                  notify(language === 'ru' ? 'Сохранено в заметки молекулы' : 'Saved to molecule notes');
                }}
              />
            )}

            {section === 'settings' && (
              <SettingsView
                language={language}
                theme={theme}
                density={density}
                glassMode={glassMode}
                onChangeLanguage={setLanguage}
                onChangeTheme={setTheme}
                onChangeDensity={setDensity}
                onChangeGlassMode={setGlassMode}
              />
            )}
          </main>

          {/* Collapsible Bottom Calculation Console */}
          <GlassBottomSheet
            open={consoleOpen}
            onClose={() => setConsoleOpen(false)}
            title={
              language === 'ru'
                ? `Консоль вычислительных заданий (${activeJobsCount} активн. / ${jobs.length} всего)`
                : `Calculation Console (${activeJobsCount} active / ${jobs.length} total)`
            }
            className="no-print"
          >
            {jobs.length === 0 ? (
              <div className="text-xs text-slate-500 font-mono py-2">
                {language === 'ru'
                  ? 'Очередь пуста. Запустите пакетный расчёт или оптимизацию в разделе «БД и задания».'
                  : 'Queue is empty. Launch a batch job or optimization from "Database & Jobs".'}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {jobs.slice(0, 6).map((j) => (
                  <div key={j.id} className="rounded-xl glass-subtle p-2.5 text-xs flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate">{j.title}</span>
                      <GlassStatusIndicator
                        tone={
                          j.status === 'completed'
                            ? 'ok'
                            : j.status === 'failed' || j.status === 'cancelled'
                              ? 'error'
                              : 'warn'
                        }
                        label={`${j.status} · ${j.progress}%`}
                      />
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-300/40 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-teal-500 transition-all duration-300"
                        style={{ width: `${j.progress}%` }}
                      />
                    </div>
                    {j.logs.length > 0 && (
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {j.logs[j.logs.length - 1]}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </GlassBottomSheet>
        </div>

        {/* Right Contextual Inspector Panel */}
        {showInspector && (
          <InspectorPanel
            molecule={activeMolecule}
            language={language}
            dark={dark}
            isInComparison={activeMolecule ? activeProject.comparisonIds.includes(activeMolecule.id) : false}
            onOpen2D={() => setSection('designer')}
            onOpen3D={() => setSection('viewer3d')}
            onToggleCompare={handleToggleCompare}
            onRunFFOpt={(id) => handleRunFFOpt(id)}
            onOpenGeneration={() => setSection('generation')}
            onUpdateMeta={handleUpdateMeta}
          />
        )}
      </div>

      {/* Global Quick Search Glass Dialog (Ctrl/Cmd+K) */}
      <GlassDialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title={language === 'ru' ? 'Быстрый поиск по MOLECULE LAB' : 'Quick Search — MOLECULE LAB'}
      >
        <div className="flex flex-col gap-3">
          <GlassSearchField
            value={globalQuery}
            onChange={setGlobalQuery}
            autoFocus
            placeholder={
              language === 'ru'
                ? 'Введите название молекулы, формулу, SMILES или раздел...'
                : 'Type molecule name, formula, SMILES, or section...'
            }
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[11px] font-medium text-slate-500 mb-1.5">
                {language === 'ru' ? 'Модули' : 'Modules'}
              </div>
              <div className="flex flex-col gap-1">
                {quickSearchMatches.matchedNav.map(({ id, icon: Icon }) => (
                  <button
                    key={id}
                    onClick={() => {
                      setSection(id);
                      setSearchOpen(false);
                      setGlobalQuery('');
                    }}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl hover:bg-teal-600/15 text-left transition"
                  >
                    <Icon className="w-3.5 h-3.5 text-teal-500" />
                    <span>{t.nav[id]}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-slate-500 mb-1.5">
                {language === 'ru' ? 'Структуры активного проекта' : 'Active Project Structures'}
              </div>
              <div className="flex flex-col gap-1 max-h-56 overflow-y-auto">
                {quickSearchMatches.matchedMols.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => {
                      setActiveMoleculeId(m.id);
                      setSection('properties');
                      setSearchOpen(false);
                      setGlobalQuery('');
                    }}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl hover:bg-teal-600/15 text-left transition"
                  >
                    <span className="truncate font-medium">{m.name}</span>
                    <span className="font-mono text-[11px] text-slate-500 shrink-0">{m.formula}</span>
                  </button>
                ))}
                {quickSearchMatches.matchedMols.length === 0 && (
                  <span className="text-[11px] text-slate-500 px-2 py-1">{t.common.noData}</span>
                )}
              </div>
            </div>
          </div>
        </div>
      </GlassDialog>

      {/* Transient Liquid Glass Toast */}
      {toast && (
        <div className="no-print fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-xl glass-dialog text-slate-900 dark:text-white text-xs font-medium border-teal-500/40">
          {toast}
        </div>
      )}
    </div>
  );
}
