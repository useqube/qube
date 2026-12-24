# QUBE · AI market desk

An AI assistant for traders, investors and business owners, wrapped in a scroll-driven 3D site.

- **Ask QUBE**: chat assistant with live tools (crypto and US stock prices, technical analysis, FX, macro data, web search, finance calculators).
- **Generators**: trade plan, market brief and business plan, computed in code from live data.
- **Desk**: watchlist, portfolio (IDR/USD) and price alerts, stored in the browser.
- **Dashboard** at `/dashboard`.

All market numbers come from real sources; the AI only explains them.

## Run locally

```bash
npm install
cp .env.example .env   # then add your keys
npm run dev            # site on http://localhost:5173, API on http://127.0.0.1:8787
```

At least one AI key is needed (Groq or OpenRouter; Gemini optional). Optional: Tavily (web search), Twelve Data (US stocks). See `.env.example`.

## Stack

Vite + React, Three.js, GSAP ScrollTrigger, Lenis. A small Node API (`server/`) keeps the keys off the browser and runs the tools.

## Data sources

Binance public market data (crypto), Twelve Data (US stocks), Frankfurter (FX reference rates), World Bank (macro), Open-Meteo (weather), Wikipedia, Tavily, Jina Reader.

Note: the free plans of Twelve Data and Open-Meteo are for personal / non-commercial use. Check each provider's terms before running QUBE commercially.

Information, not financial advice.
