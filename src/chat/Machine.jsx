// A small 3D machine built from CSS 3D faces (no WebGL, so many can run at once).
// Each generator has its own machine: the screen shows its real data (or STANDBY), gears turn, data
// cubes drop into the hopper while it runs, and a printed ticket slides out when done.
//
// state: 'idle' | 'running' | 'done' | 'error'

const KINDS = {
  trade_plan: { code: 'GEN·01', name: 'TRADE PLAN' },
  market_brief: { code: 'GEN·02', name: 'MARKET BRIEF' },
  business_plan: { code: 'GEN·03', name: 'BUSINESS PLAN' },
  watchlist: { code: 'DSK·01', name: 'WATCHLIST' },
  portfolio: { code: 'DSK·02', name: 'PORTFOLIO' },
  alerts: { code: 'DSK·03', name: 'ALERTS' },
  qube: { code: 'QUBE·01', name: 'MARKET DESK' },
  sentiment: { code: 'DSK·04', name: 'SENTIMENT' },
  market_scan: { code: 'GEN·04', name: 'SCANNER' },
};

// SVG path for a gear with `teeth` teeth.
function gearPath(r, teeth, depth = 0.22) {
  const inner = r * (1 - depth);
  const step = (Math.PI * 2) / teeth;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const pts = [
      [inner, a],
      [r, a + step * 0.12],
      [r, a + step * 0.42],
      [inner, a + step * 0.54],
    ];
    pts.forEach(([rad, ang], j) => {
      d += `${i === 0 && j === 0 ? 'M' : 'L'}${(Math.cos(ang) * rad).toFixed(2)},${(Math.sin(ang) * rad).toFixed(2)}`;
    });
  }
  return `${d}Z`;
}
const GEAR_BIG = gearPath(24, 12);
const GEAR_SMALL = gearPath(14, 8, 0.28);

// The screen only ever draws real data passed in through `screen`:
//   line:  number[]               a price line (e.g. 48h closes)
//   level: number                 optional horizontal level on that line (e.g. an alert)
//   bars:  number[]               positive/negative bars (e.g. 7-day changes, cash by month)
//   parts: number[]               shares of a whole (e.g. portfolio allocation)
// Without data it shows a plain STANDBY screen, never an invented chart.
const BOX = { x0: 18, x1: 100, y0: 24, y1: 66 };

function linePath(values, extra = []) {
  const all = [...values, ...extra];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const y = (v) => BOX.y1 - ((v - min) / span) * (BOX.y1 - BOX.y0);
  const d = values
    .map((v, i) => `${i ? 'L' : 'M'}${(BOX.x0 + (i / (values.length - 1)) * (BOX.x1 - BOX.x0)).toFixed(1)} ${y(v).toFixed(1)}`)
    .join(' ');
  return { d, y };
}

