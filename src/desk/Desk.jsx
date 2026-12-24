import { useMemo, useState } from 'react';
import Machine from '../chat/Machine.jsx';
import { parseNum } from '../chat/Generators.jsx';
import { computePortfolio, fmtMoney, fmtPct, fmtPrice, inCurrency, itemKey, sameItem, setDesk, uid, useDesk, usePrices } from './store.js';

// The Desk tab: watchlist, portfolio and price alerts, each with its own machine.

const VIEWS = [
  { id: 'watchlist', label: 'Watchlist' },
  { id: 'portfolio', label: 'Portfolio' },
  { id: 'alerts', label: 'Alerts' },
];

export const COLORS = ['#e0521b', '#ffb48a', '#2fae66', '#8f887c', '#3b82c4', '#c9a227', '#9b59b6', '#171512'];

function Spark({ data, up }) {
  if (!data || data.length < 2) return <span className="spark spark-empty">—</span>;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const W = 72;
  const H = 24;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * W).toFixed(1)},${(H - 2 - ((v - min) / (max - min || 1)) * (H - 4)).toFixed(1)}`);
  return (
    <svg className={`spark ${up ? 'up' : 'down'}`} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <polyline points={pts.join(' ')} />
    </svg>
  );
}

function Seg({ value, options, onChange, label }) {
  return (
    <span className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button type="button" key={v} role="radio" aria-checked={value === v} className={value === v ? 'is-on' : ''} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </span>
  );
}

function Bay({ kind, title, text, prices, extra, screen }) {
  return (
    <div className={`desk-bay ${prices.loading ? 'is-running' : ''}`}>
      <Machine kind={kind} state={prices.loading ? 'running' : prices.error ? 'error' : 'idle'} scale={0.5} screen={screen} />
      <div className="desk-bay-info">
        <p className="desk-bay-title">{title}</p>
        <p className="desk-bay-text">{text}</p>
        <p className="desk-bay-status">
          <span className={`dot ${prices.error ? '' : 'on'}`} />
          {prices.error
            ? prices.error
            : prices.time
              ? `live · ${new Date(prices.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
              : 'connecting…'}
          {extra}
        </p>
      </div>
    </div>
  );
}

function AddSymbol({ onAdd, cta = 'Add', children, initial }) {
  const [asset, setAsset] = useState(initial?.asset || 'crypto');
  const [symbol, setSymbol] = useState(initial?.symbol || '');
  return (
    <form
      className="desk-add"
      onSubmit={(e) => {
        e.preventDefault();
        const s = symbol.trim().toUpperCase();
        if (!s) return;
        if (onAdd({ asset, symbol: s }) !== false) setSymbol('');
      }}
    >
      <Seg value={asset} options={[['crypto', 'Crypto'], ['stock', 'US stock']]} onChange={setAsset} label="Market" />
      <input
        value={symbol}
        onChange={(e) => setSymbol(e.target.value)}
        placeholder={asset === 'crypto' ? 'BTC, SOL, DOGE…' : 'AAPL, NVDA, TSLA…'}
        autoCapitalize="characters"
        autoComplete="off"
        aria-label="Symbol"
      />
      {children}
      <button className="btn btn-primary">{cta}</button>
    </form>
  );
}

// ---------------------------------------------------------------------------

