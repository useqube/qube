// Market scanner: checks the most liquid Binance USDT pairs at once and lists the setups.
// Same indicators as the trade plan (server/finance.js analyse). Live data only, cached 3 minutes.
import { BINANCE, analyse, cryptoCandles, fmt, getJSON, pct } from './finance.js';

const TTL = 3 * 60_000;
const cache = new Map();

// Stablecoins, fiat and wrapped coins are not trading setups.
const SKIP = new Set(['USDC', 'FDUSD', 'TUSD', 'USDP', 'DAI', 'BUSD', 'EUR', 'EURI', 'AEUR', 'USD1', 'USDE', 'RLUSD', 'BFUSD', 'XUSD', 'PAXG', 'WBTC', 'WBETH', 'BNSOL', 'USDS']);
const LEVERAGED = /(UP|DOWN|BULL|BEAR)$/;

export const SCAN_FILTERS = {
  all: 'All setups',
  trend_up: 'Trend up',
  trend_down: 'Trend down',
  oversold: 'Oversold',
  overbought: 'Overbought',
  breakout: 'Breakouts',
  volume: 'Volume spike',
};

// Runs async jobs with a small concurrency limit.
async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]).catch(() => null);
      }
    })
  );
  return out;
}

function signals(candles, a) {
  const last = a.last;
  const checks = [
    last > a.sma20,
    a.sma50 != null ? last > a.sma50 : null,
    a.sma50 != null && a.sma200 != null ? a.sma50 > a.sma200 : null,
    a.macd ? a.macd.histogram > 0 : null,
    a.rsi14 != null ? a.rsi14 > 50 : null,
  ].filter((v) => v !== null);
  const bull = checks.filter(Boolean).length;
  const score = bull / checks.length;

  const prev = candles.slice(-31, -1);
  const prevHigh = Math.max(...prev.map((c) => c.high));
  const prevLow = Math.min(...prev.map((c) => c.low));
  const vols = candles.slice(-21, -1).map((c) => c.volume);
  const avgVol = vols.reduce((x, y) => x + y, 0) / vols.length;
  const volRatio = avgVol > 0 ? candles.at(-1).volume / avgVol : 0;

  const tags = [];
  if (score >= 0.8) tags.push({ key: 'trend_up', text: 'Trend up', tone: 'up' });
  if (score <= 0.2) tags.push({ key: 'trend_down', text: 'Trend down', tone: 'down' });
  if (a.rsi14 != null && a.rsi14 < 30) tags.push({ key: 'oversold', text: 'Oversold', tone: 'up' });
  if (a.rsi14 != null && a.rsi14 > 70) tags.push({ key: 'overbought', text: 'Overbought', tone: 'down' });
  if (last > prevHigh) tags.push({ key: 'breakout', text: 'Breakout', tone: 'up' });
  if (last < prevLow) tags.push({ key: 'breakout', text: 'Breakdown', tone: 'down' });
  if (volRatio >= 2) tags.push({ key: 'volume', text: `Volume ${volRatio.toFixed(1)}×`, tone: 'neutral' });

  // Rank: more signals first, then how extreme they are.
  const strength = tags.length * 10 + Math.abs(score - 0.5) * 6 + (a.rsi14 != null ? Math.abs(a.rsi14 - 50) / 10 : 0) + Math.min(volRatio, 5);
  return { tags, bull, total: checks.length, strength, volRatio };
}

