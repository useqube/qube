// QUBE on Cloudflare Workers: the website (static files from dist/) plus the same API as server/index.js.
// API keys are Worker secrets (wrangler secret put ...) and never reach the browser.
import { runAgent } from '../server/agent.js';
import { providerStatus } from '../server/providers.js';
import { toolNames } from '../server/tools.js';
import { GENERATORS, runGenerator } from '../server/generators.js';
import { getPrices } from '../server/prices.js';
import { getSentiment } from '../server/sentiment.js';

const MAX_BODY = 200_000;
const MAX_MESSAGES = 40;
const MAX_CHARS = 8_000;

const json = (status, data, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...extra } });

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Error('Request too large.');
  return JSON.parse(text || '{}');
}

function cleanHistory(raw) {
  if (!Array.isArray(raw)) return null;
  const history = raw
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  return history.length && history[history.length - 1].role === 'user' ? history : null;
}

// Per-visitor limits so nobody can burn the free AI and data quotas.
async function limited(env, binding, request) {
  const rl = env[binding];
  if (!rl) return false;
  const ip = request.headers.get('cf-connecting-ip') || 'anon';
  const { success } = await rl.limit({ key: ip });
  return !success;
}

async function handleChat(request, ctx) {
  let body;
  try {
    body = await readBody(request);
  } catch (err) {
    return json(400, { error: err.message });
  }
  const history = cleanHistory(body.messages);
  if (!history) return json(400, { error: 'Send a non-empty conversation that ends with a user message.' });

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  const controller = new AbortController();
  request.signal?.addEventListener?.('abort', () => controller.abort());
  let closed = false;
  const emit = (event) => {
    if (!closed) writer.write(enc.encode(`data: ${JSON.stringify(event)}\n\n`)).catch(() => controller.abort());
  };

  const run = (async () => {
    try {
      await runAgent({ history, signal: controller.signal, emit });
      emit({ type: 'done' });
    } catch (err) {
      if (!controller.signal.aborted) {
        console.error('[chat]', err.message);
        emit({ type: 'error', message: err.message });
      }
    } finally {
      closed = true;
      writer.close().catch(() => {});
    }
  })();
  ctx.waitUntil(run);

  return new Response(readable, {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' },
  });
}

async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const { pathname } = url;
  const m = request.method;

  if (m === 'GET' && pathname === '/api/status') return json(200, { providers: providerStatus(), tools: toolNames() });

  if (m === 'POST' && pathname === '/api/chat') {
    if (await limited(env, 'CHAT_LIMIT', request))
      return json(429, { error: 'Too many questions in a short time. Wait a minute and try again.' });
    return handleChat(request, ctx);
  }

  if (await limited(env, 'API_LIMIT', request)) return json(429, { error: 'Too many requests. Wait a minute and try again.' });

  if (m === 'GET' && pathname === '/api/sentiment') {
    try {
      return json(200, await getSentiment(), { 'cache-control': 'public, max-age=60' });
    } catch (err) {
      return json(502, { error: err.message });
    }
  }
  if (m === 'POST' && pathname === '/api/prices') {
    try {
      const body = await readBody(request);
      return json(200, await getPrices(body.items));
    } catch (err) {
      return json(502, { error: err.message });
    }
  }
  if (m === 'POST' && pathname === '/api/generate') {
    let body;
    try {
      body = await readBody(request);
    } catch (err) {
      return json(400, { error: err.message });
    }
    if (!GENERATORS[body.type]) return json(400, { error: 'Unknown generator.' });
    try {
      const out = await runGenerator(body.type, body.input && typeof body.input === 'object' ? body.input : {});
      return typeof out === 'string' ? json(422, { error: out }) : json(200, out);
    } catch (err) {
      return json(502, { error: err.message });
    }
  }
  return json(404, { error: 'Not found' });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // www → apex
    if (url.hostname === 'www.useqube.org') {
      url.hostname = 'useqube.org';
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname.startsWith('/api/')) return handleApi(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
