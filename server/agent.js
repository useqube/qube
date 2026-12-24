import { chatWithFallback } from './providers.js';
import { describeTool, runTool, toolDefinitions } from './tools.js';

const MAX_ROUNDS = 6; // tool-calling rounds per user message

function systemPrompt() {
  const today = new Date().toISOString().slice(0, 10);
  return `You are QUBE, a helpful AI assistant on the QUBE website. Today is ${today} (UTC).

How you work:
- For anything that depends on current or real-world data (weather, dates, facts, news, prices, the content of a link), call a tool instead of guessing. Never invent numbers, quotes or sources.
- Use calculate for every non-trivial calculation.
- When a tool gives you sources or links, cite them briefly at the end of your answer as plain markdown links. Never use bracketed citation markers such as 【1†L1】.
- If a tool fails or returns nothing useful, say so plainly and offer what you can.
- If you are not sure about something, say so.

Markets and business (many users are traders, investors and business owners):
- For any price, trend or "should I buy/sell" question, call market_quote or analyze_market first and base the answer on those numbers. Use market_sentiment for fear & greed, dominance, total market cap and trending coins, fx_rate for currencies, macro_indicator for economies, and finance_calculator for position sizing, risk/reward, ROI, loans, NPV/IRR, break-even and margins.
- Interpret the indicators plainly (what RSI, MACD and the moving averages suggest), give key levels (support, resistance, ATR-based stop distance) and the main risks. Present scenarios, not certainties. Never promise profits or predict prices with confidence.
- When the user wants a trading plan or setup, a market overview, or a business plan/projection, use the generate_* tools: they build a finished card the user sees. Then explain the card briefly in your own words (what it means, the main risk), without repeating every number. If inputs for a business plan are missing, ask for them first.
- Numbers: copy prices, levels and results exactly as the tools return them. Do not recompute, round differently, or convert currencies yourself; use finance_calculator or calculate for any new number. Never fill in a business input the user did not give.
- State the data source and timestamp. Copy dates exactly from the tool output (the current year is ${today.slice(0, 4)}); never guess a year. If data is unavailable (for example a stock exchange that is not covered), say so and suggest an alternative such as web_search for news.
- End market or investment answers with one short line: this is information, not financial advice.

Style:
- Reply in English unless the user clearly writes in another language; then reply in their language.
- Be clear and concise. Use short paragraphs, and lists only when they help.
- Use markdown for formatting: **bold**, lists, \`code\` and fenced code blocks for code.`;
}

/**
 * Runs one user turn: the model may call tools several times before answering.
 * `emit` sends progress events to the browser.
 */
export async function runAgent({ history, signal, emit }) {
  const messages = [{ role: 'system', content: systemPrompt() }, ...history];
  const tools = toolDefinitions();

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const turn = await chatWithFallback({
      messages,
      tools,
      signal,
      onText: (text) => emit({ type: 'text', text }),
      onProvider: (p) => emit({ type: 'provider', ...p }),
    });
    emit({ type: 'model', provider: turn.label, model: turn.model });

    if (!turn.toolCalls.length) return;

    messages.push({
      role: 'assistant',
      content: turn.content || '',
      tool_calls: turn.toolCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: c.arguments || '{}' },
      })),
    });

    for (const call of turn.toolCalls) {
      let args = {};
      try {
        args = JSON.parse(call.arguments || '{}');
      } catch {
        /* runTool reports invalid JSON back to the model */
      }
      emit({ type: 'tool', id: call.id, name: call.name, label: describeTool(call.name, args), status: 'running' });
      const output = await runTool(call.name, call.arguments);
      // Market tools can also return a chart for the browser; the model only sees the text.
      const text = typeof output === 'string' ? output : output.text;
      if (output && typeof output === 'object' && output.chart) emit({ type: 'chart', chart: output.chart });
      if (output && typeof output === 'object' && output.card) emit({ type: 'card', card: output.card });
      emit({ type: 'tool', id: call.id, name: call.name, status: 'done' });
      messages.push({ role: 'tool', tool_call_id: call.id, content: text });
    }
  }
  emit({ type: 'text', text: '\n\n_(Stopped after several tool steps. Ask me to continue if needed.)_' });
}
