// Small API server for the QUBE assistant. API keys live in .env and never reach the browser.
// Start it with `npm run api` (or `npm run dev` to start the website and the API together).
import http from 'node:http';
import { runAgent } from './agent.js';
import { providerStatus } from './providers.js';
import { toolNames } from './tools.js';
import { GENERATORS, runGenerator } from './generators.js';
import { getPrices } from './prices.js';
import { getSentiment } from './sentiment.js';

// Railway (and most hosts) give the port in PORT and need 0.0.0.0; locally we stay on 127.0.0.1:8787.
const PORT = Number(process.env.PORT || process.env.API_PORT || 8787);
const HOST = process.env.PORT ? '0.0.0.0' : '127.0.0.1';

// Browsers may call this API only from these sites.
const ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || 'https://useqube.org,https://www.useqube.org,http://localhost:5173,http://127.0.0.1:5173').split(',').map((o) => o.trim())
);

// Per-visitor limits so nobody can burn the free AI and data quotas (requests per minute).
const LIMITS = { chat: 12, api: 90 };
const hits = new Map();
function limited(req, kind) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'anon').split(',')[0].trim();
  const key = `${kind}:${ip}`;
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 50_000) hits.clear();
  return list.length > LIMITS[kind];
}
const MAX_BODY = 200_000;
const MAX_MESSAGES = 40;
const MAX_CHARS = 8_000;

function sendJSON(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json', ...(res.cors || {}) });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('Request too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

// Only plain user/assistant text from the browser; the server owns the system prompt and tools.
function cleanHistory(raw) {
  if (!Array.isArray(raw)) return null;
  const history = raw
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  return history.length && history[history.length - 1].role === 'user' ? history : null;
}

async function handleChat(req, res) {
  let body;
  try {
    body = await readBody(req);
  } catch (err) {
    return sendJSON(res, 400, { error: err.message });
  }
  const history = cleanHistory(body.messages);
  if (!history) return sendJSON(res, 400, { error: 'Send a non-empty conversation that ends with a user message.' });

  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
    ...(res.cors || {}),
  });
  const controller = new AbortController();
  res.on('close', () => controller.abort());
  const emit = (event) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    await runAgent({ history, signal: controller.signal, emit });
    emit({ type: 'done' });
  } catch (err) {
    if (!controller.signal.aborted) {
      console.error('[chat]', err.message);
      emit({ type: 'error', message: err.message });
    }
  } finally {
    res.end();
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const origin = req.headers.origin;
  if (origin && ORIGINS.has(origin)) {
    res.cors = { 'access-control-allow-origin': origin, vary: 'Origin' };
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...(res.cors || {}), 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' });
    return res.end();
  }
  if (url.pathname === '/' || url.pathname === '/health') return sendJSON(res, 200, { ok: true, service: 'QUBE API' });
  if (url.pathname.startsWith('/api/') && limited(req, url.pathname === '/api/chat' ? 'chat' : 'api')) {
    return sendJSON(res, 429, { error: url.pathname === '/api/chat' ? 'Too many questions in a short time. Wait a minute and try again.' : 'Too many requests. Wait a minute and try again.' });
  }
  if (req.method === 'GET' && url.pathname === '/api/status') {
    return sendJSON(res, 200, { providers: providerStatus(), tools: toolNames() });
  }
  if (req.method === 'POST' && url.pathname === '/api/chat') return handleChat(req, res);
  if (req.method === 'GET' && url.pathname === '/api/sentiment') {
    try {
      return sendJSON(res, 200, await getSentiment());
    } catch (err) {
      return sendJSON(res, 502, { error: err.message });
    }
  }
  // Desk prices (watchlist, portfolio, alerts).
  if (req.method === 'POST' && url.pathname === '/api/prices') {
    try {
      const body = await readBody(req);
      return sendJSON(res, 200, await getPrices(body.items));
    } catch (err) {
      return sendJSON(res, 502, { error: err.message });
    }
  }
  // Generators run without the AI: inputs in, finished card out (no AI quota used).
  if (req.method === 'POST' && url.pathname === '/api/generate') {
    let body;
    try {
      body = await readBody(req);
    } catch (err) {
      return sendJSON(res, 400, { error: err.message });
    }
    if (!GENERATORS[body.type]) return sendJSON(res, 400, { error: 'Unknown generator.' });
    let out;
    try {
      out = await runGenerator(body.type, body.input && typeof body.input === 'object' ? body.input : {});
    } catch (err) {
      return sendJSON(res, 502, { error: err.message });
    }
    return typeof out === 'string' ? sendJSON(res, 422, { error: out }) : sendJSON(res, 200, out);
  }
  sendJSON(res, 404, { error: 'Not found' });
});

// Locally this binds to 127.0.0.1 only; on a host (PORT set) it listens on all interfaces.
server.listen(PORT, HOST, () => {
  const ready = providerStatus().filter((p) => p.configured).map((p) => p.label);
  console.log(`QUBE API on http://${HOST}:${PORT}`);
  console.log(ready.length ? `AI providers: ${ready.join(', ')}` : 'No AI provider keys yet. Add them to .env (see .env.example).');
  console.log(`Tools: ${toolNames().join(', ')}`);
});
