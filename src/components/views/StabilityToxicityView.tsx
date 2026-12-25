import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, Info, Loader2, ShieldAlert, Zap } from 'lucide-react';
import { kekulizeGraph } from '../../../shared/satSolver.ts';
import type { BioAssaySummary, Language, MoleculeRecord } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';

interface StabilityToxicityViewProps {
  molecule: MoleculeRecord | null;
  language: Language;
  onRunFFOpt: (id: string) => void;
}

const AXIS_NAMES: Record<string, { en: string; ru: string }> = {
  chemical: { en: 'Chemical Stability', ru: 'Химическая стабильность' },
  conformational: { en: 'Conformational Stability', ru: 'Конформационная стабильность' },
  geometric: { en: 'Geometric Stability (3D)', ru: 'Геометрическая стабильность (3D)' },
  thermal: { en: 'Thermal Stability', ru: 'Термическая стабильность' },
  kinetic: { en: 'Kinetic Stability', ru: 'Кинетическая стабильность' },
};

function extractDefaultCid(mol: MoleculeRecord | null): string {
  if (!mol) return '';
  const ext = mol.provenance.externalId ?? '';
  const m1 = ext.match(/CID[:\s-]*(\d+)/i);
  if (m1) return m1[1];
  const m2 = mol.id.match(/^(?:REF|PC)-(\d+)$/i);
  if (m2) return m2[1];
  return '';
}

