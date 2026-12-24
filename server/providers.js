// Free LLM providers, all with OpenAI-compatible chat endpoints.
// Each provider has several candidate models. When a model is rate-limited or down, the next
// model of the same provider is tried, then the next provider. Answers are never stitched
// together: fallback only happens before any text has been streamed.

const list = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : null);

const ALL_PROVIDERS = {
  gemini: {
    label: 'Google Gemini',
    keyEnv: 'GEMINI_API_KEY',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: () => list(process.env.GEMINI_MODELS) || list(process.env.GEMINI_MODEL) || ['gemini-3.8-flash', 'gemini-3.6-flash'],
  },
  groq: {
    label: 'Groq',
    keyEnv: 'GROQ_API_KEY',
    baseURL: 'https://api.groq.com/openai/v1',
    // Each Groq model has its own free quota, so rotating them adds capacity.
    models: () =>
      list(process.env.GROQ_MODELS) || list(process.env.GROQ_MODEL) || ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'],
  },
  openrouter: {
    label: 'OpenRouter',
    keyEnv: 'OPENROUTER_API_KEY',
    baseURL: 'https://openrouter.ai/api/v1',
    // Free models change often, so the list is fetched live (see openRouterModels).
    models: () => list(process.env.OPENROUTER_MODELS) || list(process.env.OPENROUTER_MODEL),
    headers: { 'HTTP-Referer': 'http://localhost:5173', 'X-Title': 'QUBE' },
  },
};

// Tried first among OpenRouter's free models when present; the rest follow by context size.
const OPENROUTER_PREFERRED = [
  'z-ai/glm-5.3:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'prime-intellect/intellect-4:free',
];
const MAX_MODELS_PER_PROVIDER = 3; // keeps one question from burning the whole daily quota
const COOLDOWN_MS = 2 * 60_000; // skip a rate-limited model for two minutes
const cooldownUntil = new Map(); // key: "provider/model"
let openRouterCache = { at: 0, models: [] };

export class ProviderError extends Error {
  constructor(message, { status, provider } = {}) {
    super(message);
    this.status = status;
    this.provider = provider;
  }
}

function order() {
  const raw = process.env.PROVIDER_ORDER || 'gemini,groq,openrouter';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((id) => ALL_PROVIDERS[id]);
}

async function openRouterModels(p, key) {
  if (Date.now() - openRouterCache.at < 30 * 60_000 && openRouterCache.models.length) return openRouterCache.models;
  const res = await fetch(`${p.baseURL}/models`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new ProviderError(`could not list models (${res.status})`, { status: res.status, provider: 'openrouter' });
  const data = await res.json();
  const free = (data.data || [])
    .filter((m) => m.id.endsWith(':free') && !m.id.startsWith('~') && (m.supported_parameters || []).includes('tools'))
    .sort((a, b) => (b.context_length || 0) - (a.context_length || 0))
    .map((m) => m.id);
  const preferred = OPENROUTER_PREFERRED.filter((id) => free.includes(id));
  openRouterCache = { at: Date.now(), models: [...preferred, ...free.filter((id) => !preferred.includes(id))] };
  return openRouterCache.models;
}

async function candidateModels(id) {
  const p = ALL_PROVIDERS[id];
  const fixed = p.models();
  const all = fixed || (id === 'openrouter' ? await openRouterModels(p, process.env[p.keyEnv]) : []);
  const ready = all.filter((m) => (cooldownUntil.get(`${id}/${m}`) || 0) <= Date.now());
  return ready.slice(0, MAX_MODELS_PER_PROVIDER);
}

export function providerStatus() {
  return order().map((id) => {
    const p = ALL_PROVIDERS[id];
    const models = p.models() || (id === 'openrouter' && openRouterCache.models.length ? openRouterCache.models : null);
    return {
      id,
      label: p.label,
      configured: Boolean(process.env[p.keyEnv]),
      model: models ? models[0] : 'auto (free)',
      models: models || [],
    };
  });
}

// Streams one chat completion. Calls onText for each text delta and returns the full turn.
async function streamOnce(id, model, { messages, tools, signal, onText }) {
  const p = ALL_PROVIDERS[id];
  const key = process.env[p.keyEnv];
  // e.g. GROQ_BASE_URL, for a proxy or a local test server.
  const baseURL = process.env[`${id.toUpperCase()}_BASE_URL`] || p.baseURL;

  const res = await fetch(`${baseURL}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${key}`, ...(p.headers || {}) },
    body: JSON.stringify({ model, messages, tools, tool_choice: 'auto', stream: true, temperature: 0.4 }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
  });
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '');
    throw new ProviderError(`${res.status} ${body.slice(0, 200)}`, { status: res.status, provider: id });
  }

  let content = '';
  let finishReason = null;
  const calls = []; // accumulated tool calls, by index
  const decoder = new TextDecoder();
  let buffer = '';

  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      let json;
      try {
        json = JSON.parse(payload);
      } catch {
        continue; // keep-alive comments or partial lines
      }
      if (json.error) {
        throw new ProviderError(json.error.message || 'stream error', { status: json.error.code, provider: id });
      }
      const choice = json.choices?.[0];
      if (!choice) continue;
      const delta = choice.delta || {};
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        onText(delta.content);
      }
      for (const [pos, tc] of (delta.tool_calls || []).entries()) {
        const idx = tc.index ?? pos;
        const slot = (calls[idx] ||= { id: '', name: '', arguments: '' });
        if (tc.id) slot.id = tc.id;
        if (tc.function?.name) slot.name += tc.function.name;
        if (tc.function?.arguments) slot.arguments += tc.function.arguments;
      }
      if (choice.finish_reason) finishReason = choice.finish_reason;
    }
  }

  const toolCalls = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }));
  if (!content && !toolCalls.length) throw new ProviderError('empty response', { provider: id });
  return { content, toolCalls, finishReason, provider: id, label: p.label, model };
}

/** Try every configured provider, and several models per provider, until one answers. */
export async function chatWithFallback({ messages, tools, signal, onText, onProvider }) {
  const errors = [];
  for (const id of order()) {
    const p = ALL_PROVIDERS[id];
    if (!process.env[p.keyEnv]) continue;

    let models;
    try {
      models = await candidateModels(id);
    } catch (err) {
      errors.push(`${p.label}: ${err.message}`);
      continue;
    }
    if (!models.length) errors.push(`${p.label}: all models cooling down after rate limits`);

    for (const model of models) {
      let streamed = false;
      try {
        onProvider?.({ id, label: p.label, model });
        return await streamOnce(id, model, {
          messages,
          tools,
          signal,
          onText: (t) => {
            streamed = true;
            onText(t);
          },
        });
      } catch (err) {
        if (signal.aborted) throw err;
        if (err.status === 429 || err.status === 503) cooldownUntil.set(`${id}/${model}`, Date.now() + COOLDOWN_MS);
        errors.push(`${p.label} ${model}: ${err.message}`);
        console.warn(`[providers] ${p.label} ${model} failed: ${err.message.slice(0, 160)}`);
        if (streamed) throw new ProviderError(`${p.label} stopped mid-answer: ${err.message}`, { provider: id });
        // Wrong key or no access: other models of this provider will fail the same way.
        if (err.status === 401 || err.status === 403) break;
      }
    }
  }
  if (!errors.length) throw new ProviderError('No AI provider is configured. Add at least one API key to .env.');
  throw new ProviderError(`All providers failed. ${errors.join(' | ')}`);
}
