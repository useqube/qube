import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import CubeScene from './scene/CubeScene.js';
import ChatPanel from './chat/ChatPanel.jsx';
import Machine from './chat/Machine.jsx';
import { GENERATORS } from './chat/Generators.jsx';
import { AlertWatcher, Toasts } from './desk/AlertWatcher.jsx';
import { fetchPrices } from './desk/store.js';
import { SOCIAL, SocialIcon, SocialIcons } from './Social.jsx';
import { TokenCA, TokenChip } from './Token.jsx';
import { COMING_SOON } from './comingSoon.js';

gsap.registerPlugin(ScrollTrigger);

// The cube is only a visual. Its four layers (top to bottom, same order as LAYERS in
// CubeScene.js) illustrate how the assistant answers a question.
const LAYER_INFO = [
  { name: 'Your question', text: 'Ask in plain language, like you would ask an analyst.' },
  { name: 'Live tools', text: 'Live tools fetch prices, charts, currencies, macro data and news, and do the maths.' },
  { name: 'Reasoning core', text: 'AI models read the numbers and explain them. If one model is busy, another takes over.' },
  { name: 'Real data', text: 'Only real sources: Binance, Twelve Data, Frankfurter, World Bank and the web.' },
];

const SPECS = [
  ['Markets', 'Crypto (every Binance pair) · US stocks'],
  ['Technicals', 'Trend, RSI, MACD, SMA 20/50/200, Bollinger, ATR'],
  ['Risk', 'Position size · risk:reward · ATR stop levels'],
  ['Business', 'ROI · CAGR · NPV · IRR · break-even · margin'],
  ['Scanner', '60 liquid coins · trend · RSI · breakouts · volume'],
  ['Sentiment', 'Fear & Greed · BTC dominance · trending coins'],
  ['Currencies', 'Daily reference rates for major currencies'],
  ['Economy', 'World Bank data by country: GDP, inflation, rates'],
  ['Desk', 'Watchlist · portfolio · price alerts'],
];

// Example questions in the "Try it" section; clicking one opens the assistant and asks it.
const EXAMPLES = [
  'Analyze BTC on the daily chart: trend, RSI and key levels.',
  'Compare NVDA and AAPL: trend, momentum and volatility.',
  'Account $10,000, 2% risk. Entry 45,600, stop 44,000. What position size?',
  'How has EUR/USD moved over the last 90 days?',
];

const DESK_ITEMS = [
  { id: 'watchlist', title: 'Watchlist', desc: 'Your coins and US stocks with live prices and 48-hour trend lines.' },
  { id: 'portfolio', title: 'Portfolio', desc: 'What you own, what it is worth now, profit and loss, and how it is split.' },
  { id: 'alerts', title: 'Price alerts', desc: 'A sound, a pop-up and a notification when a price crosses your level.' },
];

const FINISH_OPTIONS = [
  { id: 'graphite', name: 'Graphite', swatch: '#2c2c2f' },
  { id: 'silver', name: 'Silver', swatch: '#c9c9cd' },
  { id: 'copper', name: 'Copper', swatch: '#b5744c' },
];

const SECTIONS = [
  { key: 'intro', label: 'Opening' },
  { key: 'burst', label: 'Assembly' },
  { key: 'hero', label: 'QUBE' },
  { key: 'ws', label: 'How it works' },
  { key: 'engine', label: 'Features' },
  { key: 'gens', label: 'Generators' },
  { key: 'desk', label: 'Desk' },
  { key: 'lab', label: 'Finish' },
  { key: 'closing', label: 'Try it' },
];

