// Generators: turn live data and a few inputs into a finished, structured output
// (a "card") — a trade plan, a market brief, a business plan. Every number is computed
// here in code from real data; the AI only explains the result.
//
// Each generator returns { text, card }. `text` goes to the model (or is shown as a
// fallback), `card` is rendered by the browser (src/chat/GeneratorCard.jsx).

import { BINANCE, chartFrom, fmt, getJSON, loadMarket, pct, rsi, sma, usdToIdr } from './finance.js';
import { getSentiment } from './sentiment.js';

const num = (v, name, { min = -Infinity, fallback } = {}) => {
  if ((v === undefined || v === null || v === '') && fallback !== undefined) return fallback;
  const n = typeof v === 'string' ? Number(v.replace(/[, _]/g, '').replace(/^rp/i, '')) : Number(v);
  if (!Number.isFinite(n)) throw new Error(`"${name}" must be a number`);
  if (n < min) throw new Error(`"${name}" must be at least ${min}`);
  return n;
};

const money = (v, currency) =>
  currency === 'IDR' ? `Rp ${fmt(Math.round(v), 0)}` : `${fmt(v)} ${currency}`;

// Turn a card into plain text for the model.
function cardText(card) {
  const lines = [`${card.title} — ${card.subtitle}`, `Status: ${card.badge?.text || ''}`];
  card.headline?.forEach((h) => lines.push(`${h.label}: ${h.value}`));
  card.sections?.forEach((s) => {
    lines.push(`\n${s.title}`);
    s.rows.forEach(([k, v]) => lines.push(`- ${k}: ${v}`));
  });
  if (card.notes?.length) lines.push(`\nNotes:\n${card.notes.map((n) => `- ${n}`).join('\n')}`);
  lines.push(`\nSource: ${card.source} · generated ${card.time}`);
  lines.push('The user already sees this result as a card with a chart. Explain it briefly; do not repeat every number.');
  return lines.join('\n');
}

const done = (card) => ({ text: cardText(card), card });

// ---------------------------------------------------------------------------
// 1. Trade plan
// ---------------------------------------------------------------------------

