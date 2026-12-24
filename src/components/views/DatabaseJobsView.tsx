import { useState } from 'react';
import { Pause, Play, RefreshCw, RotateCcw, Trash2, XCircle } from 'lucide-react';
import type { ComputationalJob, Language, ProjectRecord } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';

interface DatabaseJobsViewProps {
  project: ProjectRecord;
  jobs: ComputationalJob[];
  language: Language;
  onSelectMolecule: (id: string) => void;
  onDeleteMolecule: (id: string) => void;
  onStartJob: (type: ComputationalJob['type'], title: string) => void;
  onJobAction: (jobId: string, action: 'pause' | 'resume' | 'cancel' | 'retry') => void;
  onRefreshJobs: () => void;
}

export function DatabaseJobsView({
  project,
  jobs,
  language,
  onSelectMolecule,
  onDeleteMolecule,
  onStartJob,
  onJobAction,
  onRefreshJobs,
}: DatabaseJobsViewProps) {
  const t = TRANSLATIONS[language];
  const [selectedJobId, setSelectedJobId] = useState<string | null>(jobs[0]?.id ?? null);

  const inspectedJob = jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{t.nav.database}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {language === 'ru'
              ? 'Нормализованный реестр молекул проекта и реальная серверная очередь вычислительных заданий.'
              : 'Normalized project molecule registry and real server-side computational job manager.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => onStartJob('property_batch', `Batch descriptors (${project.name})`)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white"
          >
            <Play className="w-3.5 h-3.5" /> {language === 'ru' ? 'Пересчёт свойств' : 'Recalc Properties'}
          </button>
          <button
            onClick={() => onStartJob('geometry_opt', `Batch FF 3D Opt (${project.name})`)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700"
          >
            <Play className="w-3.5 h-3.5" /> {language === 'ru' ? 'Пакетная FF-оптимизация' : 'Batch FF Opt'}
          </button>
          <button
            onClick={onRefreshJobs}
            className="flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Computational Job Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl glass-panel overflow-x-auto">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100">
            {language === 'ru' ? 'Очередь вычислительных заданий' : 'Computational Job Queue'} ({jobs.length})
          </div>
          {jobs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {language === 'ru' ? 'Очередь пуста. Запустите пакетную задачу выше.' : 'Queue empty. Trigger a batch job above.'}
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="density-row border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                  <th className="px-3">Job</th>
                  <th className="px-3">{t.common.status}</th>
                  <th className="px-3 text-right">Progress</th>
                  <th className="px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {jobs.map((j) => (
                  <tr
                    key={j.id}
                    onClick={() => setSelectedJobId(j.id)}
                    className={`density-row cursor-pointer ${inspectedJob?.id === j.id ? 'bg-teal-600/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}
                  >
                    <td className="px-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{j.title}</div>
                      <div className="text-[11px] font-mono text-slate-500">{j.id} · {j.processedItems}/{j.totalItems}</div>
                    </td>
                    <td className="px-3 font-mono text-[11px]">
                      <span
                        className={
                          j.status === 'completed'
                            ? 'text-teal-500'
                            : j.status === 'failed' || j.status === 'cancelled'
                              ? 'text-rose-500'
                              : 'text-amber-500'
                        }
                      >
                        {j.status}
                      </span>
                    </td>
                    <td className="px-3 text-right font-mono tabular-nums">{j.progress}%</td>
                    <td className="px-3 text-right whitespace-nowrap">
                      <div className="inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
                        {j.status === 'running' && (
                          <button onClick={() => onJobAction(j.id, 'pause')} className="p-1 text-amber-500 hover:bg-amber-500/10 rounded" title="Pause">
                            <Pause className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {j.status === 'paused' && (
                          <button onClick={() => onJobAction(j.id, 'resume')} className="p-1 text-teal-500 hover:bg-teal-500/10 rounded" title="Resume">
                            <Play className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {(j.status === 'failed' || j.status === 'cancelled') && (
                          <button onClick={() => onJobAction(j.id, 'retry')} className="p-1 text-teal-500 hover:bg-teal-500/10 rounded" title="Retry">
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {(j.status === 'running' || j.status === 'queued') && (
                          <button onClick={() => onJobAction(j.id, 'cancel')} className="p-1 text-rose-500 hover:bg-rose-500/10 rounded" title="Cancel">
                            <XCircle className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl glass-panel flex flex-col">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100">
            {language === 'ru' ? 'Журнал выполнения задания' : 'Job Execution Logs'}
          </div>
          <pre className="p-3 text-[11px] font-mono text-slate-600 dark:text-slate-300 overflow-auto max-h-56 flex-1 bg-slate-50 dark:bg-[#090D14]">
            {inspectedJob ? inspectedJob.logs.join('\n') : '—'}
          </pre>
        </div>
      </div>

      {/* Molecule Registry Table */}
      <div className="rounded-2xl glass-panel overflow-x-auto">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100">
          {language === 'ru' ? 'Реестр структур проекта' : 'Project Molecule Registry'} ({project.molecules.length})
        </div>
        <table className="w-full text-xs">
          <thead>
            <tr className="density-row border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
              <th className="px-3">ID</th>
              <th className="px-3">{language === 'ru' ? 'Название' : 'Name'}</th>
              <th className="px-3">SMILES</th>
              <th className="px-3 text-right">MW</th>
              <th className="px-3 text-right">LogP</th>
              <th className="px-3">Source</th>
              <th className="px-3 text-right" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {project.molecules.map((m) => (
              <tr key={m.id} className="density-row hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="px-3 font-mono text-[11px] text-slate-500">{m.id}</td>
                <td className="px-3 font-medium text-slate-900 dark:text-slate-100">
                  <button onClick={() => onSelectMolecule(m.id)} className="hover:text-teal-500 text-left">
                    {m.name}
                  </button>
                </td>
                <td className="px-3 font-mono text-[11px] text-slate-500 max-w-xs truncate">{m.smiles}</td>
                <td className="px-3 text-right font-mono tabular-nums">{m.molecularWeight.toFixed(2)}</td>
                <td className="px-3 text-right font-mono tabular-nums">{m.logP.toFixed(2)}</td>
                <td className="px-3 font-mono text-[11px] text-slate-500">{m.provenance.source}</td>
                <td className="px-3 text-right">
                  <button
                    onClick={() => onDeleteMolecule(m.id)}
                    className="p-1 text-slate-400 hover:text-rose-500 rounded"
                    title={t.common.delete}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