export function StabilityToxicityView({ molecule, language, onRunFFOpt }: StabilityToxicityViewProps) {
  const t = TRANSLATIONS[language];
  const [cidInput, setCidInput] = useState(() => extractDefaultCid(molecule));
  const [assayLoading, setAssayLoading] = useState(false);
  const [assayError, setAssayError] = useState('');
  const [assayData, setAssayData] = useState<BioAssaySummary | null>(null);

  useEffect(() => {
    setCidInput(extractDefaultCid(molecule));
    setAssayData(null);
    setAssayError('');
  }, [molecule?.id]);

  const kekule = useMemo(() => {
    if (!molecule) return null;
    return kekulizeGraph(molecule.graph);
  }, [molecule?.id, molecule?.graph]);

  const fetchBioAssay = async () => {
    const cid = cidInput.trim();
    if (!/^\d{1,12}$/.test(cid)) {
      setAssayError(language === 'ru' ? 'Введите числовой PubChem CID.' : 'Enter a valid numeric PubChem CID.');
      return;
    }
    setAssayLoading(true);
    setAssayError('');
    setAssayData(null);
    try {
      const res = await fetch(`/api/v1/pubchem/bioassay?cid=${encodeURIComponent(cid)}`);
      const data = await res.json();
      if (!res.ok) {
        setAssayError(data.error || `HTTP ${res.status}`);
      } else {
        setAssayData(data as BioAssaySummary);
      }
    } catch (err) {
      setAssayError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setAssayLoading(false);
    }
  };

  if (!molecule) {
    return <div className="p-10 text-center text-sm text-slate-500">{t.common.selectMolecule}</div>;
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {t.nav.stability} — {molecule.name}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {language === 'ru'
              ? 'Раздельная оценка 5 осей стабильности и токсикологический скрининг структурных предупреждений. Отсутствие данных не является доказательством безопасности.'
              : 'Distinct evaluation across 5 stability axes plus structural toxicity screening. Missing data is never treated as proof of safety.'}
          </p>
        </div>
        <button
          onClick={() => onRunFFOpt(molecule.id)}
          className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white"
        >
          <Zap className="w-3.5 h-3.5" />
          {t.inspector.runFFOpt}
        </button>
      </div>

      {/* Blocked Banner */}
      {molecule.toxicity.isBlocked && (
        <div className="p-4 rounded-lg border border-rose-500/60 bg-rose-500/10 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
          <div className="text-xs text-rose-200">
            <div className="font-semibold text-rose-500 mb-1">
              {language === 'ru' ? 'Соединение заблокировано политикой безопасности' : 'Compound Blocked by Safety Policy'}
            </div>
            <p className="text-slate-700 dark:text-slate-200">{molecule.toxicity.blockReason}</p>
          </div>
        </div>
      )}

      {/* 5 Separate Stability Axes (NEVER collapsed into one score) */}
      <section>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
          {language === 'ru' ? 'Оценка стабильности по осям' : 'Multi-Axis Stability Assessment'}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {molecule.stability.axes.map((ax) => {
            const label = language === 'ru' ? AXIS_NAMES[ax.axis]?.ru : AXIS_NAMES[ax.axis]?.en;
            const statusColor =
              ax.status === 'favorable'
                ? 'text-teal-600 dark:text-teal-400'
                : ax.status === 'caution'
                  ? 'text-amber-500'
                  : ax.status === 'warning' || ax.status === 'invalid'
                    ? 'text-rose-500'
                    : 'text-slate-400';

            return (
              <div
                key={ax.axis}
                className="density-pad rounded-2xl glass-panel flex flex-col gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">{label}</span>
                  <span className={`text-[11px] font-mono font-medium ${statusColor}`}>{ax.status}</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {language === 'ru' ? ax.summaryRu : ax.summaryEn}
                </p>
                <div className="flex flex-wrap gap-4 pt-2 mt-auto border-t border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums">
                  {ax.metrics.map((mt) => (
                    <span key={mt.label} className="text-slate-500 dark:text-slate-400">
                      {mt.label}: <strong className="text-slate-900 dark:text-slate-100">{mt.value}{mt.unit ? ` ${mt.unit}` : ''}</strong>
                    </span>
                  ))}
                </div>
                {ax.alerts.length > 0 && (
                  <ul className="text-[11px] text-amber-500 space-y-0.5 pt-1">
                    {ax.alerts.map((al) => (
                      <li key={al}>• {al}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>

        {/* SAT-Based Aromatic Kekulization Check */}
        {kekule && kekule.status !== 'not_applicable' && (
          <div className="mt-3 p-3.5 rounded-2xl glass-panel flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              {kekule.satisfiable ? (
                <CheckCircle2 className="w-4 h-4 text-teal-500 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
              )}
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {language === 'ru'
                    ? 'SAT-кекулизация ароматической системы'
                    : 'SAT Aromatic Kekulization Check'}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {kekule.satisfiable
                    ? language === 'ru'
                      ? `Подтверждено точное чередование связей: ${kekule.assignedDoubleBonds} двойных, ${kekule.assignedSingleBonds} одинарных (из ${kekule.aromaticBondCount} аромат.).`
                      : `Exact alternating assignment verified: ${kekule.assignedDoubleBonds} double, ${kekule.assignedSingleBonds} single (of ${kekule.aromaticBondCount} aromatic bonds).`
                    : kekule.status === 'unsat'
                      ? language === 'ru'
                        ? `Невозможно расставить чередующиеся связи для текущей валентности (конфликт: ${kekule.conflictingAtomIds.join(', ') || 'ароматический цикл'}).`
                        : `No valid Kekule assignment satisfies valence constraints (conflict: ${kekule.conflictingAtomIds.join(', ') || 'aromatic ring'}).`
                      : language === 'ru'
                        ? 'Достигнут лимит шагов решателя (status: unknown).'
                        : 'Solver step budget reached (status: unknown).'}
                </p>
              </div>
            </div>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {kekule.status.toUpperCase()} · {kekule.durationMs} ms
            </span>
          </div>
        )}
      </section>

      {/* Toxicity Endpoints & Alerts */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl glass-panel overflow-x-auto">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {language === 'ru' ? 'Токсикологические конечные точки' : 'Toxicological Endpoints'}
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="density-row border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                <th className="px-4">{language === 'ru' ? 'Категория' : 'Endpoint'}</th>
                <th className="px-4">{t.common.status}</th>
                <th className="px-4">{t.common.uncertainty}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {molecule.toxicity.endpoints.map((ep) => (
                <tr key={ep.endpoint} className="density-row">
                  <td className="px-4">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {language === 'ru' ? ep.labelRu : ep.labelEn}
                    </div>
                    <div className="text-[11px] text-slate-500">{ep.source}</div>
                  </td>
                  <td className="px-4 whitespace-nowrap font-mono text-[11px]">
                    {ep.status === 'alert_detected' ? (
                      <span className="flex items-center gap-1 text-amber-500">
                        <AlertTriangle className="w-3.5 h-3.5" /> alert_detected
                      </span>
                    ) : ep.status === 'no_structural_alert' ? (
                      <span className="flex items-center gap-1 text-teal-600 dark:text-teal-400">
                        <CheckCircle2 className="w-3.5 h-3.5" /> no_structural_alert
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-slate-400">
                        <Info className="w-3.5 h-3.5" /> {t.common.insufficientData}
                      </span>
                    )}
                  </td>
                  <td className="px-4 text-[11px] text-slate-500">{ep.uncertainty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-5 density-pad rounded-2xl glass-panel flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {language === 'ru' ? 'Обнаруженные предупреждения' : 'Detected Structural Alerts'} ({molecule.toxicity.alerts.length})
          </h3>
          {molecule.toxicity.alerts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'ru'
                ? 'Правила структурного скрининга (PAINS / Brenk / Ames / dual-use) не выявили предупреждений.'
                : 'No structural warnings triggered by graph alert rules (PAINS / Brenk / Ames / dual-use).'}
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {molecule.toxicity.alerts.map((al) => (
                <div key={al.code} className="p-3 rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-900 dark:text-slate-100">
                      {language === 'ru' ? al.titleRu : al.titleEn}
                    </span>
                    <span className={`font-mono text-[11px] ${al.severity === 'block' || al.severity === 'high' ? 'text-rose-500' : 'text-amber-500'}`}>
                      {al.code} · {al.severity}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {language === 'ru' ? al.descriptionRu : al.descriptionEn}
                  </p>
                </div>
              ))}
            </div>
          )}
          <div className="mt-auto pt-3 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 leading-relaxed">
            {language === 'ru' ? molecule.toxicity.disclaimerRu : molecule.toxicity.disclaimerEn}
          </div>
        </div>
      </section>

      {/* Live Experimental PubChem BioAssay Lookup */}
      <section className="density-pad rounded-2xl glass-panel flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Database className="w-4 h-4 text-teal-500" />
              {language === 'ru' ? 'Экспериментальные данные PubChem BioAssay' : 'Live PubChem BioAssay Summary'}
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {language === 'ru'
                ? 'Прямой запрос к NCBI PubChem PUG REST (assaysummary). Данные не подменяются оценками.'
                : 'Direct live query to NCBI PubChem PUG REST (assaysummary). Experimental counts are never fabricated.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              value={cidInput}
              onChange={(e) => setCidInput(e.target.value)}
              placeholder="CID (e.g. 2244)"
              className="w-32 px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
            />
            <button
              onClick={fetchBioAssay}
              disabled={assayLoading || !cidInput.trim()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-40"
            >
              {assayLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {language === 'ru' ? 'Загрузить BioAssay' : 'Fetch BioAssay'}
            </button>
          </div>
        </div>

        {assayError && (
          <div className="p-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-500">
            {assayError}
          </div>
        )}

        {assayData && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
              <div className="p-2.5 rounded-xl glass-subtle">
                <div className="text-[10px] text-slate-500">Total Assays</div>
                <div className="text-base font-semibold">{assayData.totalAssays}</div>
              </div>
              <div className="p-2.5 rounded-xl glass-subtle">
                <div className="text-[10px] text-amber-500">Active</div>
                <div className="text-base font-semibold text-amber-500">{assayData.active}</div>
              </div>
              <div className="p-2.5 rounded-xl glass-subtle">
                <div className="text-[10px] text-teal-500">Inactive</div>
                <div className="text-base font-semibold text-teal-500">{assayData.inactive}</div>
              </div>
              <div className="p-2.5 rounded-xl glass-subtle">
                <div className="text-[10px] text-slate-500">Inconclusive</div>
                <div className="text-base font-semibold">{assayData.inconclusive}</div>
              </div>
              <div className="p-2.5 rounded-xl glass-subtle">
                <div className="text-[10px] text-slate-500">Unspecified</div>
                <div className="text-base font-semibold">{assayData.unspecified}</div>
              </div>
            </div>
            {assayData.sampleAssays.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/60 dark:border-white/10 text-left text-slate-500">
                      <th className="py-1.5 pr-3 font-mono">AID</th>
                      <th className="py-1.5 px-3">{language === 'ru' ? 'Название испытания' : 'Assay Name'}</th>
                      <th className="py-1.5 px-3">{language === 'ru' ? 'Результат' : 'Outcome'}</th>
                      <th className="py-1.5 pl-3 text-right font-mono">{language === 'ru' ? 'Активность' : 'Activity'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/40 dark:divide-white/5">
                    {assayData.sampleAssays.map((row) => (
                      <tr key={row.aid}>
                        <td className="py-1.5 pr-3 font-mono text-slate-500">{row.aid}</td>
                        <td className="py-1.5 px-3 truncate max-w-md">{row.name}</td>
                        <td className={`py-1.5 px-3 font-mono text-[11px] ${row.outcome.toLowerCase() === 'active' ? 'text-amber-500' : row.outcome.toLowerCase() === 'inactive' ? 'text-teal-500' : 'text-slate-400'}`}>
                          {row.outcome}
                        </td>
                        <td className="py-1.5 pl-3 text-right font-mono text-[11px] text-slate-500">
                          {row.activityValue ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="text-[11px] font-mono text-slate-500">
              {assayData.source} · CID {assayData.cid}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
