import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import type { ComputationalJob, Language, NavSection, ProjectRecord } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';
import {
  GlassButton,
  GlassCard,
  GlassChartContainer,
  GlassStatusIndicator,
} from '../glass/LiquidGlass.tsx';

interface DashboardViewProps {
  project: ProjectRecord;
  projects: ProjectRecord[];
  jobs: ComputationalJob[];
  serverHeapMB: number | null;
  serverRamMB: { used: number; total: number } | null;
  language: Language;
  dark: boolean;
  onNavigate: (section: NavSection) => void;
  onSelectProject: (id: string) => void;
  onSelectMolecule: (id: string) => void;
}

export function DashboardView({
  project,
  projects,
  jobs,
  serverHeapMB,
  serverRamMB,
  language,
  dark,
  onNavigate,
  onSelectProject,
  onSelectMolecule,
}: DashboardViewProps) {
  const t = TRANSLATIONS[language];
  const mols = project.molecules;

  const validCount = mols.filter((m) => m.stability.isValenceValid).length;
  const activeJobs = jobs.filter((j) => j.status === 'running' || j.status === 'queued').length;
  const completedJobs = jobs.filter((j) => j.status === 'completed').length;
  const completedAnalyses = project.optimizationRuns.length + completedJobs;
  const blockedCount = mols.filter((m) => m.toxicity.isBlocked).length;
  const highAlertCount = mols.filter((m) => m.toxicity.overallStatus === 'high_alert').length;
  const qualifiedCount = mols.filter(
    (m) =>
      m.stability.isValenceValid &&
      !m.toxicity.isBlocked &&
      m.molecularWeight >= project.targetConstraints.mwMin &&
      m.molecularWeight <= project.targetConstraints.mwMax &&
      m.logP >= project.targetConstraints.logPMin &&
      m.logP <= project.targetConstraints.logPMax &&
      m.tpsa <= project.targetConstraints.tpsaMax,
  ).length;

  const mwHistogram = useMemo(() => {
    const bins = [
      { label: '<120', min: 0, max: 120, count: 0 },
      { label: '120–180', min: 120, max: 180, count: 0 },
      { label: '180–240', min: 180, max: 240, count: 0 },
      { label: '240–300', min: 240, max: 300, count: 0 },
      { label: '300–400', min: 300, max: 400, count: 0 },
      { label: '>400', min: 400, max: 99999, count: 0 },
    ];
    for (const m of mols) {
      const b = bins.find((x) => m.molecularWeight >= x.min && m.molecularWeight < x.max);
      if (b) b.count += 1;
    }
    return bins;
  }, [mols]);

  const scatterData = useMemo(
    () =>
      mols.map((m) => ({
        id: m.id,
        name: m.name,
        logP: m.logP,
        tpsa: m.tpsa,
        mw: m.molecularWeight,
      })),
    [mols],
  );

  const latestOpt = project.optimizationRuns[0] ?? null;
  const axisColor = dark ? '#64748B' : '#94A3B8';
  const gridColor = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
  const tooltipStyle = {
    backgroundColor: dark ? 'rgba(12,19,31,0.94)' : 'rgba(255,255,255,0.95)',
    border: `1px solid ${dark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)'}`,
    borderRadius: 12,
    fontSize: 12,
    color: dark ? '#E2E8F0' : '#0F172A',
    boxShadow: '0 8px 24px rgba(0,0,0,0.22)',
  };

  const kpis = [
    {
      label: t.dashboard.totalMolecules,
      value: String(mols.length),
      unit: t.common.molecules,
      action: () => onNavigate('database'),
    },
    {
      label: t.dashboard.validStructures,
      value: String(validCount),
      unit: `${mols.length ? Math.round((validCount / mols.length) * 100) : 0}%`,
      action: () => onNavigate('stability'),
    },
    {
      label: t.dashboard.activeJobs,
      value: String(activeJobs),
      unit: `${jobs.length} ${t.common.jobs}`,
      action: () => onNavigate('database'),
    },
    {
      label: t.dashboard.qualifiedCandidates,
      value: String(qualifiedCount),
      unit: `${blockedCount} blocked`,
      action: () => onNavigate('optimization'),
    },
    {
      label: language === 'ru' ? 'Завершённые анализы' : 'Completed Analyses',
      value: String(completedAnalyses),
      unit: `${project.optimizationRuns.length} NSGA-II`,
      action: () => onNavigate('reports'),
    },
    {
      label: language === 'ru' ? 'Память сервера (Heap)' : 'Server Heap (Real)',
      value: serverHeapMB !== null ? `${serverHeapMB}` : '—',
      unit: serverRamMB ? `MB · ${serverRamMB.used}/${serverRamMB.total}` : 'MB',
      action: () => onNavigate('settings'),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          {t.dashboard.title}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.dashboard.subtitle}</p>
      </div>

      {/* 6 Real Scientific KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map((kpi) => (
          <GlassCard
            key={kpi.label}
            interactive
            onClick={kpi.action}
            className="density-pad flex flex-col justify-between gap-2"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-tight">
              {kpi.label}
            </div>
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                {kpi.value}
              </span>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {kpi.unit}
              </span>
            </div>
          </GlassCard>
        ))}
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <GlassChartContainer
          title={t.dashboard.mwDistribution}
          action={
            <button
              onClick={() => onNavigate('properties')}
              className="text-xs text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
            >
              {language === 'ru' ? 'Анализ' : 'Analyze'} <ArrowRight className="w-3 h-3" />
            </button>
          }
        >
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mwHistogram}>
                <CartesianGrid stroke={gridColor} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                <YAxis stroke={axisColor} allowDecimals={false} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" fill="#14B8A6" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassChartContainer>

        <GlassChartContainer
          title={t.dashboard.logPTpsaScatter}
          action={
            <button
              onClick={() => onNavigate('search')}
              className="text-xs text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
            >
              {t.common.search} <ArrowRight className="w-3 h-3" />
            </button>
          }
        >
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart>
                <CartesianGrid stroke={gridColor} strokeDasharray="3 3" />
                <XAxis type="number" dataKey="logP" name="LogP" stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                <YAxis type="number" dataKey="tpsa" name="TPSA (Å²)" stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3' }}
                  contentStyle={tooltipStyle}
                  formatter={(value: unknown, name: unknown) => [String(value), String(name)]}
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.name ?? ''}
                />
                <Scatter
                  data={scatterData}
                  fill="#06B6D4"
                  onClick={(pt) => {
                    if (pt?.payload?.id) onSelectMolecule(pt.payload.id);
                  }}
                />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </GlassChartContainer>
      </div>

      {/* Charts Row 2: Optimization & Safety */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <GlassChartContainer
          className="lg:col-span-7"
          title={t.dashboard.optimizationProgress}
          action={
            <button
              onClick={() => onNavigate('optimization')}
              className="text-xs text-teal-600 dark:text-teal-400 hover:underline flex items-center gap-1"
            >
              {t.dashboard.runOptimizationCta} <ArrowRight className="w-3 h-3" />
            </button>
          }
        >
          {latestOpt ? (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={latestOpt.generationHistory}>
                  <CartesianGrid stroke={gridColor} strokeDasharray="3 3" />
                  <XAxis dataKey="generation" stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                  <YAxis stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Line type="monotone" dataKey="bestWeighted" name="Best Weighted" stroke="#14B8A6" strokeWidth={2.2} dot={{ r: 3 }} />
                  <Line type="monotone" dataKey="paretoSize" name="Pareto Size" stroke="#F59E0B" strokeWidth={2.2} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-52 flex flex-col items-center justify-center gap-3 text-center">
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">{t.dashboard.noOptYet}</p>
              <GlassButton variant="primary" onClick={() => onNavigate('optimization')}>
                {t.dashboard.runOptimizationCta}
              </GlassButton>
            </div>
          )}
        </GlassChartContainer>

        <GlassCard className="lg:col-span-5 density-pad flex flex-col justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              {t.dashboard.safetySummary}
            </h2>
            <dl className="divide-y divide-slate-200/60 dark:divide-white/10 text-xs">
              {[
                {
                  label: language === 'ru' ? 'Без структурных алертов*' : 'No structural alerts*',
                  value: mols.filter((m) => m.toxicity.overallStatus === 'low_alert').length,
                  tone: 'ok' as const,
                },
                {
                  label: language === 'ru' ? 'Средний уровень алертов' : 'Moderate alerts',
                  value: mols.filter((m) => m.toxicity.overallStatus === 'moderate_alert').length,
                  tone: 'warn' as const,
                },
                {
                  label: language === 'ru' ? 'Высокий риск (требует проверки)' : 'High alert (review required)',
                  value: highAlertCount,
                  tone: 'warn' as const,
                },
                {
                  label: language === 'ru' ? 'Заблокировано (dual-use фильтр)' : 'Blocked (dual-use gate)',
                  value: blockedCount,
                  tone: blockedCount > 0 ? ('error' as const) : ('neutral' as const),
                },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between py-2">
                  <dt className="text-slate-600 dark:text-slate-300">{row.label}</dt>
                  <dd>
                    <GlassStatusIndicator tone={row.tone} label={String(row.value)} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            *{language === 'ru'
              ? 'Отсутствие структурного алерта не подтверждает экспериментальную безопасность.'
              : 'Absence of structural alerts does not establish experimental safety.'}
          </p>
        </GlassCard>
      </div>

      {/* Bottom: Projects & Recent Jobs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <GlassCard className="density-pad">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.dashboard.recentProjects}
            </h2>
            <button
              onClick={() => onNavigate('projects')}
              className="text-xs text-teal-600 dark:text-teal-400 hover:underline"
            >
              {language === 'ru' ? 'Все проекты' : 'Manage'}
            </button>
          </div>
          <div className="divide-y divide-slate-200/60 dark:divide-white/10">
            {projects.slice(0, 4).map((p) => (
              <button
                key={p.id}
                onClick={() => onSelectProject(p.id)}
                className="w-full text-left py-2.5 flex items-center justify-between hover:bg-white/50 dark:hover:bg-white/5 px-2 rounded-xl transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {p.name}
                    {p.id === project.id && (
                      <span className="ml-2 font-mono text-[11px] text-teal-600 dark:text-teal-400">
                        · {language === 'ru' ? 'активный' : 'active'}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {p.molecules.length} {t.common.molecules} · {p.optimizationRuns.length} runs
                  </div>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-2" />
              </button>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="density-pad">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.dashboard.recentJobs}
            </h2>
            <button
              onClick={() => onNavigate('database')}
              className="text-xs text-teal-600 dark:text-teal-400 hover:underline"
            >
              {language === 'ru' ? 'Очередь заданий' : 'Job queue'}
            </button>
          </div>
          {jobs.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {language === 'ru' ? 'Задания ещё не запускались.' : 'No computational jobs run yet.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-200/60 dark:divide-white/10">
              {jobs.slice(0, 5).map((j) => (
                <div key={j.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{j.title}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {j.type} · {j.processedItems}/{j.totalItems}
                    </div>
                  </div>
                  <GlassStatusIndicator
                    tone={
                      j.status === 'completed'
                        ? 'ok'
                        : j.status === 'failed' || j.status === 'cancelled'
                          ? 'error'
                          : 'warn'
                    }
                    label={`${j.status} (${j.progress}%)`}
                  />
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
