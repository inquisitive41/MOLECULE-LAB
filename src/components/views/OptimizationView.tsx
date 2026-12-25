import { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Play } from 'lucide-react';
import { genId, runNSGA2Optimization } from '../../../shared/chemEngine.ts';
import { checkConstraintFeasibility } from '../../../shared/satSolver.ts';
import type {
  Language,
  OptimizationConfig,
  OptimizationObjective,
  OptimizationRunResult,
  ProjectRecord,
} from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';

interface OptimizationViewProps {
  project: ProjectRecord;
  language: Language;
  dark: boolean;
  onSaveRun: (run: OptimizationRunResult) => void;
  onSelectMolecule: (id: string) => void;
}

const OBJ_LABELS: Record<string, { en: string; ru: string }> = {
  qedEstimate: { en: 'Drug-Likeness (QED est.)', ru: 'QED (оценка)' },
  solubilityLogS: { en: 'Solubility (ESOL logS)', ru: 'Растворимость logS' },
  molecularWeight: { en: 'Molecular Weight', ru: 'Мол. масса (MW)' },
  logP: { en: 'LogP', ru: 'LogP' },
  tpsa: { en: 'TPSA (Å²)', ru: 'TPSA (Å²)' },
  saEstimate: { en: 'Synthetic Complexity', ru: 'Синт. сложность (SA)' },
  rotatableBonds: { en: 'Rotatable Bonds', ru: 'Вращ. связи' },
};

