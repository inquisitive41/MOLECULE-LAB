import { useState } from 'react';
import { Archive, Copy, Download, Plus, Trash2, Upload } from 'lucide-react';
import { genId } from '../../../shared/chemEngine.ts';
import type { Language, ProjectRecord } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';

interface ProjectsViewProps {
  projects: ProjectRecord[];
  activeProjectId: string;
  language: Language;
  onSelectProject: (id: string) => void;
  onCreateProject: (data: { name: string; description: string; goal: string }) => void;
  onDuplicateProject: (p: ProjectRecord) => void;
  onToggleArchive: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onImportProject: (p: ProjectRecord) => void;
}

export function ProjectsView({
  projects,
  activeProjectId,
  language,
  onSelectProject,
  onCreateProject,
  onDuplicateProject,
  onToggleArchive,
  onDeleteProject,
  onImportProject,
}: ProjectsViewProps) {
  const t = TRANSLATIONS[language];
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [goal, setGoal] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const handleCreate = () => {
    if (!name.trim()) return;
    onCreateProject({ name: name.trim(), description: desc.trim(), goal: goal.trim() });
    setName(''); setDesc(''); setGoal('');
  };

  const handleExportJson = (p: ProjectRecord) => {
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${p.id}_${p.name.replace(/\s+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as ProjectRecord;
        if (parsed && typeof parsed.name === 'string' && parsed.name.trim() && Array.isArray(parsed.molecules)) {
          onImportProject({ ...parsed, id: genId('PRJ') });
        } else {
          setImportError(
            language === 'ru'
              ? 'Некорректный JSON проекта: отсутствуют обязательные поля name или molecules.'
              : 'Invalid project JSON: missing required name or molecules fields.',
          );
        }
      } catch {
        setImportError(
          language === 'ru'
            ? 'Не удалось прочитать файл: синтаксическая ошибка JSON.'
            : 'Could not read file: malformed JSON syntax.',
        );
      }
    };
    reader.readAsText(f);
  };

  const visible = projects.filter((p) => (showArchived ? true : !p.archived));

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{t.nav.projects}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {language === 'ru'
              ? 'Изолированные исследовательские пространства с автосохранением на сервер, историей версий и экспортом/импортом JSON.'
              : 'Isolated research workspaces with server-side persistence, version logs, and JSON bundle export/import.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
            <Upload className="w-3.5 h-3.5" /> {t.common.import} JSON
            <input type="file" accept=".json" onChange={handleImportFile} className="hidden" />
          </label>
          <button
            onClick={() => setShowArchived((v) => !v)}
            className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
          >
            {showArchived
              ? language === 'ru' ? 'Скрыть архив' : 'Hide archived'
              : language === 'ru' ? 'Показать архив' : 'Show archived'}
          </button>
        </div>
      </div>

      {importError && (
        <div className="px-3.5 py-2 text-xs rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400">
          {importError}
        </div>
      )}

      {/* Create New Project */}
      <div className="density-pad rounded-2xl glass-panel grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-3">
          <label className="text-[11px] text-slate-500 block mb-1">{language === 'ru' ? 'Название проекта' : 'Project name'}</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Kinase Scaffold Study" className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
        </div>
        <div className="md:col-span-4">
          <label className="text-[11px] text-slate-500 block mb-1">{language === 'ru' ? 'Описание' : 'Description'}</label>
          <input value={desc} onChange={(e) => setDesc(e.target.value)} className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
        </div>
        <div className="md:col-span-3">
          <label className="text-[11px] text-slate-500 block mb-1">{language === 'ru' ? 'Цель исследования' : 'Research goal'}</label>
          <input value={goal} onChange={(e) => setGoal(e.target.value)} className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700" />
        </div>
        <div className="md:col-span-2">
          <button onClick={handleCreate} className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-teal-600 hover:bg-teal-500 text-white">
            <Plus className="w-3.5 h-3.5" /> {language === 'ru' ? 'Создать' : 'Create'}
          </button>
        </div>
      </div>

      {/* Project Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {visible.map((p) => {
          const isActive = p.id === activeProjectId;
          return (
            <div
              key={p.id}
              className={`density-pad rounded-2xl glass-card flex flex-col gap-3 ${
                isActive ? 'border-teal-500' : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {p.name}
                    {isActive && <span className="ml-2 font-mono text-[11px] text-teal-500">· active</span>}
                    {p.archived && <span className="ml-2 font-mono text-[11px] text-amber-500">· archived</span>}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5">{p.id} · {p.molecules.length} {t.common.molecules} · {p.optimizationRuns.length} NSGA-II runs</div>
                </div>
                {!isActive && (
                  <button
                    onClick={() => onSelectProject(p.id)}
                    className="px-3 py-1 text-xs font-medium rounded bg-teal-600 hover:bg-teal-500 text-white whitespace-nowrap shrink-0"
                  >
                    {language === 'ru' ? 'Открыть' : 'Open'}
                  </button>
                )}
              </div>
              {p.description && <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{p.description}</p>}
              {p.goal && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  <strong>{language === 'ru' ? 'Цель:' : 'Goal:'}</strong> {p.goal}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-2 mt-auto border-t border-slate-200 dark:border-slate-800">
                <button onClick={() => onDuplicateProject(p)} className="flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <Copy className="w-3 h-3" /> {language === 'ru' ? 'Копия' : 'Duplicate'}
                </button>
                <button onClick={() => handleExportJson(p)} className="flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <Download className="w-3 h-3" /> JSON
                </button>
                <button onClick={() => onToggleArchive(p.id)} className="flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <Archive className="w-3 h-3" /> {p.archived ? (language === 'ru' ? 'Восстановить' : 'Unarchive') : (language === 'ru' ? 'В архив' : 'Archive')}
                </button>
                {projects.length > 1 && (
                  <button onClick={() => onDeleteProject(p.id)} className="ml-auto flex items-center gap-1 px-2.5 py-1 text-xs rounded text-rose-500 hover:bg-rose-500/10">
                    <Trash2 className="w-3 h-3" /> {t.common.delete}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
