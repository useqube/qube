import { useEffect, useState } from 'react';
import Machine from './Machine.jsx';
import GeneratorCard, { screenFromCard } from './GeneratorCard.jsx';
import { apiUrl } from '../api.js';
import { COMING_SOON } from '../comingSoon.js';

// The Generators tab: pick a machine, fill in a few inputs, and it builds a finished
// output from live data via POST /api/generate (no AI quota used). "Explain with QUBE"
// hands the result to the chat.

export const GENERATORS = [
  {
    id: 'trade_plan',
    title: 'Trade plan',
    desc: 'Entry, stop, two targets and position size, from live prices and a 5-signal trend check.',
    fields: [
      { key: 'asset', label: 'Market', type: 'seg', options: [['crypto', 'Crypto'], ['stock', 'US stock']], def: 'crypto' },
      { key: 'symbol', label: 'Symbol', type: 'text', def: 'BTC', placeholder: 'BTC, ETH, SOL, AAPL…' },
      { key: 'interval', label: 'Timeframe', type: 'seg', options: [['1h', '1H'], ['4h', '4H'], ['1d', '1D'], ['1w', '1W']], def: '1d' },
      { key: 'side', label: 'Direction', type: 'seg', options: [['auto', 'Auto'], ['long', 'Long'], ['short', 'Short']], def: 'auto' },
      { key: 'account', label: 'Account size (USD)', type: 'num', def: '', placeholder: 'optional, e.g. 10,000' },
      { key: 'risk_percent', label: 'Risk per trade (%)', type: 'num', def: '1' },
    ],
  },
  {
    id: 'market_brief',
    title: 'Market brief',
    desc: 'Today’s crypto market in one card: mood, breadth, majors and top movers.',
    fields: [{ key: 'coins', label: 'Coins to feature', type: 'text', def: 'BTC, ETH, SOL, BNB, XRP', placeholder: 'up to 8, comma separated' }],
  },
  {
    id: 'market_scan',
    title: 'Market scanner',
    desc: 'Scans the 60 most liquid coins at once for setups: trend, oversold or overbought, breakouts and volume spikes.',
    fields: [
      { key: 'interval', label: 'Timeframe', type: 'seg', options: [['1d', '1D'], ['4h', '4H']], def: '1d' },
      {
        key: 'filter',
        label: 'Show',
        type: 'seg',
        options: [['all', 'All'], ['trend_up', 'Trend up'], ['trend_down', 'Trend down'], ['oversold', 'Oversold'], ['overbought', 'Overbought'], ['breakout', 'Breakouts']],
        def: 'all',
      },
    ],
  },
  {
    id: 'business_plan',
    title: 'Business plan',
    desc: 'Unit economics, break-even, month-by-month profit and payback for your business idea.',
    fields: [
      { key: 'price', label: 'Price per unit', type: 'num', def: '', placeholder: 'e.g. 25', required: true },
      { key: 'unit_cost', label: 'Cost per unit', type: 'num', def: '', placeholder: 'e.g. 11', required: true },
      { key: 'fixed_costs', label: 'Fixed costs / month', type: 'num', def: '', placeholder: 'rent, salaries…', required: true },
      { key: 'units', label: 'Units sold, month 1', type: 'num', def: '', placeholder: 'your estimate', required: true },
      { key: 'growth_percent', label: 'Growth / month (%)', type: 'num', def: '', placeholder: '0 if unsure' },
      { key: 'months', label: 'Months', type: 'num', def: '12' },
      { key: 'investment', label: 'Initial investment', type: 'num', def: '', placeholder: '0 if none' },
      { key: 'currency', label: 'Currency', type: 'seg', options: [['USD', 'USD'], ['EUR', 'EUR'], ['GBP', 'GBP']], def: 'USD' },
    ],
  },
];

const STORE = 'qube-generators-v1';

// Accepts "10.000.000" (dot thousands), "10,000,000", "1,5" and "1.5".
export function parseNum(raw) {
  let s = String(raw ?? '').trim().replace(/\s|rp/gi, '');
  if (!s) return undefined;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

const loadInputs = () => {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '{}') || {};
  } catch {
    return {};
  }
};

