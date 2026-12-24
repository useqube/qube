import { useEffect, useRef, useState } from 'react';
import { renderMarkdown } from './markdown.js';
import CoreCube from './CoreCube.jsx';
import FeatureCube, { TOOL_KIND } from './FeatureCube.jsx';
import PriceChart from './PriceChart.jsx';
import Machine from './Machine.jsx';
import GeneratorCard, { cardToText } from './GeneratorCard.jsx';
import Generators, { GENERATORS } from './Generators.jsx';
import Desk from '../desk/Desk.jsx';
import { apiUrl } from '../api.js';

const STORAGE_KEY = 'qube-chat-v1';

// Each feature has its own cube; `tool` hides the card when the server lacks that tool.
const MARKET_FEATURES = [
  { kind: 'chart', tool: 'analyze_market', title: 'Technical analysis', prompt: 'Analyze BTC on the daily chart: trend, RSI, MACD and key levels.' },
  { kind: 'price', tool: 'market_quote', title: 'Live prices', prompt: 'What are ETH and SOL trading at right now?' },
  { kind: 'finance', tool: 'finance_calculator', title: 'Risk & position', prompt: 'Account $10,000, risk 1%. Entry 45,600, stop 44,000, target 50,000. Position size and risk:reward?' },
  { kind: 'gauge', tool: 'market_sentiment', title: 'Sentiment', prompt: 'How is crypto market sentiment today? Fear & Greed, dominance and trending coins.' },
  { kind: 'fx', tool: 'fx_rate', title: 'Currencies', prompt: 'How has EUR/USD moved over the last 90 days?' },
  { kind: 'macro', tool: 'macro_indicator', title: 'Macro economy', prompt: 'How have US inflation and GDP growth changed over the last 5 years?' },
  { kind: 'search', tool: 'web_search', title: 'Market news', prompt: 'What moved the crypto market this week? Cite sources.' },
];

const GENERAL_FEATURES = [
  { kind: 'weather', tool: 'get_weather', title: 'Weather', prompt: 'What’s the weather in Jakarta right now?' },
  { kind: 'wiki', tool: 'search_wikipedia', title: 'Wikipedia', prompt: 'Explain how a neural network learns, in simple terms.' },
  { kind: 'read', tool: 'read_url', title: 'Read a link', prompt: 'Summarize this page: https://en.wikipedia.org/wiki/Large_language_model' },
  { kind: 'calc', tool: 'calculate', title: 'Math', prompt: 'What is 17.5% of 3,250,000?' },
  { kind: 'time', tool: 'get_current_time', title: 'World clock', prompt: 'What time is it in Tokyo and New York right now?' },
];

const STATE_LABEL = {
  idle: 'ready',
  thinking: 'thinking',
  tool: 'working',
  speaking: 'answering',
  error: 'error',
  offline: 'offline',
};

const loadHistory = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

// Reads the server-sent event stream from /api/chat and calls onEvent for each event.
export async function streamChat(messages, signal, onEvent) {
  const res = await fetch(apiUrl('/api/chat'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages }),
    signal,
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `The assistant server answered ${res.status}.`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep;
    while ((sep = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, sep).trim();
      buffer = buffer.slice(sep + 2);
      if (chunk.startsWith('data:')) onEvent(JSON.parse(chunk.slice(5)));
    }
  }
}

function SetupNotice({ status }) {
  return (
    <div className="chat-setup">
      <p className="label">Setup needed</p>
      <p>
        The assistant needs at least one free AI key. Put it in the <code>.env</code> file in the project
        folder, then restart <code>npm run dev</code>.
      </p>
      <ol>
        <li>
          Groq: <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">console.groq.com/keys</a>
        </li>
        <li>
          OpenRouter: <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">openrouter.ai/settings/keys</a>
        </li>
        <li>
          Google Gemini: <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>
        </li>
      </ol>
      {status === 'offline' && (
        <p className="chat-warn">The assistant server is not running. Start the site with <code>npm run dev</code>.</p>
      )}
    </div>
  );
}