function Watchlist({ active, onAsk, onPlan, onAlert }) {
  const desk = useDesk();
  const prices = usePrices(desk.watch, { active, every: 15_000 });
  const [open, setOpen] = useState(null);
  const idr = prices.usdIdr;

  return (
    <>
      <Bay
        kind="watchlist"
        title="Watchlist"
        text="Live prices with 48-hour trend lines. Tap a row for actions."
        prices={prices}
        screen={{ bars: desk.watch.map((w) => prices.byKey[itemKey(w)]?.change).filter(Number.isFinite) }}
      />
      <AddSymbol
        onAdd={(item) => {
          if (desk.watch.some((w) => sameItem(w, item))) return false;
          setDesk((d) => ({ watch: [...d.watch, item] }));
        }}
      />
      {desk.watch.length === 0 && <p className="desk-empty">Your watchlist is empty. Add a coin or a US stock above.</p>}
      <ul className="watch-list">
        {desk.watch.map((w) => {
          const k = itemKey(w);
          const p = prices.byKey[k];
          const up = (p?.change ?? 0) >= 0;
          const isOpen = open === k;
          return (
            <li key={k} className={`watch-row ${isOpen ? 'is-open' : ''}`}>
              <button className="watch-main" onClick={() => setOpen(isOpen ? null : k)} aria-expanded={isOpen}>
                <span className="watch-sym">
                  <b>{w.symbol}</b>
                  <span>{p?.error ? 'not found' : w.asset === 'stock' ? p?.name || 'US stock' : p?.pair || 'crypto'}</span>
                </span>
                <Spark data={p?.spark} up={up} />
                <span className="watch-price">
                  <b>{p?.price != null ? fmtPrice(p.price) : '—'}</b>
                  <span>{p?.price != null && idr && p.currency === 'USD' ? fmtMoney(p.price * idr, 'IDR') : ''}</span>
                </span>
                <span className={`chip ${p?.change == null ? '' : up ? 'up' : 'down'}`}>{fmtPct(p?.change)}</span>
              </button>
              {isOpen && (
                <div className="watch-actions">
                  <button onClick={() => onPlan(w)}>⚙ Trade plan</button>
                  <button onClick={() => onAsk(`Analyze ${w.symbol} (${w.asset === 'stock' ? 'US stock' : 'crypto'}) on the daily chart: trend, RSI, MACD and key levels.`)}>
                    Ask QUBE
                  </button>
                  <button onClick={() => onAlert(w, p?.price)}>🔔 Alert</button>
                  <button className="danger" onClick={() => setDesk((d) => ({ watch: d.watch.filter((x) => !sameItem(x, w)) }))}>
                    Remove
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="desk-foot">Crypto: Binance · US stocks: Twelve Data (refreshed every minute) · IDR at the reference rate {idr ? Math.round(idr).toLocaleString('id-ID') : '—'}</p>
    </>
  );
}

// ---------------------------------------------------------------------------

function Portfolio({ active, onAsk }) {
  const desk = useDesk();
  const cur = desk.display;
  const items = useMemo(() => {
    const seen = new Map();
    desk.holdings.forEach((h) => seen.set(itemKey(h), { asset: h.asset, symbol: h.symbol }));
    return [...seen.values()];
  }, [desk.holdings]);
  const prices = usePrices(items, { active, every: 20_000 });
  const idr = prices.usdIdr;
  const [qty, setQty] = useState('');
  const [cost, setCost] = useState('');
  const [costCur, setCostCur] = useState('USD');
  const [err, setErr] = useState('');

  // Everything is computed in USD (shared maths in store.js), then shown in the display currency.
  const show = (usd) => inCurrency(usd, cur, idr);
  const pf = computePortfolio(desk.holdings, prices.byKey, idr);
  const rows = pf.rows.map((r, idx) => ({ ...r, color: COLORS[idx % COLORS.length] }));
  const { total, basis, pl, day, ready } = pf;

  const c = 2 * Math.PI * 40;
  let off = 0;

  const summary = () =>
    [
      `My portfolio (${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC), values in USD:`,
      ...rows.map(
        (r) =>
          `- ${r.h.symbol} (${r.h.asset}): ${r.h.qty} units, bought at ${r.h.cost} ${r.h.costCurrency}${r.h.costCurrency === 'IDR' && idr ? ` (= ${fmtPrice(r.h.cost / idr)} USD per unit at USD/IDR ${Math.round(idr)})` : ''}, cost basis ${fmtMoney(r.basis, 'USD')}, now ${fmtPrice(r.p?.price)} USD, value ${fmtMoney(r.value, 'USD')}, P/L ${fmtPct(r.plPct)}, ${total ? ((r.value / total) * 100).toFixed(1) : 0}% of total`
      ),
      `All values and P/L above are already computed; use them as given. Total value ${fmtMoney(total, 'USD')} (${fmtMoney(total * (idr || 0), 'IDR')}), total P/L ${fmtMoney(pl, 'USD')} (${fmtPct(basis ? (pl / basis) * 100 : null)}), 24h change ${fmtMoney(day, 'USD')}.`,
    ].join('\n');

  return (
    <>
      <Bay
        kind="portfolio"
        title="Portfolio"
        text="What you own, what it is worth now, and how it is split."
        prices={prices}
        screen={ready ? { parts: rows.map((r) => r.value) } : undefined}
        extra={
          <Seg value={cur} options={[['IDR', 'IDR'], ['USD', 'USD']]} onChange={(v) => setDesk(() => ({ display: v }))} label="Display currency" />
        }
      />

      {rows.length > 0 && (
        <div className="pf-summary">
          <svg className="pf-donut" viewBox="0 0 100 100" aria-hidden="true">
            <g transform="rotate(-90 50 50)">
              {ready &&
                rows.map((r) => {
                  const f = r.value / total;
                  const el = (
                    <circle
                      key={r.h.id}
                      cx="50"
                      cy="50"
                      r="40"
                      fill="none"
                      stroke={r.color}
                      strokeWidth="14"
                      strokeDasharray={`${Math.max(f * c - 1, 0)} ${c}`}
                      strokeDashoffset={-off * c}
                    />
                  );
                  off += f;
                  return el;
                })}
              {!ready && <circle cx="50" cy="50" r="40" fill="none" stroke="#e5d9c2" strokeWidth="14" />}
            </g>
            <text x="50" y="48" textAnchor="middle" className="pf-donut-n">{rows.length}</text>
            <text x="50" y="60" textAnchor="middle" className="pf-donut-l">assets</text>
          </svg>
          <div className="pf-numbers">
            <span className="gen-tile-label">Total value</span>
            <b className="pf-total">{fmtMoney(show(total), cur)}</b>
            <span className={pl >= 0 ? 'tone-up' : 'tone-down'}>
              P/L {fmtMoney(show(pl), cur)} · {fmtPct(basis ? (pl / basis) * 100 : null)}
            </span>
            <span className={day >= 0 ? 'tone-up' : 'tone-down'}>24h {fmtMoney(show(day), cur)}</span>
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <ul className="pf-list">
          {rows.map((r) => (
            <li key={r.h.id}>
              <span className="pf-swatch" style={{ background: r.color }} />
              <span className="pf-sym">
                <b>{r.h.symbol}</b>
                <span>
                  {r.h.qty.toLocaleString('en-US', { maximumFractionDigits: 8 })} × {fmtPrice(r.p?.price)}
                </span>
              </span>
              <span className="pf-val">
                <b>{fmtMoney(show(r.value), cur)}</b>
                <span className={r.pl == null ? '' : r.pl >= 0 ? 'tone-up' : 'tone-down'}>
                  {fmtPct(r.plPct)} · {total && r.value != null ? `${((r.value / total) * 100).toFixed(0)}%` : '—'}
                </span>
              </span>
              <button
                className="pf-del"
                aria-label={`Remove ${r.h.symbol}`}
                onClick={() => setDesk((d) => ({ holdings: d.holdings.filter((x) => x.id !== r.h.id) }))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {rows.length === 0 && <p className="desk-empty">No holdings yet. Add what you own below: the coin or stock, how many, and the price you paid.</p>}

      <p className="feature-group">Add a holding</p>
      <AddSymbol
        cta="Add holding"
        onAdd={(item) => {
          const q = parseNum(qty);
          const cst = parseNum(cost);
          if (!q || q <= 0 || Number.isNaN(q)) return setErr('Enter how many units you own.'), false;
          if (cst == null || Number.isNaN(cst) || cst < 0) return setErr('Enter the price you paid per unit.'), false;
          setErr('');
          setDesk((d) => ({ holdings: [...d.holdings, { id: uid(), ...item, qty: q, cost: cst, costCurrency: costCur }] }));
          setQty('');
          setCost('');
        }}
      >
        <input value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Amount, e.g. 0,25" inputMode="decimal" aria-label="Amount" />
        <span className="desk-cost">
          <input value={cost} onChange={(e) => setCost(e.target.value)} placeholder="Buy price / unit" inputMode="decimal" aria-label="Buy price per unit" />
          <Seg value={costCur} options={[['USD', 'USD'], ['IDR', 'IDR']]} onChange={setCostCur} label="Buy price currency" />
        </span>
      </AddSymbol>
      {err && <p className="msg-error">{err}</p>}

      {rows.length > 0 && (
        <button className="btn btn-ghost desk-ask" disabled={!ready} onClick={() => onAsk('Review my portfolio: concentration, risk, and what I should watch. Be specific.', summary())}>
          Ask QUBE to review my portfolio →
        </button>
      )}
      <p className="desk-foot">Stored only in this browser. Buy prices in IDR are converted at today’s reference rate. Information, not financial advice.</p>
    </>
  );
}

// ---------------------------------------------------------------------------

function Alerts({ active, draft, onDraftUsed }) {
  const desk = useDesk();
  const items = useMemo(() => {
    const seen = new Map();
    desk.alerts.forEach((a) => seen.set(itemKey(a), { asset: a.asset, symbol: a.symbol }));
    return [...seen.values()];
  }, [desk.alerts]);
  const prices = usePrices(items, { active, every: 15_000 });
  const [op, setOp] = useState('above');
  const [price, setPrice] = useState(draft?.price ? String(draft.price) : '');
  const [err, setErr] = useState('');
  const perm = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  const [, force] = useState(0);

  return (
    <>
      <Bay
        kind="alerts"
        title="Price alerts"
        text="Get a sound, a pop-up and a notification when a price crosses your level."
        prices={prices}
        screen={(() => {
          const a = desk.alerts.find((x) => x.status === 'active' && prices.byKey[itemKey(x)]?.spark);
          return a ? { line: prices.byKey[itemKey(a)].spark, level: a.price } : undefined;
        })()}
      />
      {perm === 'default' && (
        <button className="btn btn-ghost desk-ask" onClick={() => Notification.requestPermission().then(() => force((n) => n + 1))}>
          🔔 Allow notifications
        </button>
      )}
      {draft && (
        <p className="desk-draft">
          New alert for <b>{draft.symbol}</b>
          {draft.price ? ` · now ${fmtPrice(draft.price)}` : ''}. Choose the condition and the level.
        </p>
      )}
      <AddSymbol
        key={draft ? itemKey(draft) : 'new'}
        initial={draft}
        cta="Add alert"
        onAdd={(item) => {
          const lv = parseNum(price);
          if (lv == null || Number.isNaN(lv) || lv <= 0) return setErr('Enter the price level.'), false;
          setErr('');
          setDesk((d) => ({ alerts: [...d.alerts, { id: uid(), ...item, op, price: lv, status: 'active', createdAt: Date.now() }] }));
          setPrice('');
          onDraftUsed?.();
        }}
      >
        <Seg value={op} options={[['above', 'Rises above'], ['below', 'Falls below']]} onChange={setOp} label="Condition" />
        <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price (USD)" inputMode="decimal" aria-label="Price level" />
      </AddSymbol>
      {err && <p className="msg-error">{err}</p>}

      {desk.alerts.length === 0 && <p className="desk-empty">No alerts yet. Alerts are checked every 30 seconds while QUBE is open in a tab.</p>}
      <ul className="alert-list">
        {desk.alerts.map((a) => {
          const p = prices.byKey[itemKey(a)];
          const dist = p?.price ? ((a.price - p.price) / p.price) * 100 : null;
          return (
            <li key={a.id} className={`alert-row is-${a.status}`}>
              <span className="alert-icon">{a.status === 'triggered' ? '✓' : '🔔'}</span>
              <span className="alert-main">
                <b>
                  {a.symbol} {a.op === 'above' ? '≥' : '≤'} {fmtPrice(a.price)}
                </b>
                <span>
                  {a.status === 'triggered'
                    ? `Triggered ${new Date(a.triggeredAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} at ${fmtPrice(a.hitPrice)}`
                    : `Now ${fmtPrice(p?.price)} · ${dist == null ? '—' : `${Math.abs(dist).toFixed(2)}% away`}`}
                </span>
              </span>
              {a.status === 'triggered' && (
                <button onClick={() => setDesk((d) => ({ alerts: d.alerts.map((x) => (x.id === a.id ? { ...x, status: 'active' } : x)) }))}>
                  Re-arm
                </button>
              )}
              <button className="danger" aria-label="Delete alert" onClick={() => setDesk((d) => ({ alerts: d.alerts.filter((x) => x.id !== a.id) }))}>
                ✕
              </button>
            </li>
          );
        })}
      </ul>
      <p className="desk-foot">Alerts run in this browser while a QUBE tab is open (not when it is closed). Information, not financial advice.</p>
    </>
  );
}

// ---------------------------------------------------------------------------

export default function Desk({ active, view, onView, onAsk, onPlan }) {
  const [draft, setDraft] = useState(null);
  return (
    <div className="desk">
      <div className="desk-tabs" role="tablist">
        {VIEWS.map((v) => (
          <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? 'is-on' : ''} onClick={() => onView(v.id)}>
            <Machine kind={v.id} scale={0.2} />
            {v.label}
          </button>
        ))}
      </div>
      {view === 'watchlist' && (
        <Watchlist
          active={active}
          onAsk={onAsk}
          onPlan={onPlan}
          onAlert={(item, price) => {
            setDraft({ ...item, price });
            onView('alerts');
          }}
        />
      )}
      {view === 'portfolio' && <Portfolio active={active} onAsk={onAsk} />}
      {view === 'alerts' && <Alerts active={active} draft={draft} onDraftUsed={() => setDraft(null)} />}
    </div>
  );
}