export default function App() {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  const sectionRefs = useRef({});
  const calloutRefs = useRef([]);
  const lenisRef = useRef(null);
  const menuRef = useRef(null);
  const hudRefs = useRef({});
  const [activeLayer, setActiveLayer] = useState(-1);
  const [finish, setFinish] = useState('graphite');
  const [scene, setScene] = useState('on');
  const [chatOpen, setChatOpen] = useState(false);
  const [chatPrompt, setChatPrompt] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatGen, setChatGen] = useState(null);
  const [chatDesk, setChatDesk] = useState(null);
  // HUD: the real BTC price (refreshed every 30 s) instead of a decorative number.
  const [btc, setBtc] = useState(null);
  useEffect(() => {
    const load = () =>
      fetchPrices([{ asset: 'crypto', symbol: 'BTC' }])
        .then((d) => d.items[0]?.price && setBtc(d.items[0]))
        .catch(() => {});
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 30_000);
    return () => clearInterval(t);
  }, []);
  const openDesk = (view) => {
    setChatDesk(view);
    openChat();
  };

  // Opening the chat adds a history entry, so the phone's back button/gesture closes it
  // instead of leaving the site.
  const openChat = () => {
    setMenuOpen(false);
    if (!chatOpen) {
      window.history.pushState({ qubeChat: true }, '');
      setChatOpen(true);
    }
  };
  const closeChat = () => {
    if (window.history.state?.qubeChat) window.history.back();
    else setChatOpen(false);
  };
  // Phone menu links: close the menu (which unlocks scrolling) first, then scroll.
  const goToSection = (e, href) => {
    e.preventDefault();
    setMenuOpen(false);
    requestAnimationFrame(() => {
      const el = document.querySelector(href);
      if (!el) return;
      lenisRef.current?.start();
      if (lenisRef.current) lenisRef.current.scrollTo(el, { duration: 1.2 });
      else el.scrollIntoView({ behavior: 'smooth' });
    });
  };
  // Open the assistant on the Generators tab with one machine selected.
  const openGenerator = (id) => {
    setChatGen(id);
    openChat();
  };
  // Open the assistant and ask a question straight away.
  const askQube = (question) => {
    setChatPrompt(question);
    openChat();
  };

  useEffect(() => {
    const onPop = () => setChatOpen(Boolean(window.history.state?.qubeChat));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // While the chat (or the phone menu) is open, the page behind it should not scroll.
  // On phones the chat covers the whole screen, so the 3D scene can stop drawing too.
  useEffect(() => {
    const locked = chatOpen || menuOpen;
    document.documentElement.classList.toggle('is-locked', locked);
    if (locked) lenisRef.current?.stop();
    else lenisRef.current?.start();
    sceneRef.current?.setPaused(chatOpen && window.innerWidth <= 760);
  }, [chatOpen, menuOpen]);

  // Phones: text cards sit at the bottom of the screen, under the raised cube. Their
  // height depends on the content and the font, so it is measured rather than guessed.
  useEffect(() => {
    const cards = [...document.querySelectorAll('.sticky-copy, .module-menu')];
    const place = () => {
      const narrow = window.innerWidth <= 760;
      const h = document.documentElement.clientHeight;
      cards.forEach((el) => {
        el.style.top = narrow ? `${Math.max(64, h - el.offsetHeight - 44)}px` : '';
      });
    };
    place();
    const ro = new ResizeObserver(place);
    cards.forEach((el) => ro.observe(el));
    window.addEventListener('resize', place);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [scene]);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let cube;
    try {
      cube = new CubeScene(canvasRef.current, { calloutEls: calloutRefs.current, onActiveLayer: setActiveLayer });
    } catch (err) {
      console.warn('WebGL is not available, falling back to the static layout.', err);
      setScene('off');
      return undefined;
    }
    sceneRef.current = cube;

    // Heavier, slower scrolling so every scene change has room to breathe.
    const lenis = reduce ? null : new Lenis({ lerp: 0.06, wheelMultiplier: 0.75, touchMultiplier: 1.2 });
    lenisRef.current = lenis;
    const raf = (time) => lenis.raf(time * 1000);
    if (lenis) {
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add(raf);
      gsap.ticker.lagSmoothing(0);
    }

    const track = (key, start, end) =>
      ScrollTrigger.create({
        trigger: sectionRefs.current[key],
        start,
        end,
        onUpdate: (self) => {
          cube.progress[key] = self.progress;
          if (key === 'ws' && menuRef.current) {
            const p = self.progress;
            const v = Math.min(1, p / 0.08) * Math.min(1, (1 - p) / 0.08);
            menuRef.current.style.opacity = v.toFixed(3);
            menuRef.current.style.visibility = v > 0.01 ? 'visible' : 'hidden';
          }
        },
      });

    const triggers = [
      track('intro', 'top top', 'bottom top'),
      track('burst', 'top top', 'bottom top'),
      track('ws', 'top top', 'bottom bottom'),
      track('engine', 'top bottom', 'bottom bottom'),
      track('lab', 'top bottom', 'bottom bottom'),
      track('closing', 'top bottom', 'bottom bottom'),
    ];

    // HUD: the active section is the last one whose top has passed the middle of the screen.
    const updateSection = () => {
      const mid = window.scrollY + window.innerHeight / 2;
      let idx = 0;
      SECTIONS.forEach((s, i) => {
        const el = sectionRefs.current[s.key];
        if (el && el.offsetTop <= mid) idx = i;
      });
      if (hudRefs.current.section) {
        hudRefs.current.section.textContent = `${String(idx + 1).padStart(2, '0')} / ${String(SECTIONS.length).padStart(2, '0')}  ${SECTIONS[idx].label}`;
      }
    };

    triggers.push(
      ScrollTrigger.create({
        start: 0,
        end: 'max',
        onUpdate: (self) => {
          updateSection();
          if (hudRefs.current.pct) hudRefs.current.pct.textContent = `${String(Math.round(self.progress * 100)).padStart(3, '0')}%`;
        },
      })
    );

    const reveals = gsap.utils.toArray('[data-reveal]').map((el) =>
      gsap.fromTo(
        el,
        { opacity: 0, y: 30 },
        {
          opacity: 1,
          y: 0,
          duration: 1.2,
          ease: 'power2.out',
          scrollTrigger: { trigger: el, start: 'top 85%', toggleActions: 'play none none reverse' },
        }
      )
    );

    const introFade = gsap.to('.intro-copy', {
      opacity: 0,
      y: -40,
      ease: 'none',
      scrollTrigger: { trigger: sectionRefs.current.intro, start: '25% top', end: '70% top', scrub: true },
    });

    return () => {
      triggers.forEach((t) => t.kill());
      reveals.forEach((r) => r.scrollTrigger?.kill());
      introFade.scrollTrigger?.kill();
      if (lenis) {
        gsap.ticker.remove(raf);
        lenis.destroy();
      }
      cube.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.scene = scene;
  }, [scene]);

  useEffect(() => {
    sceneRef.current?.setFinish(finish);
  }, [finish]);

  // Scroll to the point in the "Inside" section where a given layer is highlighted.
  const goToLayer = (i) => {
    const el = sectionRefs.current.ws;
    if (!el) return;
    const travel = el.offsetHeight - window.innerHeight;
    const target = el.offsetTop + travel * (0.18 + ((i + 0.5) / LAYER_INFO.length) * 0.66);
    if (lenisRef.current) lenisRef.current.scrollTo(target, { duration: 1.6 });
    else window.scrollTo({ top: target, behavior: 'smooth' });
  };

  const setRef = (key) => (el) => {
    sectionRefs.current[key] = el;
  };

  return (
    <>
      <canvas ref={canvasRef} className="stage" aria-hidden="true" />
      <div className="grain" aria-hidden="true" />

      <header className="topbar">
        <a href="#" className="brand">
          <img src="/qube-logo-256.png?v=2" alt="" className="brand-logo" width="34" height="34" />
          QUBE<sup>β</sup>
        </a>
        <nav className="topnav">
          <a href="#inside">How it works</a>
          <a href="#specs">Features</a>
          <a href="#generators">Generators</a>
          <a href="#desk">Desk</a>
          <a href="#finish">Finish</a>
          <a href="#try-it">Try it</a>
          <a href="/dashboard" className="nav-dash">Dashboard</a>
        </nav>
        <div className="topbar-right">
          <TokenChip />
          <SocialIcons className="topbar-social" />
          <button className="btn btn-primary btn-sm" onClick={openChat}>Ask QUBE</button>
          <button
            className={`menu-btn ${menuOpen ? 'is-open' : ''}`}
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
          >
            <span />
            <span />
          </button>
        </div>
      </header>

      {/* Phone menu: a full-width sheet under the top bar. */}
      <div className={`mobile-menu ${menuOpen ? 'is-open' : ''}`} aria-hidden={!menuOpen}>
        <nav>
          {[
            ['#inside', 'How it works'],
            ['#specs', 'Features'],
            ['#generators', 'Generators'],
            ['#desk', 'Desk'],
            ['/dashboard', 'Dashboard'],
            ['#finish', 'Finish'],
            ['#try-it', 'Try it'],
          ].map(([href, label], i) => (
            <a key={href} href={href} onClick={(e) => href.startsWith('#') && goToSection(e, href)} tabIndex={menuOpen ? 0 : -1}>
              <span className="menu-num">{String(i + 1).padStart(2, '0')}</span>
              {label}
            </a>
          ))}
        </nav>
        <button className="btn btn-primary mobile-menu-ask" onClick={openChat} tabIndex={menuOpen ? 0 : -1}>
          Ask QUBE →
        </button>
        <TokenCA className="menu-token" compact />
        <div className="mobile-social">
          {SOCIAL.map((s) => (
            <a key={s.id} href={s.href} target="_blank" rel="noreferrer" tabIndex={menuOpen ? 0 : -1}>
              <SocialIcon path={s.path} size={17} />
              {s.short}
            </a>
          ))}
        </div>
        <p className="fineprint">Information, not financial advice.</p>
      </div>

      <div className="hud" aria-hidden="true">
        <span ref={(el) => (hudRefs.current.section = el)}>01 / 09  Opening</span>
        <span className="hud-psi">
          BTC <b>{btc ? `${btc.price.toLocaleString('en-US', { maximumFractionDigits: 0 })}` : '—'}</b>
          {btc && <span className={btc.change >= 0 ? 'hud-up' : 'hud-down'}> {btc.change >= 0 ? '▲' : '▼'}</span>}
          <span className="hud-src"> live · Binance</span>
        </span>
        <span ref={(el) => (hudRefs.current.pct = el)}>000%</span>
      </div>

      <main>
        <section className="intro" ref={setRef('intro')}>
          <div className="pin">
            <div className="intro-copy">
              <p className="label">Fig. 0 · random weights</p>
              <h1 className="intro-title">
                Every intelligence starts<br /><em>as noise.</em>
              </h1>
            </div>
            <div className="cue">
              <span>scroll slowly</span>
              <span className="cue-line" />
            </div>
          </div>
        </section>

        <section className="burst" ref={setRef('burst')}>
          <div className="pin burst-pin">
            <p className="burst-line" data-reveal>Then it learns a shape.</p>
          </div>
        </section>

        <section className="hero" ref={setRef('hero')}>
          <div className="pin hero-pin">
            <div className="hero-copy" data-reveal>
              <p className="label">QUBE · AI market desk</p>
              <h2 className="hero-title">
                An AI that reads the market <em>with you.</em>
              </h2>
              <p className="lede">
                Ask about any coin, US stock, currency or economy. QUBE pulls live data, runs the
                indicators and does the maths, then explains it in plain language.
              </p>
              <div className="actions">
                <button className="btn btn-primary" onClick={openChat}>Ask QUBE</button>
                <a href="#inside" className="btn btn-ghost">How it works →</a>
              </div>
            </div>
          </div>
        </section>

        <section id="inside" className="workspaces" ref={setRef('ws')}>
          <h2 className="sr-only">How QUBE works</h2>
          <nav className="module-menu" aria-label="How QUBE works" ref={menuRef}>
            <p className="label">How QUBE works</p>
            <ol>
              {LAYER_INFO.map((layer, i) => (
                <li key={layer.name}>
                  <button className={i === activeLayer ? 'is-active' : ''} onClick={() => goToLayer(i)}>
                    <span className="menu-num">{String(i + 1).padStart(2, '0')}</span>
                    <span>{layer.name}</span>
                  </button>
                  <p className={`layer-desc ${i === activeLayer ? 'is-open' : ''}`}>{layer.text}</p>
                </li>
              ))}
            </ol>
          </nav>
        </section>

        <section id="specs" className="engine" ref={setRef('engine')}>
          <div className="sticky-copy" data-reveal>
            <p className="label">Features</p>
            <h2>Built for traders, investors and founders.</h2>
            <dl className="spec-list">
              {SPECS.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="fineprint">Information, not financial advice.</p>
          </div>
        </section>

        <section id="generators" className="gens-sec" ref={setRef('gens')}>
          <div className="sticky-copy gens-copy" data-reveal>
            <p className="label">Generators</p>
            <h2>Machines that build the work for you.</h2>
            <div className="gens-rows">
              {GENERATORS.map((g) => (
                <button key={g.id} className="gens-row" onClick={() => openGenerator(g.id)}>
                  <Machine kind={g.id} scale={0.36} />
                  <span className="gens-row-text">
                    <b>{g.title}</b>
                    <span>{g.desc}</span>
                  </span>
                  <span className="example-arrow" aria-hidden="true">→</span>
                </button>
              ))}
              {COMING_SOON.map((c) => (
                <div key={c.id} className="gens-row is-soon" aria-disabled="true">
                  <Machine kind={c.id} scale={0.36} />
                  <span className="gens-row-text">
                    <b>{c.title} <em className="soon-badge">Coming soon</em></b>
                    <span>{c.desc}</span>
                  </span>
                </div>
              ))}
            </div>
            <p className="fineprint">Built from live data in seconds. No AI quota used. Information, not financial advice.</p>
          </div>
        </section>

        <section id="desk" className="desk-sec" ref={setRef('desk')}>
          <div className="sticky-copy gens-copy" data-reveal>
            <p className="label">Desk</p>
            <h2>Your desk, always watching.</h2>
            <div className="gens-rows">
              {DESK_ITEMS.map((d) => (
                <button key={d.id} className="gens-row" onClick={() => openDesk(d.id)}>
                  <Machine kind={d.id} scale={0.36} />
                  <span className="gens-row-text">
                    <b>{d.title}</b>
                    <span>{d.desc}</span>
                  </span>
                  <span className="example-arrow" aria-hidden="true">→</span>
                </button>
              ))}
            </div>
            <div className="actions">
              <a href="/dashboard" className="btn btn-primary">Open your dashboard →</a>
            </div>
            <p className="fineprint">Saved only in your browser. Alerts work while QUBE is open in a tab.</p>
          </div>
        </section>

        <section id="finish" className="lab" ref={setRef('lab')}>
          <div className="sticky-copy" data-reveal>
            <p className="label">Finish</p>
            <h2>Make the cube yours.</h2>
            <p>The cube is a concept design, just for the look. Pick a colour.</p>
            <div className="finishes" role="radiogroup" aria-label="Finish">
              {FINISH_OPTIONS.map((f) => (
                <button
                  key={f.id}
                  role="radio"
                  aria-checked={finish === f.id}
                  className={`finish ${finish === f.id ? 'is-on' : ''}`}
                  onClick={() => setFinish(f.id)}
                >
                  <span className="swatch" style={{ background: f.swatch }} />
                  {f.name}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section id="try-it" className="closing" ref={setRef('closing')}>
          <div className="sticky-copy closing-copy" data-reveal>
            <p className="label">Try it</p>
            <h2>Ask your first question.</h2>
            <div className="example-list">
              {EXAMPLES.map((q) => (
                <button key={q} className="example" onClick={() => askQube(q)}>
                  <span>{q}</span>
                  <span className="example-arrow" aria-hidden="true">→</span>
                </button>
              ))}
            </div>
            <div className="actions">
              <button className="btn btn-primary" onClick={openChat}>Open Ask QUBE</button>
            </div>
            <p className="fineprint">Free to use. Information, not financial advice.</p>
          </div>
        </section>
      </main>

      {/* Layer labels. Their screen positions are set every frame by CubeScene. */}
      <div className="callouts" aria-hidden="true">
        {LAYER_INFO.map((layer, i) => (
          <div key={layer.name} ref={(el) => (calloutRefs.current[i] = el)} className="callout">
            <span className="callout-line" />
            <span className="callout-body">
              <span className="callout-num">{String(i + 1).padStart(2, '0')}</span>
              <b>{layer.name}</b>
              <span className="callout-text">{layer.text}</span>
            </span>
          </div>
        ))}
      </div>

      <footer className="footer">
        <div className="footer-big">
          <img src="/qube-logo-256.png?v=2" alt="QUBE logo" className="footer-logo" />
          QUBE<sup>β</sup>
        </div>
        <div className="footer-cols">
          <p className="footer-note">
            An AI market desk. The cube is a concept design; the assistant and its data are real.
          </p>
          <div>
            <h3>Data sources</h3>
            <a href="https://www.binance.com" target="_blank" rel="noreferrer">Binance (crypto)</a>
            <a href="https://twelvedata.com" target="_blank" rel="noreferrer">Twelve Data (US stocks)</a>
            <a href="https://frankfurter.dev" target="_blank" rel="noreferrer">Frankfurter (currencies)</a>
            <a href="https://data.worldbank.org" target="_blank" rel="noreferrer">World Bank (economy)</a>
          </div>
          <div>
            <h3>QUBE</h3>
            <a href="#inside">How it works</a>
            <a href="#specs">Features</a>
            <a href="#generators">Generators</a>
            <a href="#try-it">Try it</a>
            <a href="/status">Live status</a>
          </div>
          <div>
            <h3>Follow</h3>
            {SOCIAL.map((s) => (
              <a key={s.id} href={s.href} target="_blank" rel="noreferrer" className="footer-social">
                <SocialIcon path={s.path} size={14} />
                {s.short} · {s.handle}
              </a>
            ))}
          </div>
        </div>
        <TokenCA className="footer-token" />
        <div className="footer-bottom">
          <span>© 2026 QUBE</span>
          <span>Three.js · GSAP · Lenis</span>
        </div>
      </footer>

      <AlertWatcher />
      <Toasts onOpen={() => openDesk('alerts')} />

      <ChatPanel
        open={chatOpen}
        onClose={closeChat}
        generator={chatGen}
        onGeneratorUsed={() => setChatGen(null)}
        desk={chatDesk}
        onDeskUsed={() => setChatDesk(null)}
        prompt={chatPrompt}
        onPromptUsed={() => setChatPrompt(null)}
      />
    </>
  );
}
