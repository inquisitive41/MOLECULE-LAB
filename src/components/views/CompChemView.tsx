import { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Check, Copy, Download, Play, Upload } from 'lucide-react';
import { exportXyz, generateQMInput, parseQMOutput } from '../../../shared/chemEngine.ts';
import type { Language, MoleculeRecord, QMImportedResult } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';

interface CompChemViewProps {
  molecule: MoleculeRecord | null;
  language: Language;
  dark: boolean;
  onRunFFOpt: (id: string, maxIter?: number) => void;
  onSaveQMResults?: (id: string, qm: QMImportedResult) => void;
}

export function CompChemView({ molecule, language, dark, onRunFFOpt, onSaveQMResults }: CompChemViewProps) {
  const t = TRANSLATIONS[language];
  const [maxIter, setMaxIter] = useState(140);
  const [engine, setEngine] = useState<'psi4' | 'xtb' | 'nwchem' | 'openmm'>('psi4');
  const [method, setMethod] = useState('B3LYP');
  const [basis, setBasis] = useState('def2-SVP');
  const [copied, setCopied] = useState(false);
  const [qmPaste, setQmPaste] = useState('');
  const [qmPreview, setQmPreview] = useState<QMImportedResult | null>(null);
  const [qmFilename, setQmFilename] = useState('pasted_qm.out');
  const [qmError, setQmError] = useState('');

  useEffect(() => {
    setQmPaste('');
    setQmPreview(null);
    setQmFilename('pasted_qm.out');
    setQmError('');
  }, [molecule?.id]);

  const script = useMemo(() => {
    if (!molecule) return null;
    return generateQMInput(molecule, engine, method, basis, maxIter, molecule.formalCharge);
  }, [molecule, engine, method, basis, maxIter]);

  if (!molecule) {
    return <div className="p-10 text-center text-sm text-slate-500">{t.common.selectMolecule}</div>;
  }

  const opt = molecule.lastGeometryOpt;
  const axisColor = dark ? '#64748B' : '#94A3B8';
  const gridColor = dark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';

  const handleDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          {t.nav.compchem} — {molecule.name}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {language === 'ru'
            ? 'Локальная минимизация геометрии силовым полем (UFF-подобная модель) выполняется реально в системе. Для DFT / GFN2-xTB / OpenMM генерируются готовые входные файлы для вашего вычислительного кластера.'
            : 'Local UFF-inspired force-field minimization runs directly here. Authentic runnable input decks are generated for external Psi4 DFT, GFN2-xTB, NWChem, or OpenMM servers.'}
        </p>
      </div>

      {/* Local Force-Field Geometry Optimization */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 density-pad rounded-2xl glass-panel flex flex-col gap-3">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {language === 'ru' ? 'Локальная оптимизация геометрии (FF)' : 'Local FF Geometry Optimization'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            E = Σ k_b(r−r₀)² + Σ k_θ(cosθ−cosθ₀)² + E_steric
          </p>
          <div>
            <label className="text-[11px] text-slate-500 block mb-1">
              {language === 'ru' ? 'Макс. итераций' : 'Max iterations'}
            </label>
            <input
              type="number"
              min={20}
              max={400}
              value={maxIter}
              onChange={(e) => setMaxIter(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
            />
          </div>
          <button
            onClick={() => onRunFFOpt(molecule.id, maxIter)}
            className="flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white"
          >
            <Play className="w-3.5 h-3.5" />
            {language === 'ru' ? 'Выполнить минимизацию 3D' : 'Run 3D Minimization'}
          </button>
          <button
            onClick={() => handleDownload(`${molecule.id}.xyz`, exportXyz(molecule))}
            className="flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            <Download className="w-3.5 h-3.5" />
            {language === 'ru' ? 'Скачать координаты .XYZ' : 'Download .XYZ Coordinates'}
          </button>
        </div>

        <div className="lg:col-span-8 density-pad rounded-2xl glass-panel flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ru' ? 'Кривая сходимости энергии (kcal/mol)' : 'Energy Convergence Curve (kcal/mol)'}
            </h2>
            {opt && (
              <div className="text-[11px] font-mono text-teal-600 dark:text-teal-400">
                {opt.initialEnergyKcal} → {opt.finalEnergyKcal} kcal/mol · {opt.iterations} iters · {opt.converged ? 'converged' : 'max_iter'}
              </div>
            )}
          </div>
          {opt ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={opt.energyHistory}>
                  <CartesianGrid stroke={gridColor} strokeDasharray="3 3" />
                  <XAxis dataKey="step" stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                  <YAxis stroke={axisColor} tick={{ fontSize: 11, fontFamily: 'IBM Plex Mono' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: dark ? '#0F1623' : '#FFFFFF',
                      border: `1px solid ${dark ? '#334155' : '#CBD5E1'}`,
                      borderRadius: 6,
                      fontSize: 12,
                    }}
                  />
                  <Line type="monotone" dataKey="energy" name="FF Energy (kcal/mol)" stroke="#14B8A6" strokeWidth={2} dot={{ r: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500">
              {language === 'ru'
                ? 'Минимизация геометрии для этой структуры ещё не запускалась.'
                : 'No minimization run recorded yet for this molecule.'}
            </div>
          )}
        </div>
      </div>

      {/* External QM / MD Input Deck Generator */}
      <div className="density-pad rounded-2xl glass-panel flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ru' ? 'Генератор входных файлов QM / MD (внешний сервер)' : 'External QM / MD Input Deck Generator'}
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">{script?.note}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select value={engine} onChange={(e) => setEngine(e.target.value as typeof engine)} className="px-2.5 py-1.5 rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700 font-mono">
              <option value="psi4">Psi4 (DFT)</option>
              <option value="xtb">GFN2-xTB</option>
              <option value="nwchem">NWChem (DFT)</option>
              <option value="openmm">OpenMM (MD)</option>
            </select>
            {(engine === 'psi4' || engine === 'nwchem') && (
              <>
                <select value={method} onChange={(e) => setMethod(e.target.value)} className="px-2.5 py-1.5 rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700 font-mono">
                  <option value="B3LYP">B3LYP</option>
                  <option value="PBE0">PBE0</option>
                  <option value="wB97X-D">ωB97X-D</option>
                  <option value="MP2">MP2</option>
                </select>
                <select value={basis} onChange={(e) => setBasis(e.target.value)} className="px-2.5 py-1.5 rounded bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700 font-mono">
                  <option value="def2-SVP">def2-SVP</option>
                  <option value="def2-TZVP">def2-TZVP</option>
                  <option value="cc-pVDZ">cc-pVDZ</option>
                  <option value="6-31G*">6-31G*</option>
                </select>
              </>
            )}
            <button
              onClick={() => {
                if (!script) return;
                navigator.clipboard.writeText(script.content);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-teal-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? t.common.copied : t.common.copy}
            </button>
            <button
              onClick={() => script && handleDownload(script.filename, script.content)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 dark:bg-slate-700 text-white"
            >
              <Download className="w-3.5 h-3.5" />
              {script?.filename}
            </button>
          </div>
        </div>
        <pre className="p-4 rounded-md bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800 text-[11px] font-mono overflow-x-auto max-h-80 text-slate-800 dark:text-slate-200">
          {script?.content}
        </pre>
      </div>

      {/* External QM Output Importer (.out / .log) */}
      <div className="density-pad rounded-2xl glass-panel flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ru'
                ? 'Импорт результатов расчёта QM (Psi4 / NWChem / xTB / Gaussian)'
                : 'Import External QM Output (Psi4 / NWChem / xTB / Gaussian)'}
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {language === 'ru'
                ? 'Извлекаются только реально присутствующие в файле величины (Total Energy, HOMO, LUMO, Gap, Dipole, частоты). Отсутствующие поля остаются not_computed.'
                : 'Extracts only values physically present in the log file (Total Energy, HOMO, LUMO, Gap, Dipole, frequencies). Missing fields remain not_computed.'}
            </p>
          </div>
          <label className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
            <Upload className="w-3.5 h-3.5" />
            {language === 'ru' ? 'Загрузить .out / .log' : 'Load .out / .log'}
            <input
              type="file"
              accept=".out,.log,.txt"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setQmFilename(file.name);
                const reader = new FileReader();
                reader.onload = () => {
                  const text = String(reader.result ?? '');
                  setQmPaste(text.slice(0, 60000));
                  const parsed = parseQMOutput(file.name, text);
                  setQmPreview(parsed);
                  setQmError(
                    parsed.matchedFields.length === 0
                      ? language === 'ru'
                        ? 'В файле не обнаружено распознанных QM-параметров.'
                        : 'No recognized QM parameters found in this output file.'
                      : '',
                  );
                };
                reader.readAsText(file);
              }}
            />
          </label>
        </div>

        <textarea
          value={qmPaste}
          onChange={(e) => {
            setQmPaste(e.target.value);
            setQmFilename('pasted_qm.out');
          }}
          rows={5}
          placeholder={
            language === 'ru'
              ? 'Вставьте фрагмент выходного файла Psi4, NWChem, GFN2-xTB или Gaussian...'
              : 'Paste Psi4, NWChem, GFN2-xTB, or Gaussian output text here...'
          }
          className="w-full p-3 text-[11px] font-mono rounded-md bg-slate-50 dark:bg-[#090D14] border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-teal-500"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-rose-500">{qmError}</div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                const parsed = parseQMOutput(qmFilename, qmPaste);
                setQmPreview(parsed);
                setQmError(
                  parsed.matchedFields.length === 0
                    ? language === 'ru'
                      ? 'В тексте не обнаружено распознанных QM-параметров.'
                      : 'No recognized QM parameters found in the pasted text.'
                    : '',
                );
              }}
              disabled={!qmPaste.trim()}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              {language === 'ru' ? 'Разобрать' : 'Parse Output'}
            </button>
            <button
              onClick={() => {
                if (qmPreview && qmPreview.matchedFields.length > 0 && onSaveQMResults) {
                  onSaveQMResults(molecule.id, qmPreview);
                }
              }}
              disabled={!qmPreview || qmPreview.matchedFields.length === 0 || !onSaveQMResults}
              className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-40"
            >
              {language === 'ru' ? 'Сохранить в молекулу' : 'Save to Molecule'}
            </button>
          </div>
        </div>

        {(qmPreview || molecule.qmResults) && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-2 border-t border-slate-200/60 dark:border-white/10 text-xs font-mono">
            {(() => {
              const active = qmPreview ?? molecule.qmResults!;
              return (
                <>
                  <div className="p-2 rounded glass-subtle">
                    <div className="text-[10px] text-slate-500">Engine</div>
                    <div className="font-semibold uppercase">{active.engine}</div>
                  </div>
                  <div className="p-2 rounded glass-subtle">
                    <div className="text-[10px] text-slate-500">Energy (Eh)</div>
                    <div className="font-semibold">{active.totalEnergyEh ?? '—'}</div>
                  </div>
                  <div className="p-2 rounded glass-subtle">
                    <div className="text-[10px] text-slate-500">HOMO (eV)</div>
                    <div className="font-semibold">{active.homoEv ?? '—'}</div>
                  </div>
                  <div className="p-2 rounded glass-subtle">
                    <div className="text-[10px] text-slate-500">LUMO (eV)</div>
                    <div className="font-semibold">{active.lumoEv ?? '—'}</div>
                  </div>
                  <div className="p-2 rounded glass-subtle">
                    <div className="text-[10px] text-slate-500">Gap (eV)</div>
                    <div className="font-semibold">{active.gapEv ?? '—'}</div>
                  </div>
                  <div className="p-2 rounded glass-subtle">
                    <div className="text-[10px] text-slate-500">Dipole (D)</div>
                    <div className="font-semibold">{active.dipoleDebye ?? '—'}</div>
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
}
