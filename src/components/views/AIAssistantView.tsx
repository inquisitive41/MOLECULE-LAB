import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BookmarkPlus,
  CheckCircle2,
  FilePlus2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  AIChatMessageRecord,
  AIProfileProtocol,
  AIProfileSecretSlot,
  AIProviderId,
  AIProviderInfo,
  AIReportEntry,
  CustomAIProfile,
  Language,
  MoleculeRecord,
  ProjectRecord,
} from '../../../shared/types.ts';
import { genId } from '../../../shared/chemEngine.ts';
import { TRANSLATIONS } from '../../i18n/translations.ts';
import { GlassButton, GlassDialog, GlassDropdown, GlassInput } from '../glass/LiquidGlass.tsx';

interface AIAssistantViewProps {
  project: ProjectRecord;
  activeMolecule: MoleculeRecord | null;
  language: Language;
  onUpdateChatHistory?: (history: AIChatMessageRecord[]) => void;
  onSaveToReport?: (entry: AIReportEntry) => void;
  onAppendToMoleculeNotes?: (molId: string, text: string) => void;
}

type ChatMsg = AIChatMessageRecord;

interface ProfilePreset {
  key: string;
  label: string;
  protocol: AIProfileProtocol;
  baseUrl: string;
  model: string;
  secretSlot: AIProfileSecretSlot;
}

const PROFILE_PRESETS: ProfilePreset[] = [
  {
    key: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
    secretSlot: 'OPENROUTER_API_KEY',
  },
  {
    key: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    secretSlot: 'DEEPSEEK_API_KEY',
  },
  {
    key: 'groq',
    label: 'Groq',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    secretSlot: 'GROQ_API_KEY',
  },
  {
    key: 'mistral',
    label: 'Mistral',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    model: 'mistral-small-latest',
    secretSlot: 'MISTRAL_API_KEY',
  },
  {
    key: 'together',
    label: 'Together AI',
    protocol: 'openai_compatible',
    baseUrl: 'https://api.together.xyz/v1',
    model: 'meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo',
    secretSlot: 'TOGETHER_API_KEY',
  },
  {
    key: 'custom_openai',
    label: 'Custom OpenAI',
    protocol: 'openai_compatible',
    baseUrl: '',
    model: '',
    secretSlot: 'CUSTOM_AI_API_KEY',
  },
  {
    key: 'custom_anthropic',
    label: 'Custom Anthropic',
    protocol: 'anthropic_compatible',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-20250514',
    secretSlot: 'ANTHROPIC_API_KEY',
  },
];

const SECRET_SLOT_OPTIONS: Array<{ value: AIProfileSecretSlot; labelRu: string; labelEn: string }> = [
  { value: 'CUSTOM_AI_API_KEY', labelRu: 'CUSTOM_AI_API_KEY (любой HTTPS URL)', labelEn: 'CUSTOM_AI_API_KEY (any HTTPS URL)' },
  { value: 'none', labelRu: 'Без ключа (публичный / шлюз)', labelEn: 'No key (open / gateway)' },
  { value: 'OPENROUTER_API_KEY', labelRu: 'OPENROUTER_API_KEY (openrouter.ai)', labelEn: 'OPENROUTER_API_KEY (openrouter.ai)' },
  { value: 'DEEPSEEK_API_KEY', labelRu: 'DEEPSEEK_API_KEY (api.deepseek.com)', labelEn: 'DEEPSEEK_API_KEY (api.deepseek.com)' },
  { value: 'GROQ_API_KEY', labelRu: 'GROQ_API_KEY (api.groq.com)', labelEn: 'GROQ_API_KEY (api.groq.com)' },
  { value: 'MISTRAL_API_KEY', labelRu: 'MISTRAL_API_KEY (api.mistral.ai)', labelEn: 'MISTRAL_API_KEY (api.mistral.ai)' },
  { value: 'TOGETHER_API_KEY', labelRu: 'TOGETHER_API_KEY (api.together.xyz)', labelEn: 'TOGETHER_API_KEY (api.together.xyz)' },
  { value: 'OPENAI_API_KEY', labelRu: 'OPENAI_API_KEY (api.openai.com)', labelEn: 'OPENAI_API_KEY (api.openai.com)' },
  { value: 'ANTHROPIC_API_KEY', labelRu: 'ANTHROPIC_API_KEY (api.anthropic.com)', labelEn: 'ANTHROPIC_API_KEY (api.anthropic.com)' },
];

const FALLBACK_PROVIDERS: AIProviderInfo[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    configured: false,
    defaultModel: 'gemini-helium',
    models: ['gemini-helium', 'gemini-2.5-flash', 'gemini-2.5-pro'],
    supportsCustomModel: false,
    requiredEnvVars: ['GEMINI_API_KEY'],
    endpointHint: 'Google GenAI Interactions API',
  },
];

