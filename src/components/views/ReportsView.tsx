import { Download, Printer, Trash2 } from 'lucide-react';
import { exportMolBlock, exportMoleculesCsv, exportSdf } from '../../../shared/chemEngine.ts';
import type { Language, ProjectRecord } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';
import { Molecule2D } from '../Molecule2D.tsx';

interface ReportsViewProps {
  project: ProjectRecord;
  language: Language;
  dark: boolean;
  onDeleteReportEntry?: (entryId: string) => void;
}

export function ReportsView({ project, language, dark, onDeleteReportEntry }: ReportsViewProps) {
  const t = TRANSLATIONS[language];
  const latestOpt = project.optimizationRuns[0] ?? null;
  const qmMols = project.molecules.filter((m) => m.qmResults && m.qmResults.matchedFields.length > 0);
  const notedMols = project.molecules.filter((m) => m.notes && m.notes.trim().length > 0);
  const aiEntries = project.aiReportEntries ?? [];

  const validCount = project.molecules.filter((m) => m.stability.isValenceValid).length;
  const highAlertCount = project.molecules.filter((m) => m.toxicity.overallStatus === 'high_alert').length;
  const reviewedCount = project.molecules.filter((m) => m.reviewStatus && m.reviewStatus !== 'unreviewed').length;

  const downloadFile = (filename: string, content: string, mime = 'text/plain;charset=utf-8') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    downloadFile(`${project.id}_report.csv`, exportMoleculesCsv(project.molecules), 'text/csv;charset=utf-8');
  };

  const handleExportSdf = () => {
    const safeMols = project.molecules.filter((m) => !m.toxicity.isBlocked);
    downloadFile(`${project.id}_structures.sdf`, exportSdf(safeMols), 'chemical/x-mdl-sdfile');
  };

  const handleExportMol = () => {
    const first = project.molecules.find((m) => !m.toxicity.isBlocked);
    if (!first) return;
    downloadFile(`${first.id}.mol`, exportMolBlock(first), 'chemical/x-mdl-molfile');
  };

  const handleExportJson = () => {
    const payload = {
      generatedAt: new Date().toISOString(),
      platform: 'MOLECULE LAB',
      project: {
        id: project.id,
        name: project.name,
        description: project.description,
        goal: project.goal,
        allowedElements: project.allowedElements,
        targetConstraints: project.targetConstraints,
      },
      moleculeCount: project.molecules.length,
      molecules: project.molecules,
      latestOptimizationRun: latestOpt,
      aiReportEntries: aiEntries,
      limitations:
        'Graph-based physicochemical descriptors and heuristic toxicity alerts only. Quantum electronic energies (HOMO/LUMO/DFT) require external Psi4/NWChem/xTB runs. Absence of toxicity alerts is not proof of safety.',
    };
    downloadFile(`${project.id}_report.json`, JSON.stringify(payload, null, 2), 'application/json');
  };

  // Inline SVG Pareto scatter plot (LogP vs QED) for crisp screen + PDF printing
  const chartPoints = latestOpt
    ? latestOpt.allCandidates.map((c) => ({
        id: c.moleculeId,
        name: c.molecule.name,
        logP: c.molecule.logP,
        qed: c.molecule.qedEstimate,
        pareto: c.paretoRank === 0 && c.hardViolationCount === 0,
      }))
    : project.molecules.map((m) => ({
        id: m.id,
        name: m.name,
        logP: m.logP,
        qed: m.qedEstimate,
        pareto: false,
      }));

  const svgW = 540;
  const svgH = 210;
  const padL = 44;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const minX = chartPoints.length > 0 ? Math.min(-1, ...chartPoints.map((p) => p.logP)) - 0.3 : -1;
  const maxX = chartPoints.length > 0 ? Math.max(5, ...chartPoints.map((p) => p.logP)) + 0.3 : 5;
  const sx = (v: number) => padL + ((v - minX) / Math.max(maxX - minX, 1e-6)) * (svgW - padL - padR);
  const sy = (v: number) => padT + (1 - Math.max(0, Math.min(1, v))) * (svgH - padT - padB);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{t.nav.reports}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {language === 'ru'
              ? 'Публикационный научный отчёт: KPI, график Парето, QM-данные, заметки, выводы AI-ассистента и экспорт PDF / CSV / JSON / SDF / MOL.'
              : 'Publication-ready scientific report with KPIs, Pareto SVG chart, QM imports, notes, AI assistant findings, and PDF / CSV / JSON / SDF / MOL exports.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => window.print()} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white">
            <Printer className="w-3.5 h-3.5" /> PDF / Print
          </button>
          <button onClick={handleExportCsv} className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700">
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button onClick={handleExportJson} className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700">
            <Download className="w-3.5 h-3.5" /> JSON
          </button>
          <button onClick={handleExportSdf} className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700">
            <Download className="w-3.5 h-3.5" /> SDF
          </button>
          <button onClick={handleExportMol} className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700">
            <Download className="w-3.5 h-3.5" /> MOL
          </button>
        </div>
      </div>

      {/* Printable Scientific Report Sheet */}
      <article className="print-container p-6 lg:p-8 rounded-2xl glass-panel flex flex-col gap-6 text-xs leading-relaxed">
        <header className="border-b border-slate-200/70 dark:border-white/10 pb-4">
          <div className="text-[11px] font-mono text-teal-600 dark:text-teal-400">MOLECULE LAB · SCIENTIFIC REPORT</div>
          <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">{project.name}</h2>
          <div className="text-[11px] font-mono text-slate-500 mt-1">
            Project ID: {project.id} · Generated: {new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC · Molecules: {project.molecules.length}
          </div>
        </header>

        {/* Summary KPI Strip */}
        <section className="grid grid-cols-2 sm:grid-cols-5 gap-3 break-inside-avoid">
          {[
            { label: language === 'ru' ? 'Всего структур' : 'Total', val: project.molecules.length },
            { label: language === 'ru' ? 'Валидная валентность' : 'Valence Valid', val: validCount },
            { label: language === 'ru' ? 'Высокий алерт' : 'High Alert', val: highAlertCount },
            { label: language === 'ru' ? 'С QM-импортом' : 'QM Imported', val: qmMols.length },
            { label: language === 'ru' ? 'Проверено' : 'Reviewed', val: reviewedCount },
          ].map((k) => (
            <div key={k.label} className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B101A]/70">
              <div className="text-[10px] text-slate-500">{k.label}</div>
              <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">{k.val}</div>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4 break-inside-avoid">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
              {language === 'ru' ? '1. Цель исследования' : '1. Research Objective'}
            </h3>
            <p className="text-slate-600 dark:text-slate-300">{project.goal || project.description || '—'}</p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
              {language === 'ru' ? '2. Ограничения и допустимые элементы' : '2. Constraints & Allowed Elements'}
            </h3>
            <p className="font-mono text-slate-600 dark:text-slate-300">
              Elements: {project.allowedElements.join(', ')}<br />
              MW: {project.targetConstraints.mwMin}–{project.targetConstraints.mwMax} Da · LogP: {project.targetConstraints.logPMin}–{project.targetConstraints.logPMax} · TPSA ≤ {project.targetConstraints.tpsaMax} Å² · HBD ≤ {project.targetConstraints.hbdMax}
            </p>
          </div>
        </section>

        {/* Crisp SVG Pareto Scatter Chart */}
        {chartPoints.length > 0 && (
          <section className="break-inside-avoid">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              {language === 'ru'
                ? '3. Пространство свойств LogP vs QED (фронт Парето)'
                : '3. Property Space: LogP vs QED (Pareto Front)'}
            </h3>
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3 bg-white/70 dark:bg-[#0B101A]/80 overflow-x-auto">
              <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full max-w-[600px] h-auto">
                {[0, 0.25, 0.5, 0.75, 1].map((yTick) => (
                  <g key={yTick}>
                    <line x1={padL} y1={sy(yTick)} x2={svgW - padR} y2={sy(yTick)} stroke="currentColor" strokeOpacity={0.12} />
                    <text x={padL - 8} y={sy(yTick) + 3} fontSize="9" textAnchor="end" fill="#64748b" fontFamily="IBM Plex Mono">
                      {yTick.toFixed(2)}
                    </text>
                  </g>
                ))}
                <line x1={padL} y1={svgH - padB} x2={svgW - padR} y2={svgH - padB} stroke="#64748b" strokeWidth={1} />
                <line x1={padL} y1={padT} x2={padL} y2={svgH - padB} stroke="#64748b" strokeWidth={1} />
                <text x={(padL + svgW - padR) / 2} y={svgH - 8} fontSize="10" textAnchor="middle" fill="#64748b" fontFamily="IBM Plex Mono">
                  LogP (est.)
                </text>
                <text x={12} y={(padT + svgH - padB) / 2} fontSize="10" textAnchor="middle" fill="#64748b" fontFamily="IBM Plex Mono" transform={`rotate(-90, 12, ${(padT + svgH - padB) / 2})`}>
                  QED
                </text>
                {chartPoints.map((p) => (
                  <circle
                    key={p.id}
                    cx={sx(p.logP)}
                    cy={sy(p.qed)}
                    r={p.pareto ? 5.2 : 3.4}
                    fill={p.pareto ? '#0d9488' : '#64748b'}
                    fillOpacity={p.pareto ? 0.95 : 0.55}
                    stroke={p.pareto ? '#0f766e' : 'none'}
                    strokeWidth={1.2}
                  >
                    <title>{`${p.name}: LogP=${p.logP.toFixed(2)}, QED=${p.qed.toFixed(3)}`}</title>
                  </circle>
                ))}
              </svg>
              <div className="text-[10px] font-mono text-slate-500 mt-1 flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" />
                  {language === 'ru' ? 'Фронт Парето (Rank 0)' : 'Pareto Front (Rank 0)'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-slate-500/70 inline-block" />
                  {language === 'ru' ? 'Прочие кандидаты' : 'Other candidates'}
                </span>
              </div>
            </div>
          </section>
        )}

        {latestOpt && (
          <section className="break-inside-avoid">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
              {language === 'ru' ? '4. Последний запуск оптимизации (NSGA-II)' : '4. Latest Optimization Summary (NSGA-II)'}
            </h3>
            <p className="font-mono text-slate-600 dark:text-slate-300">
              Run ID: {latestOpt.id} · Evaluated: {latestOpt.totalEvaluated} · Feasible: {latestOpt.feasibleCount} · Pareto Front (Rank 0): {latestOpt.paretoFront.length} · Blocked: {latestOpt.blockedCount} · Runtime: {latestOpt.durationMs} ms
            </p>
          </section>
        )}

        <section>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
            {language === 'ru' ? '5. Реестр молекулярных кандидатов' : '5. Candidate Structures Summary'}
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="border-b border-slate-300 dark:border-slate-700 text-left text-slate-500">
                  <th className="py-2 pr-2">2D</th>
                  <th className="py-2 pr-2">Name / Formula</th>
                  <th className="py-2 pr-2 text-right">MW</th>
                  <th className="py-2 pr-2 text-right">LogP</th>
                  <th className="py-2 pr-2 text-right">TPSA</th>
                  <th className="py-2 pr-2 text-right">logS</th>
                  <th className="py-2 pr-2 text-right">QED</th>
                  <th className="py-2 pr-2">Review</th>
                  <th className="py-2">Toxicity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {project.molecules.slice(0, 30).map((m) => (
                  <tr key={m.id} className="break-inside-avoid">
                    <td className="py-1.5 pr-2">
                      <Molecule2D graph={m.graph} width={64} height={38} showAtomLabels={false} dark={dark} />
                    </td>
                    <td className="py-1.5 pr-2">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{m.name}</div>
                      <div className="font-mono text-slate-500">{m.formula} · {m.provenance.source}</div>
                    </td>
                    <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{m.molecularWeight.toFixed(2)}</td>
                    <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{m.logP.toFixed(2)}</td>
                    <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{m.tpsa.toFixed(1)}</td>
                    <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{m.solubilityLogS.toFixed(2)}</td>
                    <td className="py-1.5 pr-2 text-right font-mono tabular-nums">{m.qedEstimate.toFixed(3)}</td>
                    <td className="py-1.5 pr-2 font-mono">{m.reviewStatus ?? 'unreviewed'}</td>
                    <td className="py-1.5 font-mono">{m.toxicity.overallStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {project.molecules.length > 30 && (
              <p className="mt-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {language === 'ru'
                  ? `Показаны первые 30 из ${project.molecules.length} структур. Полный набор доступен в экспорте CSV / JSON / SDF.`
                  : `Showing first 30 of ${project.molecules.length} structures. Full dataset is included in CSV / JSON / SDF exports.`}
              </p>
            )}
          </div>
        </section>

        {qmMols.length > 0 && (
          <section className="break-inside-avoid">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              {language === 'ru' ? '6. Импортированные квантово-химические расчёты (QM)' : '6. Imported Quantum Chemistry Results (QM)'}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] font-mono border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 dark:border-slate-700 text-left text-slate-500">
                    <th className="py-1.5 pr-2 font-sans">Molecule</th>
                    <th className="py-1.5 pr-2">Engine</th>
                    <th className="py-1.5 pr-2 text-right">E (Eh)</th>
                    <th className="py-1.5 pr-2 text-right">HOMO (eV)</th>
                    <th className="py-1.5 pr-2 text-right">LUMO (eV)</th>
                    <th className="py-1.5 pr-2 text-right">Gap (eV)</th>
                    <th className="py-1.5 text-right">Dipole (D)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                  {qmMols.map((m) => (
                    <tr key={m.id}>
                      <td className="py-1.5 pr-2 font-sans font-medium">{m.name}</td>
                      <td className="py-1.5 pr-2">{m.qmResults!.engine.toUpperCase()}</td>
                      <td className="py-1.5 pr-2 text-right">{m.qmResults!.totalEnergyEh?.toFixed(5) ?? '—'}</td>
                      <td className="py-1.5 pr-2 text-right">{m.qmResults!.homoEv?.toFixed(2) ?? '—'}</td>
                      <td className="py-1.5 pr-2 text-right">{m.qmResults!.lumoEv?.toFixed(2) ?? '—'}</td>
                      <td className="py-1.5 pr-2 text-right">{m.qmResults!.gapEv?.toFixed(2) ?? '—'}</td>
                      <td className="py-1.5 text-right">{m.qmResults!.dipoleDebye?.toFixed(2) ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {aiEntries.length > 0 && (
          <section className="flex flex-col gap-2.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {language === 'ru' ? '7. Сохранённые выводы AI-ассистента' : '7. Saved AI Assistant Findings'}
            </h3>
            {aiEntries.map((entry) => (
              <div key={entry.id} className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B101A]/70 break-inside-avoid">
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-500 mb-1">
                  <span>
                    {entry.provider} · {entry.model}
                    {entry.moleculeName ? ` · ${entry.moleculeName}` : ''} · {entry.createdAt.slice(0, 16).replace('T', ' ')}
                  </span>
                  {onDeleteReportEntry && (
                    <button
                      onClick={() => onDeleteReportEntry(entry.id)}
                      className="no-print text-rose-500 hover:text-rose-400"
                      title={language === 'ru' ? 'Удалить из отчёта' : 'Remove from report'}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
                {entry.prompt && (
                  <div className="text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Q: {entry.prompt}
                  </div>
                )}
                <div className="text-[11px] text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                  {entry.answer}
                </div>
              </div>
            ))}
          </section>
        )}

        {notedMols.length > 0 && (
          <section className="break-inside-avoid">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
              {language === 'ru' ? '8. Заметки исследователя' : '8. Researcher Notes'}
            </h3>
            <div className="flex flex-col gap-2">
              {notedMols.map((m) => (
                <div key={m.id} className="p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800 text-[11px]">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{m.name}</div>
                  <div className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap mt-0.5">{m.notes}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="border-t border-slate-200 dark:border-slate-800 pt-4 text-[11px] text-slate-500 dark:text-slate-400 break-inside-avoid">
          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1">
            {language === 'ru' ? 'Неопределённость, ограничения и рекомендации' : 'Uncertainty, Limitations & Verification'}
          </h3>
          <p>
            {language === 'ru'
              ? 'Настоящий отчёт содержит расчётные графовые дескрипторы и предварительные эвристические оценки. Квантово-химические параметры (HOMO, LUMO, энергии реакций, термическая и кинетическая стабильность) не вычисляются локально и требуют независимых расчётов в Psi4 / NWChem / GFN2-xTB. Отсутствие структурных токсикологических алертов НЕ доказывает безопасность соединения; перед лабораторным синтезом или применением обязательна независимая экспериментальная валидация.'
              : 'This report contains graph-calculated descriptors and preliminary heuristic estimates. Quantum electronic properties (HOMO, LUMO, reaction barriers, thermal and kinetic stability) require external Psi4 / NWChem / GFN2-xTB verification. Absence of structural toxicity alerts does NOT establish safety; independent experimental validation is mandatory.'}
          </p>
        </section>
      </article>
    </div>
  );
}
