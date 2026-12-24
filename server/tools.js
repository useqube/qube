import { businessPlan, marketBrief, tradePlan } from './generators.js';
import { marketSentiment } from './sentiment.js';
import { CALC_TYPES, MACRO_INDICATORS, analyzeMarket, financeCalculator, fxRate, macroIndicator, marketQuote } from './finance.js';
import { scanMarket } from './scanner.js';

// Tools the assistant can call to get real data instead of guessing.
// Weather, Wikipedia, reading web pages, the calculator and the clock work without any API key.
// Web search turns on when TAVILY_API_KEY is set.

const TIMEOUT = 15_000;
const MAX_TOOL_OUTPUT = 12_000;

const userAgent = () =>
  `QUBE-assistant/0.1 (${process.env.WIKIMEDIA_CONTACT || 'local development build'})`;

const clip = (s, max = MAX_TOOL_OUTPUT) =>
  s.length > max ? `${s.slice(0, max)}\n…(truncated, ${s.length - max} more characters)` : s;

async function getJSON(url, init = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

// ---------- Weather (Open-Meteo, free for non-commercial use, no key) ----------

const WMO = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'freezing fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain',
  66: 'freezing rain', 67: 'heavy freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'light showers', 81: 'showers', 82: 'violent showers', 85: 'snow showers', 86: 'heavy snow showers',
  95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'severe thunderstorm with hail',
};

async function getWeather({ location }) {
  const geo = await getJSON(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(location)}&count=1&format=json`
  );
  const place = geo.results?.[0];
  if (!place) return `No place called "${location}" was found. Try a city name, optionally with the country.`;
  const params = new URLSearchParams({
    latitude: place.latitude,
    longitude: place.longitude,
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    forecast_days: '4',
    timezone: 'auto',
  });
  const w = await getJSON(`https://api.open-meteo.com/v1/forecast?${params}`);
  const c = w.current;
  const days = w.daily.time
    .map(
      (d, i) =>
        `${d}: ${WMO[w.daily.weather_code[i]] ?? 'unknown'}, ${w.daily.temperature_2m_min[i]}–${w.daily.temperature_2m_max[i]} °C, rain chance ${w.daily.precipitation_probability_max[i] ?? '?'}%`
    )
    .join('\n');
  return [
    `Place: ${place.name}${place.admin1 ? `, ${place.admin1}` : ''}, ${place.country} (local time zone ${w.timezone})`,
    `Now (${c.time}): ${WMO[c.weather_code] ?? 'unknown'}, ${c.temperature_2m} °C (feels like ${c.apparent_temperature} °C), humidity ${c.relative_humidity_2m}%, wind ${c.wind_speed_10m} km/h, precipitation ${c.precipitation} mm`,
    `Forecast:\n${days}`,
    'Source: Open-Meteo (open-meteo.com)',
  ].join('\n');
}

// ---------- Wikipedia (no key; a descriptive User-Agent is required) ----------

async function searchWikipedia({ query, language = 'en' }) {
  const lang = /^[a-z-]{2,12}$/.test(language) ? language : 'en';
  const api = `https://${lang}.wikipedia.org/w/api.php`;
  const headers = { 'User-Agent': userAgent() };
  const search = await getJSON(
    `${api}?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=5&format=json&origin=*`,
    { headers }
  );
  const hits = search.query?.search ?? [];
  if (!hits.length) return `Wikipedia (${lang}) has no results for "${query}".`;
  const top = hits[0].title;
  const page = await getJSON(
    `${api}?action=query&prop=extracts&explaintext=1&exintro=1&redirects=1&titles=${encodeURIComponent(top)}&format=json&origin=*`,
    { headers }
  );
  const extract = Object.values(page.query?.pages ?? {})[0]?.extract || '(no summary available)';
  const link = (t) => `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}`;
  const others = hits
    .slice(1)
    .map((h) => `- ${h.title}: ${link(h.title)}`)
    .join('\n');
  return clip(`Top article: ${top}\n${link(top)}\n\n${extract}\n\nOther matches:\n${others}`);
}

