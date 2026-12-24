import { useEffect, useRef, useState } from 'react';

// Price chart drawn as inline SVG from data the server sends (`chart` events).
// Orange line = price, dashed = SMA20, dotted = SMA50.
// The drawing is sized to the real width, so text stays readable on phones, and
// touching or hovering shows the price and date at that point.

const H = 180;
const PAD = { l: 6, r: 58, t: 14, b: 22 };

const fmt = (n) => {
  const abs = Math.abs(n);
  const d = abs >= 1000 ? 0 : abs >= 1 ? 2 : 6;
  return n.toLocaleString('en-US', { maximumFractionDigits: d });
};
const day = (t) => new Date(t).toISOString().slice(0, 10);
const stamp = (t) => {
  const iso = new Date(t).toISOString();
  return iso.slice(11, 16) === '00:00' ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
};

export default function PriceChart({ chart }) {
  const boxRef = useRef(null);
  const [W, setW] = useState(480);
  const [hover, setHover] = useState(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => setW(Math.max(240, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pts = (chart?.points || []).filter((p) => Number.isFinite(p.c));
  if (pts.length < 2) return null;

  // Optional horizontal levels (e.g. entry, stop and targets from a trade plan).
  const levels = (chart.levels || []).filter((l) => Number.isFinite(l.value));
  const values = [...pts.flatMap((p) => [p.c, p.s20, p.s50]), ...levels.map((l) => l.value)].filter(Number.isFinite);
  let min = Math.min(...values);
  let max = Math.max(...values);
  const margin = (max - min) * 0.06 || max * 0.01;
  min -= margin;
  max += margin;

  const x = (i) => PAD.l + (i / (pts.length - 1)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + (1 - (v - min) / (max - min)) * (H - PAD.t - PAD.b);
  const line = (key) =>
    pts
      .map((p, i) => (Number.isFinite(p[key]) ? `${x(i).toFixed(1)},${y(p[key]).toFixed(1)}` : null))
      .filter(Boolean)
      .map((pt, i) => `${i ? 'L' : 'M'}${pt}`)
      .join(' ');

  const price = line('c');
  const area = `${price} L${x(pts.length - 1).toFixed(1)},${H - PAD.b} L${x(0).toFixed(1)},${H - PAD.b} Z`;
  const first = pts[0].c;
  const last = pts[pts.length - 1].c;
  const shown = hover != null ? pts[hover] : null;
  const value = shown ? shown.c : last;
  const isIndex = chart.unit === 'index';
  const change = isIndex ? value - first : ((value - first) / first) * 100;
  const up = change >= 0;
  const grid = [0.25, 0.5, 0.75].map((f) => PAD.t + f * (H - PAD.t - PAD.b));
  const gradId = `pc-${chart.title.replace(/\W/g, '')}`;

  // Level labels: keep at least 12px between them so they never overlap.
  const levelLabels = levels
    .map((l) => ({ ...l, ty: y(l.value) - 3 }))
    .sort((p, q) => p.ty - q.ty);
  for (let i = 1; i < levelLabels.length; i++) {
    levelLabels[i].ty = Math.max(levelLabels[i].ty, levelLabels[i - 1].ty + 12);
  }

  const pick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  };

  return (
    <figure className="price-chart" ref={boxRef}>
      <figcaption>
        <b>{chart.title}</b>
        <span className={up ? 'up' : 'down'}>
          {fmt(value)} {chart.currency} · {up ? '+' : ''}
          {isIndex ? `${Math.round(change)} pts` : `${change.toFixed(2)}%`}
        </span>
      </figcaption>
      <p className="pc-when">{shown ? stamp(shown.t) : 'Latest · touch the chart to inspect'}</p>
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${chart.title} price chart, ${up ? 'up' : 'down'} ${change.toFixed(1)} percent`}
        onPointerDown={pick}
        onPointerMove={pick}
        onPointerLeave={() => setHover(null)}
        onPointerCancel={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff6b2c" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#ff6b2c" stopOpacity="0" />
          </linearGradient>
        </defs>
        {grid.map((gy) => (
          <line key={gy} x1={PAD.l} x2={W - PAD.r} y1={gy} y2={gy} className="pc-grid" />
        ))}
        <path d={area} fill={`url(#${gradId})`} />
        <path d={line('s50')} className="pc-s50" />
        <path d={line('s20')} className="pc-s20" />
        <path d={price} className="pc-price" />
        {levelLabels.map((l) => (
          <g key={l.label} className={`pc-lvl pc-lvl-${l.tone || 'ink'}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(l.value)} y2={y(l.value)} />
            <text x={PAD.l + 2} y={l.ty}>
              {l.label} {fmt(l.value)}
            </text>
          </g>
        ))}
        {shown ? (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} className="pc-cross" />
            <circle cx={x(hover)} cy={y(shown.c)} r="4" className="pc-dot" />
          </>
        ) : (
          <circle cx={x(pts.length - 1)} cy={y(last)} r="3.5" className="pc-dot" />
        )}
        <text x={W - PAD.r + 6} y={y(last) + 4} className="pc-last">{fmt(last)}</text>
        <text x={W - PAD.r + 6} y={PAD.t + 4} className="pc-axis">{fmt(max)}</text>
        <text x={W - PAD.r + 6} y={H - PAD.b} className="pc-axis">{fmt(min)}</text>
        <text x={PAD.l} y={H - 6} className="pc-axis">{day(pts[0].t)}</text>
        <text x={W - PAD.r} y={H - 6} className="pc-axis" textAnchor="end">{day(pts[pts.length - 1].t)}</text>
      </svg>
      <p className="pc-legend">
        <span className="lg-price">{isIndex ? 'value' : 'price'}</span>
        {pts.some((p) => Number.isFinite(p.s20)) && <span className="lg-s20">SMA20</span>}
        {pts.some((p) => Number.isFinite(p.s50)) && <span className="lg-s50">SMA50</span>}
      </p>
    </figure>
  );
}
