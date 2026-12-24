import { useState } from 'react';
import PriceChart from './PriceChart.jsx';
import Machine from './Machine.jsx';

// Renders the finished output of a generator (server/generators.js): a "printed" card
// with headline numbers, an optional chart or bar chart, sections and notes.

const fmtShort = (v) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return `${Math.round(v * 100) / 100}`;
};

function Bars({ bars }) {
  const items = bars.items || [];
  if (!items.length) return null;
  const W = 320;
  const H = 120;
  const max = Math.max(0, ...items.map((i) => i.value));
  const min = Math.min(0, ...items.map((i) => i.value));
  const span = max - min || 1;
  const zero = 8 + ((max - 0) / span) * (H - 26);
  const bw = (W - 8) / items.length;
  const showEvery = items.length > 12 ? Math.ceil(items.length / 6) : 1;
  return (
    <figure className="gen-bars">
      <figcaption>
        {bars.title}
        <span>{bars.unit}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <line x1="0" x2={W} y1={zero} y2={zero} className="gb-zero" />
        {items.map((it, i) => {
          const h = (Math.abs(it.value) / span) * (H - 26);
          const yTop = it.value >= 0 ? zero - h : zero;
          return (
            <g key={it.label}>
              <rect
                x={4 + i * bw + bw * 0.15}
                y={yTop}
                width={bw * 0.7}
                height={Math.max(h, 1)}
                className={it.value >= 0 ? 'gb-up' : 'gb-down'}
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <title>{`${it.label}: ${it.value.toLocaleString('en-US')} ${bars.unit || ''}`}</title>
              </rect>
              {i % showEvery === 0 || i === items.length - 1 ? (
                <text x={4 + i * bw + bw / 2} y={H - 3} className="gb-label" textAnchor="middle">
                  {it.label}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <p className="gb-range">
        <span>min {fmtShort(min)}</span>
        <span>max {fmtShort(max)}</span>
      </p>
    </figure>
  );
}

// What the machine's screen shows for a finished card: the real chart or bars from it.
export function screenFromCard(card) {
  if (!card) return undefined;
  if (card.chart?.points?.length) return { line: card.chart.points.map((p) => p.c) };
  if (card.bars?.items?.length) return { bars: card.bars.items.map((i) => i.value) };
  return undefined;
}

export function cardToText(card) {
  const lines = [`${card.title} — ${card.subtitle}`, card.badge?.text || ''];
  card.headline?.forEach((h) => lines.push(`${h.label}: ${h.value}${h.sub ? ` (${h.sub})` : ''}`));
  card.sections?.forEach((s) => {
    lines.push('', s.title);
    s.rows.forEach(([k, v]) => lines.push(`• ${k}: ${v}`));
  });
  if (card.notes?.length) lines.push('', ...card.notes.map((n) => `• ${n}`));
  lines.push('', `Source: ${card.source}`);
  return lines.join('\n');
}

export default function GeneratorCard({ card, onExplain, compact = false }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(!compact);
  if (!card) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cardToText(card));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard may be blocked */
    }
  };
  const time = card.time ? new Date(card.time).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '';

  return (
    <article className={`gen-card gen-${card.generator}`}>
      <header className="gen-head">
        <Machine kind={card.generator} state="done" scale={0.24} className="gen-head-machine" screen={screenFromCard(card)} />
        <div className="gen-head-text">
          <p className="gen-title">{card.title}</p>
          <p className="gen-sub">{card.subtitle}</p>
        </div>
      </header>
      {card.badge && <p className={`gen-badge tone-${card.badge.tone || 'neutral'}`}>{card.badge.text}</p>}

      {card.headline?.length > 0 && (
        <div className="gen-tiles">
          {card.headline.map((h) => (
            <div key={h.label} className={`gen-tile tone-${h.tone || 'ink'}`}>
              <span className="gen-tile-label">{h.label}</span>
              <b>{h.value}</b>
              {h.sub && <span className="gen-tile-sub">{h.sub}</span>}
            </div>
          ))}
        </div>
      )}

      {card.chart && <PriceChart chart={card.chart} />}
      {card.bars && <Bars bars={card.bars} />}

      {open ? (
        <>
          {card.sections?.map((s) => (
            <section key={s.title} className="gen-section">
              <h5>{s.title}</h5>
              <dl>
                {s.rows.map(([k, v, tone]) => (
                  <div key={k} className={tone ? `tone-${tone}` : ''}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
          {card.notes?.length > 0 && (
            <ul className="gen-notes">
              {card.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <button className="gen-more" onClick={() => setOpen(true)}>
          Show full details ↓
        </button>
      )}

      <footer className="gen-foot">
        <span className="gen-source">
          {card.source}
          {time && ` · ${time}`}
        </span>
        <span className="gen-actions">
          <button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
          {onExplain && (
            <button className="gen-explain" onClick={() => onExplain(card)}>
              Explain with QUBE →
            </button>
          )}
        </span>
      </footer>
    </article>
  );
}
