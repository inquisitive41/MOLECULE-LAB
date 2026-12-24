import { useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import type { DensityMode, GlassEffectsMode, Language, ThemeMode } from '../../../shared/types.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';

interface SettingsViewProps {
  language: Language;
  theme: ThemeMode;
  density: DensityMode;
  glassMode: GlassEffectsMode;
  onChangeLanguage: (l: Language) => void;
  onChangeTheme: (t: ThemeMode) => void;
  onChangeDensity: (d: DensityMode) => void;
  onChangeGlassMode: (g: GlassEffectsMode) => void;
}

interface SystemStatus {
  uptimeSec: number;
  nodeVersion: string;
  cpuCount: number;
  loadAvg1m: number;
  ramUsedMB: number;
  ramTotalMB: number;
  heapUsedMB: number;
  projectCount: number;
  totalMolecules: number;
  activeJobs: number;
  pubchemReachable: boolean | null;
  chemblReachable: boolean | null;
  geminiConfigured: boolean;
  aiConfiguredCount?: number;
  anyAiConfigured?: boolean;
}

export function SettingsView({
  language,
  theme,
  density,
  glassMode,
  onChangeLanguage,
  onChangeTheme,
  onChangeDensity,
  onChangeGlassMode,
}: SettingsViewProps) {
  const t = TRANSLATIONS[language];
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [checking, setChecking] = useState(false);

  const loadStatus = async (checkExternal = false) => {
    setChecking(true);
    try {
      const res = await fetch(`/api/v1/system/status${checkExternal ? '?checkExternal=true' : ''}`);
      if (res.ok) setStatus(await res.json());
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    loadStatus(false);
  }, []);

  return (
    <div className="flex flex-col gap-5 max-w-4xl">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{t.nav.settings}</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {language === 'ru'
            ? 'Язык интерфейса, тема оформления, плотность таблиц и диагностика подключённых научных сервисов.'
            : 'Interface language, theme polarity, table density, and live diagnostics for connected scientific services.'}
        </p>
      </div>

      {/* Appearance & Language */}
      <div className="density-pad rounded-2xl glass-panel grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <label className="text-xs font-medium text-slate-700 dark:text-slate-200 block mb-2">
            {language === 'ru' ? 'Язык интерфейса' : 'Interface Language'}
          </label>
          <div className="flex gap-1.5 p-1 rounded-xl glass-subtle">
            <button
              onClick={() => onChangeLanguage('ru')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition ${language === 'ru' ? 'bg-teal-600 text-white' : 'text-slate-500'}`}
            >
              Русский
            </button>
            <button
              onClick={() => onChangeLanguage('en')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition ${language === 'en' ? 'bg-teal-600 text-white' : 'text-slate-500'}`}
            >
              English
            </button>
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-slate-700 dark:text-slate-200 block mb-2">
            {language === 'ru' ? 'Тема оформления' : 'Color Theme'}
          </label>
          <div className="flex gap-1.5 p-1 rounded-xl glass-subtle">
            <button
              onClick={() => onChangeTheme('dark')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition ${theme === 'dark' ? 'bg-teal-600 text-white' : 'text-slate-500'}`}
            >
              {language === 'ru' ? 'Тёмная' : 'Dark'}
            </button>
            <button
              onClick={() => onChangeTheme('light')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition ${theme === 'light' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
            >
              {language === 'ru' ? 'Светлая' : 'Light'}
            </button>
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-slate-700 dark:text-slate-200 block mb-2">
            {language === 'ru' ? 'Плотность интерфейса' : 'UI Density'}
          </label>
          <div className="flex gap-1.5 p-1 rounded-xl glass-subtle">
            <button
              onClick={() => onChangeDensity('comfortable')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition ${density === 'comfortable' ? 'bg-teal-600 text-white' : 'text-slate-500'}`}
            >
              {language === 'ru' ? 'Обычная' : 'Comfortable'}
            </button>
            <button
              onClick={() => onChangeDensity('compact')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition ${density === 'compact' ? 'bg-teal-600 text-white' : 'text-slate-500'}`}
            >
              {language === 'ru' ? 'Компактная' : 'Compact'}
            </button>
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-slate-700 dark:text-slate-200 block mb-2">
            {language === 'ru' ? 'Эффекты Liquid Glass' : 'Liquid Glass Effects'}
          </label>
          <div className="flex gap-1.5 p-1 rounded-xl glass-subtle">
            <button
              onClick={() => onChangeGlassMode('full')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition ${glassMode === 'full' ? 'bg-teal-600 text-white' : 'text-slate-500'}`}
            >
              {language === 'ru' ? 'Полные' : 'Full'}
            </button>
            <button
              onClick={() => onChangeGlassMode('reduced')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition ${glassMode === 'reduced' ? 'bg-teal-600 text-white' : 'text-slate-500'}`}
            >
              {language === 'ru' ? 'Упрощённые' : 'Reduced'}
            </button>
          </div>
        </div>
      </div>

      {/* Live Backend & External API Status */}
      <div className="density-pad rounded-2xl glass-panel flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {language === 'ru' ? 'Статус вычислительного сервера и API' : 'Compute Server & API Diagnostics'}
          </h2>
          <button
            onClick={() => loadStatus(true)}
            disabled={checking}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
            {language === 'ru' ? 'Проверить PubChem / ChEMBL' : 'Check PubChem / ChEMBL'}
          </button>
        </div>

        {status && (
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs font-mono tabular-nums">
            <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B101A]">
              <dt className="text-[11px] font-sans text-slate-500">Node.js Runtime</dt>
              <dd className="text-slate-900 dark:text-slate-100 mt-0.5">{status.nodeVersion}</dd>
            </div>
            <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B101A]">
              <dt className="text-[11px] font-sans text-slate-500">Host RAM (real)</dt>
              <dd className="text-slate-900 dark:text-slate-100 mt-0.5">{status.ramUsedMB} / {status.ramTotalMB} MB</dd>
            </div>
            <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B101A]">
              <dt className="text-[11px] font-sans text-slate-500">Heap / CPUs</dt>
              <dd className="text-slate-900 dark:text-slate-100 mt-0.5">{status.heapUsedMB} MB · {status.cpuCount} vCPU</dd>
            </div>
            <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B101A]">
              <dt className="text-[11px] font-sans text-slate-500">PubChem PUG REST</dt>
              <dd className={status.pubchemReachable === true ? 'text-teal-500' : status.pubchemReachable === false ? 'text-rose-500' : 'text-slate-400'}>
                {status.pubchemReachable === null ? 'Not tested' : status.pubchemReachable ? 'Reachable' : 'Unreachable'}
              </dd>
            </div>
            <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B101A]">
              <dt className="text-[11px] font-sans text-slate-500">ChEMBL REST</dt>
              <dd className={status.chemblReachable === true ? 'text-teal-500' : status.chemblReachable === false ? 'text-rose-500' : 'text-slate-400'}>
                {status.chemblReachable === null ? 'Not tested' : status.chemblReachable ? 'Reachable' : 'Unreachable'}
              </dd>
            </div>
            <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B101A]">
              <dt className="text-[11px] font-sans text-slate-500">AI Assistant Service</dt>
              <dd className={(status.anyAiConfigured ?? status.geminiConfigured) ? 'text-teal-500' : 'text-amber-500'}>
                {(status.anyAiConfigured ?? status.geminiConfigured)
                  ? status.aiConfiguredCount && status.aiConfiguredCount > 0
                    ? `Ready (${status.aiConfiguredCount} configured)`
                    : 'Ready'
                  : 'No key configured'}
              </dd>
            </div>
          </dl>
        )}
      </div>

      {/* Safety Policy */}
      <div className="density-pad rounded-2xl glass-panel flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-teal-500 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          <div className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
            {language === 'ru' ? 'Обязательная политика безопасности MOLECULE LAB' : 'MOLECULE LAB Mandatory Safety Policy'}
          </div>
          <p>
            {language === 'ru'
              ? 'Платформа предназначена исключительно для безопасных научных исследований материалов и соединений низкого риска. Генерация, оптимизация и экспорт химического оружия, боевых отравляющих агентов, взрывчатых веществ и соединений с намеренно усиленной токсичностью автоматически блокируются на клиенте и сервере.'
              : 'This platform is restricted to safe scientific discovery and low-risk materials/compounds. Generation, optimization, and export of chemical weapons, nerve agents, explosives, or toxicity-enhanced compounds are automatically blocked on both client and server.'}
          </p>
        </div>
      </div>
    </div>
  );
}
