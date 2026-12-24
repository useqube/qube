// Market data and financial math for traders, investors and business owners.
// Prices and indicators are fetched and computed here in code; the model only explains them.
//
// Sources: Binance public market data (crypto, no key), Twelve Data (US stocks, free key,
// personal use only), Frankfurter (FX incl. IDR, no key), World Bank (macro, no key).

const TIMEOUT = 15_000;

export async function getJSON(url, { timeout = TIMEOUT, ...init } = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${new URL(url).host} answered ${res.status}`);
  }
  if (!res.ok) throw new Error(data?.msg || data?.message || `${new URL(url).host} answered ${res.status}`);
  return data;
}

export const fmt = (n, digits = 2) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'n/a';
  const abs = Math.abs(n);
  const d = abs >= 1000 ? 2 : abs >= 1 ? Math.max(digits, 2) : abs >= 0.01 ? 4 : 8;
  return n.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 });
};
export const pct = (n) => (Number.isFinite(n) ? `${n >= 0 ? '+' : ''}${n.toFixed(2)}%` : 'n/a');

// ---------- Indicators ----------

export const sma = (v, n) => v.map((_, i) => (i < n - 1 ? null : v.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n));

export function ema(v, n) {
  const k = 2 / (n + 1);
  const out = [];
  let prev = null;
  v.forEach((x, i) => {
    if (i < n - 1) return out.push(null);
    prev = prev === null ? v.slice(0, n).reduce((a, b) => a + b, 0) / n : x * k + prev * (1 - k);
    out.push(prev);
  });
  return out;
}

export function rsi(v, n = 14) {
  if (v.length <= n) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = v[i] - v[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  for (let i = n + 1; i < v.length; i++) {
    const d = v[i] - v[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
  }
  return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
}

function macd(v) {
  const e12 = ema(v, 12);
  const e26 = ema(v, 26);
  const line = v.map((_, i) => (e12[i] !== null && e26[i] !== null ? e12[i] - e26[i] : null));
  const valid = line.filter((x) => x !== null);
  const sig = ema(valid, 9);
  const signal = sig[sig.length - 1];
  const value = valid[valid.length - 1];
  return { value, signal, histogram: value - signal };
}

function atr(c, n = 14) {
  if (c.length <= n) return null;
  const tr = c.slice(1).map((k, i) => Math.max(k.high - k.low, Math.abs(k.high - c[i].close), Math.abs(k.low - c[i].close)));
  let a = tr.slice(0, n).reduce((x, y) => x + y, 0) / n;
  for (let i = n; i < tr.length; i++) a = (a * (n - 1) + tr[i]) / n;
  return a;
}

function maxDrawdown(v) {
  let peak = v[0];
  let dd = 0;
  for (const x of v) {
    peak = Math.max(peak, x);
    dd = Math.min(dd, (x - peak) / peak);
  }
  return dd * 100;
}

const PERIODS_PER_YEAR = { '1h': 24 * 365, '4h': 6 * 365, '1d': 365, '1w': 52 };

function analyse(candles, interval, assetType) {
  const closes = candles.map((c) => c.close);
  const last = closes[closes.length - 1];
  const ret = (bars) => (closes.length > bars ? ((last - closes[closes.length - 1 - bars]) / closes[closes.length - 1 - bars]) * 100 : null);
  const logRets = closes.slice(1).map((x, i) => Math.log(x / closes[i]));
  const mean = logRets.reduce((a, b) => a + b, 0) / logRets.length;
  const sd = Math.sqrt(logRets.reduce((a, b) => a + (b - mean) ** 2, 0) / (logRets.length - 1));
  const perYear = assetType === 'stock' && interval === '1d' ? 252 : PERIODS_PER_YEAR[interval] || 365;
  const s20 = sma(closes, 20);
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  const bbMid = s20[s20.length - 1];
  const bbSd = closes.length >= 20 ? Math.sqrt(closes.slice(-20).reduce((a, b) => a + (b - bbMid) ** 2, 0) / 20) : null;
  const recent = candles.slice(-30);
  return {
    last,
    returns: { r7: ret(7), r30: ret(30), r90: ret(90) },
    sma20: s20[s20.length - 1],
    sma50: s50[s50.length - 1],
    sma200: s200[s200.length - 1],
    rsi14: rsi(closes),
    macd: closes.length > 35 ? macd(closes) : null,
    bollinger: bbSd !== null ? { upper: bbMid + 2 * bbSd, lower: bbMid - 2 * bbSd } : null,
    atr14: atr(candles),
    volatility: sd * Math.sqrt(perYear) * 100,
    maxDrawdown: maxDrawdown(closes),
    support: Math.min(...recent.map((c) => c.low)),
    resistance: Math.max(...recent.map((c) => c.high)),
    sma20Series: s20,
    sma50Series: s50,
  };
}

// ---------- Crypto (Binance public market data) ----------

export const BINANCE = 'https://data-api.binance.vision/api/v3';
const COIN_NAMES = {
  bitcoin: 'BTC', ethereum: 'ETH', solana: 'SOL', ripple: 'XRP', xrp: 'XRP', dogecoin: 'DOGE', doge: 'DOGE',
  bnb: 'BNB', cardano: 'ADA', toncoin: 'TON', avalanche: 'AVAX', chainlink: 'LINK', polkadot: 'DOT', tron: 'TRX',
  litecoin: 'LTC', shiba: 'SHIB', 'shiba inu': 'SHIB', pepe: 'PEPE', sui: 'SUI', polygon: 'POL', near: 'NEAR',
};
const QUOTES = ['USDT', 'USDC', 'FDUSD', 'BTC', 'ETH', 'TRY', 'EUR', 'BRL'];

export function cryptoSymbol(input) {
  const raw = String(input || '').trim();
  const named = COIN_NAMES[raw.toLowerCase()];
  const s = (named || raw).toUpperCase().replace(/[\s/_-]/g, '');
  return QUOTES.some((q) => s.endsWith(q) && s.length > q.length) ? s : `${s}USDT`;
}

const BINANCE_INTERVAL = { '1h': '1h', '4h': '4h', '1d': '1d', '1w': '1w' };

async function cryptoCandles(symbol, interval, limit) {
  const rows = await getJSON(`${BINANCE}/klines?symbol=${symbol}&interval=${BINANCE_INTERVAL[interval]}&limit=${limit}`);
  return rows.map((r) => ({ time: r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] }));
}

// ---------- Stocks (Twelve Data; US on the free plan) ----------

export const TWELVE = 'https://api.twelvedata.com';
const TD_INTERVAL = { '1h': '1h', '4h': '4h', '1d': '1day', '1w': '1week' };

export function stockGuard(symbol) {
  const s = String(symbol || '').trim().toUpperCase();
  if (/\.(JK|JKT|IDX)$/.test(s) || /^IDX:/.test(s)) {
    return 'Indonesian (IDX) stock data is not available from any free data source this assistant can use. Suggest checking the IDX website or a broker app, or use web_search for recent news about the company.';
  }
  if (!process.env.TWELVE_DATA_API_KEY) {
    return 'Stock data is not set up: the site owner needs to add a free TWELVE_DATA_API_KEY (twelvedata.com) to .env. Crypto, FX and macro data still work.';
  }
  return null;
}

async function stockCandles(symbol, interval, limit) {
  const data = await getJSON(
    `${TWELVE}/time_series?symbol=${encodeURIComponent(symbol)}&interval=${TD_INTERVAL[interval]}&outputsize=${limit}&apikey=${process.env.TWELVE_DATA_API_KEY}`
  );
  if (data.status === 'error') throw new Error(data.message || 'Twelve Data error');
  return (data.values || [])
    .map((v) => ({ time: Date.parse(v.datetime), open: +v.open, high: +v.high, low: +v.low, close: +v.close, volume: +v.volume }))
    .reverse();
}

// ---------- FX (Frankfurter: reference rates, not live trading quotes) ----------

const FRANKFURTER = 'https://api.frankfurter.dev/v2';

export async function usdToIdr() {
  try {
    const r = await getJSON(`${FRANKFURTER}/rate/USD/IDR`);
    return r.rate;
  } catch {
    return null;
  }
}

// ---------- Tools ----------

export function chartFrom(candles, a, title, currency) {
  const tail = 120;
  const start = Math.max(0, candles.length - tail);
  return {
    title,
    currency,
    points: candles.slice(start).map((c, i) => ({
      t: c.time,
      c: c.close,
      s20: a.sma20Series[start + i] ?? null,
      s50: a.sma50Series[start + i] ?? null,
    })),
  };
}

/**
 * Loads candles and computes indicators. Returns { error } (a message for the model or the
 * user) or { sym, iv, isStock, candles, a, cur, source }.
 */
export async function loadMarket({ asset = 'crypto', symbol, interval = '1d' }) {
  const iv = BINANCE_INTERVAL[interval] ? interval : '1d';
  const isStock = asset === 'stock';
  if (!String(symbol || '').trim()) return { error: 'Give a symbol, e.g. BTC or AAPL.' };
  let sym = symbol;
  let candles;
  if (isStock) {
    const blocked = stockGuard(symbol);
    if (blocked) return { error: blocked };
    sym = String(symbol).trim().toUpperCase();
    try {
      candles = await stockCandles(sym, iv, 260);
    } catch (e) {
      return { error: `Could not load ${sym} from Twelve Data (${e.message}). Check the US ticker, e.g. AAPL or NVDA.` };
    }
  } else {
    sym = cryptoSymbol(symbol);
    try {
      candles = await cryptoCandles(sym, iv, 300);
    } catch (e) {
      return { error: `Could not load ${sym} from Binance (${e.message}). Check the coin symbol, e.g. BTC, ETH or SOL.` };
    }
  }
  if (candles.length < 30) return { error: `Not enough price history for ${sym} to analyse.` };
  const a = analyse(candles, iv, asset);
  const cur = isStock ? 'USD' : sym.endsWith('USDT') || sym.endsWith('USDC') ? 'USD' : sym.slice(-3);
  return { sym, iv, isStock, candles, a, cur, source: isStock ? 'Twelve Data' : 'Binance public market data' };
}

export async function analyzeMarket({ asset = 'crypto', symbol, interval = '1d' }) {
  const m = await loadMarket({ asset, symbol, interval });
  if (m.error) return m.error;
  const { sym, iv, isStock, candles, a, cur } = m;
  const trend =
    a.sma50 && a.sma200 ? (a.sma50 > a.sma200 ? 'SMA50 above SMA200 (long-term uptrend)' : 'SMA50 below SMA200 (long-term downtrend)') : 'not enough data for SMA200';
  const rsiNote = a.rsi14 === null ? '' : a.rsi14 >= 70 ? ' (overbought zone)' : a.rsi14 <= 30 ? ' (oversold zone)' : ' (neutral)';
  const lastTime = new Date(candles[candles.length - 1].time).toISOString().replace('T', ' ').slice(0, 16);

  const text = [
    `${sym} · ${iv} candles · last candle ${lastTime} UTC · source: ${isStock ? 'Twelve Data' : 'Binance public market data'}`,
    `Price: ${fmt(a.last)} ${cur}`,
    `Returns: 7 bars ${pct(a.returns.r7)}, 30 bars ${pct(a.returns.r30)}, 90 bars ${pct(a.returns.r90)}`,
    `SMA20 ${fmt(a.sma20)}, SMA50 ${fmt(a.sma50)}, SMA200 ${fmt(a.sma200)} → ${trend}; price is ${a.last > a.sma20 ? 'above' : 'below'} SMA20`,
    `RSI(14): ${a.rsi14?.toFixed(1)}${rsiNote}`,
    a.macd ? `MACD: ${fmt(a.macd.value)} vs signal ${fmt(a.macd.signal)} → histogram ${fmt(a.macd.histogram)} (${a.macd.histogram > 0 ? 'bullish' : 'bearish'} momentum)` : '',
    a.bollinger ? `Bollinger(20,2): ${fmt(a.bollinger.lower)} – ${fmt(a.bollinger.upper)}` : '',
    `ATR(14): ${fmt(a.atr14)} (${((a.atr14 / a.last) * 100).toFixed(2)}% of price)`,
    `30-bar support ${fmt(a.support)}, resistance ${fmt(a.resistance)}`,
    `Annualised volatility ${a.volatility.toFixed(1)}%, max drawdown over the window ${a.maxDrawdown.toFixed(1)}%`,
  ]
    .filter(Boolean)
    .join('\n');

  return { text, chart: chartFrom(candles, a, `${sym} · ${iv}`, cur) };
}

export async function marketQuote({ asset = 'crypto', symbol }) {
  if (asset === 'stock') {
    const blocked = stockGuard(symbol);
    if (blocked) return blocked;
    const q = await getJSON(`${TWELVE}/quote?symbol=${encodeURIComponent(symbol)}&apikey=${process.env.TWELVE_DATA_API_KEY}`);
    if (q.status === 'error') return `Twelve Data: ${q.message}`;
    return `${q.symbol} (${q.name}, ${q.exchange}) · ${q.datetime} · source: Twelve Data
Price ${fmt(+q.close)} ${q.currency}, change ${fmt(+q.change)} (${pct(+q.percent_change)}), open ${fmt(+q.open)}, high ${fmt(+q.high)}, low ${fmt(+q.low)}, previous close ${fmt(+q.previous_close)}
52-week range ${fmt(+q.fifty_two_week?.low)} – ${fmt(+q.fifty_two_week?.high)}`;
  }
  const sym = cryptoSymbol(symbol);
  let t;
  try {
    t = await getJSON(`${BINANCE}/ticker/24hr?symbol=${sym}`);
  } catch (e) {
    return `Could not load ${sym} from Binance (${e.message}). Check the coin symbol, e.g. BTC, ETH or SOL.`;
  }
  const usd = sym.endsWith('USDT') || sym.endsWith('USDC');
  const idr = usd ? await usdToIdr() : null;
  return [
    `${sym} · 24h ticker · source: Binance public market data`,
    `Last ${fmt(+t.lastPrice)}${usd ? ' USD' : ''}${idr ? ` (≈ Rp ${fmt(+t.lastPrice * idr, 0)} at the USD/IDR reference rate ${fmt(idr, 0)})` : ''}`,
    `24h change ${fmt(+t.priceChange)} (${pct(+t.priceChangePercent)}), high ${fmt(+t.highPrice)}, low ${fmt(+t.lowPrice)}`,
    `24h volume ${fmt(+t.volume, 0)} ${sym.replace(/USDT$|USDC$/, '')} ≈ ${fmt(+t.quoteVolume, 0)} ${usd ? 'USD' : 'quote'}`,
  ].join('\n');
}

export async function fxRate({ base = 'USD', quote = 'IDR', days = 0 }) {
  const b = String(base).toUpperCase().slice(0, 3);
  const q = String(quote).toUpperCase().slice(0, 3);
  const latest = await getJSON(`${FRANKFURTER}/rate/${b}/${q}`);
  let text = `${b}/${q} = ${fmt(latest.rate, 4)} (reference rate for ${latest.date}; source: Frankfurter. Reference rates, not live dealing quotes.)`;
  if (!days) return text;
  const from = new Date(Date.now() - Math.min(days, 730) * 86_400_000).toISOString().slice(0, 10);
  const series = await getJSON(`${FRANKFURTER}/rates?base=${b}&quotes=${q}&from=${from}`);
  const rows = series.filter((r) => r.quote === q);
  if (rows.length > 1) {
    const first = rows[0].rate;
    const change = ((latest.rate - first) / first) * 100;
    const hi = Math.max(...rows.map((r) => r.rate));
    const lo = Math.min(...rows.map((r) => r.rate));
    text += `\nSince ${rows[0].date}: ${pct(change)}, range ${fmt(lo, 4)} – ${fmt(hi, 4)}`;
    const c = rows.map((r) => r.rate);
    const s20 = sma(c, 20);
    return {
      text,
      chart: {
        title: `${b}/${q}`,
        currency: q,
        points: rows.map((r, i) => ({ t: Date.parse(r.date), c: r.rate, s20: s20[i], s50: null })),
      },
    };
  }
  return text;
}

const INDICATORS = {
  gdp_growth: ['NY.GDP.MKTP.KD.ZG', 'GDP growth (annual %)'],
  inflation: ['FP.CPI.TOTL.ZG', 'Inflation, consumer prices (annual %)'],
  unemployment: ['SL.UEM.TOTL.ZS', 'Unemployment (% of labour force)'],
  gdp_usd: ['NY.GDP.MKTP.CD', 'GDP (current US$)'],
  gdp_per_capita: ['NY.GDP.PCAP.CD', 'GDP per capita (current US$)'],
  lending_rate: ['FR.INR.LEND', 'Lending interest rate (%)'],
  population: ['SP.POP.TOTL', 'Population'],
  exports_pct_gdp: ['NE.EXP.GNFS.ZS', 'Exports of goods and services (% of GDP)'],
  fdi_pct_gdp: ['BX.KLT.DINV.WD.GD.ZS', 'Foreign direct investment, net inflows (% of GDP)'],
  gov_debt_pct_gdp: ['GC.DOD.TOTL.GD.ZS', 'Central government debt (% of GDP)'],
};

export async function macroIndicator({ country = 'ID', indicator = 'gdp_growth' }) {
  const ind = INDICATORS[indicator];
  if (!ind) return `Unknown indicator. Use one of: ${Object.keys(INDICATORS).join(', ')}.`;
  const iso = String(country).trim().slice(0, 3).toUpperCase();
  // The World Bank API is sometimes slow: allow more time and retry once.
  const url = `https://api.worldbank.org/v2/country/${iso}/indicator/${ind[0]}?format=json&mrnev=10&per_page=10`;
  let data;
  try {
    data = await getJSON(url, { timeout: 30_000 });
  } catch {
    data = await getJSON(url, { timeout: 30_000 });
  }
  const rows = Array.isArray(data) ? data[1] || [] : [];
  if (!rows.length) return `No World Bank data for ${indicator} in ${iso}. Use an ISO country code such as ID, US, SG or CN.`;
  const name = rows[0].country.value;
  const lines = rows.map((r) => `${r.date}: ${ind[0] === 'SP.POP.TOTL' || indicator === 'gdp_usd' ? fmt(r.value, 0) : r.value?.toFixed(2)}`).join('\n');
  return `${ind[1]} · ${name} · source: World Bank (annual data, published with a lag)\n${lines}`;
}