export async function tradePlan({
  asset = 'crypto',
  symbol,
  interval = '1d',
  side = 'auto',
  account,
  account_currency = 'USD',
  risk_percent = 1,
}) {
  const m = await loadMarket({ asset, symbol, interval });
  if (m.error) return m.error;
  const { sym, iv, a, cur, candles, source, isStock } = m;
  const last = a.last;
  const atr = a.atr14;
  if (!atr) return `Not enough history to measure volatility (ATR) for ${sym}.`;

  // Trend checklist: each item votes bullish or bearish.
  const checks = [
    ['Price above SMA20', last > a.sma20],
    ['Price above SMA50', a.sma50 != null ? last > a.sma50 : null],
    ['SMA50 above SMA200', a.sma50 != null && a.sma200 != null ? a.sma50 > a.sma200 : null],
    ['MACD histogram positive', a.macd ? a.macd.histogram > 0 : null],
    ['RSI above 50', a.rsi14 != null ? a.rsi14 > 50 : null],
  ].filter(([, v]) => v !== null);
  const bullish = checks.filter(([, v]) => v).length;
  const score = bullish / checks.length;

  let dir = String(side).toLowerCase();
  if (dir !== 'long' && dir !== 'short') dir = score >= 0.5 ? 'long' : 'short';
  const aligned = dir === 'long' ? score >= 0.6 : score <= 0.4;
  const mixed = !aligned && score > 0.2 && score < 0.8;
  const against = !aligned && !mixed;
  const L = dir === 'long';

  // Levels: ATR stop, moved beyond nearby support/resistance when that is close.
  const entry = last;
  const zoneEdge = L ? Math.max(entry - 0.5 * atr, Math.min(a.sma20, entry)) : Math.min(entry + 0.5 * atr, Math.max(a.sma20, entry));
  const level = L ? a.support : a.resistance;
  const levelDist = Math.abs(entry - level) / atr;
  let stop = L ? entry - 1.5 * atr : entry + 1.5 * atr;
  let stopWhy = '1.5 × ATR from entry';
  if (levelDist >= 1 && levelDist <= 3) {
    stop = L ? level - 0.25 * atr : level + 0.25 * atr;
    stopWhy = `just beyond the 30-bar ${L ? 'support' : 'resistance'} (${fmt(level)})`;
  }
  const risk = Math.abs(entry - stop);
  const t1 = L ? entry + 1.5 * risk : entry - 1.5 * risk;
  const t2 = L ? entry + 3 * risk : entry - 3 * risk;
  const wall = L ? a.resistance : a.support;
  const wallInWay = L ? wall > entry && wall < t2 : wall < entry && wall > t2;

  let status;
  let tone;
  if (aligned) {
    status = `${L ? 'Long' : 'Short'} setup · trend aligned`;
    tone = L ? 'up' : 'down';
  } else if (mixed) {
    status = 'Mixed signals · wait for confirmation';
    tone = 'neutral';
  } else {
    status = `Counter-trend ${L ? 'long' : 'short'} · high risk`;
    tone = 'warn';
  }

  // Position size, if an account size is given.
  const sizing = [];
  const notes = [];
  if (account !== undefined && account !== null && account !== '') {
    const acc = num(account, 'account', { min: 0 });
    const rp = num(risk_percent, 'risk_percent', { min: 0, fallback: 1 });
    const accCur = String(account_currency).toUpperCase() === 'IDR' ? 'IDR' : 'USD';
    let rate = 1;
    if (accCur === 'IDR' && cur === 'USD') {
      rate = await usdToIdr();
      if (!rate) throw new Error('could not load the USD/IDR rate to convert the account');
    }
    const riskAmt = (acc * rp) / 100;
    const units = riskAmt / rate / risk;
    const notional = units * entry * rate;
    sizing.push(
      ['Account', money(acc, accCur)],
      ['Risk per trade', `${rp}% = ${money(riskAmt, accCur)}`],
      ['Position size', `${fmt(units, 6)} ${isStock ? 'shares' : sym.replace(/USDT$|USDC$/, '')}`],
      ['Position value', `${money(notional, accCur)} (${((notional / acc) * 100).toFixed(0)}% of account)`],
      ['Profit at target 1', money(riskAmt * 1.5, accCur)],
      ['Profit at target 2', money(riskAmt * 3, accCur)]
    );
    if (accCur === 'IDR' && cur === 'USD') sizing.push(['USD/IDR used', fmt(rate, 0)]);
    if (notional > acc) notes.push('The position is larger than the account: it would need leverage. Lower the risk % or use a wider-timeframe plan.');
  }

  if (!L && !isStock) notes.push('Shorting crypto needs futures or margin. On spot, a bearish plan means staying out or reducing holdings.');
  if (!L && isStock) notes.push('Shorting stocks needs a margin account; many investors simply wait instead.');
  if (L && a.rsi14 > 70) notes.push(`RSI is ${a.rsi14.toFixed(0)} (overbought): prefer the pullback zone over buying at market.`);
  if (!L && a.rsi14 < 30) notes.push(`RSI is ${a.rsi14.toFixed(0)} (oversold): bounces are likely; prefer selling into strength.`);
  if (wallInWay) notes.push(`The 30-bar ${L ? 'resistance' : 'support'} at ${fmt(wall)} lies before target 2 and may cap the move.`);
  if (against) notes.push('This plan goes against most trend signals. Smaller size or no trade is the conservative choice.');
  notes.push(`Invalidation: a ${iv} close ${L ? 'below' : 'above'} the stop. Never move the stop further away.`);

  const chart = chartFrom(candles, a, `${sym} · ${iv}`, cur);
  chart.points = chart.points.slice(-60); // zoom in, so the plan's levels are readable
  chart.levels = [
    { label: 'T2', value: t2, tone: 'up' },
    { label: 'T1', value: t1, tone: 'up' },
    { label: 'Entry', value: entry, tone: 'ink' },
    { label: 'Stop', value: stop, tone: 'down' },
  ];
  const lastTime = new Date(candles[candles.length - 1].time).toISOString().replace('T', ' ').slice(0, 16);

  return done({
    generator: 'trade_plan',
    title: `${sym} trade plan`,
    subtitle: `${L ? 'Long' : 'Short'} · ${iv} candles · last ${lastTime} UTC`,
    time: new Date().toISOString(),
    source,
    badge: { text: status, tone },
    headline: [
      { label: 'Entry', value: fmt(entry) },
      { label: 'Stop', value: fmt(stop), tone: 'down' },
      { label: 'Target 1', value: fmt(t1), tone: 'up' },
      { label: 'Target 2', value: fmt(t2), tone: 'up' },
    ],
    chart,
    sections: [
      {
        title: 'Levels',
        rows: [
          ['Entry (market)', `${fmt(entry)} ${cur}`],
          ['Better entry zone', `${fmt(Math.min(entry, zoneEdge))} – ${fmt(Math.max(entry, zoneEdge))}`],
          ['Stop', `${fmt(stop)} · ${stopWhy}`],
          ['Risk per unit', `${fmt(risk)} (${((risk / entry) * 100).toFixed(2)}%)`],
          ['Target 1', `${fmt(t1)} · 1 : 1.5`],
          ['Target 2', `${fmt(t2)} · 1 : 3`],
          ['Win rate to break even', `40% at T1, 25% at T2`],
        ],
      },
      {
        title: `Trend check · ${bullish}/${checks.length} bullish`,
        rows: checks.map(([k, v]) => [k, v ? 'yes' : 'no', v ? 'up' : 'down']),
      },
      ...(sizing.length ? [{ title: 'Position size', rows: sizing }] : []),
      {
        title: 'Context',
        rows: [
          ['RSI(14)', a.rsi14 != null ? a.rsi14.toFixed(1) : 'n/a'],
          ['ATR(14)', `${fmt(atr)} (${((atr / last) * 100).toFixed(2)}% of price)`],
          ['30-bar range', `${fmt(a.support)} – ${fmt(a.resistance)}`],
          ['Return 30 bars', pct(a.returns.r30)],
          ['Volatility (yearly)', `${a.volatility.toFixed(1)}%`],
        ],
      },
    ],
    notes: [...notes, 'Information, not financial advice.'],
  });
}

