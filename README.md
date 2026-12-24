<p align="center">
  <img src="public/qube-logo-256.png" width="120" alt="QUBE logo" />
</p>

<h1 align="center">QUBE · AI market desk</h1>

<p align="center">
  An AI that reads the market with you.<br />
  Live prices, trade plans, portfolio and price alerts, explained in plain language.
</p>

<p align="center">
  <a href="https://useqube.org"><b>useqube.org</b></a> ·
  <a href="https://useqube.org/dashboard">Dashboard</a> ·
  <a href="https://useqube.org/status">Live status</a> ·
  <a href="https://x.com/useqube">X @useqube</a>
</p>

<p align="center">
  <b>$QUBE</b> on Base · CA <code>0x5A600ad540DDD9Abee265E65Ba99D071C83ACccc</code><br />
  <a href="https://basescan.org/token/0x5A600ad540DDD9Abee265E65Ba99D071C83ACccc">Basescan</a> ·
  <a href="https://clanker.world/clanker/0x5A600ad540DDD9Abee265E65Ba99D071C83ACccc">Clanker</a>
</p>

<p align="center">
  <img src="docs/screens/hero.png" alt="QUBE home page with the 3D cube, network and conveyor belts" />
</p>

---

## What's new

**Market scanner** (December 2026). Scans the 60 most liquid coins at once for setups: trend up or down, oversold or overbought, breakouts and volume spikes. Open it from Generators, ask QUBE "which coins are oversold?", or check **Top setups** on the dashboard. Every match has a **Plan →** button that builds the full trade plan.

---

## Contents