// ---------- Calculator for traders and business owners ----------

const num = (v, name) => {
  const n = typeof v === 'string' ? Number(v.replace(/[, _]/g, '')) : Number(v);
  if (!Number.isFinite(n)) throw new Error(`"${name}" must be a number`);
  return n;
};

function irr(flows) {
  const npvAt = (r) => flows.reduce((s, cf, t) => s + cf / (1 + r) ** t, 0);
  let lo = -0.9999;
  let hi = 10;
  if (npvAt(lo) * npvAt(hi) > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (npvAt(lo) * npvAt(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

const CALCS = {
  position_size: ({ account, risk_percent, entry, stop }) => {
    const A = num(account, 'account'), R = num(risk_percent, 'risk_percent'), E = num(entry, 'entry'), S = num(stop, 'stop');
    const riskAmount = (A * R) / 100;
    const perUnit = Math.abs(E - S);
    if (!perUnit) throw new Error('entry and stop must differ');
    const units = riskAmount / perUnit;
    return `Risk ${fmt(riskAmount)} (${R}% of ${fmt(A)}). Risk per unit ${fmt(perUnit)}. Position size ${fmt(units, 6)} units, notional ${fmt(units * E)} (${((units * E * 100) / A).toFixed(1)}% of account).`;
  },
  risk_reward: ({ entry, stop, target }) => {
    const E = num(entry, 'entry'), S = num(stop, 'stop'), T = num(target, 'target');
    const risk = Math.abs(E - S), reward = Math.abs(T - E);
    return `Risk ${fmt(risk)} (${((risk / E) * 100).toFixed(2)}%), reward ${fmt(reward)} (${((reward / E) * 100).toFixed(2)}%), risk:reward = 1:${(reward / risk).toFixed(2)}. Break-even win rate ${((risk / (risk + reward)) * 100).toFixed(1)}%.`;
  },
  compound: ({ principal, annual_rate, years, monthly_contribution = 0 }) => {
    const P = num(principal, 'principal'), r = num(annual_rate, 'annual_rate') / 100 / 12, n = Math.round(num(years, 'years') * 12), C = num(monthly_contribution, 'monthly_contribution');
    let v = P;
    for (let i = 0; i < n; i++) v = v * (1 + r) + C;
    const invested = P + C * n;
    return `Future value ${fmt(v)} after ${n / 12} years. Total invested ${fmt(invested)}, growth ${fmt(v - invested)} (monthly compounding at ${num(annual_rate, 'annual_rate')}% a year).`;
  },
  dca: ({ monthly, years, annual_return }) =>
    CALCS.compound({ principal: 0, annual_rate: annual_return, years, monthly_contribution: monthly }),
  loan: ({ principal, annual_rate, years }) => {
    const P = num(principal, 'principal'), r = num(annual_rate, 'annual_rate') / 100 / 12, n = Math.round(num(years, 'years') * 12);
    const pay = r === 0 ? P / n : (P * r) / (1 - (1 + r) ** -n);
    return `Monthly payment ${fmt(pay)} for ${n} months. Total paid ${fmt(pay * n)}, total interest ${fmt(pay * n - P)}.`;
  },
  npv: ({ rate, cashflows }) => {
    const r = num(rate, 'rate') / 100;
    const flows = (cashflows || []).map((c, i) => num(c, `cashflows[${i}]`));
    const v = flows.reduce((s, cf, t) => s + cf / (1 + r) ** t, 0);
    return `NPV at ${rate}% = ${fmt(v)} (cash flow at index 0 is today, undiscounted).`;
  },
  irr: ({ cashflows }) => {
    const flows = (cashflows || []).map((c, i) => num(c, `cashflows[${i}]`));
    const r = irr(flows);
    return r === null ? 'IRR not found: cash flows need at least one sign change.' : `IRR = ${(r * 100).toFixed(2)}% per period.`;
  },
  break_even: ({ fixed_costs, price, variable_cost }) => {
    const F = num(fixed_costs, 'fixed_costs'), P = num(price, 'price'), V = num(variable_cost, 'variable_cost');
    if (P <= V) throw new Error('price must be higher than variable_cost');
    const units = F / (P - V);
    return `Contribution margin ${fmt(P - V)} per unit (${(((P - V) / P) * 100).toFixed(1)}%). Break-even at ${fmt(Math.ceil(units), 0)} units, revenue ${fmt(Math.ceil(units) * P)}.`;
  },
  margin: ({ cost, price }) => {
    const C = num(cost, 'cost'), P = num(price, 'price');
    return `Profit ${fmt(P - C)} per unit. Margin ${(((P - C) / P) * 100).toFixed(2)}% of price, markup ${(((P - C) / C) * 100).toFixed(2)}% on cost.`;
  },
  roi: ({ gain, cost }) => {
    const G = num(gain, 'gain'), C = num(cost, 'cost');
    return `ROI ${(((G - C) / C) * 100).toFixed(2)}% (net ${fmt(G - C)} on ${fmt(C)}).`;
  },
  cagr: ({ start, end, years }) => {
    const S = num(start, 'start'), E = num(end, 'end'), Y = num(years, 'years');
    return `CAGR ${(((E / S) ** (1 / Y) - 1) * 100).toFixed(2)}% a year over ${Y} years.`;
  },
};

export async function financeCalculator({ type, ...params }) {
  const calc = CALCS[type];
  if (!calc) return `Unknown calculation "${type}". Use one of: ${Object.keys(CALCS).join(', ')}.`;
  try {
    return calc(params.params || params);
  } catch (e) {
    return `Could not calculate ${type}: ${e.message}.`;
  }
}

export const CALC_TYPES = Object.keys(CALCS);
export const MACRO_INDICATORS = Object.keys(INDICATORS);
