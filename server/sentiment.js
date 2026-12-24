// Market sentiment from real, free sources:
//  - Crypto Fear & Greed Index (alternative.me), today plus the last 30 days
//  - Global crypto market: total market cap, 24h change, BTC/ETH dominance (CoinGecko)
//  - Trending coins on CoinGecko
// Results are cached for 5 minutes (CoinGecko's free API is rate-limited).

import { getJSON } from './finance.js';

const TTL = 5 * 60_000;
let cache = null;

const UA = { headers: { 'user-agent': 'QUBE market desk' } };

async function fearGreed() {
  const j = await getJSON('https://api.alternative.me/fng/?limit=31', UA);
  const rows = (j.data || []).map((d) => ({ value: Number(d.value), label: d.value_classification, t: Number(d.timestamp) * 1000 }));
  if (!rows.length) throw new Error('no Fear & Greed data');
  return { now: rows[0], yesterday: rows[1] || null, weekAgo: rows[7] || null, history: rows.slice().reverse() };
}

async function globalMarket() {
  const g = (await getJSON('https://api.coingecko.com/api/v3/global', UA)).data;
  return {
    marketCapUsd: g.total_market_cap?.usd ?? null,
    marketCapChange24h: g.market_cap_change_percentage_24h_usd ?? null,
    volumeUsd: g.total_volume?.usd ?? null,
    btcDominance: g.market_cap_percentage?.btc ?? null,
    ethDominance: g.market_cap_percentage?.eth ?? null,
    updated: g.updated_at ? g.updated_at * 1000 : null,
  };
}

async function trending() {
  const j = await getJSON('https://api.coingecko.com/api/v3/search/trending', UA);
  return (j.coins || []).slice(0, 7).map(({ item }) => ({
    name: item.name,
    symbol: item.symbol,
    rank: item.market_cap_rank ?? null,
    change24h: item.data?.price_change_percentage_24h?.usd ?? null,
  }));
}

/** Each part may fail on its own; whatever loaded is returned. */
export async function getSentiment() {
  if (cache && Date.now() - cache.at < TTL) return cache.value;
  const [fg, gm, tr] = await Promise.allSettled([fearGreed(), globalMarket(), trending()]);
  const value = {
    time: new Date().toISOString(),
    fearGreed: fg.status === 'fulfilled' ? fg.value : null,
    global: gm.status === 'fulfilled' ? gm.value : null,
    trending: tr.status === 'fulfilled' ? tr.value : [],
    sources: 'Fear & Greed: alternative.me · market data and trending: CoinGecko',
  };
  if (!value.fearGreed && !value.global && !value.trending.length) throw new Error('Sentiment sources are not reachable right now.');
  cache = { at: Date.now(), value };
  return value;
}

const big = (n) => (n == null ? 'n/a' : n >= 1e12 ? `$${(n / 1e12).toFixed(2)} T` : `$${(n / 1e9).toFixed(1)} B`);
const pct = (n) => (n == null ? 'n/a' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`);

/** AI tool: a readable summary plus a 30-day Fear & Greed chart for the user. */
export async function marketSentiment() {
  const s = await getSentiment();
  const lines = [`Crypto market sentiment · ${s.time.slice(0, 16).replace('T', ' ')} UTC · sources: ${s.sources}`];
  if (s.fearGreed) {
    const { now, yesterday, weekAgo } = s.fearGreed;
    lines.push(
      `Fear & Greed Index: ${now.value}/100 (${now.label}); yesterday ${yesterday?.value ?? 'n/a'} (${yesterday?.label ?? ''}); a week ago ${weekAgo?.value ?? 'n/a'} (${weekAgo?.label ?? ''}). 0 = extreme fear, 100 = extreme greed.`
    );
  }
  if (s.global) {
    const g = s.global;
    lines.push(
      `Total crypto market cap ${big(g.marketCapUsd)} (${pct(g.marketCapChange24h)} in 24h), 24h volume ${big(g.volumeUsd)}, BTC dominance ${g.btcDominance?.toFixed(1)}%, ETH dominance ${g.ethDominance?.toFixed(1)}%.`
    );
  }
  if (s.trending.length) {
    lines.push(`Trending on CoinGecko: ${s.trending.map((t) => `${t.name} (${t.symbol}${t.rank ? `, rank ${t.rank}` : ''}, 24h ${pct(t.change24h)})`).join('; ')}.`);
  }
  lines.push('Sentiment is a contrarian indicator for many traders: extreme fear has often come near local lows, extreme greed near local highs, but it is not a timing signal on its own.');
  const out = { text: lines.join('\n') };
  if (s.fearGreed?.history?.length > 1) {
    out.chart = {
      title: 'Fear & Greed · 30 days',
      currency: '/100',
      unit: 'index', // an index: show change in points, not percent
      points: s.fearGreed.history.map((h) => ({ t: h.t, c: h.value, s20: null, s50: null })),
    };
  }
  return out;
}
