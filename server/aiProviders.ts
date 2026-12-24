/**
 * MOLECULE LAB — Server-Side Multi-Provider AI Adapter Layer
 *
 * Supports:
 *  - Gemini (@google/genai Interactions API)
 *  - OpenAI / ChatGPT (Chat Completions API)
 *  - Anthropic / Claude (Messages API)
 *  - Custom OpenAI-Compatible APIs (OpenRouter, DeepSeek, Groq, vLLM, LM Studio, Ollama)
 *
 * Security guarantees:
 *  - All API keys and custom endpoint URLs are read strictly from server-side process.env.
 *  - Provider listings never return keys or credentials.
 *  - Custom base URLs are strictly validated against safe schemes and blocked metadata hosts.
 *  - Model identifiers and temperature parameters are validated before dispatch.
 */

import { GoogleGenAI } from '@google/genai';
import type {
  AIProfileProtocol,
  AIProfileSecretSlot,
  AIProviderId,
  AIProviderInfo,
  CustomAIProfile,
} from '../shared/types.ts';

export const ALLOWED_PROVIDERS = new Set<AIProviderId>(['gemini', 'openai', 'anthropic', 'custom']);
const MODEL_ID_RE = /^[A-Za-z0-9._:/-]{1,128}$/;

function normalizeMappedIpv4(host: string): string | null {
  if (!host.startsWith('::ffff:')) return null;
  const tail = host.slice(7);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(tail)) return tail;
  const parts = tail.split(':');
  if (parts.length === 2 && /^[0-9a-f]{1,4}$/i.test(parts[0]) && /^[0-9a-f]{1,4}$/i.test(parts[1])) {
    const hi = parseInt(parts[0], 16);
    const lo = parseInt(parts[1], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

function isBlockedIpv4(ip: string, allowLocal: boolean): boolean {
  if (ip === '0.0.0.0' || ip.startsWith('0.') || ip.startsWith('169.254.')) return true;
  if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) return true;
  if (!allowLocal) {
    if (
      ip.startsWith('127.') ||
      ip.startsWith('10.') ||
      ip.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
    ) {
      return true;
    }
  }
  return false;
}

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host.startsWith('fe80:') ||
    host === '::'
  ) {
    return true;
  }
  const allowLocal = process.env.CUSTOM_AI_ALLOW_LOCAL === 'true';
  const mappedV4 = normalizeMappedIpv4(host);
  if (mappedV4) {
    return isBlockedIpv4(mappedV4, allowLocal);
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return isBlockedIpv4(host, allowLocal);
  }
  if (!allowLocal) {
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd')
    ) {
      return true;
    }
  }
  return false;
}

export function validateCustomBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('CUSTOM_AI_BASE_URL is not a valid URL.');
  }
  const allowHttp = process.env.CUSTOM_AI_ALLOW_HTTP === 'true';
  if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
    throw new Error('CUSTOM_AI_BASE_URL must use https:// (set CUSTOM_AI_ALLOW_HTTP=true only for trusted private HTTP servers).');
  }
  if (parsed.username || parsed.password) {
    throw new Error('CUSTOM_AI_BASE_URL must not contain embedded credentials.');
  }
  if (isBlockedHost(parsed.hostname)) {
    throw new Error('CUSTOM_AI_BASE_URL targets a disallowed internal or metadata host.');
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
}

export function validateModelId(raw: unknown, fallback: string): string {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw !== 'string') throw new Error('Model identifier must be a string.');
  const trimmed = raw.trim();
  if (!MODEL_ID_RE.test(trimmed) || trimmed.includes('..')) {
    throw new Error('Invalid model identifier format.');
  }
  return trimmed;
}

export function validateTemperature(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) throw new Error('Temperature must be a finite number.');
  return Math.max(0, Math.min(1.5, Number(num.toFixed(2))));
}