export function OptimizationView({
  project,
  language,
  dark,
  onSaveRun,
  onSelectMolecule,
}: OptimizationViewProps) {
  const t = TRANSLATIONS[language];

  const [objectives, setObjectives] = useState<OptimizationObjective[]>([
    { key: 'qedEstimate', direction: 'max', weight: 1.0 },
    { key: 'solubilityLogS', direction: 'max', weight: 0.8 },
    { key: 'saEstimate', direction: 'min', weight: 0.6 },
  ]);
  const [mwMin, setMwMin] = useState(project.targetConstraints.mwMin);
  const [mwMax, setMwMax] = useState(project.targetConstraints.mwMax);
  const [logPMin, setLogPMin] = useState(project.targetConstraints.logPMin);
  const [logPMax, setLogPMax] = useState(project.targetConstraints.logPMax);
  const [tpsaMax, setTpsaMax] = useState(project.targetConstraints.tpsaMax);
  const [generations, setGenerations] = useState(8);
  const [popSize, setPopSize] = useState(18);
  const [allowGen, setAllowGen] = useState(true);
  const [requireSafety, setRequireSafety] = useState(true);

  const [activeRun, setActiveRun] = useState<OptimizationRunResult | null>(
    project.optimizationRuns[0] ?? null,
  );
  const [axisX, setAxisX] = useState<string>('qedEstimate');
  const [axisY, setAxisY] = useState<string>('solubilityLogS');
  const [compareRunAId, setCompareRunAId] = useState<string>(project.optimizationRuns[0]?.id ?? '');
  const [compareRunBId, setCompareRunBId] = useState<string>(project.optimizationRuns[1]?.id ?? '');

  useEffect(() => {
    setMwMin(project.targetConstraints.mwMin);
    setMwMax(project.targetConstraints.mwMax);
    setLogPMin(project.targetConstraints.logPMin);
    setLogPMax(project.targetConstraints.logPMax);
    setTpsaMax(project.targetConstraints.tpsaMax);
    setActiveRun(project.optimizationRuns[0] ?? null);
    setCompareRunAId(project.optimizationRuns[0]?.id ?? '');
    setCompareRunBId(project.optimizationRuns[1]?.id ?? '');
  }, [project.id]);

  const constraintDiag = useMemo(
    () =>
      checkConstraintFeasibility(
        {
          mwMin,
          mwMax,
          logPMin,
          logPMax,
          tpsaMax,
          requireSafetyPass: requireSafety,
          allowedElements: project.allowedElements,
        },
        project.molecules,
      ),
    [mwMin, mwMax, logPMin, logPMax, tpsaMax, requireSafety, project.allowedElements, project.molecules],
  );

  const handleRun = () => {
    const config: OptimizationConfig = {
      id: genId('CFG'),
      name: `NSGA-II Run (${new Date().toLocaleTimeString()})`,
      objectives,
      constraints: [
        { key: 'molecularWeight', min: mwMin, max: mwMax, hard: true },
        { key: 'logP', min: logPMin, max: logPMax, hard: true },
        { key: 'tpsa', max: tpsaMax, hard: false },
      ],
      allowedElements: project.allowedElements,
      populationSize: popSize,
      generations,
      requireSafetyPass: requireSafety,
      seedMoleculeIds: project.molecules.slice(0, 3).map((m) => m.id),
      allowGeneration: allowGen,
    };
    const res = runNSGA2Optimization(project.molecules, config);
    setCompareRunBId(activeRun?.id ?? project.optimizationRuns[0]?.id ?? '');
    setCompareRunAId(res.id);
    setActiveRun(res);
    if (objectives.length >= 2) {
      setAxisX(objectives[0].key);
      setAxisY(objectives[1].key);
    }
    onSaveRun(res);
  };

  const runComparison = useMemo(() => {
    if (project.optimizationRuns.length < 2) return null;
    const runA = project.optimizationRuns.find((r) => r.id === compareRunAId) ?? project.optimizationRuns[0];
    const runB = project.optimizationRuns.find((r) => r.id === compareRunBId) ?? project.optimizationRuns[1];
    if (!runA || !runB || runA.id === runB.id) return null;
    const setA = new Set(runA.paretoFront.map((c) => c.molecule.canonicalSmiles || c.molecule.smiles));
    const setB = new Set(runB.paretoFront.map((c) => c.molecule.canonicalSmiles || c.molecule.smiles));
    let overlap = 0;
    for (const k of setA) if (setB.has(k)) overlap += 1;
    const bestA = runA.paretoFront[0]?.weightedScore ?? runA.allCandidates[0]?.weightedScore ?? 0;
    const bestB = runB.paretoFront[0]?.weightedScore ?? runB.allCandidates[0]?.weightedScore ?? 0;
    return { runA, runB, overlap, bestA, bestB };
  }, [project.optimizationRuns, compareRunAId, compareRunBId]);

  const paretoPoints = useMemo(() => {
    if (!activeRun) return { optimal: [], dominated: [] };
    const toPt = (c: (typeof activeRun.allCandidates)[0]) => ({
      id: c.moleculeId,
      name: c.molecule.name,
      x: Number(c.molecule[axisX as keyof typeof c.molecule] ?? c.objectiveValues[axisX] ?? 0),
      y: Number(c.molecule[axisY as keyof typeof c.molecule] ?? c.objectiveValues[axisY] ?? 0),
      score: c.weightedScore,
      rank: c.paretoRank,
    });
    return {
      optimal: activeRun.allCandidates.filter((c) => c.paretoRank === 0 && c.hardViolationCount === 0).map(toPt),
      dominated: activeRun.allCandidates.filter((c) => c.paretoRank > 0 || c.hardViolationCount > 0).map(toPt),
    };
  }, [activeRun, axisX, axisY]);

  const updateObj = (idx: number, patch: Partial<OptimizationObjective>) => {
    setObjectives((prev) => prev.map((o, i) => (i === idx ? { ...o, ...patch } : o)));
  };

  const axisColor = dark ? '#64748B' : '#94A3B8';
  const gridColor = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';
  const tooltipStyle = {
    backgroundColor: dark ? '#0F1623' : '#FFFFFF',
    border: `1px solid ${dark ? '#334155' : '#CBD5E1'}`,
    borderRadius: 6,
    fontSize: 12,
    color: dark ? '#E2E8F0' : '#0F172A',
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{t.nav.optimization}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
            min/max F(x) = ({objectives.map((o) => `${o.direction}(${o.key})`).join(', ')})  s.t.  gᵢ(x) ≤ 0
          </p>
        </div>
        <button
          onClick={handleRun}
          className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white"
        >
          <Play className="w-3.5 h-3.5" />
          {language === 'ru' ? 'Запустить NSGA-II' : 'Run NSGA-II'}
        </button>
      </div>

      {/* Config Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 density-pad rounded-2xl glass-panel flex flex-col gap-2.5">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {language === 'ru' ? 'Целевые функции F(x)' : 'Objective Functions F(x)'}
          </div>
          {objectives.map((obj, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
              <select
                value={obj.key}
                onChange={(e) => updateObj(idx, { key: e.target.value as OptimizationObjective['key'] })}
                className="col-span-6 px-2 py-1.5 rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
              >
                {Object.entries(OBJ_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>{language === 'ru' ? l.ru : l.en}</option>
                ))}
              </select>
              <select
                value={obj.direction}
                onChange={(e) => updateObj(idx, { direction: e.target.value as 'min' | 'max' })}
                className="col-span-3 px-2 py-1.5 font-mono rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
              >
                <option value="max">max</option>
                <option value="min">min</option>
              </select>
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="5"
                value={obj.weight}
                onChange={(e) => updateObj(idx, { weight: Number(e.target.value) })}
                className="col-span-3 px-2 py-1.5 font-mono rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
                title="Weight"
              />
            </div>
          ))}
        </div>

        <div className="lg:col-span-6 density-pad rounded-2xl glass-panel flex flex-col gap-2.5">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            {language === 'ru' ? 'Ограничения gᵢ(x) ≤ 0 и параметры' : 'Constraints gᵢ(x) ≤ 0 & Parameters'}
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-xs">
            <div><label className="text-[10px] text-slate-500">MW min</label><input type="number" value={mwMin} onChange={(e) => setMwMin(Number(e.target.value))} className="w-full px-2 py-1 font-mono rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" /></div>
            <div><label className="text-[10px] text-slate-500">MW max</label><input type="number" value={mwMax} onChange={(e) => setMwMax(Number(e.target.value))} className="w-full px-2 py-1 font-mono rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" /></div>
            <div><label className="text-[10px] text-slate-500">LogP min</label><input type="number" step="0.5" value={logPMin} onChange={(e) => setLogPMin(Number(e.target.value))} className="w-full px-2 py-1 font-mono rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" /></div>
            <div><label className="text-[10px] text-slate-500">LogP max</label><input type="number" step="0.5" value={logPMax} onChange={(e) => setLogPMax(Number(e.target.value))} className="w-full px-2 py-1 font-mono rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" /></div>
            <div><label className="text-[10px] text-slate-500">TPSA max</label><input type="number" value={tpsaMax} onChange={(e) => setTpsaMax(Number(e.target.value))} className="w-full px-2 py-1 font-mono rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" /></div>
            <div><label className="text-[10px] text-slate-500">Gens</label><input type="number" min={2} max={20} value={generations} onChange={(e) => setGenerations(Number(e.target.value))} className="w-full px-2 py-1 font-mono rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" /></div>
          </div>
          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-600 dark:text-slate-300">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={allowGen} onChange={(e) => setAllowGen(e.target.checked)} className="accent-teal-600" />
              {language === 'ru' ? 'Расширять пул аналогами' : 'Expand pool via generation'}
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={requireSafety} onChange={(e) => setRequireSafety(e.target.checked)} className="accent-teal-600" />
              {language === 'ru' ? 'Жёсткий фильтр безопасности' : 'Hard safety gate'}
            </label>
            <label className="flex items-center gap-1.5 font-mono text-[11px]">
              Pop:
              <input type="number" min={6} max={60} value={popSize} onChange={(e) => setPopSize(Number(e.target.value))} className="w-14 px-1.5 py-0.5 rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
            </label>
          </div>
        </div>
      </div>

      {/* SAT Constraint Feasibility & Conflict Diagnostic */}
      <div
        className={`px-3.5 py-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
          constraintDiag.feasible
            ? 'border-teal-500/30 bg-teal-500/5 text-slate-700 dark:text-slate-200'
            : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
        }`}
      >
        <div className="flex items-start gap-2">
          {constraintDiag.feasible ? (
            <CheckCircle2 className="w-4 h-4 text-teal-500 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          )}
          <div>
            {constraintDiag.feasible ? (
              <span>
                {language === 'ru'
                  ? `SAT-проверка ограничений пройдена: совместимых структур в пуле — ${constraintDiag.matchingCount} из ${project.molecules.length}.`
                  : `SAT constraint check passed: ${constraintDiag.matchingCount} of ${project.molecules.length} pool structures satisfy all rules.`}
              </span>
            ) : (
              <div>
                <span className="font-semibold">
                  {constraintDiag.reason === 'logical_contradiction'
                    ? language === 'ru'
                      ? 'Логическое противоречие в ограничениях (UNSAT): '
                      : 'Logical contradiction in constraints (UNSAT): '
                    : language === 'ru'
                      ? 'Нет допустимых структур в пуле — конфликтующее ядро правил (UNSAT core): '
                      : 'No feasible structures in pool — minimal conflicting rule core (UNSAT core): '}
                </span>
                <span className="font-mono text-[11px]">{constraintDiag.conflictCore.join(' ∧ ')}</span>
              </div>
            )}
          </div>
        </div>
        <span className="font-mono text-[11px] opacity-75 tabular-nums">
          {constraintDiag.status.toUpperCase()} · {constraintDiag.durationMs} ms
        </span>
      </div>

      {/* Results */}
      {activeRun ? (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { l: language === 'ru' ? 'Оценено кандидатов' : 'Evaluated', v: activeRun.totalEvaluated },
              { l: language === 'ru' ? 'Допустимых (feasible)' : 'Feasible', v: activeRun.feasibleCount },
              { l: language === 'ru' ? 'Фронт Парето (ранг 0)' : 'Pareto Front (rank 0)', v: activeRun.paretoFront.length },
              { l: language === 'ru' ? 'Время расчёта' : 'Runtime', v: `${activeRun.durationMs} ms` },
            ].map((s) => (
              <div key={s.l} className="p-3 rounded-2xl glass-card">
                <div className="text-[11px] text-slate-500">{s.l}</div>
                <div className="text-xl font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-50 mt-0.5">{s.v}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Pareto Scatter Plot */}
            <div className="lg:col-span-7 density-pad rounded-2xl glass-panel">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {language === 'ru' ? 'Фронт Парето (компромисс критериев)' : 'Pareto Front Trade-Off'}
                </h2>
                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <select value={axisX} onChange={(e) => setAxisX(e.target.value)} className="px-2 py-1 rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700">
                    {Object.keys(OBJ_LABELS).map((k) => <option key={k} value={k}>X: {k}</option>)}
                  </select>
                  <select value={axisY} onChange={(e) => setAxisY(e.target.value)} className="px-2 py-1 rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700">
                    {Object.keys(OBJ_LABELS).map((k) => <option key={k} value={k}>Y: {k}</option>)}
                  </select>
                </div>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart>
                    <CartesianGrid stroke={gridColor} strokeDasharray="3 3" />
                    <XAxis type="number" dataKey="x" name={axisX} stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                    <YAxis type="number" dataKey="y" name={axisY} stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                    <ZAxis type="number" dataKey="score" range={[50, 140]} />
                    <Tooltip contentStyle={tooltipStyle} labelFormatter={(_, p) => p?.[0]?.payload?.name ?? ''} />
                    <Scatter
                      name="Dominated / Violated"
                      data={paretoPoints.dominated}
                      fill="#64748B"
                      fillOpacity={0.55}
                      onClick={(pt) => pt?.payload?.id && onSelectMolecule(pt.payload.id)}
                    />
                    <Scatter
                      name="Pareto Optimal (Rank 0)"
                      data={paretoPoints.optimal}
                      fill="#14B8A6"
                      onClick={(pt) => pt?.payload?.id && onSelectMolecule(pt.payload.id)}
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Convergence & Sensitivity */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              <div className="density-pad rounded-2xl glass-panel">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  {language === 'ru' ? 'Динамика по поколениям' : 'Generation Progress'}
                </h2>
                <div className="h-36">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activeRun.generationHistory}>
                      <CartesianGrid stroke={gridColor} strokeDasharray="3 3" />
                      <XAxis dataKey="generation" stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                      <YAxis stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Line type="monotone" dataKey="bestWeighted" name="Best" stroke="#14B8A6" strokeWidth={2} dot={{ r: 2 }} />
                      <Line type="monotone" dataKey="feasibleRatio" name="Feasible %" stroke="#F59E0B" strokeWidth={2} dot={{ r: 2 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="density-pad rounded-2xl glass-panel">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  {language === 'ru' ? 'Анализ чувствительности (r с рангом)' : 'Sensitivity Analysis (r vs score)'}
                </h2>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs font-mono">
                  {activeRun.sensitivity.map((s) => (
                    <div key={s.objectiveKey} className="flex items-center justify-between py-1.5">
                      <span className="text-slate-600 dark:text-slate-300">{s.objectiveKey}</span>
                      <span className={s.correlationWithRank >= 0 ? 'text-teal-500' : 'text-amber-500'}>
                        r = {s.correlationWithRank >= 0 ? `+${s.correlationWithRank}` : s.correlationWithRank}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Ranked Candidates Table with 6 Categories */}
          <div className="rounded-2xl glass-panel overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="density-row border-b border-slate-200/60 dark:border-white/10 text-left text-slate-500">
                  <th className="px-3">Rank</th>
                  <th className="px-3">{language === 'ru' ? 'Кандидат' : 'Candidate'}</th>
                  <th className="px-3 text-right">Pareto</th>
                  <th className="px-3 text-right">Crowd</th>
                  <th className="px-3 text-right">Opt.</th>
                  <th className="px-3 text-right">MW</th>
                  <th className="px-3 text-right">LogP</th>
                  <th className="px-3 text-right">QED</th>
                  <th className="px-3 text-right">logS</th>
                  <th className="px-3 text-right">SA</th>
                  <th className="px-3">{language === 'ru' ? 'Ограничения / Статус' : 'Constraints / Data'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {activeRun.allCandidates.slice(0, 25).map((c, idx) => (
                  <tr
                    key={c.moleculeId}
                    onClick={() => onSelectMolecule(c.moleculeId)}
                    className="density-row cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-3 font-mono text-slate-500">#{idx + 1}</td>
                    <td className="px-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{c.molecule.name}</div>
                      <div className="text-[11px] font-mono text-slate-500">{c.molecule.formula}</div>
                    </td>
                    <td className={`px-3 text-right font-mono font-semibold ${c.paretoRank === 0 ? 'text-teal-500' : 'text-slate-400'}`}>
                      F{c.paretoRank}
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums text-slate-500">
                      {c.crowdingDistance >= 9999 ? '∞' : c.crowdingDistance.toFixed(2)}
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums font-semibold">{c.weightedScore.toFixed(1)}</td>
                    <td className="px-3 text-right font-mono tabular-nums">{c.molecule.molecularWeight.toFixed(1)}</td>
                    <td className="px-3 text-right font-mono tabular-nums">{c.molecule.logP.toFixed(2)}</td>
                    <td className="px-3 text-right font-mono tabular-nums">{c.molecule.qedEstimate.toFixed(3)}</td>
                    <td className="px-3 text-right font-mono tabular-nums">{c.molecule.solubilityLogS.toFixed(2)}</td>
                    <td className="px-3 text-right font-mono tabular-nums">{c.molecule.saEstimate.toFixed(2)}</td>
                    <td className="px-3 text-[11px]">
                      {c.constraintViolations.length > 0 ? (
                        <span className="text-rose-500 font-mono">{c.constraintViolations[0]}</span>
                      ) : (
                        <span className="text-teal-600 dark:text-teal-400 font-mono">Feasible · {c.dataStatus}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Run History & Side-by-Side Comparison */}
          {project.optimizationRuns.length >= 2 && (
            <div className="density-pad rounded-2xl glass-panel flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {language === 'ru' ? 'Сравнение двух запусков NSGA-II' : 'Compare Two NSGA-II Runs'}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <select
                    value={compareRunAId || project.optimizationRuns[0]?.id}
                    onChange={(e) => setCompareRunAId(e.target.value)}
                    className="px-2 py-1 rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
                  >
                    {project.optimizationRuns.map((r) => (
                      <option key={r.id} value={r.id}>A: {r.config.name} ({r.totalEvaluated})</option>
                    ))}
                  </select>
                  <select
                    value={compareRunBId || project.optimizationRuns[1]?.id}
                    onChange={(e) => setCompareRunBId(e.target.value)}
                    className="px-2 py-1 rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
                  >
                    {project.optimizationRuns.map((r) => (
                      <option key={r.id} value={r.id}>B: {r.config.name} ({r.totalEvaluated})</option>
                    ))}
                  </select>
                </div>
              </div>
              {runComparison && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200/60 dark:border-white/10 text-left text-slate-500">
                        <th className="py-1.5 pr-3">{language === 'ru' ? 'Метрика' : 'Metric'}</th>
                        <th className="py-1.5 px-3 text-right font-mono">Run A</th>
                        <th className="py-1.5 px-3 text-right font-mono">Run B</th>
                        <th className="py-1.5 pl-3 text-right font-mono">Δ (A−B)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/40 dark:divide-white/5 font-mono tabular-nums">
                      <tr>
                        <td className="py-1.5 pr-3 font-sans">{language === 'ru' ? 'Оценено кандидатов' : 'Evaluated'}</td>
                        <td className="py-1.5 px-3 text-right">{runComparison.runA.totalEvaluated}</td>
                        <td className="py-1.5 px-3 text-right">{runComparison.runB.totalEvaluated}</td>
                        <td className="py-1.5 pl-3 text-right text-slate-500">{runComparison.runA.totalEvaluated - runComparison.runB.totalEvaluated}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-3 font-sans">{language === 'ru' ? 'Допустимых (feasible)' : 'Feasible'}</td>
                        <td className="py-1.5 px-3 text-right">{runComparison.runA.feasibleCount}</td>
                        <td className="py-1.5 px-3 text-right">{runComparison.runB.feasibleCount}</td>
                        <td className="py-1.5 pl-3 text-right text-slate-500">{runComparison.runA.feasibleCount - runComparison.runB.feasibleCount}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-3 font-sans">{language === 'ru' ? 'Размер фронта Парето' : 'Pareto Front Size'}</td>
                        <td className="py-1.5 px-3 text-right text-teal-500 font-semibold">{runComparison.runA.paretoFront.length}</td>
                        <td className="py-1.5 px-3 text-right text-teal-500 font-semibold">{runComparison.runB.paretoFront.length}</td>
                        <td className="py-1.5 pl-3 text-right text-slate-500">{runComparison.runA.paretoFront.length - runComparison.runB.paretoFront.length}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-3 font-sans">{language === 'ru' ? 'Лучший Opt. Score' : 'Best Weighted Score'}</td>
                        <td className="py-1.5 px-3 text-right">{runComparison.bestA.toFixed(2)}</td>
                        <td className="py-1.5 px-3 text-right">{runComparison.bestB.toFixed(2)}</td>
                        <td className="py-1.5 pl-3 text-right text-slate-500">{(runComparison.bestA - runComparison.bestB).toFixed(2)}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-3 font-sans">{language === 'ru' ? 'Время расчёта (мс)' : 'Runtime (ms)'}</td>
                        <td className="py-1.5 px-3 text-right">{runComparison.runA.durationMs}</td>
                        <td className="py-1.5 px-3 text-right">{runComparison.runB.durationMs}</td>
                        <td className="py-1.5 pl-3 text-right text-slate-500">{runComparison.runA.durationMs - runComparison.runB.durationMs}</td>
                      </tr>
                      <tr>
                        <td className="py-1.5 pr-3 font-sans">{language === 'ru' ? 'Пересечение фронтов Парето' : 'Pareto Overlap'}</td>
                        <td colSpan={3} className="py-1.5 px-3 text-right text-teal-600 dark:text-teal-400">
                          {runComparison.overlap} {language === 'ru' ? 'общих структур' : 'shared structures'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="density-pad rounded-2xl glass-panel text-center py-12 text-xs text-slate-500">
          {t.dashboard.noOptYet}
        </div>
      )}
    </div>
  );
}
