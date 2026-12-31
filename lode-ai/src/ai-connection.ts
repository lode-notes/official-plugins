export const aiProviders = [
  { id: 'local', label: 'Local server', host: 'this device', model: '' },
  { id: 'open-ai', label: 'OpenAI', host: 'api.openai.com', model: 'gpt-5-mini' },
  { id: 'claude', label: 'Claude', host: 'api.anthropic.com', model: 'claude-haiku-5-5' },
  { id: 'gemini', label: 'Gemini', host: 'generativelanguage.googleapis.com', model: 'gemini-3.5-flash-lite' },
  { id: 'hugging-face', label: 'Hugging Face', host: 'router.huggingface.co', model: '' },
  { id: 'meta', label: 'Meta', endpoint: 'https://api.meta.ai/v1', model: 'muse-spark-1.3' },
  { id: 'deepseek', label: 'DeepSeek', endpoint: 'https://api.deepseek.com/chat/completions', model: 'deepseek-flash' },
  { id: 'qwen', label: 'Alibaba Cloud (Qwen)', endpoint: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { id: 'kimi', label: 'Moonshot AI (Kimi)', endpoint: 'https://api.moonshot.ai/v1', model: 'kimi-k3.2-flash' },
  { id: 'zai', label: 'Z.ai (GLM)', endpoint: 'https://api.z.ai/api/paas/v4', model: 'glm-5.4' },
  { id: 'mistral', label: 'Mistral', endpoint: 'https://api.mistral.ai/v1', model: 'mistral-small-latest' },
  { id: 'groq', label: 'Groq', endpoint: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
  { id: 'openrouter', label: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.3-70b-instruct' },
  { id: 'custom', label: 'Custom API', host: '', model: '' },
] as const;

export type AiProvider = (typeof aiProviders)[number]['id'];
export type AiHostProvider = Extract<(typeof aiProviders)[number], { host: string }>['id'];
export type AiConnection = { provider: AiProvider; model: string; endpoint: string };
export type AiModelOptions = { thinkingLevels: string[]; fast: boolean };
export type AiModelPreferences = { thinkingLevel?: string; speed?: 'standard' | 'fast' };
export const ollamaEndpoint = 'http://127.0.0.1:11434/v1';
const preference = 'lode.ai-connection.v1';
type Preferences = {
  provider?: AiProvider;
  connections?: Partial<Record<AiProvider, Partial<AiConnection>>>;
  models?: Record<string, AiModelPreferences>;
  inlineReview?: boolean;
  startWithoutContext?: boolean;
};

export function aiProvider(id: AiProvider) {
  return aiProviders.find((provider) => provider.id === id) ?? aiProviders[0];
}

function preferences(): Preferences {
  try { return JSON.parse(localStorage.getItem(preference) ?? '{}') ?? {}; }
  catch { return {}; }
}

export function loadAiConnection(id?: AiProvider): AiConnection {
  const values = preferences();
  const provider = aiProvider(id ?? values.provider ?? 'local');
  const saved = values.connections?.[provider.id];
  return {
    provider: provider.id,
    model: typeof saved?.model === 'string' ? saved.model : provider.model,
    endpoint: typeof saved?.endpoint === 'string' ? saved.endpoint : provider.id === 'local' ? ollamaEndpoint : '',
  };
}

export function saveAiConnection({ provider, model, endpoint }: AiConnection) {
  const saved = preferences();
  const connections = { ...saved.connections, [provider]: { model: model.trim(), endpoint: endpoint.trim() } };
  localStorage.setItem(preference, JSON.stringify({ ...saved, provider, connections }));
}

function modelKey(connection: AiConnection) {
  const { endpoint } = aiHostConnection(connection);
  return JSON.stringify([connection.provider, endpoint, connection.model.trim()]);
}

export function loadAiModelPreferences(connection: AiConnection): AiModelPreferences {
  const saved = preferences().models?.[modelKey(connection)];
  return {
    thinkingLevel: typeof saved?.thinkingLevel === 'string' ? saved.thinkingLevel : undefined,
    speed: saved?.speed === 'fast' || saved?.speed === 'standard' ? saved.speed : undefined,
  };
}

export function saveAiModelPreferences(connection: AiConnection, settings: AiModelPreferences) {
  const saved = preferences();
  const models = { ...saved.models };
  const key = modelKey(connection);
  if (settings.thinkingLevel || settings.speed) models[key] = settings;
  else delete models[key];
  localStorage.setItem(preference, JSON.stringify({ ...saved, models }));
}

export function loadInlineReview() {
  return preferences().inlineReview === true;
}

export function saveInlineReview(inlineReview: boolean) {
  localStorage.setItem(preference, JSON.stringify({ ...preferences(), inlineReview }));
}

export function loadStartWithoutContext() {
  return preferences().startWithoutContext === true;
}

export function saveStartWithoutContext(startWithoutContext: boolean) {
  localStorage.setItem(preference, JSON.stringify({ ...preferences(), startWithoutContext }));
}

export function aiHostConnection({ provider, endpoint }: AiConnection): { provider: AiHostProvider; endpoint: string | null } {
  const preset = aiProvider(provider);
  if ('endpoint' in preset) return { provider: 'custom', endpoint: preset.endpoint };
  return { provider: preset.id, endpoint: preset.id === 'local' || preset.id === 'custom' ? endpoint.trim() : null };
}

export function aiRequestConnection(connection: AiConnection, options?: AiModelOptions) {
  const { provider, endpoint } = aiHostConnection(connection);
  const { thinkingLevel, speed }: AiModelPreferences = options ? loadAiModelPreferences(connection) : {};
  return {
    provider, model: connection.model.trim(),
    localEndpoint: provider === 'local' ? endpoint : null,
    customEndpoint: provider === 'custom' ? endpoint : null,
    ...(thinkingLevel && options?.thinkingLevels.includes(thinkingLevel) ? { thinkingLevel } : {}),
    ...(speed && options?.fast ? { speed } : {}),
  };
}

export function customAiUrl(endpoint: string) {
  try {
    const url = new URL(endpoint.trim());
    if (/^https:\/\//i.test(endpoint.trim()) && !url.username && !url.password && !url.href.includes('?') && !url.href.includes('#')) return url;
  } catch { /* The form displays the required URL format. */ }
}
