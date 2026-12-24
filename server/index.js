// Small API server for the QUBE assistant. API keys live in .env and never reach the browser.
// Start it with `npm run api` (or `npm run dev` to start the website and the API together).
import http from 'node:http';
import { runAgent } from './agent.js';
import { providerStatus } from './providers.js';
import { toolNames } from './tools.js';
import { GENERATORS, runGenerator } from './generators.js';
import { getPrices } from './prices.js';
import { getSentiment } from './sentiment.js';

const PORT = Number(process.env.API_PORT || 8787);
const MAX_BODY = 200_000;
const MAX_MESSAGES = 40;
const MAX_CHARS = 8_000;

function sendJSON(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json' });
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
    const out = await runGenerator(body.type, body.input && typeof body.input === 'object' ? body.input : {});
    return typeof out === 'string' ? sendJSON(res, 422, { error: out }) : sendJSON(res, 200, out);
  }
  sendJSON(res, 404, { error: 'Not found' });
});

// Bind to localhost only: this server holds your API keys.
server.listen(PORT, '127.0.0.1', () => {
  const ready = providerStatus().filter((p) => p.configured).map((p) => p.label);
  console.log(`QUBE API on http://127.0.0.1:${PORT}`);
  console.log(ready.length ? `AI providers: ${ready.join(', ')}` : 'No AI provider keys yet. Add them to .env (see .env.example).');
  console.log(`Tools: ${toolNames().join(', ')}`);
});