export default function Generators({ initial, preset, onExplain }) {
  const [active, setActive] = useState(initial || 'trade_plan');
  const [inputs, setInputs] = useState(loadInputs);
  const [run, setRun] = useState({}); // per generator: { state, card, error }

  useEffect(() => {
    if (initial) setActive(initial);
  }, [initial]);

  // A symbol handed over from the watchlist fills in the trade plan form.
  useEffect(() => {
    if (!preset) return;
    setInputs((prev) => ({ ...prev, trade_plan: { ...(prev.trade_plan || {}), asset: preset.asset, symbol: preset.symbol } }));
    setActive('trade_plan');
  }, [preset]);

  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(inputs));
    } catch {
      /* storage may be unavailable */
    }
  }, [inputs]);

  const gen = GENERATORS.find((g) => g.id === active);
  const values = { ...Object.fromEntries(gen.fields.map((f) => [f.key, f.def])), ...(inputs[gen.id] || {}) };
  const status = run[gen.id] || { state: 'idle' };
  const set = (key, v) => setInputs((prev) => ({ ...prev, [gen.id]: { ...(prev[gen.id] || {}), [key]: v } }));

  const generate = async (e) => {
    e?.preventDefault();
    const id = gen.id;
    const input = {};
    for (const f of gen.fields) {
      const v = values[f.key];
      if (f.type === 'num') {
        const n = parseNum(v);
        if (n === undefined && f.required) {
          setRun((r) => ({ ...r, [id]: { state: 'error', error: `Fill in “${f.label}” with your own number.` } }));
          return;
        }
        if (Number.isNaN(n)) {
          setRun((r) => ({ ...r, [id]: { state: 'error', error: `“${f.label}” is not a number.` } }));
          return;
        }
        if (n !== undefined) input[f.key] = n;
      } else if (f.key === 'coins') {
        input.coins = String(v).split(/[,\s]+/).filter(Boolean);
      } else {
        input[f.key] = v;
      }
    }
    setRun((r) => ({ ...r, [id]: { state: 'running' } }));
    const started = performance.now();
    let next;
    try {
      const res = await fetch(apiUrl('/api/generate'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: id, input }),
      });
      const data = await res.json().catch(() => ({}));
      next = res.ok && data.card ? { state: 'done', card: data.card } : { state: 'error', error: data.error || `The server answered ${res.status}.` };
    } catch {
      next = { state: 'error', error: 'The assistant server is not reachable. Start it with npm run dev.' };
    }
    // Let the machine run for a moment, so the work is visible.
    const wait = Math.max(0, 1800 - (performance.now() - started));
    setTimeout(() => setRun((r) => ({ ...r, [id]: next })), wait);
  };

  // A scanner match becomes a trade plan: fill in the symbol and switch machines.
  const planFor = (m) => {
    setInputs((prev) => ({ ...prev, trade_plan: { ...(prev.trade_plan || {}), asset: 'crypto', symbol: m.base } }));
    setActive('trade_plan');
  };

  const statusText = {
    idle: 'ready',
    running: 'generating from live data…',
    done: 'done · ticket printed',
    error: 'stopped',
  }[status.state];

  return (
    <div className="gens">
      <div className="gen-picker" role="tablist" aria-label="Generators">
        {GENERATORS.map((g) => (
          <button
            key={g.id}
            role="tab"
            aria-selected={g.id === active}
            className={`gen-pick ${g.id === active ? 'is-on' : ''}`}
            onClick={() => setActive(g.id)}
          >
            <Machine
              kind={g.id}
              state={(run[g.id] || {}).state === 'running' ? 'running' : 'idle'}
              scale={0.3}
              screen={screenFromCard((run[g.id] || {}).card)}
            />
            <span>{g.title}</span>
          </button>
        ))}
      </div>
      {COMING_SOON.map((c) => (
        <p key={c.id} className="gen-soon">
          <em className="soon-badge">Coming soon</em> <b>{c.title}</b>: {c.desc}
        </p>
      ))}

      <div className={`gen-bay is-${status.state}`}>
        <Machine kind={gen.id} state={status.state} scale={0.92} className="gen-bay-machine" screen={screenFromCard(status.card)} />
        <div className="gen-bay-info">
          <p className="gen-bay-title">{gen.title}</p>
          <p className="gen-bay-desc">{gen.desc}</p>
          <p className="gen-bay-status">
            <span className="dot on" />
            {statusText}
          </p>
        </div>
      </div>

      <form className="gen-form" onSubmit={generate}>
        {gen.fields.map((f) => (
          <label key={f.key} className={`gen-field ${f.type === 'seg' ? 'is-seg' : ''} ${f.key === 'coins' || f.key === 'filter' ? 'is-wide' : ''}`}>
            <span>{f.label}</span>
            {f.type === 'seg' ? (
              <span className="seg" role="radiogroup" aria-label={f.label}>
                {f.options.map(([v, label]) => (
                  <button
                    type="button"
                    key={v}
                    role="radio"
                    aria-checked={values[f.key] === v}
                    className={values[f.key] === v ? 'is-on' : ''}
                    onClick={() => set(f.key, v)}
                  >
                    {label}
                  </button>
                ))}
              </span>
            ) : (
              <input
                value={values[f.key]}
                placeholder={f.placeholder}
                inputMode={f.type === 'num' ? 'decimal' : 'text'}
                autoCapitalize={f.key === 'symbol' ? 'characters' : 'off'}
                autoComplete="off"
                onChange={(e) => set(f.key, e.target.value)}
              />
            )}
          </label>
        ))}
        <button className="btn btn-primary gen-run" disabled={status.state === 'running'}>
          {status.state === 'running' ? 'Generating…' : 'Generate →'}
        </button>
      </form>

      {status.state === 'error' && <p className="msg-error">{status.error}</p>}
      {status.state === 'done' && status.card && <GeneratorCard card={status.card} onExplain={onExplain} onPlan={planFor} />}
    </div>
  );
}
