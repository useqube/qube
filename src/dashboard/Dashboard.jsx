import { useEffect, useMemo, useState } from 'react';
import ChatPanel from '../chat/ChatPanel.jsx';
import CoreCube from '../chat/CoreCube.jsx';
import Machine from '../chat/Machine.jsx';
import { GENERATORS } from '../chat/Generators.jsx';
import { AlertWatcher, Toasts } from '../desk/AlertWatcher.jsx';
import { COLORS } from '../desk/Desk.jsx';
import Gauge, { fgTone } from './Gauge.jsx';
import { SocialIcons } from '../Social.jsx';
import { TokenCA, TokenChip } from '../Token.jsx';
import { COMING_SOON } from '../comingSoon.js';
import { computePortfolio, fmtMoney, fmtPct, fmtPrice, inCurrency, itemKey, setDesk, useDesk, usePrices } from '../desk/store.js';
import { apiUrl } from '../api.js';

// The dashboard (/dashboard): one screen with what a returning user needs every day.
// Every number comes from live data (/api/prices, the market brief) or the user's own
// Desk; each card shows one or two headline numbers and hides the rest behind "Details".

function Spark({ data, up }) {
  if (!data || data.length < 2) return <span className="spark spark-empty">—</span>;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * 72).toFixed(1)},${(22 - ((v - min) / (max - min || 1)) * 20).toFixed(1)}`);
  return (
    <svg className={`spark ${up ? 'up' : 'down'}`} viewBox="0 0 72 24" aria-hidden="true">
      <polyline points={pts.join(' ')} />
    </svg>
  );
}

const Chip = ({ v }) => <span className={`chip ${v == null ? '' : v >= 0 ? 'up' : 'down'}`}>{fmtPct(v)}</span>;

function Card({ className = '', machine, title, action, children }) {
  return (
    <section className={`dcard ${className}`}>
      <header className="dcard-head">
        {machine}
        <h2>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

export default function Dashboard() {
  // ---- chat panel (same behaviour as on the home page, incl. the back button) ----
  const [chatOpen, setChatOpen] = useState(false);
  const [chatPrompt, setChatPrompt] = useState(null);
  const [chatGen, setChatGen] = useState(null);
  const [chatDesk, setChatDesk] = useState(null);
  const openChat = () => {
    if (!chatOpen) {
      window.history.pushState({ qubeChat: true }, '');
      setChatOpen(true);
    }
  };
  const closeChat = () => (window.history.state?.qubeChat ? window.history.back() : setChatOpen(false));
  const ask = (q) => {
    setChatPrompt(q);
    openChat();
  };
  const openGenerator = (id) => {
    setChatGen(id);
    openChat();
  };
  const openPlan = (symbol) => {
    setChatGen({ id: 'trade_plan', preset: { asset: 'crypto', symbol } });
    openChat();
  };
  const openDesk = (view) => {
    setChatDesk(view);
    openChat();
  };
  useEffect(() => {
    const onPop = () => setChatOpen(Boolean(window.history.state?.qubeChat));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('is-locked', chatOpen);
  }, [chatOpen]);
  useEffect(() => {
    document.documentElement.dataset.page = 'dashboard';
    document.title = 'Dashboard · QUBE';
  }, []);

  // ---- live data ----
  const desk = useDesk();
  const items = useMemo(() => {
    const m = new Map();
    [...desk.watch, ...desk.holdings, ...desk.alerts].forEach((i) => m.set(itemKey(i), { asset: i.asset, symbol: i.symbol }));
    return [...m.values()];
  }, [desk.watch, desk.holdings, desk.alerts]);
  const prices = usePrices(items, { every: 15_000 });

  const [brief, setBrief] = useState({ data: null, error: null });
  useEffect(() => {
    const load = () =>
      fetch(apiUrl('/api/generate'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'market_brief', input: {} }) })
        .then((r) => r.json())
        .then((j) => (j.card?.data ? setBrief({ data: j.card.data, card: j.card, error: null }) : setBrief((b) => ({ ...b, error: j.error || 'unavailable' }))))
        .catch(() => setBrief((b) => ({ ...b, error: 'The QUBE server is not reachable.' })));
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 90_000);
    return () => clearInterval(t);
  }, []);

  // Market scanner: the strongest setups among the most liquid coins (cached 3 minutes on the server).
  const [scan, setScan] = useState(null);
  useEffect(() => {
    const load = () =>
      fetch(apiUrl('/api/generate'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'market_scan', input: { interval: '1d', filter: 'all' } }) })
        .then((r) => r.json())
        .then((j) => j.card && setScan(j.card))
        .catch(() => {});
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 180_000);
    return () => clearInterval(t);
  }, []);

  const [senti, setSenti] = useState(null);
  useEffect(() => {
    const load = () =>
      fetch(apiUrl('/api/sentiment'))
        .then((r) => r.json())
        .then((j) => !j.error && setSenti(j))
        .catch(() => {});
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 5 * 60_000);
    return () => clearInterval(t);
  }, []);

  const [open, setOpen] = useState({});
  const toggle = (k) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const [q, setQ] = useState('');

  const idr = prices.usdIdr || brief.data?.usdIdr;
  const cur = 'USD';
  const pf = computePortfolio(desk.holdings, prices.byKey, idr);
  const b = brief.data;
  const btc = b?.majors?.find((m) => m.coin === 'BTC');
  const eth = b?.majors?.find((m) => m.coin === 'ETH');
  const active = desk.alerts.filter((a) => a.status === 'active');
  const nearest = active
    .map((a) => {
      const p = prices.byKey[itemKey(a)]?.price;
      return p ? { a, p, dist: Math.abs((a.price - p) / p) * 100 } : null;
    })
    .filter(Boolean)
    .sort((x, y) => x.dist - y.dist)[0];
  const triggered = desk.alerts.filter((a) => a.status === 'triggered').sort((x, y) => y.triggeredAt - x.triggeredAt);
  const now = new Date();
  const hour = now.getHours();
  const greet = hour < 11 ? 'Good morning' : hour < 15 ? 'Good afternoon' : hour < 19 ? 'Good evening' : 'Good night';

  return (
    <div className="dash">
      <header className="topbar dash-top">
        <a href="/" className="brand">
          <img src="/qube-logo-256.png?v=2" alt="" className="brand-logo" width="34" height="34" />
          QUBE<sup>β</sup>
        </a>
        <nav className="dash-nav">
          <a href="/">Home</a>
          <a href="/dashboard" aria-current="page">Dashboard</a>
          <a href="/status">Status</a>
        </nav>
        <div className="topbar-right">
          <TokenChip />
          <SocialIcons />
          <button className="btn btn-primary btn-sm" onClick={openChat}>Ask QUBE</button>
        </div>
      </header>

      <main className="dash-main">
        {/* Greeting + live cube */}
        <section className="dash-hero">
          <div className="dash-hero-text">
            <p className="label">{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1>
              {greet}. <em>Here is your desk.</em>
            </h1>
            {b && (
              <p className={`dash-mood tone-${b.tone}`}>
                <span className="dot on" /> Market is <b>{b.mood.toLowerCase()}</b> today
              </p>
            )}
            <form
              className="dash-ask"
              onSubmit={(e) => {
                e.preventDefault();
                if (q.trim()) ask(q.trim());
                setQ('');
              }}
            >
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask QUBE anything about the market…" aria-label="Ask QUBE" enterKeyHint="send" />
              <button className="btn btn-primary">Ask →</button>
            </form>
          </div>
          <div className="dash-cube">
            <CoreCube state="idle" pulse={0} running={!chatOpen} />
          </div>
        </section>

        <div className="dash-grid">
          {/* Market */}
          <Card
            className="span-2"
            title="Market today"
            machine={<Machine kind="market_brief" scale={0.3} state={b ? 'idle' : 'running'} screen={b ? { bars: b.majors.map((m) => m.d7) } : undefined} />}
            action={b && <button className="dcard-more" onClick={() => toggle('market')}>{open.market ? 'Less' : 'Details'}</button>}
          >
            {!b && <p className="dcard-empty">{brief.error || 'Loading live market data…'}</p>}
            {b && (
              <>
                <div className="dcard-stats">
                  <div>
                    <span className="gen-tile-label">Bitcoin</span>
                    <b className="dcard-big">${fmtPrice(btc?.last)}</b>
                    <Chip v={btc?.d1} />
                  </div>
                  <div>
                    <span className="gen-tile-label">Coins up today</span>
                    <b className="dcard-big">{Math.round(b.breadth)}%</b>
                    <span className="dcard-sub">of liquid coins</span>
                  </div>
                  <div>
                    <span className="gen-tile-label">Ethereum</span>
                    <b className="dcard-big">${fmtPrice(eth?.last)}</b>
                    <Chip v={eth?.d1} />
                  </div>
                </div>
                {open.market && (
                  <ul className="dash-rows">
                    {b.majors.map((m) => (
                      <li key={m.coin}>
                        <b>{m.coin}</b>
                        <span>${fmtPrice(m.last)}</span>
                        <span className="dcard-sub">7d {fmtPct(m.d7)}</span>
                        <Chip v={m.d1} />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </Card>

          {/* Sentiment: one number (Fear & Greed) and names only; the rest behind Details. */}
          <Card
            title="Sentiment"
            machine={<Machine kind="sentiment" scale={0.3} state={senti ? 'idle' : 'running'} screen={senti?.fearGreed ? { gauge: senti.fearGreed.now.value } : undefined} />}
            action={senti && <button className="dcard-more" onClick={() => toggle('senti')}>{open.senti ? 'Less' : 'Details'}</button>}
          >
            {!senti && <p className="dcard-empty">Loading sentiment…</p>}
            {senti?.fearGreed && (
              <div className="senti">
                <Gauge value={senti.fearGreed.now.value} label={senti.fearGreed.now.label} />
                <div className={`senti-read tone-${fgTone(senti.fearGreed.now.value)}`}>
                  <b className="dcard-big">{senti.fearGreed.now.value}</b>
                  <span>{senti.fearGreed.now.label}</span>
                </div>
              </div>
            )}
            {senti?.trending?.length > 0 && (
              <p className="senti-trend">
                <span className="gen-tile-label">Trending</span> {senti.trending.slice(0, 5).map((t) => t.symbol).join(' · ')}
              </p>
            )}
            {open.senti && senti && (
              <ul className="dash-rows senti-rows">
                {senti.fearGreed?.yesterday && (
                  <li><b>Yesterday</b><span /><span>{senti.fearGreed.yesterday.value}</span><span className="dcard-sub">{senti.fearGreed.yesterday.label}</span></li>
                )}
                {senti.fearGreed?.weekAgo && (
                  <li><b>A week ago</b><span /><span>{senti.fearGreed.weekAgo.value}</span><span className="dcard-sub">{senti.fearGreed.weekAgo.label}</span></li>
                )}
                {senti.global?.btcDominance != null && (
                  <li><b>BTC dominance</b><span /><span>{senti.global.btcDominance.toFixed(1)}%</span><span /></li>
                )}
                {senti.global?.marketCapUsd != null && (
                  <li><b>Crypto market cap</b><span /><span>${(senti.global.marketCapUsd / 1e12).toFixed(2)}T</span><Chip v={senti.global.marketCapChange24h} /></li>
                )}
              </ul>
            )}
            {senti && <p className="dcard-sub">Data: alternative.me · CoinGecko</p>}
          </Card>

          {/* Portfolio */}
          <Card
            title="Portfolio"
            machine={<Machine kind="portfolio" scale={0.3} screen={pf.ready ? { parts: pf.rows.map((r) => r.value) } : undefined} />}
            action={<button className="dcard-more" onClick={() => openDesk('portfolio')}>{desk.holdings.length ? 'Manage' : 'Add'}</button>}
          >
            {!desk.holdings.length && <p className="dcard-empty">Add what you own to see its value, profit and loss.</p>}
            {desk.holdings.length > 0 && (
              <>
                <span className="gen-tile-label">Total value</span>
                <b className="dcard-big">{fmtMoney(inCurrency(pf.total, cur, idr), cur)}</b>
                <div className="dcard-chips">
                  <span className="dcard-sub">P/L</span> <Chip v={pf.plPct} />
                  <span className="dcard-sub">Today</span> <Chip v={pf.dayPct} />
                </div>
                {pf.ready && (
                  <div className="dash-alloc" aria-label="Allocation">
                    {pf.rows.map((r, i) => (
                      <span key={r.h.id} style={{ flexGrow: r.value, background: COLORS[i % COLORS.length] }} title={`${r.h.symbol} ${((r.value / pf.total) * 100).toFixed(0)}%`} />
                    ))}
                  </div>
                )}
                {pf.ready && (
                  <p className="dash-legend">
                    {pf.rows.map((r, i) => (
                      <span key={r.h.id}>
                        <i style={{ background: COLORS[i % COLORS.length] }} />
                        {r.h.symbol}
                      </span>
                    ))}
                  </p>
                )}
              </>
            )}
          </Card>

          {/* Watchlist */}
          <Card
            title="Watchlist"
            machine={<Machine kind="watchlist" scale={0.3} screen={{ bars: desk.watch.map((w) => prices.byKey[itemKey(w)]?.change).filter(Number.isFinite) }} />}
            action={<button className="dcard-more" onClick={() => openDesk('watchlist')}>Edit</button>}
          >
            {!desk.watch.length && <p className="dcard-empty">Your watchlist is empty.</p>}
            <ul className="dash-rows">
              {desk.watch.slice(0, 6).map((w) => {
                const p = prices.byKey[itemKey(w)];
                return (
                  <li key={itemKey(w)}>
                    <b>{w.symbol}</b>
                    <Spark data={p?.spark} up={(p?.change ?? 0) >= 0} />
                    <span>{p?.price != null ? fmtPrice(p.price) : '—'}</span>
                    <Chip v={p?.change} />
                  </li>
                );
              })}
            </ul>
          </Card>

          {/* Alerts */}
          <Card
            title="Alerts"
            machine={
              <Machine
                kind="alerts"
                scale={0.3}
                screen={nearest && prices.byKey[itemKey(nearest.a)]?.spark ? { line: prices.byKey[itemKey(nearest.a)].spark, level: nearest.a.price } : undefined}
              />
            }
            action={<button className="dcard-more" onClick={() => openDesk('alerts')}>{desk.alerts.length ? 'Manage' : 'Add'}</button>}
          >
            {!desk.alerts.length && <p className="dcard-empty">No alerts yet. Get a sound and a pop-up when a price crosses your level.</p>}
            {desk.alerts.length > 0 && (
              <>
                <b className="dcard-big">{active.length}</b>
                <span className="dcard-sub"> active</span>
                {nearest && (
                  <p className="dash-line">
                    Closest: <b>{nearest.a.symbol} {nearest.a.op === 'above' ? '≥' : '≤'} {fmtPrice(nearest.a.price)}</b>, {nearest.dist.toFixed(1)}% away
                  </p>
                )}
                {triggered[0] && (
                  <p className="dash-line tone-up">
                    ✓ {triggered[0].symbol} hit {fmtPrice(triggered[0].price)}
                  </p>
                )}
              </>
            )}
          </Card>

          {/* Movers */}
          <Card
            title="Biggest moves"
            machine={<Machine kind="market_brief" scale={0.3} screen={b ? { bars: [...b.gainers, ...b.losers].map((m) => m.d1) } : undefined} />}
          >
            {!b && <p className="dcard-empty">Loading…</p>}
            {b && (
              <div className="dash-movers">
                <ul>
                  {b.gainers.map((m) => (
                    <li key={m.coin}>
                      <b>{m.coin}</b>
                      <Chip v={m.d1} />
                    </li>
                  ))}
                </ul>
                <ul>
                  {b.losers.map((m) => (
                    <li key={m.coin}>
                      <b>{m.coin}</b>
                      <Chip v={m.d1} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="dcard-sub">24h, coins with at least $5M volume</p>
          </Card>

          {/* Market scanner */}
          <Card
            className="span-2"
            title="Top setups"
            machine={<Machine kind="market_scan" scale={0.3} screen={scan?.matches?.length ? { bars: scan.matches.slice(0, 8).map((m) => m.change24h) } : undefined} />}
            action={<button className="dcard-more" onClick={() => openGenerator('market_scan')}>Scan</button>}
          >
            {!scan && <p className="dcard-empty">Scanning the market…</p>}
            {scan && (
              <>
                <ul className="dash-setups">
                  {scan.matches.slice(0, 5).map((m) => (
                    <li key={m.symbol}>
                      <button onClick={() => openPlan(m.base)} title={`Trade plan for ${m.base}`}>
                        <b>{m.base}</b>
                        <span className="dash-setup-tags">
                          {m.tags.slice(0, 3).map((t) => (
                            <span key={t.text} className={`scan-tag tone-${t.tone}`}>{t.text}</span>
                          ))}
                        </span>
                        <Chip v={m.change24h} />
                        <span className="dash-setup-go">Plan →</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="dcard-sub">{scan.headline?.[0]?.value} most liquid coins · daily candles · tap a coin for its trade plan</p>
              </>
            )}
          </Card>

          {/* Generators */}
          <Card className="span-3 gens-card" title="Generators">
            <div className="dash-gens">
              {GENERATORS.map((g) => (
                <button key={g.id} className="gens-row" onClick={() => openGenerator(g.id)}>
                  <Machine kind={g.id} scale={0.34} />
                  <span className="gens-row-text">
                    <b>{g.title}</b>
                    <span>{g.desc}</span>
                  </span>
                  <span className="example-arrow" aria-hidden="true">→</span>
                </button>
              ))}
              {COMING_SOON.map((c) => (
                <div key={c.id} className="gens-row is-soon" aria-disabled="true">
                  <Machine kind={c.id} scale={0.34} />
                  <span className="gens-row-text">
                    <b>{c.title} <em className="soon-badge">Coming soon</em></b>
                    <span>{c.desc}</span>
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <TokenCA className="dash-token" />
        <p className="dash-foot">
          Live data: Binance (crypto), Twelve Data (US stocks), CoinGecko and alternative.me (sentiment). Your watchlist, portfolio and alerts are stored only in this
          browser. Information, not financial advice.
        </p>
      </main>

      <AlertWatcher />
      <Toasts onOpen={() => openDesk('alerts')} />
      <ChatPanel
        open={chatOpen}
        onClose={closeChat}
        prompt={chatPrompt}
        onPromptUsed={() => setChatPrompt(null)}
        generator={chatGen}
        onGeneratorUsed={() => setChatGen(null)}
        desk={chatDesk}
        onDeskUsed={() => setChatDesk(null)}
      />
    </div>
  );
}