export function listAIProviders(): AIProviderInfo[] {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const openaiConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());
  const anthropicConfigured = Boolean(process.env.ANTHROPIC_API_KEY?.trim());

  let customConfigured = false;
  let customEndpointHint = 'env: CUSTOM_AI_BASE_URL';
  const rawCustomUrl = process.env.CUSTOM_AI_BASE_URL?.trim() ?? '';
  if (rawCustomUrl) {
    try {
      const normalized = validateCustomBaseUrl(rawCustomUrl);
      const u = new URL(normalized);
      customConfigured = true;
      customEndpointHint = u.hostname;
    } catch {
      customConfigured = false;
      customEndpointHint = 'Invalid CUSTOM_AI_BASE_URL';
    }
  }

  const customDefaultModel = validateModelId(
    process.env.CUSTOM_AI_MODEL?.trim() || undefined,
    'openai/gpt-4o-mini',
  );
  const customModelsEnv = (process.env.CUSTOM_AI_MODELS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => MODEL_ID_RE.test(s));
  const customModels = customModelsEnv.length > 0
    ? [...new Set([customDefaultModel, ...customModelsEnv])]
    : [customDefaultModel];

  return [
    {
      id: 'gemini',
      label: 'Google Gemini',
      configured: geminiConfigured,
      defaultModel: 'gemini-helium',
      models: ['gemini-helium', 'gemini-2.5-flash', 'gemini-2.5-pro'],
      supportsCustomModel: false,
      requiredEnvVars: ['GEMINI_API_KEY'],
      endpointHint: 'Google GenAI Interactions API',
    },
    {
      id: 'openai',
      label: 'OpenAI (ChatGPT)',
      configured: openaiConfigured,
      defaultModel: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
      supportsCustomModel: true,
      requiredEnvVars: ['OPENAI_API_KEY'],
      endpointHint: 'api.openai.com/v1',
    },
    {
      id: 'anthropic',
      label: 'Anthropic (Claude)',
      configured: anthropicConfigured,
      defaultModel: 'claude-sonnet-4-20250514',
      models: ['claude-sonnet-4-20250514', 'claude-3-7-sonnet-20250219', 'claude-3-5-haiku-20241022'],
      supportsCustomModel: true,
      requiredEnvVars: ['ANTHROPIC_API_KEY'],
      endpointHint: 'api.anthropic.com/v1',
    },
    {
      id: 'custom',
      label: (process.env.CUSTOM_AI_LABEL?.trim() || 'Custom OpenAI-Compatible').slice(0, 48),
      configured: customConfigured,
      defaultModel: customDefaultModel,
      models: customModels,
      supportsCustomModel: true,
      requiredEnvVars: ['CUSTOM_AI_BASE_URL', 'CUSTOM_AI_API_KEY (opt)', 'CUSTOM_AI_MODEL (opt)'],
      endpointHint: customEndpointHint,
    },
  ];
}

export const ALLOWED_PROTOCOLS = new Set<AIProfileProtocol>(['openai_compatible', 'anthropic_compatible']);

export const ALLOWED_SECRET_SLOTS = new Set<AIProfileSecretSlot>([
  'none',
  'CUSTOM_AI_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'OPENROUTER_API_KEY',
  'DEEPSEEK_API_KEY',
  'GROQ_API_KEY',
  'MISTRAL_API_KEY',
  'TOGETHER_API_KEY',
]);

export const PRESET_SECRET_HOSTS: Record<
  Exclude<AIProfileSecretSlot, 'none' | 'CUSTOM_AI_API_KEY'>,
  string
> = {
  OPENAI_API_KEY: 'api.openai.com',
  ANTHROPIC_API_KEY: 'api.anthropic.com',
  OPENROUTER_API_KEY: 'openrouter.ai',
  DEEPSEEK_API_KEY: 'api.deepseek.com',
  GROQ_API_KEY: 'api.groq.com',
  MISTRAL_API_KEY: 'api.mistral.ai',
  TOGETHER_API_KEY: 'api.together.xyz',
};

function hostnameMatchesAllowed(hostname: string, allowedHost: string): boolean {
  const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowed = allowedHost.toLowerCase();
  return clean === allowed || clean.endsWith(`.${allowed}`);
}

export interface ValidatedProfileInput {
  label: string;
  protocol: AIProfileProtocol;
  baseUrl: string;
  model: string;
  secretSlot: AIProfileSecretSlot;
  defaultTemperature: number;
}