// ---------------------------------------------------------------------------
// 2. Market brief (crypto)
// ---------------------------------------------------------------------------

const STABLE = /^(USDC|FDUSD|TUSD|DAI|USDP|EUR|AEUR|USDE|PYUSD|BUSD|XUSD|USD1|RLUSD|EURI|BFUSD)USDT$/;
const LEVERAGED = /(UP|DOWN|BULL|BEAR)USDT$/;
const MIN_VOLUME = 5e6; // 24h quote volume in USDT for a coin to count as liquid

// The brief pulls every Binance ticker (~1 MB), so a result is reused for a minute.
const briefCache = new Map();

export async function marketBrief({ coins } = {}) {
  const key = JSON.stringify(coins || null);
  const hit = briefCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = await buildBrief({ coins });
  if (typeof value !== 'string') briefCache.set(key, { at: Date.now(), value });
  return value;
}

async function buildBrief({ coins } = {}) {
  const list = (Array.isArray(coins) && coins.length ? coins : ['BTC', 'ETH', 'SOL', 'BNB', 'XRP'])
    .slice(0, 8)
    .map((c) => String(c).toUpperCase().replace(/USDT$/, '').replace(/[^A-Z0-9]/g, ''))
    .filter(Boolean)
    .map((c) => `${c}USDT`);

  const sentiment = getSentiment().catch(() => null);
  const [all, idr, ...daily] = await Promise.all([
    getJSON(`${BINANCE}/ticker/24hr?type=MINI`, { timeout: 25_000 }),
    usdToIdr(),
    ...list.map((s) =>
      getJSON(`${BINANCE}/klines?symbol=${s}&interval=1d&limit=60`)
        .then((rows) => rows.map((r) => +r[4]))
        .catch(() => null)
    ),
  ]);

  const bySym = new Map(all.map((t) => [t.symbol, t]));
  const change = (t) => ((+t.lastPrice - +t.openPrice) / +t.openPrice) * 100;

  const majors = list
    .map((s, i) => {
      const t = bySym.get(s);
      const closes = daily[i];
      if (!t || !closes) return null;
      const last = +t.lastPrice;
      const s20 = sma(closes, 20).at(-1);
      return {
        coin: s.replace(/USDT$/, ''),
        last,
        d1: change(t),
        d7: closes.length > 7 ? ((last - closes.at(-8)) / closes.at(-8)) * 100 : null,
        rsi: rsi(closes),
        above20: s20 != null ? last > s20 : null,
      };
    })
    .filter(Boolean);
  if (!majors.length) return 'Could not load market data from Binance right now.';

  const liquid = all.filter(
    (t) => t.symbol.endsWith('USDT') && !STABLE.test(t.symbol) && !LEVERAGED.test(t.symbol) && +t.quoteVolume >= MIN_VOLUME && +t.openPrice > 0
  );
  const withChange = liquid.map((t) => ({ coin: t.symbol.replace(/USDT$/, ''), d1: change(t), vol: +t.quoteVolume }));
  const up = withChange.filter((t) => t.d1 > 0).length;
  const breadth = withChange.length ? (up / withChange.length) * 100 : 50;
  const sorted = withChange.slice().sort((x, y) => y.d1 - x.d1);
  const gainers = sorted.slice(0, 3);
  const losers = sorted.slice(-3).reverse();
  const avg = majors.reduce((s, x) => s + x.d1, 0) / majors.length;
  const totalVol = withChange.reduce((s, x) => s + x.vol, 0);

  let mood = 'Mixed';
  let tone = 'neutral';
  if (breadth >= 60 && avg > 0.5) [mood, tone] = ['Risk-on', 'up'];
  else if (breadth <= 40 && avg < -0.5) [mood, tone] = ['Risk-off', 'down'];

  const btc = majors.find((x) => x.coin === 'BTC') || majors[0];
  const fg = (await sentiment)?.fearGreed?.now;
  const rp = (usd) => (idr ? ` · Rp ${fmt(Math.round(usd * idr), 0)}` : '');

  const out = done({
    generator: 'market_brief',
    title: 'Crypto market brief',
    subtitle: `${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC · last 24 hours`,
    time: new Date().toISOString(),
    source: 'Binance public market data · Frankfurter (USD/IDR)',
    badge: { text: `${mood} · ${breadth.toFixed(0)}% of liquid coins up`, tone },
    headline: [
      { label: btc.coin, value: fmt(btc.last), tone: btc.d1 >= 0 ? 'up' : 'down', sub: pct(btc.d1) },
      { label: 'Majors avg 24h', value: pct(avg), tone: avg >= 0 ? 'up' : 'down' },
      { label: 'Breadth', value: `${up}/${withChange.length}`, sub: 'coins up' },
      { label: 'USD/IDR', value: idr ? fmt(idr, 0) : 'n/a' },
    ],
    bars: {
      title: '7-day change',
      unit: '%',
      items: majors.filter((x) => x.d7 != null).map((x) => ({ label: x.coin, value: +x.d7.toFixed(2) })),
    },
    sections: [
      {
        title: 'Majors',
        rows: majors.map((x) => [
          x.coin,
          `${fmt(x.last)} USD${rp(x.last)} · 24h ${pct(x.d1)} · 7d ${pct(x.d7)} · RSI ${x.rsi?.toFixed(0) ?? 'n/a'} · ${x.above20 ? 'above' : 'below'} SMA20`,
          x.d1 >= 0 ? 'up' : 'down',
        ]),
      },
      { title: 'Top gainers (24h, liquid coins)', rows: gainers.map((x) => [x.coin, pct(x.d1), 'up']) },
      { title: 'Top losers (24h, liquid coins)', rows: losers.map((x) => [x.coin, pct(x.d1), 'down']) },
      {
        title: 'Market',
        rows: [
          ...(fg ? [['Fear & Greed', `${fg.value}/100 · ${fg.label} (alternative.me)`]] : []),
          ['Liquid coins tracked', `${withChange.length} (24h volume ≥ $5M)`],
          ['24h volume of those coins', `$${fmt(totalVol / 1e9, 2)} B`],
        ],
      },
    ],
    notes: [
      'Breadth = share of liquid USDT pairs that are up over 24 hours. Above 60% with majors up reads as risk-on.',
      'Big gainers on thin news often reverse; check volume and news before chasing.',
      'Information, not financial advice.',
    ],
  });
  // Raw numbers for the dashboard (the card above is for people, this is for code).
  out.card.data = { mood, tone, breadth, up, total: withChange.length, avg, usdIdr: idr, majors, gainers, losers, fearGreed: fg || null };
  return out;
}