// ---------- Read a web page (Jina Reader; works without a key at a lower rate limit) ----------

async function readUrl({ url }) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return 'That is not a valid URL.';
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return 'Only http and https links can be read.';
  const headers = { 'X-Return-Format': 'markdown' };
  if (process.env.JINA_API_KEY) headers.Authorization = `Bearer ${process.env.JINA_API_KEY}`;
  const res = await fetch(`https://r.jina.ai/${parsed.href}`, { headers, signal: AbortSignal.timeout(25_000) });
  if (!res.ok) return `Could not read the page (reader answered ${res.status}).`;
  return clip(`Content of ${parsed.href}:\n\n${await res.text()}`);
}

// ---------- Web search (Tavily, free plan: 1,000 credits/month) ----------

async function webSearch({ query }) {
  const data = await getJSON('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${process.env.TAVILY_API_KEY}` },
    body: JSON.stringify({ query, max_results: 5, include_answer: false }),
  });
  const results = (data.results || [])
    .map((r, i) => `${i + 1}. ${r.title}\n${r.url}\n${(r.content || '').slice(0, 600)}`)
    .join('\n\n');
  return clip(results || `No web results for "${query}".`);
}

// ---------- Calculator (own parser, never eval) ----------

const FUNCS = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  ln: Math.log, log: Math.log10, exp: Math.exp,
};
const CONSTS = { pi: Math.PI, e: Math.E };

function evaluate(expr) {
  const src = expr.replace(/,/g, '').replace(/×/g, '*').replace(/÷/g, '/');
  let i = 0;
  const peek = () => src[i];
  const skip = () => {
    while (src[i] === ' ') i++;
  };
  const fail = (msg) => {
    throw new Error(`${msg} at position ${i + 1}`);
  };

  function primary() {
    skip();
    const ch = peek();
    if (ch === '(') {
      i++;
      const v = add();
      skip();
      if (peek() !== ')') fail('missing ")"');
      i++;
      return v;
    }
    if (ch === '-') {
      i++;
      return -power();
    }
    if (ch === '+') {
      i++;
      return power();
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      return parseFloat(num[0]);
    }
    const word = /^[a-z]+/i.exec(src.slice(i));
    if (word) {
      const name = word[0].toLowerCase();
      i += word[0].length;
      if (name in CONSTS) return CONSTS[name];
      if (name in FUNCS) {
        skip();
        if (peek() !== '(') fail(`expected "(" after ${name}`);
        return FUNCS[name](primary());
      }
      fail(`unknown name "${name}"`);
    }
    fail('unexpected input');
  }
  function postfix() {
    let v = primary();
    skip();
    while (peek() === '%') {
      i++;
      v /= 100;
      skip();
    }
    return v;
  }
  function power() {
    const base = postfix();
    skip();
    if (peek() === '^') {
      i++;
      return base ** power();
    }
    return base;
  }
  function mul() {
    let v = power();
    for (;;) {
      skip();
      const op = peek();
      if (op !== '*' && op !== '/') return v;
      i++;
      const r = power();
      v = op === '*' ? v * r : v / r;
    }
  }
  function add() {
    let v = mul();
    for (;;) {
      skip();
      const op = peek();
      if (op !== '+' && op !== '-') return v;
      i++;
      const r = mul();
      v = op === '+' ? v + r : v - r;
    }
  }

  const result = add();
  skip();
  if (i < src.length) fail('unexpected input');
  return result;
}

async function calculate({ expression }) {
  try {
    const v = evaluate(String(expression));
    if (!Number.isFinite(v)) return `${expression} has no finite result.`;
    return `${expression} = ${Number(v.toPrecision(12))}`;
  } catch (e) {
    return `Could not calculate "${expression}": ${e.message}. Supported: + - * / ^ %, parentheses, sqrt, abs, round, floor, ceil, sin, cos, tan, ln, log, exp, pi, e.`;
  }
}