async function runScan(iv, count) {
  const key = `${iv}:${count}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;

  const tickers = await getJSON(`${BINANCE}/ticker/24hr?type=MINI`, { timeout: 25_000 });
  const liquid = tickers
    .filter((t) => t.symbol.endsWith('USDT'))
    .map((t) => ({ symbol: t.symbol, base: t.symbol.slice(0, -4), qv: +t.quoteVolume, last: +t.lastPrice, open: +t.openPrice }))
    .filter((t) => t.qv > 0 && t.last > 0 && !SKIP.has(t.base) && !LEVERAGED.test(t.base))
    .sort((x, y) => y.qv - x.qv)
    .slice(0, count);

  const rows = await pool(liquid, 12, async (t) => {
    const candles = await cryptoCandles(t.symbol, iv, 220);
    if (candles.length < 40) return null;
    const a = analyse(candles, iv, 'crypto');
    const s = signals(candles, a);
    return {
      base: t.base,
      symbol: t.symbol,
      price: a.last,
      change24h: ((t.last - t.open) / t.open) * 100,
      volume24h: t.qv,
      rsi: a.rsi14,
      trend: `${s.bull}/${s.total}`,
      tags: s.tags,
      strength: s.strength,
      spark: candles.slice(-40).map((c) => c.close),
    };
  });
  const value = { time: new Date().toISOString(), interval: iv, scanned: rows.filter(Boolean).length, rows: rows.filter(Boolean) };
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Generator and AI tool: scan the market and return a printed card with the matches. */
export async function scanMarket({ interval = '1d', filter = 'all', count = 60 } = {}) {
  const iv = interval === '4h' ? '4h' : '1d';
  const f = SCAN_FILTERS[filter] ? filter : 'all';
  const n = Math.min(80, Math.max(20, Number(count) || 60));
  const scan = await runScan(iv, n);
  if (!scan.scanned) return 'The scanner could not load market data from Binance right now. Try again in a minute.';

  const hasTag = (r, k) => r.tags.some((t) => t.key === k);
  const pick = scan.rows.filter((r) => (f === 'all' ? r.tags.length > 0 : hasTag(r, f))).sort((x, y) => y.strength - x.strength);
  const count_ = (k) => scan.rows.filter((r) => hasTag(r, k)).length;
  const top = pick.slice(0, 15);

  const card = {
    generator: 'market_scan',
    title: 'Market scan',
    subtitle: `${scan.scanned} most liquid coins · ${iv === '1d' ? 'daily' : '4-hour'} candles · ${scan.time.replace('T', ' ').slice(0, 16)} UTC`,
    time: scan.time,
    source: 'Binance public market data',
    badge: { text: pick.length ? `${pick.length} ${pick.length === 1 ? 'coin matches' : 'coins match'} · ${SCAN_FILTERS[f]}` : `No matches for ${SCAN_FILTERS[f]} right now`, tone: pick.length ? 'up' : 'neutral' },
    headline: [
      { label: 'Scanned', value: String(scan.scanned), sub: 'coins' },
      { label: 'Trend up', value: String(count_('trend_up')), tone: 'up' },
      { label: 'Trend down', value: String(count_('trend_down')), tone: 'down' },
      { label: 'Breakouts', value: String(count_('breakout')), sub: 'up or down' },
    ],
    matches: top.map(({ strength, ...r }) => r),
    notes: [
      'Trend uses the same 5-signal check as the trade plan (SMA20, SMA50, SMA50 vs SMA200, MACD, RSI). Breakout means the close is past the previous 30-bar high or low.',
      'A scan finds candidates, not trades. Open a trade plan to see entry, stop and size before acting.',
    ],
  };
  if (top.length) card.bars = { title: '24h change of the matches', unit: '%', items: top.map((r) => ({ label: r.base, value: +r.change24h.toFixed(2) })) };

  const text = [
    `Market scan · ${card.subtitle} · source: Binance public market data`,
    `Filter: ${SCAN_FILTERS[f]}. ${pick.length} matches. Counts across all scanned coins: trend up ${count_('trend_up')}, trend down ${count_('trend_down')}, oversold ${count_('oversold')}, overbought ${count_('overbought')}, breakouts/breakdowns ${count_('breakout')}, volume spikes ${count_('volume')}.`,
    ...top.map((r) => `- ${r.base}: ${fmt(r.price)} USD, 24h ${pct(r.change24h)}, RSI ${r.rsi?.toFixed(0) ?? 'n/a'}, trend ${r.trend} bullish, signals: ${r.tags.map((t) => t.text).join(', ')}`),
    'The user sees these matches as a card with a "Trade plan" button per coin. Summarise the strongest few; do not list every number again.',
  ].join('\n');
  return { text, card };
}