export default function ChatPanel({ open, onClose, prompt, onPromptUsed, generator, onGeneratorUsed, desk, onDeskUsed }) {
  const [messages, setMessages] = useState(loadHistory);
  const [tab, setTab] = useState('chat'); // 'chat' | 'gen' | 'desk'
  const [genPick, setGenPick] = useState(null);
  const [genPreset, setGenPreset] = useState(null);
  const [deskView, setDeskView] = useState('watchlist');
  const openGenerator = (id, preset) => {
    setGenPick(id);
    if (preset) setGenPreset({ ...preset, at: Date.now() });
    setTab('gen');
  };
  // The Desk can be opened from the page (and from alert pop-ups).
  useEffect(() => {
    if (open && desk) {
      setDeskView(desk);
      setTab('desk');
      onDeskUsed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, desk]);
  // A generator requested from the page opens the Generators tab.
  useEffect(() => {
    if (open && generator) {
      if (typeof generator === 'object') openGenerator(generator.id, generator.preset);
      else openGenerator(generator);
      onGeneratorUsed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, generator]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [pulse, setPulse] = useState(0);
  const [server, setServer] = useState({ state: 'loading', providers: [], tools: [] });
  const abortRef = useRef(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);

  // Check which providers and tools the server has.
  useEffect(() => {
    if (!open) return;
    fetch(apiUrl('/api/status'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('offline'))))
      .then((data) => setServer({ state: 'ok', ...data }))
      .catch(() => setServer({ state: 'offline', providers: [], tools: [] }));
    // On phones, focusing would pop the keyboard over the welcome screen; let them tap.
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const t = coarse ? null : setTimeout(() => inputRef.current?.focus(), 250);
    return () => clearTimeout(t);
  }, [open]);

  // Phones: when the on-screen keyboard opens, shrink the panel to the visible area so
  // the input stays above the keyboard (iOS Safari does not resize the layout for it).
  const panelRef = useRef(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!open || !vv) return undefined;
    const fit = () => {
      const el = panelRef.current;
      if (!el) return;
      el.style.setProperty('--vvh', `${vv.height}px`);
      el.style.setProperty('--vvtop', `${vv.offsetTop}px`);
      const keyboard = window.innerHeight - vv.height > 120;
      el.classList.toggle('kb-open', keyboard);
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
    };
  }, [open]);

  // Grow the input with its text (up to a limit); Safari lacks field-sizing: content.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + 2, 160)}px`;
  }, [input]);

  const [copied, setCopied] = useState(-1);
  const copy = async (i, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(i);
      setTimeout(() => setCopied((c) => (c === i ? -1 : c)), 1500);
    } catch {
      /* clipboard may be blocked */
    }
  };

  useEffect(() => {
    try {
      // Keep only finished text; tool steps are live-only.
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(messages.map(({ role, content, meta, charts, cards, context, attach }) => ({ role, content, meta, charts, cards, context, attach })))
      );
    } catch {
      /* storage may be unavailable */
    }
  }, [messages]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const configured = server.providers.some((p) => p.configured);
  const marketFeatures = MARKET_FEATURES.filter((f) => server.tools.includes(f.tool));
  const generalFeatures = GENERAL_FEATURES.filter((f) => server.tools.includes(f.tool));

  // What the mini QUBE should show right now.
  const last = messages[messages.length - 1];
  const runningStep = last?.steps?.find((s) => !s.done);
  let coreState = 'idle';
  if (server.state === 'offline' || (server.state === 'ok' && !configured)) coreState = 'offline';
  else if (busy && runningStep) coreState = 'tool';
  else if (busy && last?.content) coreState = 'speaking';
  else if (busy) coreState = 'thinking';
  else if (last?.error) coreState = 'error';
  const coreModel = busy ? last?.meta || last?.provider : last?.meta;

  const updateLast = (fn) =>
    setMessages((prev) => {
      const next = prev.slice();
      next[next.length - 1] = fn({ ...next[next.length - 1] });
      return next;
    });

  // `extra.context` is sent to the AI but not shown; `extra.attach` shows a small tag.
  const send = async (text, extra = {}) => {
    const content = text.trim();
    if (!content || busy || !configured) return;
    setTab('chat');
    const history = [...messages, { role: 'user', content, context: extra.context, attach: extra.attach }];
    setMessages([...history, { role: 'assistant', content: '', steps: [], meta: null, pending: true }]);
    setInput('');
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChat(
        history
          .filter((m) => m.content)
          .map(({ role, content: c, context }) => ({ role, content: context ? `${c}

[Generated result]
${context}` : c })),
        controller.signal,
        (ev) => {
          if (ev.type === 'text') {
            updateLast((m) => ({ ...m, content: m.content + ev.text }));
            setPulse((p) => p + 1);
          } else if (ev.type === 'tool' && ev.status === 'running') {
            updateLast((m) => ({
              ...m,
              steps: [...(m.steps || []), { id: ev.id, name: ev.name, label: ev.label, done: false }],
            }));
          } else if (ev.type === 'tool' && ev.status === 'done') {
            updateLast((m) => ({ ...m, steps: (m.steps || []).map((s) => (s.id === ev.id ? { ...s, done: true } : s)) }));
          } else if (ev.type === 'card') {
            updateLast((m) => ({ ...m, cards: [...(m.cards || []), ev.card] }));
          } else if (ev.type === 'chart') {
            updateLast((m) => ({ ...m, charts: [...(m.charts || []), ev.chart] }));
          } else if (ev.type === 'provider') {
            updateLast((m) => ({ ...m, provider: `${ev.label} · ${ev.model || ''}` }));
          } else if (ev.type === 'model') {
            updateLast((m) => ({ ...m, meta: `${ev.provider} · ${ev.model}` }));
          } else if (ev.type === 'error') {
            updateLast((m) => ({ ...m, error: ev.message }));
          }
        }
      );
    } catch (err) {
      if (!controller.signal.aborted) updateLast((m) => ({ ...m, error: err.message }));
    } finally {
      updateLast((m) => ({ ...m, pending: false }));
      setBusy(false);
      abortRef.current = null;
    }
  };

  // A question passed in from the page (e.g. an example in "Try it") is sent once the
  // panel is open and the server is ready.
  useEffect(() => {
    if (open && prompt && configured && !busy) {
      onPromptUsed?.();
      send(prompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prompt, configured, busy]);

  const explain = (card) =>
    send(`Explain my ${card.title} in simple terms: what it means, what to watch, and the main risk.`, {
      context: cardToText(card),
      attach: { generator: card.generator, title: card.title },
    });

  const stop = () => abortRef.current?.abort();
  const clear = () => {
    stop();
    setMessages([]);
  };

  return (
    <aside ref={panelRef} className={`chat ${open ? 'is-open' : ''} state-${coreState}`} aria-hidden={!open} aria-label="QUBE assistant">
      <header className="chat-head">
        <div className="chat-id">
          <img src="/qube-logo-256.png?v=2" alt="" className="chat-avatar" width="42" height="42" />
          <div>
          <p className="chat-title">QUBE assistant</p>
          <p className="chat-sub">
            <span className={`dot ${configured ? 'on' : ''}`} />
            {server.state === 'loading'
              ? 'connecting…'
              : configured
                ? `${server.providers.filter((p) => p.configured).map((p) => p.label).join(' → ')} · ${server.tools.length} tools`
                : 'not connected'}
          </p>
          </div>
        </div>
        <div className="chat-actions">
          {messages.length > 0 && (
            <button className="chat-btn" onClick={clear}>Clear</button>
          )}
          <button className="chat-btn chat-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
      </header>

      <div className="chat-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'is-on' : ''} onClick={() => setTab('chat')}>
          <FeatureCube kind="core" size={16} active={tab === 'chat' && busy} />
          Ask QUBE
        </button>
        <button role="tab" aria-selected={tab === 'gen'} className={tab === 'gen' ? 'is-on' : ''} onClick={() => setTab('gen')}>
          <span className="tab-gear" aria-hidden="true">⚙</span>
          Generators
          <span className="tab-count">{GENERATORS.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'desk'} className={tab === 'desk' ? 'is-on' : ''} onClick={() => setTab('desk')}>
          <span className="tab-desk" aria-hidden="true">◈</span>
          Desk
        </button>
      </div>

      {tab === 'desk' && (
        <div className="chat-list gen-list" data-lenis-prevent>
          <Desk
            active={open && tab === 'desk'}
            view={deskView}
            onView={setDeskView}
            onPlan={(item) => openGenerator('trade_plan', { asset: item.asset, symbol: item.symbol })}
            onAsk={(text, context) =>
              send(text, context ? { context, attach: { generator: 'portfolio', title: 'My portfolio' } } : {})
            }
          />
        </div>
      )}

      {tab === 'gen' && (
        <div className="chat-list gen-list" data-lenis-prevent>
          <Generators initial={genPick} preset={genPreset} onExplain={explain} />
        </div>
      )}

      {/* The live mini QUBE: it opens, spins and glows with what the assistant is doing. */}
      <div className={`chat-core ${messages.length ? 'is-compact' : ''}`} hidden={tab !== 'chat'}>
        <CoreCube state={coreState} pulse={pulse} running={open && tab === 'chat'} />
        <div className="core-hud">
          <span className="core-label">core</span>
          <b className="core-state">{STATE_LABEL[coreState]}</b>
          {runningStep && <span className="core-detail">{runningStep.label}</span>}
          {!runningStep && coreModel && <span className="core-detail">{coreModel}</span>}
        </div>
      </div>

      {/* data-lenis-prevent lets this list scroll natively instead of moving the page. */}
      <div className="chat-list" ref={listRef} data-lenis-prevent hidden={tab !== 'chat'}>
        {server.state !== 'loading' && !configured && <SetupNotice status={server.state} />}

        {messages.length === 0 && configured && (
          <div className="chat-empty">
            <p className="chat-hello">Your market desk.</p>
            <p className="chat-hint">
              Live prices, real technical indicators and exact maths for traders, investors and business owners.
              Pick a module or type below.
            </p>
            <p className="feature-group">Markets & business</p>
            <div className="feature-grid">
              {marketFeatures.map((f) => (
                <button key={f.kind} className="feature" onClick={() => send(f.prompt)}>
                  <FeatureCube kind={f.kind} size={40} />
                  <span className="feature-text">
                    <b>{f.title}</b>
                    <span>{f.prompt}</span>
                  </span>
                </button>
              ))}
            </div>
            <p className="feature-group">Generators · finished plans from live data</p>
            <div className="gen-strip">
              {GENERATORS.map((g) => (
                <button key={g.id} className="gen-strip-item" onClick={() => openGenerator(g.id)}>
                  <Machine kind={g.id} scale={0.34} />
                  <b>{g.title}</b>
                </button>
              ))}
            </div>
            <p className="feature-group">General</p>
            <div className="feature-chips">
              {generalFeatures.map((f) => (
                <button key={f.kind} className="feature-chip" onClick={() => send(f.prompt)} title={f.prompt}>
                  <FeatureCube kind={f.kind} size={20} />
                  {f.title}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="msg msg-user">
              {m.attach && (
                <span className="msg-attach">
                  <Machine kind={m.attach.generator} state="done" scale={0.12} />
                  {m.attach.title}
                </span>
              )}
              {m.content}
            </div>
          ) : (
            <div key={i} className="msg msg-ai">
              {(m.steps || []).map((s) => (
                <p key={s.id} className={`step ${s.done ? 'done' : ''} ${s.name.startsWith('generate_') ? 'is-gen' : ''}`}>
                  {s.name.startsWith('generate_') ? (
                    <Machine kind={s.name.slice(9)} state={s.done ? 'done' : 'running'} scale={0.2} />
                  ) : (
                    <FeatureCube kind={TOOL_KIND[s.name] || 'core'} size={18} active={!s.done} />
                  )}
                  {s.label}
                </p>
              ))}
              {(m.cards || []).map((c, ci) => (
                <GeneratorCard key={`g${ci}`} card={c} onPlan={(m) => openGenerator('trade_plan', { asset: 'crypto', symbol: m.base })} />
              ))}
              {/* A generator card already includes its chart. */}
              {!(m.cards || []).length &&
                (m.charts || []).map((c, ci) => <PriceChart key={ci} chart={c} />)}
              {m.content && <div className="md" dangerouslySetInnerHTML={{ __html: renderMarkdown(m.content) }} />}
              {m.pending && !m.content && !(m.steps || []).some((s) => !s.done) && (
                <p className="thinking">
                  <FeatureCube kind="core" size={16} active />
                  thinking<span>…</span>
                </p>
              )}
              {m.error && <p className="msg-error">{m.error}</p>}
              {!m.pending && (m.meta || m.content) && (
                <div className="msg-foot">
                  {m.meta && (
                    <p className="msg-meta">
                      <img src="/qube-logo-256.png?v=2" alt="" className="meta-avatar" width="16" height="16" />
                      {m.meta}
                    </p>
                  )}
                  {m.content && (
                    <button className="msg-copy" onClick={() => copy(i, m.content)}>
                      {copied === i ? 'Copied' : 'Copy'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        )}
      </div>

      <form
        hidden={tab !== 'chat'}
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <textarea
          ref={inputRef}
          rows={1}
          value={input}
          placeholder={configured ? 'Ask about a coin, stock, rate…' : 'Add an API key to start chatting'}
          enterKeyHint="send"
          autoComplete="off"
          disabled={!configured}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends; Shift+Enter (or the phone's newline while composing) adds a line.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(input);
            }
          }}
        />
        {busy ? (
          <button type="button" className="send-btn" onClick={stop} aria-label="Stop">
            <span className="stop-square" />
          </button>
        ) : (
          <button type="submit" className="send-btn" disabled={!configured || !input.trim()} aria-label="Send">
            <FeatureCube kind="core" size={22} />
          </button>
        )}
      </form>
    </aside>
  );
}