// ---------- Clock ----------

async function currentTime({ timezone }) {
  const tz = timezone || 'UTC';
  try {
    const now = new Date();
    const text = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, dateStyle: 'full', timeStyle: 'long',
    }).format(now);
    return `${text} (${tz})`;
  } catch {
    return `Unknown time zone "${tz}". Use an IANA name such as Asia/Jakarta or Europe/London.`;
  }
}

// ---------- Registry ----------

const TOOLS = [
  {
    name: 'get_weather',
    description: 'Current weather and a 4-day forecast for a place. Use for any question about weather, temperature or rain.',
    parameters: {
      type: 'object',
      properties: { location: { type: 'string', description: 'City or place name, e.g. "London" or "Austin, Texas".' } },
      required: ['location'],
    },
    run: getWeather,
    label: (a) => `checking the weather in ${a.location}`,
  },
  {
    name: 'search_wikipedia',
    description: 'Search Wikipedia and return the summary of the best article. Use for facts about people, places, history, science and definitions.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to look up.' },
        language: { type: 'string', description: 'Wikipedia language code, e.g. "en" or "id". Default "en".' },
      },
      required: ['query'],
    },
    run: searchWikipedia,
    label: (a) => `reading Wikipedia: ${a.query}`,
  },
  {
    name: 'read_url',
    description: 'Fetch a web page and return its text as markdown. Use when the user shares a link or asks to summarise an article.',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Full http(s) URL.' } },
      required: ['url'],
    },
    run: readUrl,
    label: (a) => `reading ${a.url}`,
  },
  {
    name: 'web_search',
    description: 'Search the web for recent or specific information (news, prices, releases, anything after your training data). Returns titles, links and snippets.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Search query.' } },
      required: ['query'],
    },
    run: webSearch,
    label: (a) => `searching the web: ${a.query}`,
    enabled: () => Boolean(process.env.TAVILY_API_KEY),
  },
  {
    name: 'calculate',
    description: 'Evaluate a math expression exactly. Use for any arithmetic, percentages or unit math instead of computing in your head.',
    parameters: {
      type: 'object',
      properties: { expression: { type: 'string', description: 'For example "15% * 2400000" or "sqrt(2) * pi".' } },
      required: ['expression'],
    },
    run: calculate,
    label: (a) => `calculating ${a.expression}`,
  },
  {
    name: 'get_current_time',
    description: 'Current date and time in a time zone. Use whenever the answer depends on today’s date or the time somewhere.',
    parameters: {
      type: 'object',
      properties: { timezone: { type: 'string', description: 'IANA time zone such as "Asia/Jakarta". Default UTC.' } },
    },
    run: currentTime,
    label: (a) => `checking the time${a.timezone ? ` in ${a.timezone}` : ''}`,
  },

  // ---------- Markets & business ----------
  {
    name: 'market_quote',
    description:
      'Live price snapshot: last price, 24h change, high/low and volume. Use for "what is the price of X" questions. Crypto works for any Binance coin (BTC, ETH, SOL...). Stocks: US tickers only (AAPL, NVDA...).',
    parameters: {
      type: 'object',
      properties: {
        asset: { type: 'string', enum: ['crypto', 'stock'], description: 'crypto or stock.' },
        symbol: { type: 'string', description: 'Coin like "BTC" / "ETHUSDT", or US stock ticker like "AAPL".' },
      },
      required: ['asset', 'symbol'],
    },
    run: marketQuote,
    label: (a) => `fetching the ${a.asset === 'stock' ? 'stock' : 'crypto'} price of ${a.symbol}`,
  },
  {
    name: 'analyze_market',
    description:
      'Full technical analysis from real price history: returns, SMA20/50/200 trend, RSI, MACD, Bollinger bands, ATR, support/resistance, volatility and drawdown, plus a chart for the user. Use for any question about trend, entry, technicals, "should I buy", or price outlook.',
    parameters: {
      type: 'object',
      properties: {
        asset: { type: 'string', enum: ['crypto', 'stock'] },
        symbol: { type: 'string', description: 'Coin like "BTC" or US ticker like "AAPL".' },
        interval: { type: 'string', enum: ['1h', '4h', '1d', '1w'], description: 'Candle size. Default 1d.' },
      },
      required: ['asset', 'symbol'],
    },
    run: analyzeMarket,
    label: (a) => `analysing ${a.symbol} (${a.interval || '1d'})`,
  },
  {
    name: 'fx_rate',
    description:
      'Currency exchange reference rate, e.g. EUR/USD or USD/JPY, optionally with the change over the last N days and a chart. Reference rates, not live dealing quotes.',
    parameters: {
      type: 'object',
      properties: {
        base: { type: 'string', description: 'Base currency code, e.g. USD.' },
        quote: { type: 'string', description: 'Quote currency code, e.g. USD.' },
        days: { type: 'number', description: 'Optional history window in days (e.g. 30, 90, 365).' },
      },
      required: ['base', 'quote'],
    },
    run: fxRate,
    label: (a) => `checking ${String(a.base).toUpperCase()}/${String(a.quote).toUpperCase()}`,
  },
  {
    name: 'macro_indicator',
    description:
      'Annual macroeconomic data from the World Bank for a country over the last 10 years: GDP growth, inflation, unemployment, interest rates, debt and more. Use for economy, country risk and investment-climate questions.',
    parameters: {
      type: 'object',
      properties: {
        country: { type: 'string', description: 'ISO country code, e.g. US, GB, DE, JP, CN.' },
        indicator: { type: 'string', enum: MACRO_INDICATORS },
      },
      required: ['country', 'indicator'],
    },
    run: macroIndicator,
    label: (a) => `reading ${String(a.indicator).replace(/_/g, ' ')} for ${a.country}`,
  },
  {
    name: 'finance_calculator',
    description: `Exact financial maths for traders, investors and business owners. Types and their params:
position_size {account, risk_percent, entry, stop}; risk_reward {entry, stop, target};
compound {principal, annual_rate, years, monthly_contribution?}; dca {monthly, years, annual_return};
loan {principal, annual_rate, years}; npv {rate, cashflows[]}; irr {cashflows[]};
break_even {fixed_costs, price, variable_cost}; margin {cost, price}; roi {gain, cost}; cagr {start, end, years}.
Rates are in percent (10 means 10%). Always use this instead of doing the maths yourself.`,
    parameters: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: CALC_TYPES },
        params: { type: 'object', description: 'The inputs for the chosen type, as listed in the description.' },
      },
      required: ['type', 'params'],
    },
    run: financeCalculator,
    label: (a) => `running ${String(a.type).replace(/_/g, ' ')}`,
  },

  {
    name: 'market_sentiment',
    description:
      'Crypto market sentiment from real sources: the Fear & Greed Index (today, yesterday, a week ago, plus a 30-day chart for the user), total crypto market cap and 24h change, BTC/ETH dominance, and trending coins on CoinGecko. Use for "how is sentiment", "fear or greed", "is the market scared", dominance, total market cap, or trending coins.',
    parameters: { type: 'object', properties: {} },
    run: marketSentiment,
    label: () => 'reading market sentiment',
  },

  // ---------- Generators: finished outputs shown to the user as cards ----------
  {
    name: 'generate_trade_plan',
    description:
      'Generates a complete trade plan from live data: direction from a 5-signal trend check, entry and better-entry zone, ATR/structure-based stop, targets at 1:1.5 and 1:3, position size for the account, and a chart with the levels. Use when the user asks for a trading plan, setup, entry/stop/target, or "how should I trade X".',
    parameters: {
      type: 'object',
      properties: {
        asset: { type: 'string', enum: ['crypto', 'stock'] },
        symbol: { type: 'string', description: 'Coin like "BTC" or US ticker like "AAPL".' },
        interval: { type: 'string', enum: ['1h', '4h', '1d', '1w'], description: 'Default 1d.' },
        side: { type: 'string', enum: ['auto', 'long', 'short'], description: 'Default auto (follows the trend check).' },
        account: { type: 'number', description: 'Optional account size, for position sizing.' },
        
        risk_percent: { type: 'number', description: 'Risk per trade in percent. Default 1.' },
      },
      required: ['asset', 'symbol'],
    },
    run: tradePlan,
    label: (a) => `generating a ${a.symbol} trade plan`,
  },
  {
    name: 'generate_market_brief',
    description:
      'Generates a crypto market brief from live Binance data: mood (risk-on/off), breadth, majors with 24h/7d change, RSI and trend, top gainers and losers among liquid coins. Use for "how is the market today", morning brief, market overview.',
    parameters: {
      type: 'object',
      properties: {
        coins: { type: 'array', items: { type: 'string' }, description: 'Optional coins to feature (max 8). Default BTC, ETH, SOL, BNB, XRP.' },
      },
    },
    run: marketBrief,
    label: () => 'generating the market brief',
  },
  {
    name: 'scan_market',
    description:
      'Scans the 60 most liquid crypto coins on Binance at once and lists setups: trend up/down (5-signal check), oversold/overbought (RSI), breakouts/breakdowns past the 30-bar range, volume spikes. Use for "what setups are there", "which coins are oversold", "find breakouts", "scan the market".',
    parameters: {
      type: 'object',
      properties: {
        interval: { type: 'string', enum: ['1d', '4h'], description: 'Candle timeframe. Default 1d.' },
        filter: { type: 'string', enum: ['all', 'trend_up', 'trend_down', 'oversold', 'overbought', 'breakout', 'volume'], description: 'Which setups to list. Default all.' },
      },
    },
    run: scanMarket,
    label: (a) => `scanning the market${a?.filter && a.filter !== 'all' ? ` for ${a.filter.replace('_', ' ')}` : ''}`,
  },
  {
    name: 'generate_business_plan',
    description:
      'Generates a business plan projection: unit economics, break-even units, month-by-month revenue and profit with growth, first profitable month, payback of the investment and cash curve. Use when a user describes a business (price, cost per unit, monthly fixed costs, expected sales) and wants a plan or projection.',
    parameters: {
      type: 'object',
      properties: {
        price: { type: 'number', description: 'Selling price per unit.' },
        unit_cost: { type: 'number', description: 'Variable cost per unit (materials, packaging, fees).' },
        fixed_costs: { type: 'number', description: 'Fixed costs per month (rent, salaries, ...).' },
        units: { type: 'number', description: 'Units sold in month 1.' },
        growth_percent: { type: 'number', description: 'Monthly growth of units sold, percent. Default 0 (no growth). Only use a value the user gave.' },
        months: { type: 'number', description: 'Projection length, 1–36. Default 12.' },
        investment: { type: 'number', description: 'Initial investment (equipment, setup). Default 0.' },
        tax_percent: { type: 'number', description: 'Tax on profit, percent. Default 0.' },
        currency: { type: 'string', description: 'Currency code, default USD.' },
      },
      required: ['price', 'unit_cost', 'fixed_costs', 'units'],
    },
    run: businessPlan,
    label: () => 'generating the business plan',
  },
];

const active = () => TOOLS.filter((t) => !t.enabled || t.enabled());

export const toolNames = () => active().map((t) => t.name);

export const toolDefinitions = () =>
  active().map((t) => ({
    type: 'function',
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));

export function describeTool(name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  try {
    return tool ? tool.label(args) : name;
  } catch {
    return name;
  }
}

export async function runTool(name, rawArgs) {
  const tool = active().find((t) => t.name === name);
  if (!tool) return `Tool "${name}" is not available.`;
  let args;
  try {
    args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : rawArgs || {};
  } catch {
    return `The arguments for ${name} were not valid JSON. Call it again with valid JSON.`;
  }
  try {
    return await tool.run(args);
  } catch (err) {
    return `The ${name} tool failed: ${err.message}`;
  }
}