const PROFILE_PREFIX = 'profile:';

function isBuiltInId(val: string): val is AIProviderId {
  return val === 'gemini' || val === 'openai' || val === 'anthropic' || val === 'custom';
}

export function AIAssistantView({
  project,
  activeMolecule,
  language,
  onUpdateChatHistory,
  onSaveToReport,
  onAppendToMoleculeNotes,
}: AIAssistantViewProps) {
  const t = TRANSLATIONS[language];
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>(() => project.aiHistory ?? []);
  const [savedBadges, setSavedBadges] = useState<Record<string, boolean>>({});

  // Sync chat history when switching active project
  const activeProjectIdRef = useRef(project.id);
  useEffect(() => {
    activeProjectIdRef.current = project.id;
    setMessages(project.aiHistory ?? []);
    setSavedBadges({});
  }, [project.id]);

  const appendMessages = (next: ChatMsg[]) => {
    const trimmed = next.slice(-60);
    setMessages(trimmed);
    onUpdateChatHistory?.(trimmed);
  };

  const [providers, setProviders] = useState<AIProviderInfo[]>(FALLBACK_PROVIDERS);
  const [profiles, setProfiles] = useState<CustomAIProfile[]>([]);
  const [providersLoading, setProvidersLoading] = useState(false);

  // selection can be a built-in AIProviderId or "profile:<id>"
  const [selectedSource, setSelectedSource] = useState<string>(() => {
    const saved = localStorage.getItem('ml_ai_source');
    if (saved && (isBuiltInId(saved) || saved.startsWith(PROFILE_PREFIX))) return saved;
    const legacy = localStorage.getItem('ml_ai_provider');
    return legacy && isBuiltInId(legacy) ? legacy : 'gemini';
  });
  const [selectedModel, setSelectedModel] = useState<string>(() => localStorage.getItem('ml_ai_model') || '');
  const [customModelInput, setCustomModelInput] = useState<string>('');
  const [temperature, setTemperature] = useState<number>(() => {
    const saved = Number(localStorage.getItem('ml_ai_temp'));
    return Number.isFinite(saved) && saved >= 0 && saved <= 1.2 ? saved : 0.2;
  });

  // Modal state for adding, editing & managing custom AI endpoints
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [formLabel, setFormLabel] = useState('');
  const [formProtocol, setFormProtocol] = useState<AIProfileProtocol>('openai_compatible');
  const [formBaseUrl, setFormBaseUrl] = useState('');
  const [formModel, setFormModel] = useState('');
  const [formSecretSlot, setFormSecretSlot] = useState<AIProfileSecretSlot>('CUSTOM_AI_API_KEY');
  const [formTemp, setFormTemp] = useState('0.2');
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; text: string }>>({});

  const loadAllEndpoints = async () => {
    setProvidersLoading(true);
    try {
      const [provRes, profRes] = await Promise.all([
        fetch('/api/v1/ai/providers'),
        fetch('/api/v1/ai/profiles'),
      ]);
      if (provRes.ok) {
        const data = (await provRes.json()) as { providers?: AIProviderInfo[] };
        if (Array.isArray(data.providers) && data.providers.length > 0) {
          setProviders(data.providers);
        }
      }
      if (profRes.ok) {
        const data = (await profRes.json()) as { profiles?: CustomAIProfile[] };
        if (Array.isArray(data.profiles)) {
          setProfiles(data.profiles);
        }
      }
    } catch {
      // retain existing state
    } finally {
      setProvidersLoading(false);
      setEndpointsLoaded(true);
    }
  };

  useEffect(() => {
    loadAllEndpoints();
  }, []);

  const activeProfile = useMemo(() => {
    if (!selectedSource.startsWith(PROFILE_PREFIX)) return null;
    const pid = selectedSource.slice(PROFILE_PREFIX.length);
    return profiles.find((p) => p.id === pid) ?? null;
  }, [profiles, selectedSource]);

  const activeBuiltIn = useMemo(() => {
    if (selectedSource.startsWith(PROFILE_PREFIX) && activeProfile) return null;
    const id = isBuiltInId(selectedSource) ? selectedSource : 'gemini';
    return providers.find((p) => p.id === id) ?? providers[0];
  }, [providers, selectedSource, activeProfile]);

  // Fallback gracefully if a selected custom profile was deleted or no longer exists
  const [endpointsLoaded, setEndpointsLoaded] = useState(false);
  useEffect(() => {
    if (endpointsLoaded && !providersLoading && selectedSource.startsWith(PROFILE_PREFIX) && !activeProfile) {
      setSelectedSource('gemini');
    }
  }, [endpointsLoaded, providersLoading, selectedSource, activeProfile]);

  // Sync model selection when switching provider/profile
  useEffect(() => {
    if (activeProfile) {
      if (selectedModel !== activeProfile.model && selectedModel !== '__custom__') {
        setSelectedModel(activeProfile.model);
        setCustomModelInput('');
      }
      return;
    }
    if (!activeBuiltIn) return;
    if (
      activeBuiltIn.models.includes(selectedModel) ||
      (activeBuiltIn.supportsCustomModel && selectedModel === '__custom__')
    ) {
      return;
    }
    setSelectedModel(activeBuiltIn.defaultModel);
    setCustomModelInput('');
  }, [activeProfile, activeBuiltIn, selectedModel]);

  useEffect(() => {
    localStorage.setItem('ml_ai_source', selectedSource);
    if (selectedModel) localStorage.setItem('ml_ai_model', selectedModel);
    localStorage.setItem('ml_ai_temp', String(temperature));
  }, [selectedSource, selectedModel, temperature]);

  const effectiveModel =
    selectedModel === '__custom__' && customModelInput.trim()
      ? customModelInput.trim()
      : activeProfile
        ? selectedModel || activeProfile.model
        : selectedModel || activeBuiltIn?.defaultModel || 'gemini-helium';

  const isEndpointConfigured = activeProfile
    ? Boolean(activeProfile.configured)
    : Boolean(activeBuiltIn?.configured);

  const resetForm = () => {
    setEditingProfileId(null);
    setFormLabel('');
    setFormBaseUrl('');
    setFormModel('');
    setFormProtocol('openai_compatible');
    setFormSecretSlot('CUSTOM_AI_API_KEY');
    setFormTemp('0.2');
  };

  const applyPreset = (preset: ProfilePreset) => {
    setFormError(null);
    setFormSuccess(null);
    setEditingProfileId(null);
    setFormLabel(preset.label);
    setFormProtocol(preset.protocol);
    setFormBaseUrl(preset.baseUrl);
    setFormModel(preset.model);
    setFormSecretSlot(preset.secretSlot);
  };

  const startEditProfile = (p: CustomAIProfile) => {
    setFormError(null);
    setFormSuccess(null);
    setEditingProfileId(p.id);
    setFormLabel(p.label);
    setFormProtocol(p.protocol);
    setFormBaseUrl(p.baseUrl);
    setFormModel(p.model);
    setFormSecretSlot(p.secretSlot);
    setFormTemp(String(p.defaultTemperature));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    setFormSaving(true);
    try {
      const isEdit = Boolean(editingProfileId);
      const url = isEdit
        ? `/api/v1/ai/profiles/${encodeURIComponent(editingProfileId!)}`
        : '/api/v1/ai/profiles';
      const res = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: formLabel.trim(),
          protocol: formProtocol,
          baseUrl: formBaseUrl.trim(),
          model: formModel.trim(),
          secretSlot: formSecretSlot,
          defaultTemperature: Number(formTemp) || 0.2,
        }),
      });
      const data = (await res.json()) as { profile?: CustomAIProfile; error?: string };
      if (!res.ok || !data.profile) {
        setFormError(data.error || `HTTP ${res.status}`);
        return;
      }
      const savedProfile = data.profile;
      if (isEdit) {
        setProfiles((prev) => prev.map((p) => (p.id === savedProfile.id ? savedProfile : p)));
      } else {
        setProfiles((prev) => [savedProfile, ...prev]);
      }
      setSelectedSource(`${PROFILE_PREFIX}${savedProfile.id}`);
      setSelectedModel(savedProfile.model);
      setTemperature(savedProfile.defaultTemperature);
      resetForm();
      setFormSuccess(
        language === 'ru'
          ? `Профиль «${savedProfile.label}» ${isEdit ? 'обновлён' : 'сохранён и выбран'}.`
          : `Profile "${savedProfile.label}" ${isEdit ? 'updated' : 'saved and selected'}.`,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setFormSaving(false);
    }
  };

  const handleDeleteProfile = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/ai/profiles/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) return;
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      setTestResults((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (selectedSource === `${PROFILE_PREFIX}${id}`) {
        setSelectedSource('gemini');
      }
    } catch {
      // ignore
    }
  };

  const handleTestProfile = async (id: string) => {
    setTestingId(id);
    try {
      const res = await fetch(`/api/v1/ai/profiles/${encodeURIComponent(id)}/test`, {
        method: 'POST',
      });
      const data = (await res.json()) as { ok?: boolean; model?: string; latencyMs?: number; error?: string };
      if (res.ok && data.ok) {
        setTestResults((prev) => ({
          ...prev,
          [id]: {
            ok: true,
            text: `OK · ${data.model ?? ''} · ${data.latencyMs ?? 0} ms`,
          },
        }));
      } else {
        setTestResults((prev) => ({
          ...prev,
          [id]: {
            ok: false,
            text: data.error || `HTTP ${res.status}`,
          },
        }));
      }
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [id]: {
          ok: false,
          text: err instanceof Error ? err.message : 'Connection failed',
        },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const suggestions =
    language === 'ru'
      ? [
          'Проанализируй распределение MW, LogP и TPSA в активном проекте.',
          'Сравни выбранную молекулу с лидерами проекта и укажи ограничения моделей.',
          'Какие данные отсутствуют и требуют квантово-химической или экспериментальной проверки?',
          'Предложи безопасные направления для следующей итерации оптимизации.',
        ]
      : [
          'Analyze the MW, LogP, and TPSA distribution in the active project.',
          'Compare the selected molecule against project candidates and note model limitations.',
          'Which parameters are missing and require QM or experimental verification?',
          'Suggest safe directions for the next multi-objective optimization cycle.',
        ];

  const sendPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || loading) return;
    setLoading(true);
    setInput('');
    const userMsg: ChatMsg = { role: 'user', text: clean, ts: new Date().toLocaleTimeString() };
    const withUser = [...messages, userMsg];
    appendMessages(withUser);

    const context = {
      project: {
        id: project.id,
        name: project.name,
        goal: project.goal,
        constraints: project.targetConstraints,
        allowedElements: project.allowedElements,
        moleculeCount: project.molecules.length,
      },
      activeMolecule: activeMolecule
        ? {
            name: activeMolecule.name,
            formula: activeMolecule.formula,
            smiles: activeMolecule.smiles,
            mw: activeMolecule.molecularWeight,
            logP: activeMolecule.logP,
            tpsa: activeMolecule.tpsa,
            hbd: activeMolecule.hbd,
            hba: activeMolecule.hba,
            solubilityLogS: activeMolecule.solubilityLogS,
            qedEstimate: activeMolecule.qedEstimate,
            saEstimate: activeMolecule.saEstimate,
            lipinskiViolations: activeMolecule.lipinskiViolations,
            toxicity: activeMolecule.toxicity.overallStatus,
            alerts: activeMolecule.toxicity.alerts.map((a) => a.code),
            stabilityAxes: activeMolecule.stability.axes.map((ax) => ({ axis: ax.axis, status: ax.status })),
            reviewStatus: activeMolecule.reviewStatus ?? 'unreviewed',
            tags: activeMolecule.tags ?? [],
            notes: activeMolecule.notes ?? null,
            qmResults: activeMolecule.qmResults
              ? {
                  engine: activeMolecule.qmResults.engine,
                  totalEnergyEh: activeMolecule.qmResults.totalEnergyEh,
                  homoEv: activeMolecule.qmResults.homoEv,
                  lumoEv: activeMolecule.qmResults.lumoEv,
                  gapEv: activeMolecule.qmResults.gapEv,
                  dipoleDebye: activeMolecule.qmResults.dipoleDebye,
                }
              : null,
          }
        : null,
      datasetSummary: project.molecules.slice(0, 20).map((m) => ({
        name: m.name,
        mw: m.molecularWeight,
        logP: m.logP,
        tpsa: m.tpsa,
        logS: m.solubilityLogS,
        qed: m.qedEstimate,
        tox: m.toxicity.overallStatus,
        reviewStatus: m.reviewStatus ?? 'unreviewed',
      })),
      latestOptimization: project.optimizationRuns[0]
        ? {
            totalEvaluated: project.optimizationRuns[0].totalEvaluated,
            feasibleCount: project.optimizationRuns[0].feasibleCount,
            paretoFront: project.optimizationRuns[0].paretoFront.slice(0, 5).map((c) => ({
              name: c.molecule.name,
              score: c.weightedScore,
              mw: c.molecule.molecularWeight,
              logP: c.molecule.logP,
            })),
          }
        : null,
    };

    const activeLabel = activeProfile?.label ?? activeBuiltIn?.label ?? selectedSource;
    const reqProjectId = project.id;

    try {
      const payload: Record<string, unknown> = {
        prompt: clean,
        language,
        context,
        model: effectiveModel,
        temperature,
      };
      if (activeProfile) {
        payload.profileId = activeProfile.id;
      } else {
        payload.provider = activeBuiltIn?.id ?? 'gemini';
      }

      const res = await fetch('/api/v1/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        answer?: string;
        error?: string;
        provider?: string;
        profileLabel?: string;
        model?: string;
      };
      if (activeProjectIdRef.current !== reqProjectId) return;
      if (!res.ok) {
        appendMessages([
          ...withUser,
          {
            role: 'error',
            text: data.error || `HTTP ${res.status}`,
            ts: new Date().toLocaleTimeString(),
            provider: activeLabel,
            model: effectiveModel,
          },
        ]);
      } else {
        appendMessages([
          ...withUser,
          {
            role: 'assistant',
            text: data.answer || '',
            ts: new Date().toLocaleTimeString(),
            provider: data.profileLabel || data.provider || activeLabel,
            model: data.model || effectiveModel,
            prompt: clean,
          },
        ]);
      }
    } catch (err) {
      if (activeProjectIdRef.current !== reqProjectId) return;
      appendMessages([
        ...withUser,
        {
          role: 'error',
          text: err instanceof Error ? err.message : 'Request failed',
          ts: new Date().toLocaleTimeString(),
          provider: activeLabel,
          model: effectiveModel,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 h-full min-h-[540px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{t.nav.assistant}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {language === 'ru'
              ? 'Мульти-провайдерный научный ассистент (Gemini, OpenAI, Anthropic и любые пользовательские URL/модели). Ключи не вводятся в браузере и хранятся только в Secrets / .env на сервере.'
              : 'Multi-provider scientific assistant (Gemini, OpenAI, Anthropic, and custom URL/model profiles). API keys stay strictly in server Secrets / .env and are never entered in the browser.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <GlassButton
            variant="primary"
            onClick={() => {
              setFormError(null);
              setFormSuccess(null);
              setModalOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            {language === 'ru' ? 'Добавить ИИ' : 'Add AI'}
          </GlassButton>
          {messages.length > 0 && (
            <button
              onClick={() => appendMessages([])}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {language === 'ru' ? 'Очистить' : 'Clear'}
            </button>
          )}
        </div>
      </div>

      {/* Server-Configured Provider & Custom Profile Switcher */}
      <div className="p-3 rounded-2xl glass-panel flex flex-col gap-2.5">
        <div className="flex flex-wrap items-end gap-3 text-xs">
          <div className="min-w-[210px]">
            <label className="text-[10px] font-medium text-slate-500 block mb-1">
              {language === 'ru' ? 'Провайдер / Профиль' : 'Provider / Profile'}
            </label>
            <select
              value={activeProfile ? `${PROFILE_PREFIX}${activeProfile.id}` : activeBuiltIn?.id ?? 'gemini'}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedSource(next);
                if (next.startsWith(PROFILE_PREFIX)) {
                  const found = profiles.find((p) => p.id === next.slice(PROFILE_PREFIX.length));
                  if (found) {
                    setSelectedModel(found.model);
                    setTemperature(found.defaultTemperature);
                    setCustomModelInput('');
                  }
                } else {
                  const info = providers.find((p) => p.id === next);
                  if (info) {
                    setSelectedModel(info.defaultModel);
                    setCustomModelInput('');
                  }
                }
              }}
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700"
            >
              <optgroup label={language === 'ru' ? 'Встроенные' : 'Built-in'}>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} {p.configured ? '●' : '(env missing)'}
                  </option>
                ))}
              </optgroup>
              {profiles.length > 0 && (
                <optgroup label={language === 'ru' ? 'Мои API / URL' : 'My Custom Endpoints'}>
                  {profiles.map((p) => (
                    <option key={p.id} value={`${PROFILE_PREFIX}${p.id}`}>
                      {p.label} {p.configured ? '●' : '(env missing)'}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="min-w-[200px] flex-1">
            <label className="text-[10px] font-medium text-slate-500 block mb-1">
              {language === 'ru' ? 'Модель' : 'Model'}
            </label>
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-700 font-mono"
            >
              {activeProfile ? (
                <>
                  <option value={activeProfile.model}>{activeProfile.model}</option>
                  <option value="__custom__">
                    {language === 'ru' ? 'Свой ID модели...' : 'Custom model ID...'}
                  </option>
                </>
              ) : (
                <>
                  {(activeBuiltIn?.models ?? []).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  {activeBuiltIn?.supportsCustomModel && (
                    <option value="__custom__">
                      {language === 'ru' ? 'Свой ID модели...' : 'Custom model ID...'}
                    </option>
                  )}
                </>
              )}
            </select>
          </div>

          {selectedModel === '__custom__' && (activeProfile || activeBuiltIn?.supportsCustomModel) && (
            <div className="min-w-[190px] flex-1">
              <label className="text-[10px] font-medium text-slate-500 block mb-1">
                {language === 'ru' ? 'ID модели' : 'Model ID'}
              </label>
              <input
                value={customModelInput}
                onChange={(e) => setCustomModelInput(e.target.value)}
                placeholder="deepseek/deepseek-chat"
                className="w-full px-2.5 py-1.5 rounded-lg glass-input font-mono text-xs"
              />
            </div>
          )}

          <div className="min-w-[120px]">
            <label className="text-[10px] font-medium text-slate-500 block mb-1 font-mono">
              Temp: {temperature.toFixed(2)}
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
              className="w-28 accent-teal-600"
            />
          </div>

          <button
            onClick={loadAllEndpoints}
            disabled={providersLoading}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            title={language === 'ru' ? 'Обновить статус провайдеров' : 'Refresh provider status'}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${providersLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Honest Server Readiness Status */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1.5 border-t border-slate-200/60 dark:border-white/10">
          <div className="flex items-center gap-1.5">
            {isEndpointConfigured ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                <span className="text-teal-600 dark:text-teal-400">
                  {activeProfile
                    ? activeProfile.secretSlot === 'none'
                      ? language === 'ru' ? 'Готово (без ключа)' : 'Ready (no key)'
                      : language === 'ru'
                        ? `Подключено (${activeProfile.secretSlot})`
                        : `Configured (${activeProfile.secretSlot})`
                    : language === 'ru' ? 'Подключено на сервере' : 'Configured on server'}
                </span>
              </>
            ) : (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span className="text-amber-600 dark:text-amber-400">
                  {activeProfile
                    ? language === 'ru'
                      ? `Задайте в Secrets / .env на сервере: ${activeProfile.secretSlot}`
                      : `Set in server Secrets / .env: ${activeProfile.secretSlot}`
                    : language === 'ru'
                      ? `Задайте в Secrets / .env на сервере: ${(activeBuiltIn?.requiredEnvVars ?? []).join(', ')}`
                      : `Set in server Secrets / .env: ${(activeBuiltIn?.requiredEnvVars ?? []).join(', ')}`}
                </span>
              </>
            )}
          </div>
          <span className="font-mono text-slate-500">
            {activeProfile
              ? `${activeProfile.protocol === 'anthropic_compatible' ? 'Anthropic' : 'OpenAI-compat'} · ${activeProfile.baseUrl}`
              : activeBuiltIn?.endpointHint}
          </span>
        </div>
      </div>

      {/* Suggestion prompts */}
      <div className="flex flex-wrap gap-2">
        {suggestions.map((s) => (
          <button
            key={s}
            onClick={() => sendPrompt(s)}
            disabled={loading || !isEndpointConfigured}
            className="text-left px-3 py-1.5 text-xs rounded-xl glass-subtle hover:border-teal-500/50 text-slate-700 dark:text-slate-200 transition disabled:opacity-45"
          >
            {s}
          </button>
        ))}
      </div>

      {/* Conversation History */}
      <div className="flex-1 rounded-2xl glass-panel p-4 overflow-y-auto flex flex-col gap-3 min-h-[280px]">
        {messages.length === 0 ? (
          <div className="m-auto text-center text-xs text-slate-500 max-w-md">
            {language === 'ru'
              ? 'Задайте вопрос по данным проекта, распределению свойств, импортированным QM-величинам, стабильности или оптимизации Парето.'
              : 'Ask about your project dataset, descriptor distributions, imported QM results, stability flags, or Pareto trade-offs.'}
          </div>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              className={`p-3 rounded-lg text-xs leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'self-end max-w-[85%] bg-teal-600/15 border border-teal-500/40 text-slate-900 dark:text-slate-100'
                  : m.role === 'error'
                    ? 'self-start max-w-[90%] bg-rose-500/10 border border-rose-500/40 text-rose-500'
                    : 'self-start max-w-[90%] bg-slate-50 dark:bg-[#0B101A] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              <div className="text-[10px] font-mono text-slate-500 mb-1">
                {m.role === 'user'
                  ? language === 'ru' ? 'Исследователь' : 'Researcher'
                  : m.role === 'error'
                    ? `Error (${m.provider ?? selectedSource})`
                    : `${m.provider ?? 'ai'} · ${m.model ?? 'model'}`}{' '}
                · {m.ts}
              </div>
              {m.text}
              {m.role === 'assistant' && (onSaveToReport || (onAppendToMoleculeNotes && activeMolecule)) && (
                <div className="flex flex-wrap items-center gap-2 mt-2.5 pt-2 border-t border-slate-200/70 dark:border-white/10">
                  {onSaveToReport && (
                    <button
                      type="button"
                      onClick={() => {
                        onSaveToReport({
                          id: genId('AIR'),
                          createdAt: new Date().toISOString(),
                          provider: m.provider ?? 'ai',
                          model: m.model ?? 'model',
                          prompt: m.prompt ?? '',
                          answer: m.text,
                          moleculeId: activeMolecule?.id,
                          moleculeName: activeMolecule?.name,
                        });
                        setSavedBadges((prev) => ({ ...prev, [`r-${idx}`]: true }));
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg glass-subtle hover:border-teal-500/50 text-[10px] font-medium text-slate-700 dark:text-slate-200 transition"
                    >
                      <FilePlus2 className="w-3 h-3 text-teal-500" />
                      {savedBadges[`r-${idx}`]
                        ? language === 'ru' ? 'Добавлено в отчёт ✓' : 'Added to report ✓'
                        : language === 'ru' ? 'В отчёт проекта' : 'Add to report'}
                    </button>
                  )}
                  {onAppendToMoleculeNotes && activeMolecule && (
                    <button
                      type="button"
                      onClick={() => {
                        onAppendToMoleculeNotes(
                          activeMolecule.id,
                          `[AI ${m.model ?? ''} · ${m.ts}]\n${m.text.slice(0, 600)}`,
                        );
                        setSavedBadges((prev) => ({ ...prev, [`n-${idx}`]: true }));
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg glass-subtle hover:border-teal-500/50 text-[10px] font-medium text-slate-700 dark:text-slate-200 transition"
                    >
                      <BookmarkPlus className="w-3 h-3 text-sky-500" />
                      {savedBadges[`n-${idx}`]
                        ? language === 'ru' ? `В заметках ${activeMolecule.name} ✓` : `Saved to ${activeMolecule.name} ✓`
                        : language === 'ru' ? `В заметки (${activeMolecule.name})` : `Save to notes (${activeMolecule.name})`}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))
        )}
        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-500" />
            {language === 'ru'
              ? `Запрос к ${effectiveModel}...`
              : `Querying ${effectiveModel}...`}
          </div>
        )}
      </div>

      {/* Input Bar */}
      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && sendPrompt(input)}
          placeholder={
            language === 'ru'
              ? 'Введите научный вопрос по проекту...'
              : 'Ask a scientific question grounded in this project...'
          }
          className="flex-1 px-3.5 py-2.5 text-xs rounded-xl glass-input text-slate-900 dark:text-slate-100"
        />
        <button
          onClick={() => sendPrompt(input)}
          disabled={loading || !input.trim() || !isEndpointConfigured}
          className="flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-40"
        >
          <Send className="w-3.5 h-3.5" />
          {language === 'ru' ? 'Отправить' : 'Send'}
        </button>
      </div>

      {/* Add / Manage Custom AI Endpoints Modal */}
      <GlassDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={language === 'ru' ? 'Подключение стороннего / пользовательского ИИ' : 'Add Custom AI Endpoint'}
        className="max-w-3xl max-h-[82vh] overflow-y-auto"
      >
        <div className="flex flex-col gap-4 text-xs">
          {/* Quick Templates */}
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              {language === 'ru' ? 'Быстрые шаблоны:' : 'Quick presets:'}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PROFILE_PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="px-2.5 py-1 rounded-lg glass-subtle hover:border-teal-500/50 text-[11px] text-slate-800 dark:text-slate-100 transition"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] font-medium text-slate-500 block mb-1">
                  {language === 'ru' ? 'Название профиля' : 'Profile Name'}
                </label>
                <GlassInput
                  required
                  maxLength={60}
                  value={formLabel}
                  onChange={(e) => setFormLabel(e.target.value)}
                  placeholder="OpenRouter Llama 3.3"
                  className="w-full"
                />
              </div>

              <div>
                <label className="text-[10px] font-medium text-slate-500 block mb-1">
                  {language === 'ru' ? 'Протокол API' : 'API Protocol'}
                </label>
                <GlassDropdown
                  value={formProtocol}
                  onChange={(e) => setFormProtocol(e.target.value as AIProfileProtocol)}
                  className="w-full"
                >
                  <option value="openai_compatible">OpenAI-compatible (/chat/completions)</option>
                  <option value="anthropic_compatible">Anthropic-compatible (/messages)</option>
                </GlassDropdown>
              </div>
            </div>

            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">
                Base URL (HTTPS)
              </label>
              <GlassInput
                required
                type="url"
                value={formBaseUrl}
                onChange={(e) => setFormBaseUrl(e.target.value)}
                placeholder="https://openrouter.ai/api/v1"
                className="w-full font-mono"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="text-[10px] font-medium text-slate-500 block mb-1">
                  {language === 'ru' ? 'ID модели' : 'Model ID'}
                </label>
                <GlassInput
                  required
                  value={formModel}
                  onChange={(e) => setFormModel(e.target.value)}
                  placeholder="deepseek/deepseek-chat"
                  className="w-full font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] font-medium text-slate-500 block mb-1">
                  {language === 'ru' ? 'Температура' : 'Default Temp'}
                </label>
                <GlassInput
                  type="number"
                  min={0}
                  max={1.5}
                  step={0.05}
                  value={formTemp}
                  onChange={(e) => setFormTemp(e.target.value)}
                  className="w-full font-mono"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] font-medium text-slate-500 block mb-1">
                {language === 'ru' ? 'Серверный секрет (имя переменной)' : 'Server Secret Slot (env var name)'}
              </label>
              <GlassDropdown
                value={formSecretSlot}
                onChange={(e) => setFormSecretSlot(e.target.value as AIProfileSecretSlot)}
                className="w-full font-mono"
              >
                {SECRET_SLOT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {language === 'ru' ? opt.labelRu : opt.labelEn}
                  </option>
                ))}
              </GlassDropdown>
              <p className="text-[10px] text-slate-500 mt-1">
                {language === 'ru'
                  ? 'Сам API-ключ в браузер не вводится — добавьте значение выбранной переменной в серверные Secrets / .env.'
                  : 'Raw API keys are never entered in the browser — set the selected variable value in server Secrets / .env.'}
              </p>
            </div>

            {formError && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-600 dark:text-rose-400 text-[11px]">
                {formError}
              </div>
            )}
            {formSuccess && (
              <div className="p-2.5 rounded-xl bg-teal-500/10 border border-teal-500/40 text-teal-700 dark:text-teal-300 text-[11px]">
                {formSuccess}
              </div>
            )}

            <div className="flex justify-end gap-2">
              {editingProfileId && (
                <GlassButton type="button" onClick={resetForm}>
                  {language === 'ru' ? 'Отменить правку' : 'Cancel edit'}
                </GlassButton>
              )}
              <GlassButton type="button" onClick={() => setModalOpen(false)}>
                {language === 'ru' ? 'Закрыть' : 'Close'}
              </GlassButton>
              <GlassButton type="submit" variant="primary" disabled={formSaving}>
                {formSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : editingProfileId ? (
                  <Pencil className="w-3.5 h-3.5" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                {editingProfileId
                  ? language === 'ru' ? 'Обновить профиль' : 'Update Profile'
                  : language === 'ru' ? 'Сохранить профиль' : 'Save Profile'}
              </GlassButton>
            </div>
          </form>

          {/* Saved Custom Profiles List */}
          <div className="pt-3 border-t border-slate-200/60 dark:border-white/10">
            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-2">
              {language === 'ru'
                ? `Сохранённые профили (${profiles.length})`
                : `Saved Profiles (${profiles.length})`}
            </div>
            {profiles.length === 0 ? (
              <div className="text-[11px] text-slate-500 py-2">
                {language === 'ru'
                  ? 'Пока нет добавленных пользовательских API. Выберите шаблон или введите URL выше.'
                  : 'No custom AI endpoints saved yet. Pick a preset or enter a URL above.'}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {profiles.map((p) => {
                  const tRes = testResults[p.id];
                  return (
                    <div
                      key={p.id}
                      className="p-2.5 rounded-xl glass-subtle flex flex-col gap-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            <span>{p.label}</span>
                            <span
                              className={`text-[10px] font-mono ${
                                p.configured ? 'text-teal-600 dark:text-teal-400' : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {p.configured ? '● ready' : '○ env missing'}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 truncate">
                            {p.model} · {p.baseUrl} · {p.secretSlot}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <GlassButton
                            type="button"
                            onClick={() => startEditProfile(p)}
                            aria-label="Edit profile"
                            title={language === 'ru' ? 'Редактировать профиль' : 'Edit profile'}
                          >
                            <Pencil className="w-3 h-3" />
                          </GlassButton>
                          <GlassButton
                            type="button"
                            onClick={() => handleTestProfile(p.id)}
                            disabled={testingId === p.id}
                          >
                            {testingId === p.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Activity className="w-3 h-3" />
                            )}
                            {language === 'ru' ? 'Тест' : 'Test'}
                          </GlassButton>
                          <GlassButton
                            type="button"
                            variant="danger"
                            onClick={() => handleDeleteProfile(p.id)}
                            aria-label="Delete profile"
                          >
                            <Trash2 className="w-3 h-3" />
                          </GlassButton>
                        </div>
                      </div>
                      {tRes && (
                        <div
                          className={`text-[10px] font-mono ${
                            tRes.ok ? 'text-teal-600 dark:text-teal-400' : 'text-rose-500'
                          }`}
                        >
                          {tRes.text}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </GlassDialog>
    </div>
  );
}