function Screen({ kind, screen, info }) {
  const line = screen?.line?.filter(Number.isFinite);
  const bars = screen?.bars?.filter(Number.isFinite);
  const parts = screen?.parts?.filter((f) => Number.isFinite(f) && f > 0);

  // A gauge (e.g. Fear & Greed, 0..100).
  if (Number.isFinite(screen?.gauge)) {
    const v = Math.max(0, Math.min(100, screen.gauge));
    const a = Math.PI * (1 - v / 100);
    return (
      <g>
        <path d="M34 60 A25 25 0 0 1 84 60" className="m-gauge-scr" />
        <line x1="59" y1="60" x2={(59 + Math.cos(a) * 20).toFixed(1)} y2={(60 - Math.sin(a) * 20).toFixed(1)} className="m-gauge-needle" />
        <circle cx="59" cy="60" r="2.4" fill="#ff8a50" />
        <text x="59" y="74" textAnchor="middle" className="m-gauge-val">{Math.round(v)}</text>
      </g>
    );
  }

  // A plain word on the screen (used for the logo / profile picture).
  if (screen?.label) {
    return (
      <g>
        <text x="59" y="52" textAnchor="middle" className="m-label-text">{screen.label}</text>
        <path d="M30 60h58" className="m-scr-line" />
      </g>
    );
  }

  if (parts?.length) {
    const c = 2 * Math.PI * 18;
    const total = parts.reduce((a, b) => a + b, 0);
    let off = 0;
    return (
      <g transform="translate(60 44)">
        <g className="m-donut">
          {parts.map((f, i) => {
            const share = f / total;
            const el = (
              <circle
                key={i}
                r="18"
                className={`m-donut-seg m-donut-${i % 4}`}
                strokeDasharray={`${Math.max(share * c - 1.5, 0.5)} ${c}`}
                strokeDashoffset={-off * c}
              />
            );
            off += share;
            return el;
          })}
        </g>
        <circle r="10" className="m-donut-hole" />
      </g>
    );
  }

  if (bars?.length) {
    const max = Math.max(0, ...bars);
    const min = Math.min(0, ...bars);
    const span = max - min || 1;
    const zero = BOX.y0 + (max / span) * (BOX.y1 - BOX.y0);
    const w = (BOX.x1 - BOX.x0) / bars.length;
    return (
      <g>
        <path d={`M${BOX.x0} ${zero}H${BOX.x1}`} className="m-scr-line" />
        {bars.map((v, i) => {
          const h = Math.max((Math.abs(v) / span) * (BOX.y1 - BOX.y0), 0.8);
          return (
            <rect
              key={i}
              x={BOX.x0 + i * w + w * 0.15}
              y={v >= 0 ? zero - h : zero}
              width={w * 0.7}
              height={h}
              className={`m-dbar ${v >= 0 ? 'is-up' : 'is-down'}`}
            />
          );
        })}
      </g>
    );
  }

  if (line?.length > 1) {
    const hasLevel = Number.isFinite(screen.level);
    const { d, y } = linePath(line, hasLevel ? [screen.level] : []);
    const up = line[line.length - 1] >= line[0];
    return (
      <g>
        {hasLevel && <path d={`M${BOX.x0} ${y(screen.level).toFixed(1)}H${BOX.x1}`} className="m-level m-level-up" />}
        <path d={d} className={`m-scr-plot m-real ${up ? 'is-up' : 'is-down'}`} />
        {kind === 'alerts' && (
          <path d="M24 22c0-5 3-7 6-7s6 2 6 7v4l2 2H22l2-2z M28 30a2 2 0 0 0 4 0" className="m-bell" />
        )}
      </g>
    );
  }

  // Standby: no data on this machine yet.
  return (
    <g className="m-standby">
      {[30, 44, 58].map((yy) => (
        <path key={yy} d={`M18 ${yy}H100`} className="m-scr-line" />
      ))}
      <rect x="18" y="24" width="82" height="2" className="m-scan" />
      <text x="59" y="47" textAnchor="middle" className="m-standby-text">STANDBY</text>
      <text x="59" y="56" textAnchor="middle" className="m-standby-sub">{info.name}</text>
    </g>
  );
}

