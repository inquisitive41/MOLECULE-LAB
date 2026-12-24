import { useEffect, useState } from 'react';
import { AlertTriangle, Box, CheckCircle2, GitCompare, PenTool, Plus, ShieldAlert, Sparkles, X, Zap } from 'lucide-react';
import type { Language, MoleculeRecord, ReviewStatus } from '../../shared/types.ts';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { Molecule2D } from './Molecule2D.tsx';

interface InspectorPanelProps {
  molecule: MoleculeRecord | null;
  language: Language;
  dark: boolean;
  isInComparison: boolean;
  onOpen2D: () => void;
  onOpen3D: () => void;
  onToggleCompare: (id: string) => void;
  onRunFFOpt: (id: string) => void;
  onOpenGeneration: () => void;
  onUpdateMeta?: (id: string, patch: { reviewStatus?: ReviewStatus; tags?: string[]; notes?: string }) => void;
}

export function InspectorPanel({
  molecule,
  language,
  dark,
  isInComparison,
  onOpen2D,
  onOpen3D,
  onToggleCompare,
  onRunFFOpt,
  onOpenGeneration,
  onUpdateMeta,
}: InspectorPanelProps) {
  const t = TRANSLATIONS[language];
  const [tagDraft, setTagDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState(molecule?.notes ?? '');

  useEffect(() => {
    setNotesDraft(molecule?.notes ?? '');
    setTagDraft('');
  }, [molecule?.id, molecule?.notes]);

  if (!molecule) {
    return (
      <aside className="hidden xl:flex flex-col w-72 shrink-0 border-l glass-surface-strong p-5 text-xs text-slate-500 dark:text-slate-400">
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">{t.inspector.title}</div>
        <p className="leading-relaxed">{t.inspector.noSelection}</p>
      </aside>
    );
  }

  const safetyText =
    molecule.toxicity.overallStatus === 'blocked'
      ? language === 'ru' ? 'Заблокировано' : 'Blocked'
      : molecule.toxicity.overallStatus === 'high_alert'
        ? language === 'ru' ? 'Высокий риск (алерт)' : 'High alert'
        : molecule.toxicity.overallStatus === 'moderate_alert'
          ? language === 'ru' ? 'Средний риск (алерт)' : 'Moderate alert'
          : language === 'ru' ? 'Нет структ. алертов*' : 'No structural alerts*';

  return (
    <aside className="hidden xl:flex flex-col w-[300px] shrink-0 border-l glass-surface-strong overflow-y-auto">
      <div className="p-4 border-b border-slate-200 dark:border-slate-800">
        <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">{t.inspector.title}</div>
        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{molecule.name}</div>
        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">{molecule.id} · {molecule.provenance.source}</div>
      </div>

      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-center bg-slate-50 dark:bg-[#0F1623]">
        <Molecule2D graph={molecule.graph} width={252} height={150} dark={dark} />
      </div>

      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">{t.inspector.valenceStatus}</span>
          {molecule.stability.isValenceValid ? (
            <span className="flex items-center gap-1 text-teal-600 dark:text-teal-400 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" /> {t.common.valid}
            </span>
          ) : (
            <span className="flex items-center gap-1 text-rose-500 font-medium">
              <AlertTriangle className="w-3.5 h-3.5" /> {t.common.invalid}
            </span>
          )}
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">{t.inspector.safetyStatus}</span>
          <span
            className={`flex items-center gap-1 font-medium ${
              molecule.toxicity.isBlocked || molecule.toxicity.overallStatus === 'high_alert'
                ? 'text-rose-500'
                : molecule.toxicity.overallStatus === 'moderate_alert'
                  ? 'text-amber-500'
                  : 'text-teal-600 dark:text-teal-400'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            {safetyText}
          </span>
        </div>
        <p className="text-[11px] text-slate-500 leading-snug mt-0.5">
          *{language === 'ru'
            ? 'Отсутствие алертов ≠ доказательство безопасности.'
            : 'Absence of alerts ≠ proof of safety.'}
        </p>
      </div>

      <div className="p-4 border-b border-slate-200 dark:border-slate-800">
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
          {[
            [t.inspector.formula, molecule.formula],
            [t.inspector.mw, `${molecule.molecularWeight.toFixed(2)} Da`],
            [t.inspector.logP, molecule.logP.toFixed(2)],
            [t.inspector.tpsa, `${molecule.tpsa.toFixed(1)} Å²`],
            [t.inspector.hbd, String(molecule.hbd)],
            [t.inspector.hba, String(molecule.hba)],
            [t.inspector.rotBonds, String(molecule.rotatableBonds)],
            [t.inspector.rings, `${molecule.ringCount} (${molecule.aromaticRingCount})`],
            [t.inspector.solubility, `${molecule.solubilityLogS.toFixed(2)}`],
            [t.inspector.qed, molecule.qedEstimate.toFixed(3)],
            [t.inspector.lipinski, molecule.lipinskiViolations === 0 ? 'Pass (0)' : `${molecule.lipinskiViolations} viol.`],
            [t.inspector.veber, molecule.veberPass ? 'Pass' : 'Fail'],
          ].map(([lbl, val]) => (
            <div key={lbl}>
              <dt className="text-[11px] text-slate-500 dark:text-slate-400">{lbl}</dt>
              <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100 font-medium">{val}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="p-4 flex flex-col gap-2">
        <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">{t.inspector.quickActions}</div>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={onOpen2D}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <PenTool className="w-3.5 h-3.5" /> 2D
          </button>
          <button
            onClick={onOpen3D}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white"
          >
            <Box className="w-3.5 h-3.5" /> 3D
          </button>
        </div>
        <button
          onClick={() => onToggleCompare(molecule.id)}
          className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border ${
            isInComparison
              ? 'border-teal-500 bg-teal-600/15 text-teal-600 dark:text-teal-300'
              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <GitCompare className="w-3.5 h-3.5" />
          {isInComparison ? t.common.inComparison : t.common.addToCompare}
        </button>
        <button
          onClick={() => onRunFFOpt(molecule.id)}
          className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Zap className="w-3.5 h-3.5" />
          {t.inspector.runFFOpt}
        </button>
        <button
          onClick={onOpenGeneration}
          className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {t.inspector.generateAnalogues}
        </button>
      </div>

      {/* Researcher Review Status, Tags & Notes */}
      {onUpdateMeta && (
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-col gap-2.5 text-xs">
          <div>
            <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
              {language === 'ru' ? 'Статус проверки' : 'Review Status'}
            </label>
            <select
              value={molecule.reviewStatus ?? 'unreviewed'}
              onChange={(e) => onUpdateMeta(molecule.id, { reviewStatus: e.target.value as ReviewStatus })}
              className="w-full px-2 py-1.5 rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700 text-xs"
            >
              <option value="unreviewed">{language === 'ru' ? 'Не проверено' : 'Unreviewed'}</option>
              <option value="review">{language === 'ru' ? 'На проверке' : 'In Review'}</option>
              <option value="priority">{language === 'ru' ? 'Приоритет' : 'Priority'}</option>
              <option value="rejected">{language === 'ru' ? 'Отклонено' : 'Rejected'}</option>
            </select>
          </div>

          <div>
            <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
              {language === 'ru' ? 'Теги' : 'Tags'}
            </label>
            <div className="flex flex-wrap gap-1 mb-1.5">
              {(molecule.tags ?? []).map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-600/15 text-teal-700 dark:text-teal-300 font-mono text-[10px]"
                >
                  {tag}
                  <button
                    onClick={() =>
                      onUpdateMeta(molecule.id, { tags: (molecule.tags ?? []).filter((x) => x !== tag) })
                    }
                    className="hover:text-rose-500"
                    title="Remove tag"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-1">
              <input
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && tagDraft.trim()) {
                    const clean = tagDraft.trim().slice(0, 24);
                    const next = [...new Set([...(molecule.tags ?? []), clean])];
                    onUpdateMeta(molecule.id, { tags: next });
                    setTagDraft('');
                  }
                }}
                placeholder={language === 'ru' ? 'Добавить тег...' : 'Add tag...'}
                className="flex-1 min-w-0 px-2 py-1 text-[11px] rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
              />
              <button
                onClick={() => {
                  if (!tagDraft.trim()) return;
                  const clean = tagDraft.trim().slice(0, 24);
                  onUpdateMeta(molecule.id, { tags: [...new Set([...(molecule.tags ?? []), clean])] });
                  setTagDraft('');
                }}
                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div>
            <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
              {language === 'ru' ? 'Заметки' : 'Notes'}
            </label>
            <textarea
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              onBlur={() => {
                if (notesDraft !== (molecule.notes ?? '')) {
                  onUpdateMeta(molecule.id, { notes: notesDraft.slice(0, 1000) });
                }
              }}
              rows={2}
              placeholder={language === 'ru' ? 'Наблюдения по структуре...' : 'Observations...'}
              className="w-full px-2 py-1.5 text-[11px] rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700 resize-none"
            />
          </div>
        </div>
      )}
    </aside>
  );
}