- [What's new](#whats-new)
- [What it does](#what-it-does)
- [Screens](#screens)
  - [Home: the 3D story](#home-the-3d-story)
  - [Ask QUBE](#ask-qube)
  - [Generators](#generators)
  - [Desk: watchlist, portfolio, alerts](#desk-watchlist-portfolio-alerts)
  - [Dashboard](#dashboard)
  - [On a phone](#on-a-phone)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Run it locally](#run-it-locally)
- [Deploy](#deploy)
- [$QUBE token](#qube-token)
- [Data sources](#data-sources)

---

## What it does

| | |
|---|---|
| **Ask QUBE** | Chat assistant with live tools: crypto and US stock prices, technical analysis (RSI, MACD, moving averages, ATR), FX, World Bank macro data, web search and exact finance maths. |
| **Generators** | Machines that build finished outputs from live data: a **trade plan**, a **market brief** and a **business plan**. Computed in code, no AI quota used. |
| **Desk** | **Watchlist** with 48-hour trend lines, **portfolio** with value and profit/loss, and **price alerts** with sound, pop-up and browser notification. |
| **Sentiment** | Crypto Fear & Greed Index with a gauge and 30-day chart, BTC dominance, total market cap and trending coins. |
| **Dashboard** | One screen at `/dashboard` with the market, sentiment, your portfolio, watchlist, alerts and the biggest moves of the day. |
| **Market scanner** | Scans the 60 most liquid coins at once for setups: trend up or down, oversold or overbought, breakouts and volume spikes. One tap turns a match into a trade plan. |

Every market number comes from a real source. The AI only explains the numbers; it does not make them up.

---

## Screens

### Home: the 3D story

A scroll-driven Three.js scene: noise becomes a cube, a 3D network carries data pulses, and conveyor belts feed data cubes into QUBE. The exploded view explains how an answer is made.

| Opening | How it works |
|---|---|
| ![Opening screen](docs/screens/opening.png) | ![Exploded cube explaining how QUBE works](docs/screens/how-it-works.png) |

### Ask QUBE

The assistant calls tools for real data and shows charts and tables in the chat.

![Chat with a live SOL analysis and price chart](docs/screens/chat.png)

### Generators

Each generator is its own 3D machine. Fill in a few inputs, the machine runs, and a printed ticket comes out with the result.

| The machine | The result: a trade plan |
|---|---|
| ![Generator machine](docs/screens/generator-machine.png) | ![Trade plan card with entry, stop, targets and chart](docs/screens/generator-trade-plan.png) |

![Market scanner: setups across the most liquid coins, each with a Plan button](docs/screens/scanner.png)

| Generator | What you get |
|---|---|
| **Trade plan** | Direction from a 5-signal trend check, entry and better-entry zone, ATR/structure stop, targets at 1:1.5 and 1:3, position size for your account, chart with the levels. |
| **Market brief** | Risk-on / risk-off mood, breadth, majors with 24h and 7d change, top gainers and losers. |
| **Market scanner** | The strongest setups among the 60 most liquid coins (daily or 4-hour candles): 5-signal trend, RSI extremes, breakouts past the 30-bar range, volume spikes. Each match has a **Plan →** button. |
| **Business plan** | Unit economics, break-even, month-by-month profit, payback month and cash curve, from your own numbers. |

### Desk: watchlist, portfolio, alerts

| Watchlist | Portfolio |
|---|---|
| ![Watchlist with live prices and sparklines](docs/screens/desk-watchlist.png) | ![Portfolio value, profit and loss, allocation](docs/screens/desk-portfolio.png) |

The Desk is stored only in your browser (localStorage). Alerts are checked every 30 seconds while QUBE is open in a tab.

### Dashboard

![Dashboard with market, sentiment gauge, portfolio, watchlist, alerts and generators](docs/screens/dashboard.png)

### On a phone

Built for phones first: full-screen chat that stays above the keyboard, the back button closes the chat, touch-to-inspect charts, and a lighter 3D scene.

![QUBE on a phone: home, dashboard and generator](docs/screens/phone.png)

> Screens use demo Desk data (example holdings), not a real portfolio.

---

## How it works

```mermaid
flowchart LR
  U[You] -->|question| W[Website<br/>React + Three.js]
  W -->|/api/chat| A[QUBE API<br/>Node]
  A --> M[AI models<br/>Groq · OpenRouter · Gemini<br/>with fallback]
  M -->|tool calls| T[Tools]
  T --> D[(Real data<br/>Binance · Twelve Data<br/>Frankfurter · World Bank<br/>alternative.me · CoinGecko<br/>Tavily · Wikipedia)]
  T -->|numbers| M
  M -->|answer + charts| W
  W -->|/api/generate| G[Generators<br/>trade plan · brief · business]
  G --> D
  W -->|/api/prices| P[Prices]
  P --> D
```

1. **Your question** goes to a small Node API, which keeps the API keys away from the browser.
2. The **AI model** decides which **tools** to call. If one model is busy or rate-limited, the next one takes over.
3. **Tools** fetch real data and compute indicators and maths in code.
4. The model **explains** the numbers; charts and cards are drawn from the tool data, not from the model's text.

---

## Project structure

```text
qube/
├── index.html                 # page shell, icons, share image
├── public/                    # logo, favicons, og-image, manifest
├── brand/                     # logo and avatar renders (+ the pages that render them)
├── docs/screens/              # screenshots used in this README
├── wrangler.jsonc             # website hosting on Cloudflare (static files, domain)
├── railway.json               # API hosting on Railway (start command, health check)
├── scripts/
│   └── dev.mjs                # runs the website and the API together
├── server/                    # QUBE API (Node, no framework)
│   ├── index.js               # HTTP server: /api/status, /api/chat, /api/generate, /api/prices, /api/sentiment
│   ├── agent.js               # system prompt + tool-calling loop
│   ├── providers.js           # AI providers and model fallback
│   ├── tools.js               # tool definitions (weather, wiki, search, markets, maths…)
│   ├── finance.js             # market data + indicators (SMA, EMA, RSI, MACD, ATR…)
│   ├── generators.js          # trade plan, market brief, business plan
│   ├── scanner.js             # market scanner: setups across the most liquid coins
│   ├── sentiment.js           # Fear & Greed, global market, trending coins
│   └── prices.js              # batch prices for the Desk
└── src/                       # website (React)
    ├── main.jsx               # routes: / (home) and /dashboard
    ├── App.jsx                # home page: the scroll story
    ├── index.css              # all styles (cream theme)
    ├── scene/
    │   ├── CubeScene.js       # the 3D cube, particles, camera and scroll stages
    │   └── Extras.js          # 3D network and conveyor belts
    ├── chat/
    │   ├── ChatPanel.jsx      # assistant panel: Ask · Generators · Desk tabs
    │   ├── Machine.jsx        # CSS 3D generator machines
    │   ├── Generators.jsx     # generator forms
    │   ├── GeneratorCard.jsx  # printed result cards
    │   ├── PriceChart.jsx     # SVG price chart with touch inspect
    │   ├── CoreCube.jsx       # live mini cube in the chat header
    │   ├── FeatureCube.jsx    # small CSS 3D icon cubes
    │   └── markdown.js        # safe markdown renderer
    ├── desk/
    │   ├── Desk.jsx           # watchlist, portfolio, alerts
    │   ├── AlertWatcher.jsx   # checks alerts, sound + pop-up + notification
    │   └── store.js           # Desk state (localStorage), prices, portfolio maths
    └── dashboard/
        ├── Dashboard.jsx      # /dashboard
        └── Gauge.jsx          # Fear & Greed gauge
```

---

## Run it locally

Requirements: Node.js 20 or newer.

```bash
git clone https://github.com/useqube/qube.git
cd qube
npm install
cp .env.example .env      # then add your keys
npm run dev
```

- Website: http://localhost:5173
- Dashboard: http://localhost:5173/dashboard
- API: http://127.0.0.1:8787

### API keys (`.env`)

| Key | Needed for | Free plan |
|---|---|---|
| `GROQ_API_KEY` | AI answers | yes |
| `OPENROUTER_API_KEY` | AI answers (fallback) | yes, `:free` models |
| `GEMINI_API_KEY` | AI answers (optional) | yes |
| `TAVILY_API_KEY` | web search and news | yes |
| `TWELVE_DATA_API_KEY` | US stocks | yes, personal use |

At least one AI key is required. Crypto (Binance), FX (Frankfurter), macro data (World Bank), sentiment (alternative.me, CoinGecko), weather (Open-Meteo) and Wikipedia need no key.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | website + API together |
| `npm run web` | website only (Vite) |
| `npm run api` | API only |
| `npm run build` | production build into `dist/` |
| `npm run deploy` | build the website and deploy it to Cloudflare |
| `npm start` | API only, for hosting (uses `PORT`) |

---

## Deploy

Live at **https://useqube.org**.

| Part | Where | Config |
|---|---|---|
| Website (`dist/`) | Cloudflare, static files with single-page routing for `/dashboard` and `/status` | `wrangler.jsonc` |
| API (`server/`) | Railway, `node server/index.js` with a `/health` check | `railway.json` |

The API keys are Railway variables, never in the website. The API only answers browsers on the allowed sites (`ALLOWED_ORIGINS`) and limits each visitor to a few questions a minute. The website finds the API through `src/api.js` (or `VITE_API_URL` at build time).

```bash
# API
railway up

# website
npx wrangler login
npm run deploy
```

---

## $QUBE token

| | |
|---|---|
| Chain | Base |
| Contract address | `0x5A600ad540DDD9Abee265E65Ba99D071C83ACccc` |
| Links | [Basescan](https://basescan.org/token/0x5A600ad540DDD9Abee265E65Ba99D071C83ACccc) · [Clanker](https://clanker.world/clanker/0x5A600ad540DDD9Abee265E65Ba99D071C83ACccc) |

Always check the contract address against this README or useqube.org before you trade. Not financial advice.

---

## Data sources

Binance public market data (crypto) · Twelve Data (US stocks) · Frankfurter (FX reference rates) · World Bank (macro) · Fear & Greed Index by alternative.me · CoinGecko (market cap, dominance, trending) · Open-Meteo (weather) · Wikipedia · Tavily (web search) · Jina Reader (reading links).

The free plans of Twelve Data and Open-Meteo are for personal / non-commercial use. Check each provider's terms before running QUBE commercially.

**Information, not financial advice.**
