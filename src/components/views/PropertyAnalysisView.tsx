import { useState } from 'react';
import type { Language, MoleculeRecord } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';

interface PropertyAnalysisViewProps {
  molecule: MoleculeRecord | null;
  language: Language;
}

export function PropertyAnalysisView({ molecule, language }: PropertyAnalysisViewProps) {
  const t = TRANSLATIONS[language];
  const [cat, setCat] = useState<'all' | 'physicochemical' | 'structural' | 'electronic' | 'thermodynamic'>('all');

  if (!molecule) {
    return (
      <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
        {t.common.selectMolecule}
      </div>
    );
  }

  const rows = molecule.properties.filter((p) => cat === 'all' || p.category === cat);

  const statusLabel = (s: string) => {
    switch (s) {
      case 'calculated': return t.common.calculated;
      case 'estimated': return t.common.estimated;
      case 'external_api': return t.common.externalApi;
      case 'not_computed': return t.common.notComputed;
      default: return t.common.insufficientData;
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          {t.nav.properties} — {molecule.name}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {language === 'ru'
            ? 'Каждая характеристика сопровождается методом вычисления, источником данных, типом модели и неопределённостью. Квантово-химические величины не подменяются эвристиками.'
            : 'Every descriptor explicitly documents method, data source, model type, and uncertainty. Quantum-mechanical values are never replaced by heuristics.'}
        </p>
      </div>

      {molecule.qmResults && (
        <div className="px-3.5 py-2.5 rounded-xl border border-sky-500/40 bg-sky-500/10 text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-sky-700 dark:text-sky-300">
            {language === 'ru'
              ? `Импортированы внешние QM-данные (${molecule.qmResults.engine.toUpperCase()}): ${molecule.qmResults.filename}`
              : `External QM data imported (${molecule.qmResults.engine.toUpperCase()}): ${molecule.qmResults.filename}`}
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {molecule.qmResults.matchedFields.join(', ')}
          </span>
        </div>
      )}

      {/* Category Filter */}
      <div className="flex flex-wrap gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#111827] border border-slate-300/60 dark:border-slate-800 w-fit">
        {(
          [
            ['all', language === 'ru' ? 'Все' : 'All'],
            ['physicochemical', language === 'ru' ? 'Физико-химические' : 'Physicochemical'],
            ['structural', language === 'ru' ? 'Структурные' : 'Structural'],
            ['electronic', language === 'ru' ? 'Электронные (QM)' : 'Electronic (QM)'],
            ['thermodynamic', language === 'ru' ? 'Термодинамика' : 'Thermodynamic'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            onClick={() => setCat(k)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              cat === k
                ? 'bg-white dark:bg-teal-600 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      <div className="rounded-2xl glass-panel overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="density-row border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
              <th className="px-4">{language === 'ru' ? 'Параметр' : 'Property'}</th>
              <th className="px-4 text-right">{t.common.value}</th>
              <th className="px-4">{t.common.unit}</th>
              <th className="px-4">{t.common.method}</th>
              <th className="px-4">{t.common.source}</th>
              <th className="px-4">{t.common.uncertainty}</th>
              <th className="px-4">{t.common.status}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {rows.map((p) => (
              <tr key={p.key} className="density-row hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="px-4 font-medium text-slate-900 dark:text-slate-100">
                  {language === 'ru' ? p.labelRu : p.labelEn}
                </td>
                <td className="px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-50">
                  {p.value === null ? '—' : String(p.value)}
                </td>
                <td className="px-4 font-mono text-slate-500">{p.unit}</td>
                <td className="px-4 text-slate-600 dark:text-slate-300 max-w-xs">{p.method}</td>
                <td className="px-4 font-mono text-[11px] text-slate-500">{p.source}</td>
                <td className="px-4 font-mono text-[11px] text-slate-500">{p.uncertainty}</td>
                <td className="px-4 font-mono text-[11px] whitespace-nowrap">
                  <span
                    className={
                      p.status === 'calculated'
                        ? 'text-teal-600 dark:text-teal-400'
                        : p.status === 'external_api'
                          ? 'text-sky-600 dark:text-sky-400'
                          : p.status === 'estimated'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-400'
                    }
                  >
                    {statusLabel(p.status)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
