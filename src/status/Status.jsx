import { useEffect, useState } from 'react';
import { streamChat } from '../chat/ChatPanel.jsx';
import { fetchPrices, fmtPrice, fmtPct } from '../desk/store.js';
import { SocialIcons } from '../Social.jsx';
import { TokenCA } from '../Token.jsx';
import { renderMarkdown } from '../chat/markdown.js';
import { apiUrl } from '../api.js';

// /status: live proof that the backend works. Every row is fetched now, in your browser,
// and the crypto price is cross-checked against Binance directly (no QUBE server in between).

const ITEMS = [
  { asset: 'crypto', symbol: 'BTC' },
  { asset: 'crypto', symbol: 'ETH' },
  { asset: 'stock', symbol: 'AAPL' },
];
const TEST_Q = 'What is the Bitcoin price right now? Use your market tool and answer in one sentence with the source.';

const time = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');

function Row({ name, state, children }) {
  const label = { ok: 'Working', fail: 'Failed', wait: 'Checking…' }[state];
  return (
    <div className="st-row">
      <div className="st-name">{name}</div>
      <div className={`st-pill st-${state}`}>{label}</div>
      <div className="st-detail">{children}</div>
    </div>
  );
}

export default function Status() {
  const [api, setApi] = useState({ state: 'wait' });
  const [prices, setPrices] = useState({ state: 'wait' });
  const [direct, setDirect] = useState({ state: 'wait' });
  const [senti, setSenti] = useState({ state: 'wait' });
  const [ai, setAi] = useState({ state: 'idle', text: '', tools: [], model: '' });

  useEffect(() => {
    document.title = 'Status · QUBE';
    const t0 = performance.now();
    fetch(apiUrl('/api/status'))
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || r.status);
        setApi({ state: 'ok', ms: Math.round(performance.now() - t0), ...j });
      })
      .catch((e) => setApi({ state: 'fail', error: String(e.message || e) }));
    fetchPrices(ITEMS)
      .then((d) => setPrices({ state: 'ok', ...d }))
      .catch((e) => setPrices({ state: 'fail', error: e.message }));
    fetch('https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT')
      .then((r) => r.json())
      .then((j) => setDirect({ state: 'ok', price: Number(j.price), at: new Date().toISOString() }))
      .catch((e) => setDirect({ state: 'fail', error: e.message }));
    fetch(apiUrl('/api/sentiment'))
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || r.status);
        setSenti({ state: 'ok', ...j });
      })
      .catch((e) => setSenti({ state: 'fail', error: String(e.message || e) }));
  }, []);

  async function runAi() {
    setAi({ state: 'wait', text: '', tools: [], model: '' });
    try {
      await streamChat([{ role: 'user', content: TEST_Q }], undefined, (ev) => {
        setAi((s) => {
          if (ev.type === 'text') return { ...s, text: s.text + ev.text };
          if (ev.type === 'tool' && ev.status === 'running') return { ...s, tools: [...s.tools, ev.label || ev.name] };
          if (ev.type === 'model') return { ...s, model: `${ev.provider} · ${ev.model}` };
          if (ev.type === 'done') return { ...s, state: 'ok' };
          if (ev.type === 'error') return { ...s, state: 'fail', error: ev.message };
          return s;
        });
      });
      setAi((s) => (s.state === 'wait' ? { ...s, state: 'ok' } : s));
    } catch (e) {
      setAi((s) => ({ ...s, state: 'fail', error: e.message }));
    }
  }

  const btc = prices.items?.find((i) => i.symbol === 'BTC');
  const diff = btc?.price && direct.price ? (Math.abs(btc.price - direct.price) / direct.price) * 100 : null;
  const providers = api.providers?.filter((p) => p.configured) || [];

  return (
    <div className="status-page">
      <header className="topbar dash-top">
        <a href="/" className="brand">
          <img src="/qube-logo-256.png?v=2" alt="" className="brand-logo" width="34" height="34" />
          QUBE<sup>β</sup>
        </a>
        <nav className="dash-nav">
          <a href="/">Home</a>
          <a href="/dashboard">Dashboard</a>
          <a href="/status" aria-current="page">Status</a>
        </nav>
        <div className="topbar-right">
          <SocialIcons />
        </div>
      </header>

      <main className="st-main">
        <p className="st-kicker">System status</p>
        <h1 className="st-title">Checked live, right now.</h1>
        <p className="st-lede">
          Every row below is requested from the QUBE backend when this page opens. The Bitcoin price is also fetched straight from Binance by
          your browser, so you can compare the two. The source code is public on{' '}
          <a href="https://github.com/useqube/qube" target="_blank" rel="noreferrer">GitHub</a>.
        </p>

        <section className="st-card">
          <Row name="QUBE API" state={api.state}>
            {api.state === 'ok' && (
              <>
                Online in {api.ms} ms · {api.tools?.length} tools · AI providers: {providers.map((p) => p.label).join(', ') || 'none configured'}
              </>
            )}
            {api.state === 'fail' && api.error}
          </Row>

          <Row name="Live prices" state={prices.state}>
            {prices.state === 'ok' && (
              <span className="st-prices">
                {prices.items.map((i) => (
                  <span key={i.key}>
                    <b>{i.symbol}</b> {i.price != null ? `$${fmtPrice(i.price)}` : i.error} {i.change != null && <em>{fmtPct(i.change)}</em>}
                  </span>
                ))}
                <small>
                  Sources: Binance (crypto), Twelve Data (US stocks) · {time(prices.time)}
                </small>
              </span>
            )}
            {prices.state === 'fail' && prices.error}
          </Row>

          <Row name="Cross-check" state={btc && direct.state === 'ok' ? 'ok' : direct.state === 'fail' || prices.state === 'fail' ? 'fail' : 'wait'}>
            {diff != null && (
              <>
                BTC via QUBE ${fmtPrice(btc.price)} · BTC straight from Binance ${fmtPrice(direct.price)} · difference {diff.toFixed(3)}%
              </>
            )}
            {direct.state === 'fail' && `Binance not reachable from your browser: ${direct.error}`}
          </Row>

          <Row name="Market sentiment" state={senti.state}>
            {senti.state === 'ok' && (
              <>
                Fear & Greed {senti.fearGreed?.now?.value}/100 ({senti.fearGreed?.now?.label}) · BTC dominance{' '}
                {senti.global?.btcDominance?.toFixed(1)}% · trending: {senti.trending?.slice(0, 3).map((t) => t.symbol).join(', ')} · {senti.sources}
              </>
            )}
            {senti.state === 'fail' && senti.error}
          </Row>

          <Row name="AI answer" state={ai.state === 'idle' ? 'wait' : ai.state}>
            {ai.state === 'idle' && (
              <button className="btn btn-primary btn-sm" onClick={runAi}>
                Run a live AI test
              </button>
            )}
            {ai.state !== 'idle' && (
              <span className="st-ai">
                <small>Question: “{TEST_Q}”</small>
                {ai.tools.length > 0 && <small>Tools called: {ai.tools.join(' → ')}</small>}
                {ai.text && <span className="st-answer" dangerouslySetInnerHTML={{ __html: renderMarkdown(ai.text) }} />}
                {ai.state === 'wait' && !ai.text && <small>Thinking…</small>}
                {ai.model && ai.state === 'ok' && <small>Answered by {ai.model}</small>}
                {ai.error && <small className="st-err">{ai.error}</small>}
              </span>
            )}
          </Row>
        </section>

        <TokenCA className="st-token" />
        <p className="st-foot">
          Free AI models (Groq, OpenRouter) with automatic fallback. Each visitor is limited to a few questions a minute to keep the free quotas
          alive. Information, not financial advice.
        </p>
      </main>
    </div>
  );
}
