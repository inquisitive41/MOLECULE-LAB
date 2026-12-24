import { useEffect, useState } from 'react';
import { Check, Plus, Sparkles } from 'lucide-react';
import { SAFE_SUBSTITUENTS, generateAnalogues } from '../../../shared/chemEngine.ts';
import type { Language, MoleculeRecord, ProjectRecord } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';
import { Molecule2D } from '../Molecule2D.tsx';

interface GenerationViewProps {
  project: ProjectRecord;
  activeMolecule: MoleculeRecord | null;
  language: Language;
  dark: boolean;
  onAddMolecules: (mols: MoleculeRecord[]) => void;
  onSelectMolecule: (id: string) => void;
}

const ELEMENT_OPTIONS = ['C', 'N', 'O', 'S', 'F', 'Cl', 'P', 'H'];

export function GenerationView({
  project,
  activeMolecule,
  language,
  dark,
  onAddMolecules,
  onSelectMolecule,
}: GenerationViewProps) {
  const t = TRANSLATIONS[language];
  const [seedId, setSeedId] = useState(activeMolecule?.id || project.molecules[0]?.id || '');
  const [count, setCount] = useState(12);
  const [maxMW, setMaxMW] = useState(project.targetConstraints.mwMax || 450);
  const [allowedElements, setAllowedElements] = useState<string[]>(project.allowedElements);
  const [selectedSubs, setSelectedSubs] = useState<string[]>(SAFE_SUBSTITUENTS.map((s) => s.id));
  const [requireSafety, setRequireSafety] = useState(true);
  const [results, setResults] = useState<MoleculeRecord[]>([]);
  const [stats, setStats] = useState<{ rejected: number; blocked: number; dup: number } | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    setSeedId(activeMolecule?.id || project.molecules[0]?.id || '');
    setMaxMW(project.targetConstraints.mwMax || 450);
    setAllowedElements(project.allowedElements);
    setResults([]);
    setStats(null);
    setAddedIds(new Set());
  }, [project.id]);

  const toggleItem = (list: string[], val: string, setter: (v: string[]) => void) => {
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const handleGenerate = () => {
    const seed = project.molecules.find((m) => m.id === seedId) || project.molecules[0];
    if (!seed) return;
    const out = generateAnalogues({
      seed,
      count,
      allowedElements,
      maxMW,
      selectedSubstituents: selectedSubs,
      requireSafetyPass: requireSafety,
    });
    setResults(out.candidates);
    setStats({ rejected: out.rejectedCount, blocked: out.blockedCount, dup: out.duplicateCount });
    setAddedIds(new Set());
  };

  const handleAddAll = () => {
    const toAdd = results.filter((m) => !addedIds.has(m.id));
    if (toAdd.length === 0) return;
    onAddMolecules(toAdd);
    setAddedIds(new Set(results.map((m) => m.id)));
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{t.nav.generation}</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {language === 'ru'
            ? 'Контролируемая генерация структурных аналогов и биоизостерных замен на основе допустимых фрагментов с проверкой валентности, дедупликацией и фильтром безопасности.'
            : 'Constrained analogue and bioisostere generation from permitted fragments with valence validation, deduplication, and dual-use safety screening.'}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Configuration Panel */}
        <div className="lg:col-span-4 density-pad rounded-2xl glass-panel flex flex-col gap-3">
          <div>
            <label className="text-[11px] font-medium text-slate-500 block mb-1">
              {language === 'ru' ? 'Исходная структура (Seed)' : 'Seed Scaffold'}
            </label>
            <select
              value={seedId}
              onChange={(e) => setSeedId(e.target.value)}
              className="w-full px-2.5 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
            >
              {project.molecules.filter((m) => !m.toxicity.isBlocked).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.formula}, {m.molecularWeight.toFixed(1)} Da)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-medium text-slate-500 block mb-1">
                {language === 'ru' ? 'Макс. кандидатов' : 'Max analogues'}
              </label>
              <input type="number" min={1} max={50} value={count} onChange={(e) => setCount(Math.max(1, Math.min(50, Number(e.target.value))))} className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
            </div>
            <div>
              <label className="text-[11px] font-medium text-slate-500 block mb-1">MW max (Da)</label>
              <input type="number" min={80} max={900} value={maxMW} onChange={(e) => setMaxMW(Number(e.target.value))} className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-500 block mb-1.5">
              {language === 'ru' ? 'Допустимые элементы' : 'Allowed Elements'}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ELEMENT_OPTIONS.map((el) => {
                const on = allowedElements.includes(el);
                return (
                  <button
                    key={el}
                    onClick={() => toggleItem(allowedElements, el, setAllowedElements)}
                    className={`px-2.5 py-1 text-xs font-mono rounded border ${
                      on ? 'border-teal-500 bg-teal-600/20 text-teal-700 dark:text-teal-200' : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {el}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="text-[11px] font-medium text-slate-500 block mb-1.5">
              {language === 'ru' ? 'Функциональные заместители' : 'Safe Substituents'}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {SAFE_SUBSTITUENTS.map((s) => {
                const on = selectedSubs.includes(s.id);
                return (
                  <button
                    key={s.id}
                    onClick={() => toggleItem(selectedSubs, s.id, setSelectedSubs)}
                    className={`px-2 py-1 text-[11px] font-mono rounded border ${
                      on ? 'border-teal-500 bg-teal-600/15 text-teal-700 dark:text-teal-200' : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input type="checkbox" checked={requireSafety} onChange={(e) => setRequireSafety(e.target.checked)} className="accent-teal-600" />
            {language === 'ru' ? 'Исключать структуры с высокими алертами' : 'Exclude high toxicity alerts'}
          </label>

          <button
            onClick={handleGenerate}
            className="flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white mt-1"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {language === 'ru' ? 'Сгенерировать кандидатов' : 'Generate Analogues'}
          </button>
        </div>

        {/* Results Grid */}
        <div className="lg:col-span-8 flex flex-col gap-3">
          {stats && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl glass-panel text-xs font-mono">
              <div className="flex flex-wrap gap-3 text-slate-600 dark:text-slate-300">
                <span>Generated: <strong className="text-teal-600 dark:text-teal-400">{results.length}</strong></span>
                <span>Rejected (MW/val): <strong>{stats.rejected}</strong></span>
                <span>Blocked (safety): <strong className="text-rose-500">{stats.blocked}</strong></span>
                <span>Duplicates: <strong>{stats.dup}</strong></span>
              </div>
              {results.length > 0 && (
                <button
                  onClick={handleAddAll}
                  className="px-3 py-1 rounded bg-teal-600 hover:bg-teal-500 text-white text-xs font-sans font-medium"
                >
                  {language === 'ru' ? 'Добавить все в проект' : 'Add All to Project'}
                </button>
              )}
            </div>
          )}

          {results.length === 0 ? (
            <div className="density-pad rounded-2xl glass-panel text-center py-16 text-xs text-slate-500">
              {language === 'ru'
                ? 'Выберите исходную молекулу и нажмите «Сгенерировать кандидатов».'
                : 'Select a seed scaffold and click "Generate Analogues".'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {results.map((m) => {
                const isAdded = addedIds.has(m.id);
                return (
                  <div key={m.id} className="density-pad rounded-2xl glass-panel flex flex-col gap-2">
                    <div className="cursor-pointer" onClick={() => onSelectMolecule(m.id)}>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{m.name}</div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">{m.provenance.operation}</div>
                    </div>
                    <div className="flex items-center justify-center bg-slate-50 dark:bg-[#0B101A] rounded py-1 cursor-pointer" onClick={() => onSelectMolecule(m.id)}>
                      <Molecule2D graph={m.graph} width={170} height={96} dark={dark} />
                    </div>
                    <div className="grid grid-cols-3 gap-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      <span>MW {m.molecularWeight.toFixed(1)}</span>
                      <span>LogP {m.logP.toFixed(2)}</span>
                      <span>QED {m.qedEstimate.toFixed(2)}</span>
                    </div>
                    <button
                      onClick={() => {
                        onAddMolecules([m]);
                        setAddedIds((prev) => new Set(prev).add(m.id));
                      }}
                      disabled={isAdded}
                      className={`mt-auto flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md ${
                        isAdded
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                          : 'bg-teal-600/15 text-teal-700 dark:text-teal-300 border border-teal-500/40 hover:bg-teal-600 hover:text-white'
                      }`}
                    >
                      {isAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      {isAdded ? t.search.added : t.search.addToProject}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