export function validateProfileInput(raw: unknown): ValidatedProfileInput {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid profile payload.');
  }
  const input = raw as Record<string, unknown>;

  const rawLabel = typeof input.label === 'string' ? input.label.trim() : '';
  if (!rawLabel || rawLabel.length > 60) {
    throw new Error('Profile name is required (1–60 characters).');
  }

  const protocol = String(input.protocol ?? 'openai_compatible').trim() as AIProfileProtocol;
  if (!ALLOWED_PROTOCOLS.has(protocol)) {
    throw new Error('Protocol must be openai_compatible or anthropic_compatible.');
  }

  const rawUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : '';
  if (!rawUrl) {
    throw new Error('Base URL is required.');
  }
  const baseUrl = validateCustomBaseUrl(rawUrl);

  const rawModel = typeof input.model === 'string' ? input.model.trim() : '';
  if (!rawModel) {
    throw new Error('Model ID is required.');
  }
  const model = validateModelId(rawModel, rawModel);

  const secretSlot = String(input.secretSlot ?? 'none').trim() as AIProfileSecretSlot;
  if (!ALLOWED_SECRET_SLOTS.has(secretSlot)) {
    throw new Error('Invalid server secret slot selected.');
  }

  if (secretSlot !== 'none' && secretSlot !== 'CUSTOM_AI_API_KEY') {
    const requiredHost = PRESET_SECRET_HOSTS[secretSlot];
    const parsedHost = new URL(baseUrl).hostname;
    if (!hostnameMatchesAllowed(parsedHost, requiredHost)) {
      throw new Error(
        `Secret slot ${secretSlot} can only be bound to ${requiredHost} (got ${parsedHost}). Use CUSTOM_AI_API_KEY or none for arbitrary URLs.`,
      );
    }
  }

  const defaultTemperature = validateTemperature(input.defaultTemperature) ?? 0.2;

  return {
    label: rawLabel,
    protocol,
    baseUrl,
    model,
    secretSlot,
    defaultTemperature,
  };
}

export function resolveSecretForProfile(profile: CustomAIProfile): string | undefined {
  if (profile.secretSlot === 'none') return undefined;
  if (!ALLOWED_SECRET_SLOTS.has(profile.secretSlot)) {
    throw new Error('Profile references an unsupported secret slot.');
  }
  const safeBaseUrl = validateCustomBaseUrl(profile.baseUrl);
  if (profile.secretSlot !== 'CUSTOM_AI_API_KEY') {
    const requiredHost = PRESET_SECRET_HOSTS[profile.secretSlot];
    const parsedHost = new URL(safeBaseUrl).hostname;
    if (!hostnameMatchesAllowed(parsedHost, requiredHost)) {
      throw new Error(
        `Refusing to send ${profile.secretSlot} to non-official host ${parsedHost}.`,
      );
    }
  }
  const val = process.env[profile.secretSlot]?.trim();
  return val || undefined;
}

export function isProfileConfigured(profile: CustomAIProfile): boolean {
  if (profile.secretSlot === 'none') return true;
  try {
    return Boolean(resolveSecretForProfile(profile));
  } catch {
    return false;
  }
}

export interface CallAIProviderOptions {
  provider: AIProviderId;
  model?: string;
  temperature?: number;
  systemInstruction: string;
  userMessage: string;
}

export interface CallAIProviderResult {
  answer: string;
  provider: string;
  model: string;
}