// ---------------------------------------------------------------------------
// 3. Business plan (unit economics + monthly projection)
// ---------------------------------------------------------------------------

export async function businessPlan({
  price,
  unit_cost,
  fixed_costs,
  units,
  growth_percent = 0,
  months = 12,
  investment = 0,
  tax_percent = 0,
  currency = 'IDR',
}) {
  const P = num(price, 'price', { min: 0 });
  const V = num(unit_cost, 'unit_cost', { min: 0 });
  const F = num(fixed_costs, 'fixed_costs', { min: 0 });
  const U = num(units, 'units', { min: 0 });
  const g = num(growth_percent, 'growth_percent', { fallback: 0 }) / 100;
  const n = Math.min(36, Math.max(1, Math.round(num(months, 'months', { fallback: 12 }))));
  const I = num(investment, 'investment', { min: 0, fallback: 0 });
  const tax = num(tax_percent, 'tax_percent', { min: 0, fallback: 0 }) / 100;
  const cur = String(currency || 'IDR').toUpperCase().slice(0, 3);
  if (P <= V) return 'The price must be higher than the cost per unit, otherwise every sale loses money.';

  const cm = P - V;
  const beUnits = Math.ceil(F / cm);
  let cash = -I;
  let firstProfit = null;
  let payback = I === 0 ? 0 : null;
  let totRev = 0;
  let totNet = 0;
  const rows = [];
  for (let m = 1; m <= n; m++) {
    const u = Math.round(U * (1 + g) ** (m - 1));
    const rev = u * P;
    const gross = u * cm;
    const pre = gross - F;
    const net = pre > 0 ? pre * (1 - tax) : pre;
    cash += net;
    totRev += rev;
    totNet += net;
    if (firstProfit === null && net > 0) firstProfit = m;
    if (payback === null && cash >= 0) payback = m;
    rows.push({ m, u, rev, net, cash });
  }
  const last = rows.at(-1);
  const viable = last.net > 0;
  const tone = payback !== null && viable ? 'up' : viable ? 'neutral' : 'down';
  const status =
    payback !== null && I > 0
      ? `Pays back in month ${payback}`
      : I === 0 && viable
        ? `Profitable from month ${firstProfit}`
        : viable
          ? `Profitable from month ${firstProfit}, not paid back in ${n} months`
          : `Not profitable within ${n} months`;
  const pick = [...new Set([1, Math.ceil(n / 4), Math.ceil(n / 2), Math.ceil((3 * n) / 4), n])];

  const notes = [];
  if (!viable) notes.push(`Month ${n} still loses money: you need ${fmt(beUnits, 0)} units a month to cover fixed costs. Raise price, cut cost per unit or fixed costs, or grow faster.`);
  if (g > 0.15) notes.push(`${(g * 100).toFixed(0)}% monthly growth is aggressive; try a conservative case too.`);
  notes.push(`Assumes constant price, cost per unit and fixed costs, ${(g * 100).toFixed(1)}% monthly growth in units${tax ? `, ${(tax * 100).toFixed(0)}% tax on profit` : ', no tax'}.`);

  return done({
    generator: 'business_plan',
    title: 'Business plan',
    subtitle: `${n}-month projection · ${cur}`,
    time: new Date().toISOString(),
    source: 'Your inputs · computed by QUBE',
    badge: { text: status, tone },
    headline: [
      { label: 'Break-even', value: `${fmt(beUnits, 0)} units`, sub: 'per month' },
      { label: 'Margin / unit', value: money(cm, cur), sub: `${((cm / P) * 100).toFixed(1)}%` },
      { label: `Net profit (${n} mo)`, value: money(totNet, cur), tone: totNet >= 0 ? 'up' : 'down' },
      { label: 'Cash at the end', value: money(last.cash, cur), tone: last.cash >= 0 ? 'up' : 'down' },
    ],
    bars: {
      title: 'Cumulative cash by month',
      unit: cur,
      items: rows.map((r) => ({ label: `M${r.m}`, value: Math.round(r.cash) })),
    },
    sections: [
      {
        title: 'Unit economics',
        rows: [
          ['Price', money(P, cur)],
          ['Cost per unit', money(V, cur)],
          ['Contribution margin', `${money(cm, cur)} (${((cm / P) * 100).toFixed(1)}%)`],
          ['Fixed costs / month', money(F, cur)],
          ['Break-even', `${fmt(beUnits, 0)} units = ${money(beUnits * P, cur)} revenue a month`],
        ],
      },
      {
        title: 'Milestones',
        rows: [
          ['Initial investment', money(I, cur)],
          ['First profitable month', firstProfit ? `Month ${firstProfit}` : 'not reached'],
          ['Payback', payback !== null ? (I ? `Month ${payback}` : 'no investment') : 'not reached'],
          ['Total revenue', money(totRev, cur)],
          ['ROI on investment', I ? `${((last.cash / I) * 100).toFixed(1)}% (net cash after paying back the investment)` : 'n/a'],
        ],
      },
      {
        title: 'By month',
        rows: pick.map((m) => {
          const r = rows[m - 1];
          return [`Month ${m}`, `${fmt(r.u, 0)} units · revenue ${money(r.rev, cur)} · net ${money(r.net, cur)}`, r.net >= 0 ? 'up' : 'down'];
        }),
      },
    ],
    notes,
  });
}

export const GENERATORS = {
  trade_plan: tradePlan,
  market_brief: marketBrief,
  business_plan: businessPlan,
};

export async function runGenerator(type, input) {
  const gen = GENERATORS[type];
  if (!gen) throw new Error(`Unknown generator "${type}".`);
  try {
    return await gen(input || {});
  } catch (e) {
    return `Could not generate: ${e.message}.`;
  }
}
