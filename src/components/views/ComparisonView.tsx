import { useMemo, useState } from 'react';
import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  Legend,
} from 'recharts';
import { Download, X } from 'lucide-react';
import { computeCorrelationMatrix, exportMoleculesCsv, tanimotoSimilarity } from '../../../shared/chemEngine.ts';
import type { Language, MoleculeRecord, ProjectRecord } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';
import { Molecule2D } from '../Molecule2D.tsx';
import { GlassTabBar } from '../glass/LiquidGlass.tsx';

interface ComparisonViewProps {
  project: ProjectRecord;
  language: Language;
  dark: boolean;
  onToggleCompare: (id: string) => void;
  onSelectMolecule: (id: string) => void;
}

const RADAR_COLORS = ['#14B8A6', '#3B82F6', '#F59E0B', '#EC4899', '#A855F7'];
const CORR_KEYS = ['molecularWeight', 'logP', 'tpsa', 'hbd', 'hba', 'solubilityLogS', 'qedEstimate'];

export function ComparisonView({
  project,
  language,
  dark,
  onToggleCompare,
  onSelectMolecule,
}: ComparisonViewProps) {
  const t = TRANSLATIONS[language];
  const [viewTab, setViewTab] = useState<'compare' | 'sar'>('compare');
  const [matrixTab, setMatrixTab] = useState<'similarity' | 'correlation'>('similarity');
  const [sarRefId, setSarRefId] = useState<string>('');
  const [sarScope, setSarScope] = useState<'all' | 'selected'>('all');
  const [sarSort, setSarSort] = useState<'tc' | 'dQed' | 'dLogS' | 'dMw' | 'dLogP'>('tc');

  const selected = useMemo(
    () => project.molecules.filter((m) => project.comparisonIds.includes(m.id)),
    [project.molecules, project.comparisonIds],
  );

  const sarRefMol = useMemo(
    () =>
      project.molecules.find((m) => m.id === sarRefId) ??
      selected[0] ??
      project.molecules[0] ??
      null,
    [project.molecules, selected, sarRefId],
  );

  const sarRows = useMemo(() => {
    if (!sarRefMol) return [];
    const pool = sarScope === 'selected' && selected.length > 0 ? selected : project.molecules;
    const rows = pool.map((m) => {
      const tc = tanimotoSimilarity(sarRefMol.fingerprint, m.fingerprint);
      return {
        mol: m,
        isRef: m.id === sarRefMol.id,
        tc,
        dMw: m.molecularWeight - sarRefMol.molecularWeight,
        dLogP: m.logP - sarRefMol.logP,
        dTpsa: m.tpsa - sarRefMol.tpsa,
        dLogS: m.solubilityLogS - sarRefMol.solubilityLogS,
        dQed: m.qedEstimate - sarRefMol.qedEstimate,
        dSa: m.saEstimate - sarRefMol.saEstimate,
        dHbd: m.hbd - sarRefMol.hbd,
        dHba: m.hba - sarRefMol.hba,
      };
    });
    return rows.sort((a, b) => {
      if (a.isRef) return -1;
      if (b.isRef) return 1;
      if (sarSort === 'tc') return b.tc - a.tc;
      if (sarSort === 'dQed') return b.dQed - a.dQed;
      if (sarSort === 'dLogS') return b.dLogS - a.dLogS;
      if (sarSort === 'dMw') return a.dMw - b.dMw;
      return Math.abs(b.dLogP) - Math.abs(a.dLogP);
    });
  }, [sarRefMol, sarScope, selected, project.molecules, sarSort]);

  const handleExportSarCsv = () => {
    if (!sarRefMol || sarRows.length === 0) return;
    const rowMap = new Map(sarRows.map((r) => [r.mol.id, r]));
    const csv = exportMoleculesCsv(
      sarRows.map((r) => r.mol),
      (m) => {
        const r = rowMap.get(m.id)!;
        return {
          Ref_ID: sarRefMol.id,
          Tanimoto_vs_Ref: Number(r.tc.toFixed(3)),
          Delta_MW: Number(r.dMw.toFixed(2)),
          Delta_LogP: Number(r.dLogP.toFixed(2)),
          Delta_TPSA: Number(r.dTpsa.toFixed(1)),
          Delta_logS: Number(r.dLogS.toFixed(2)),
          Delta_QED: Number(r.dQed.toFixed(3)),
          Delta_SA: Number(r.dSa.toFixed(2)),
          Delta_HBD: r.dHbd,
          Delta_HBA: r.dHba,
        };
      },
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.id}_SAR_vs_${sarRefMol.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const fmtDelta = (val: number, digits = 2) => {
    if (Math.abs(val) < 1e-6) return '0';
    return `${val > 0 ? '+' : ''}${val.toFixed(digits)}`;
  };

  // Normalized radar data
  const radarData = useMemo(() => {
    if (selected.length === 0) return [];
    const axes: Array<{ key: keyof MoleculeRecord; label: string; max: number }> = [
      { key: 'molecularWeight', label: 'MW', max: 500 },
      { key: 'tpsa', label: 'TPSA', max: 160 },
      { key: 'logP', label: 'LogP+', max: 6 },
      { key: 'hba', label: 'HBA', max: 10 },
      { key: 'qedEstimate', label: 'QED', max: 1 },
      { key: 'rotatableBonds', label: 'RotB', max: 10 },
    ];
    return axes.map((ax) => {
      const row: Record<string, string | number> = { metric: ax.label };
      for (const m of selected.slice(0, 5)) {
        const raw = Number(m[ax.key] ?? 0);
        const norm = ax.key === 'logP' ? Math.max(0, Math.min(100, ((raw + 2) / 7) * 100)) : Math.max(0, Math.min(100, (raw / ax.max) * 100));
        row[m.name] = Number(norm.toFixed(1));
      }
      return row;
    });
  }, [selected]);

  const tanimotoMatrix = useMemo(
    () =>
      selected.map((a) =>
        selected.map((b) => tanimotoSimilarity(a.fingerprint, b.fingerprint)),
      ),
    [selected],
  );

  const corrMatrix = useMemo(
    () => computeCorrelationMatrix(selected, CORR_KEYS),
    [selected],
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {t.nav.comparison} ({selected.length})
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {language === 'ru'
              ? 'Сопоставление 2D-структур, свойств, радарного профиля, матриц Танимото/Пирсона и SAR-таблица дельт относительно эталона.'
              : 'Compare candidates side-by-side with radar profiles, Tanimoto/Pearson matrices, and a SAR delta table against any reference structure.'}
          </p>
        </div>
        <GlassTabBar
          active={viewTab}
          onChange={setViewTab}
          tabs={[
            { id: 'compare', label: language === 'ru' ? 'Сравнение' : 'Compare' },
            { id: 'sar', label: language === 'ru' ? 'SAR-анализ (Δ)' : 'SAR Analysis (Δ)' },
          ]}
        />
      </div>

      {viewTab === 'sar' && (
        <div className="flex flex-col gap-4">
          <div className="density-pad rounded-2xl glass-panel flex flex-wrap items-end gap-3 text-xs">
            <div className="min-w-[210px]">
              <label className="text-[11px] text-slate-500 block mb-1">
                {language === 'ru' ? 'Эталонная молекула (база Δ)' : 'Reference Molecule (Δ baseline)'}
              </label>
              <select
                value={sarRefMol?.id ?? ''}
                onChange={(e) => setSarRefId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
              >
                {project.molecules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.formula})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-slate-500 block mb-1">
                {language === 'ru' ? 'Серия' : 'Series scope'}
              </label>
              <select
                value={sarScope}
                onChange={(e) => setSarScope(e.target.value as 'all' | 'selected')}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
              >
                <option value="all">{language === 'ru' ? `Весь проект (${project.molecules.length})` : `Whole project (${project.molecules.length})`}</option>
                <option value="selected">{language === 'ru' ? `Выбранные (${selected.length})` : `Selected (${selected.length})`}</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-slate-500 block mb-1">
                {language === 'ru' ? 'Сортировка' : 'Sort by'}
              </label>
              <select
                value={sarSort}
                onChange={(e) => setSarSort(e.target.value as typeof sarSort)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
              >
                <option value="tc">Tanimoto (Tc)</option>
                <option value="dQed">ΔQED (max)</option>
                <option value="dLogS">ΔlogS (max)</option>
                <option value="dMw">ΔMW (min)</option>
                <option value="dLogP">|ΔLogP|</option>
              </select>
            </div>
            <button
              onClick={handleExportSarCsv}
              disabled={sarRows.length === 0}
              className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-teal-500/50 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              {language === 'ru' ? 'Экспорт SAR CSV' : 'Export SAR CSV'}
            </button>
          </div>

          <div className="rounded-2xl glass-panel overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="density-row border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                  <th className="px-3">2D</th>
                  <th className="px-3">{language === 'ru' ? 'Кандидат' : 'Candidate'}</th>
                  <th className="px-2.5 text-right font-mono">Tc</th>
                  <th className="px-2.5 text-right font-mono">ΔMW</th>
                  <th className="px-2.5 text-right font-mono">ΔLogP</th>
                  <th className="px-2.5 text-right font-mono">ΔTPSA</th>
                  <th className="px-2.5 text-right font-mono">ΔlogS</th>
                  <th className="px-2.5 text-right font-mono">ΔQED</th>
                  <th className="px-2.5 text-right font-mono">ΔSA</th>
                  <th className="px-2.5 text-right font-mono">ΔHBD/A</th>
                  <th className="px-3">{language === 'ru' ? 'Статус' : 'Safety'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                {sarRows.map((r) => (
                  <tr
                    key={r.mol.id}
                    onClick={() => onSelectMolecule(r.mol.id)}
                    className={`density-row cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      r.isRef ? 'bg-teal-500/8' : ''
                    }`}
                  >
                    <td className="px-3 w-20">
                      <Molecule2D graph={r.mol.graph} width={68} height={40} showAtomLabels={false} dark={dark} />
                    </td>
                    <td className="px-3 font-sans">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {r.mol.name} {r.isRef && <span className="font-mono text-[10px] text-teal-500">· REF</span>}
                      </div>
                      <div className="font-mono text-[10px] text-slate-500 truncate max-w-[190px]">
                        {r.mol.formula} · {r.mol.smiles}
                      </div>
                    </td>
                    <td className="px-2.5 text-right text-sky-600 dark:text-sky-400">{r.tc.toFixed(2)}</td>
                    <td className="px-2.5 text-right text-slate-700 dark:text-slate-300">{fmtDelta(r.dMw, 1)}</td>
                    <td className="px-2.5 text-right text-slate-700 dark:text-slate-300">{fmtDelta(r.dLogP, 2)}</td>
                    <td className="px-2.5 text-right text-slate-700 dark:text-slate-300">{fmtDelta(r.dTpsa, 1)}</td>
                    <td className={`px-2.5 text-right ${r.dLogS > 0.05 ? 'text-teal-600 dark:text-teal-400' : r.dLogS < -0.05 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500'}`}>
                      {fmtDelta(r.dLogS, 2)}
                    </td>
                    <td className={`px-2.5 text-right font-semibold ${r.dQed > 0.01 ? 'text-teal-600 dark:text-teal-400' : r.dQed < -0.01 ? 'text-rose-500' : 'text-slate-500'}`}>
                      {fmtDelta(r.dQed, 3)}
                    </td>
                    <td className={`px-2.5 text-right ${r.dSa < -0.05 ? 'text-teal-600 dark:text-teal-400' : r.dSa > 0.05 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500'}`}>
                      {fmtDelta(r.dSa, 2)}
                    </td>
                    <td className="px-2.5 text-right text-slate-500">
                      {fmtDelta(r.dHbd, 0)}/{fmtDelta(r.dHba, 0)}
                    </td>
                    <td className="px-3 text-[11px]">{r.mol.toxicity.overallStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {viewTab === 'compare' && (
        <>
          {/* Candidate Picker Strip */}
          <div className="density-pad rounded-2xl glass-panel">
            <div className="text-[11px] text-slate-500 mb-2">
              {language === 'ru' ? 'Переключайте молекулы для сравнения:' : 'Toggle molecules in comparison set:'}
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {project.molecules.map((m) => {
                const on = project.comparisonIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    onClick={() => onToggleCompare(m.id)}
                    className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                      on
                        ? 'border-teal-500 bg-teal-600/20 text-teal-700 dark:text-teal-200 font-medium'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {m.name}
                  </button>
                );
              })}
            </div>
          </div>

          {selected.length < 2 ? (
            <div className="density-pad rounded-2xl glass-panel py-14 text-center text-xs text-slate-500">
              {language === 'ru' ? 'Выберите минимум 2 молекулы выше.' : 'Select at least 2 molecules above.'}
            </div>
          ) : (
            <>
          {/* Side-by-side 2D cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {selected.slice(0, 10).map((m) => (
              <div key={m.id} className="p-3 rounded-2xl glass-panel flex flex-col gap-1.5">
                <div className="flex items-start justify-between gap-1">
                  <button onClick={() => onSelectMolecule(m.id)} className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate text-left hover:text-teal-500">
                    {m.name}
                  </button>
                  <button onClick={() => onToggleCompare(m.id)} className="text-slate-400 hover:text-rose-500">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-center bg-slate-50 dark:bg-[#0B101A] rounded py-1">
                  <Molecule2D graph={m.graph} width={140} height={84} dark={dark} />
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                  {m.formula} · {m.molecularWeight.toFixed(1)} Da
                </div>
              </div>
            ))}
          </div>

          {/* Radar + Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 density-pad rounded-2xl glass-panel">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                {language === 'ru' ? 'Радарный профиль (норм. 0–100)' : 'Normalized Radar Profile (0–100)'}
              </h2>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData}>
                    <PolarGrid stroke={dark ? '#334155' : '#CBD5E1'} />
                    <PolarAngleAxis dataKey="metric" tick={{ fontSize: 11, fill: dark ? '#94A3B8' : '#475569', fontFamily: 'IBM Plex Mono' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: dark ? '#0F1623' : '#FFFFFF',
                        border: `1px solid ${dark ? '#334155' : '#CBD5E1'}`,
                        fontSize: 11,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {selected.slice(0, 5).map((m, i) => (
                      <Radar
                        key={m.id}
                        name={m.name}
                        dataKey={m.name}
                        stroke={RADAR_COLORS[i % RADAR_COLORS.length]}
                        fill={RADAR_COLORS[i % RADAR_COLORS.length]}
                        fillOpacity={0.16}
                      />
                    ))}
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-7 density-pad rounded-2xl glass-panel overflow-x-auto">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {matrixTab === 'similarity'
                    ? language === 'ru' ? 'Матрица сходства Танимото (256-bit fingerprint)' : 'Tanimoto Similarity Matrix (256-bit fp)'
                    : language === 'ru' ? 'Корреляционная матрица Пирсона' : 'Pearson Correlation Matrix'}
                </h2>
                <div className="flex gap-1 p-0.5 rounded bg-slate-200/70 dark:bg-[#0B101A]">
                  <button
                    onClick={() => setMatrixTab('similarity')}
                    className={`px-2.5 py-1 text-[11px] rounded ${matrixTab === 'similarity' ? 'bg-white dark:bg-teal-600 text-slate-900 dark:text-white' : 'text-slate-500'}`}
                  >
                    Tanimoto
                  </button>
                  <button
                    onClick={() => setMatrixTab('correlation')}
                    className={`px-2.5 py-1 text-[11px] rounded ${matrixTab === 'correlation' ? 'bg-white dark:bg-teal-600 text-slate-900 dark:text-white' : 'text-slate-500'}`}
                  >
                    Pearson r
                  </button>
                </div>
              </div>

              {matrixTab === 'similarity' ? (
                <table className="w-full text-[11px] font-mono tabular-nums border-collapse">
                  <thead>
                    <tr>
                      <th className="p-1.5 text-left text-slate-500" />
                      {selected.slice(0, 8).map((m) => (
                        <th key={m.id} className="p-1.5 text-center text-slate-500 max-w-[80px] truncate">{m.name.slice(0, 8)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {selected.slice(0, 8).map((rowM, i) => (
                      <tr key={rowM.id}>
                        <td className="p-1.5 text-slate-600 dark:text-slate-300 font-sans font-medium truncate max-w-[100px]">{rowM.name}</td>
                        {selected.slice(0, 8).map((colM, j) => {
                          const v = tanimotoMatrix[i][j];
                          const alpha = Math.max(0.08, v);
                          return (
                            <td
                              key={colM.id}
                              className="p-1.5 text-center border border-slate-200/40 dark:border-slate-800"
                              style={{ backgroundColor: `rgba(20, 184, 166, ${alpha * 0.55})` }}
                            >
                              {v.toFixed(2)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-[11px] font-mono tabular-nums border-collapse">
                  <thead>
                    <tr>
                      <th className="p-1.5 text-left text-slate-500" />
                      {CORR_KEYS.map((k) => (
                        <th key={k} className="p-1.5 text-center text-slate-500">{k.replace('molecularWeight', 'MW').replace('solubilityLogS', 'logS').replace('qedEstimate', 'QED')}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {CORR_KEYS.map((rk, i) => (
                      <tr key={rk}>
                        <td className="p-1.5 text-slate-600 dark:text-slate-300 font-medium">{rk.replace('molecularWeight', 'MW').replace('solubilityLogS', 'logS').replace('qedEstimate', 'QED')}</td>
                        {CORR_KEYS.map((ck, j) => {
                          const v = corrMatrix[i][j];
                          const bg = v >= 0 ? `rgba(20, 184, 166, ${Math.abs(v) * 0.45})` : `rgba(245, 158, 11, ${Math.abs(v) * 0.45})`;
                          return (
                            <td key={ck} className="p-1.5 text-center border border-slate-200/40 dark:border-slate-800" style={{ backgroundColor: bg }}>
                              {v.toFixed(2)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Full Side-by-Side Table */}
          <div className="rounded-2xl glass-panel overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="density-row border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                  <th className="px-4">{language === 'ru' ? 'Свойство' : 'Property'}</th>
                  {selected.map((m) => (
                    <th key={m.id} className="px-4 text-right whitespace-nowrap">{m.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                {[
                  { label: 'MW (Da)', vals: selected.map((m) => m.molecularWeight.toFixed(2)), best: 'min' },
                  { label: 'LogP (est.)', vals: selected.map((m) => m.logP.toFixed(2)), best: 'none' },
                  { label: 'TPSA (Å²)', vals: selected.map((m) => m.tpsa.toFixed(1)), best: 'none' },
                  { label: 'ESOL logS', vals: selected.map((m) => m.solubilityLogS.toFixed(2)), best: 'max' },
                  { label: 'HBD', vals: selected.map((m) => String(m.hbd)), best: 'none' },
                  { label: 'HBA', vals: selected.map((m) => String(m.hba)), best: 'none' },
                  { label: 'QED (est.)', vals: selected.map((m) => m.qedEstimate.toFixed(3)), best: 'max' },
                  { label: 'SA (est.)', vals: selected.map((m) => m.saEstimate.toFixed(2)), best: 'min' },
                  { label: 'Toxicity', vals: selected.map((m) => m.toxicity.overallStatus), best: 'none' },
                ].map((row) => {
                  const nums = row.vals.map((v) => Number(v));
                  const targetVal =
                    row.best === 'max' ? Math.max(...nums) : row.best === 'min' ? Math.min(...nums) : null;
                  return (
                    <tr key={row.label} className="density-row">
                      <td className="px-4 font-sans font-medium text-slate-700 dark:text-slate-300">{row.label}</td>
                      {row.vals.map((val, idx) => {
                        const isBest = targetVal !== null && Number(val) === targetVal;
                        return (
                          <td
                            key={selected[idx].id}
                            className={`px-4 text-right ${isBest ? 'text-teal-600 dark:text-teal-400 font-semibold' : 'text-slate-700 dark:text-slate-300'}`}
                          >
                            {val}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