async function callOpenAICompatible(params: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  temperature?: number;
  systemInstruction: string;
  userMessage: string;
  provider: string;
  providerLabel: string;
}): Promise<CallAIProviderResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.apiKey) {
    headers.Authorization = `Bearer ${params.apiKey}`;
  }

  const body: Record<string, unknown> = {
    model: params.model,
    messages: [
      { role: 'system', content: params.systemInstruction },
      { role: 'user', content: params.userMessage },
    ],
  };
  if (params.temperature !== undefined) {
    body.temperature = params.temperature;
  }

  const endpoint = `${params.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const safeSnippet = errText.slice(0, 240).replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]');
    throw new Error(`${params.providerLabel} returned HTTP ${res.status}${safeSnippet ? `: ${safeSnippet}` : ''}`);
  }

  const data = (await res.json()) as {
    model?: string;
    choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
  };

  const content = data.choices?.[0]?.message?.content;
  const answer =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((part) => part.text ?? '').join('\n')
        : '';

  if (!answer.trim()) {
    throw new Error(`Empty response received from ${params.providerLabel}.`);
  }

  return {
    answer: answer.trim(),
    provider: params.provider,
    model: data.model || params.model,
  };
}

async function callAnthropicCompatible(params: {
  baseUrl: string;
  apiKey?: string;
  model: string;
  temperature?: number;
  systemInstruction: string;
  userMessage: string;
  provider: string;
  providerLabel: string;
}): Promise<CallAIProviderResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  };
  if (params.apiKey) {
    headers['x-api-key'] = params.apiKey;
  }

  const body: Record<string, unknown> = {
    model: params.model,
    max_tokens: 2048,
    system: params.systemInstruction,
    messages: [{ role: 'user', content: params.userMessage }],
  };
  if (params.temperature !== undefined) {
    body.temperature = Math.min(1, params.temperature);
  }

  const endpoint = `${params.baseUrl.replace(/\/+$/, '')}/messages`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const safeSnippet = errText.slice(0, 240).replace(/sk-[A-Za-z0-9_-]+/g, '[redacted]');
    throw new Error(`${params.providerLabel} returned HTTP ${res.status}${safeSnippet ? `: ${safeSnippet}` : ''}`);
  }

  const data = (await res.json()) as {
    model?: string;
    content?: Array<{ type?: string; text?: string }>;
  };
  const answer = (data.content ?? [])
    .filter((c) => c.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text!)
    .join('\n')
    .trim();

  if (!answer) {
    throw new Error(`Empty response received from ${params.providerLabel}.`);
  }
  return { answer, provider: params.provider, model: data.model || params.model };
}

export async function callCustomAIProfile(
  profile: CustomAIProfile,
  opts: {
    model?: string;
    temperature?: number;
    systemInstruction: string;
    userMessage: string;
  },
): Promise<CallAIProviderResult> {
  const baseUrl = validateCustomBaseUrl(profile.baseUrl);
  const model = validateModelId(opts.model, profile.model);
  const temperature = validateTemperature(opts.temperature ?? profile.defaultTemperature);
  const apiKey = resolveSecretForProfile(profile);

  if (profile.secretSlot !== 'none' && !apiKey) {
    throw new Error(`${profile.secretSlot} is not configured in server environment variables.`);
  }

  const common = {
    baseUrl,
    apiKey,
    model,
    temperature,
    systemInstruction: opts.systemInstruction,
    userMessage: opts.userMessage,
    provider: profile.id,
    providerLabel: profile.label,
  };

  if (profile.protocol === 'anthropic_compatible') {
    return callAnthropicCompatible(common);
  }
  return callOpenAICompatible(common);
}

export async function callAIProvider(opts: CallAIProviderOptions): Promise<CallAIProviderResult> {
  const { provider, systemInstruction, userMessage } = opts;
  const temperature = validateTemperature(opts.temperature);

  if (provider === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured in server environment variables.');
    }
    const model = validateModelId(opts.model, 'gemini-helium');
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const interaction = await ai.interactions.create({
      model,
      system_instruction: systemInstruction,
      input: userMessage,
      store: false,
      ...(temperature !== undefined ? { generation_config: { temperature } } : {}),
    });
    const answer = interaction.output_text ?? '';
    if (!answer.trim()) {
      throw new Error('Empty response received from Gemini API.');
    }
    return { answer: answer.trim(), provider: 'gemini', model };
  }

  if (provider === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error('OPENAI_API_KEY is not configured in server environment variables.');
    }
    const model = validateModelId(opts.model, 'gpt-4o-mini');
    return callOpenAICompatible({
      baseUrl: 'https://api.openai.com/v1',
      apiKey,
      model,
      temperature,
      systemInstruction,
      userMessage,
      provider: 'openai',
      providerLabel: 'OpenAI',
    });
  }

  if (provider === 'anthropic') {
    const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) {
      throw new Error('ANTHROPIC_API_KEY is not configured in server environment variables.');
    }
    const model = validateModelId(opts.model, 'claude-sonnet-4-20250514');
    return callAnthropicCompatible({
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey,
      model,
      temperature,
      systemInstruction,
      userMessage,
      provider: 'anthropic',
      providerLabel: 'Anthropic',
    });
  }

  if (provider === 'custom') {
    const rawUrl = process.env.CUSTOM_AI_BASE_URL?.trim();
    if (!rawUrl) {
      throw new Error('CUSTOM_AI_BASE_URL is not configured in server environment variables.');
    }
    const baseUrl = validateCustomBaseUrl(rawUrl);
    const apiKey = process.env.CUSTOM_AI_API_KEY?.trim() || undefined;
    const defaultModel = process.env.CUSTOM_AI_MODEL?.trim() || 'openai/gpt-4o-mini';
    const model = validateModelId(opts.model, defaultModel);
    return callOpenAICompatible({
      baseUrl,
      apiKey,
      model,
      temperature,
      systemInstruction,
      userMessage,
      provider: 'custom',
      providerLabel: process.env.CUSTOM_AI_LABEL?.trim() || 'Custom AI API',
    });
  }

  throw new Error('Unsupported AI provider.');
}