export default function Machine({ kind = 'trade_plan', state = 'idle', scale = 1, className = '', screen }) {
  const info = KINDS[kind] || KINDS.trade_plan;
  return (
    <div className={`machine m-${kind} is-${state} ${className}`} style={{ '--k': scale }} aria-hidden="true">
      <div className="m-stage">
        <div className="m-shadow" />
        <div className="m-shake">
          <div className="m-body">
            {/* Data cubes falling into the hopper while running. */}
            {[0, 1, 2].map((i) => (
              <div key={i} className={`m-drop m-drop-${i}`}>
                <div className="m-dropcube">
                  {['f', 'b', 'r', 'l', 't', 'd'].map((f) => (
                    <span key={f} className={`m-dc m-dc-${f}`} />
                  ))}
                </div>
              </div>
            ))}

            <div className="m-face m-front">
              <svg viewBox="0 0 200 120">
                <defs>
                  <linearGradient id={`mf-${kind}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#fbf4e6" />
                    <stop offset="1" stopColor="#e5d9c2" />
                  </linearGradient>
                </defs>
                <rect x="0" y="0" width="200" height="120" fill={`url(#mf-${kind})`} />
                {[
                  [6, 6],
                  [194, 6],
                  [6, 114],
                  [194, 114],
                ].map(([x, y]) => (
                  <circle key={`${x}${y}`} cx={x} cy={y} r="1.6" className="m-rivet" />
                ))}
                {/* screen */}
                <rect x="10" y="10" width="110" height="78" rx="4" className="m-bezel" />
                <rect x="14" y="14" width="102" height="70" rx="2" className="m-screen" />
                <g transform="translate(4 2)">
                  <Screen kind={kind} screen={screen} info={info} />
                </g>
                <rect x="14" y="14" width="102" height="70" rx="2" className="m-glare" />
                {/* gears */}
                <circle cx="156" cy="40" r="27" className="m-gear-well" />
                <g transform="translate(156 40)">
                  <g className="m-gear m-gear-a">
                    <path d={GEAR_BIG} />
                    <circle r="7" className="m-hub" />
                    <path d="M0 -15V15M-15 0H15" className="m-spoke" />
                  </g>
                </g>
                <g transform="translate(182 72)">
                  <g className="m-gear m-gear-b">
                    <path d={GEAR_SMALL} />
                    <circle r="4" className="m-hub" />
                  </g>
                </g>
                {/* status LEDs */}
                {[0, 1, 2, 3].map((i) => (
                  <circle key={i} cx={16 + i * 9} cy="100" r="2.6" className={`m-led m-led-${i}`} />
                ))}
                {/* name plate */}
                <rect x="56" y="93" width="64" height="15" rx="1.5" className="m-plate" />
                <text x="60" y="103" className="m-plate-text">{info.code}</text>
                <text x="116" y="103" className="m-plate-text m-plate-name" textAnchor="end">
                  {info.name.split(' ')[0]}
                </text>
                {/* output slot */}
                <rect x="130" y="104" width="58" height="5" rx="1" className="m-slot" />
              </svg>
              {/* printed ticket */}
              <div className="m-ticket">
                <span />
                <span />
                <span />
              </div>
            </div>

            <div className="m-face m-back" />

            <div className="m-face m-right">
              <svg viewBox="0 0 110 120">
                <rect width="110" height="120" className="m-side" />
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <rect key={i} x="12" y={14 + i * 8} width="40" height="3" rx="1.5" className="m-vent" />
                ))}
                <circle cx="78" cy="34" r="18" className="m-gauge" />
                <path d="M64 40 A15 15 0 0 1 92 40" className="m-gauge-arc" />
                <g transform="translate(78 34)">
                  <path d="M0 0 L0 -13" className="m-needle" />
                </g>
                <circle cx="78" cy="34" r="2.4" className="m-hub" />
                <rect x="12" y="76" width="86" height="30" rx="3" className="m-hatch" />
                <path d="M20 91h70" className="m-vent" />
              </svg>
            </div>

            <div className="m-face m-left">
              <svg viewBox="0 0 110 120">
                <rect width="110" height="120" className="m-side m-side-dark" />
                <circle cx="55" cy="52" r="20" className="m-port" />
                <circle cx="55" cy="52" r="11" className="m-port-in" />
                <rect x="20" y="90" width="70" height="10" rx="2" className="m-vent" />
              </svg>
            </div>

            <div className="m-face m-top">
              <svg viewBox="0 0 200 110">
                <rect width="200" height="110" className="m-lid" />
                <rect x="68" y="23" width="64" height="64" rx="3" className="m-hopper" />
                <rect x="80" y="35" width="40" height="40" rx="2" className="m-hopper-in" />
                <rect x="90" y="45" width="20" height="20" className="m-hopper-core" />
                <circle cx="22" cy="22" r="6" className="m-beacon" />
                {[
                  [10, 10],
                  [190, 10],
                  [10, 100],
                  [190, 100],
                ].map(([x, y]) => (
                  <circle key={`${x}${y}`} cx={x} cy={y} r="1.6" className="m-rivet" />
                ))}
              </svg>
            </div>

            <div className="m-face m-bottom" />
          </div>
        </div>
      </div>
    </div>
  );
}
