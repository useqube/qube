// Batch prices for the Desk (watchlist, portfolio, alerts).
// Crypto: Binance public market data (one call for all coins, plus 48h of hourly closes
// for sparklines). US stocks: Twelve Data, cached for 60 s because the free plan has
// a small per-minute credit limit. USD/IDR from Frankfurter, cached for 10 minutes.

import { BINANCE, TWELVE, cryptoSymbol, getJSON, stockGuard, usdToIdr } from './finance.js';

const MAX_SYMBOLS = 30;
const cache = new Map(); // key -> { at, value }

async function cached(key, ttl, load) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function cryptoTickers(symbols) {
  if (!symbols.length) return new Map();
  const load = async (list) =>
    getJSON(`${BINANCE}/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(list))}`).then((rows) =>
      rows.map((t) => [t.symbol, t])
    );
  let rows;
  try {
    rows = await load(symbols);
  } catch {
    // One unknown symbol makes the batch call fail; fall back to one call each.
    rows = (await Promise.all(symbols.map((s) => load([s]).catch(() => [])))).flat();
  }
  return new Map(rows);
}

const sparkline = (sym) =>
  cached(`spark:${sym}`, 5 * 60_000, () =>
    getJSON(`${BINANCE}/klines?symbol=${sym}&interval=1h&limit=48`).then((rows) => rows.map((r) => +r[4]))
  ).catch(() => null);

async function stockQuotes(symbols) {
  const out = new Map();
  const need = [];
  for (const s of symbols) {
    const hit = cache.get(`stock:${s}`);
    if (hit && Date.now() - hit.at < 60_000) out.set(s, hit.value);
    else need.push(s);
  }
  if (need.length) {
    const data = await getJSON(`${TWELVE}/quote?symbol=${need.map(encodeURIComponent).join(',')}&apikey=${process.env.TWELVE_DATA_API_KEY}`);
    const bySym = need.length === 1 ? { [need[0]]: data } : data;
    for (const s of need) {
      const q = bySym?.[s];
      const value =
        q && q.status !== 'error' && q.close
          ? { price: +q.close, change: +q.percent_change, high: +q.high, low: +q.low, name: q.name, time: q.datetime, open: q.is_market_open }
          : { error: q?.message || 'not found' };
      cache.set(`stock:${s}`, { at: Date.now(), value });
      out.set(s, value);
    }
  }
  return out;
}

/** items: [{ asset: 'crypto' | 'stock', symbol }] */
export async function getPrices(items) {
  const list = (Array.isArray(items) ? items : []).slice(0, MAX_SYMBOLS).map((i) => ({
    asset: i?.asset === 'stock' ? 'stock' : 'crypto',
    symbol: String(i?.symbol || '').trim().toUpperCase().slice(0, 20),
  })).filter((i) => i.symbol);

  const crypto = [...new Set(list.filter((i) => i.asset === 'crypto').map((i) => cryptoSymbol(i.symbol)))];
  const stocks = [...new Set(list.filter((i) => i.asset === 'stock').map((i) => i.symbol))];
  const stocksOk = stocks.filter((s) => !stockGuard(s));

  const [tickers, sparks, quotes, idr] = await Promise.all([
    cached(`tick:${crypto.join(',')}`, 5_000, () => cryptoTickers(crypto)),
    Promise.all(crypto.map(sparkline)),
    stocksOk.length ? stockQuotes(stocksOk).catch((e) => ({ error: e.message })) : new Map(),
    cached('usdidr', 10 * 60_000, usdToIdr),
  ]);
  const sparkBy = new Map(crypto.map((s, i) => [s, sparks[i]]));

  const out = list.map((i) => {
    const key = `${i.asset}:${i.symbol}`;
    if (i.asset === 'crypto') {
      const sym = cryptoSymbol(i.symbol);
      const t = tickers.get(sym);
      if (!t) return { key, ...i, pair: sym, error: `${sym} not found on Binance` };
      const usd = sym.endsWith('USDT') || sym.endsWith('USDC');
      return {
        key,
        ...i,
        pair: sym,
        currency: usd ? 'USD' : sym.slice(-3),
        price: +t.lastPrice,
        change: +t.priceChangePercent,
        high: +t.highPrice,
        low: +t.lowPrice,
        volume: +t.quoteVolume,
        spark: sparkBy.get(sym) || null,
      };
    }
    const blocked = stockGuard(i.symbol);
    if (blocked) return { key, ...i, error: blocked.split(':')[0].split('.')[0] };
    if (quotes.error) return { key, ...i, error: quotes.error };
    const q = quotes.get(i.symbol);
    if (!q || q.error) return { key, ...i, error: q?.error || 'not found' };
    return { key, ...i, pair: i.symbol, currency: 'USD', ...q, spark: null };
  });

  return { time: new Date().toISOString(), usdIdr: idr, items: out };
}
