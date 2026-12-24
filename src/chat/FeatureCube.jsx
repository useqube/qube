// A small CSS 3D cube with a feature icon on its faces. Lightweight enough to use many of them.
// `active` makes it spin fast and glow (used while a tool is running).

const ICONS = {
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="M15 15l4.5 4.5" />
    </>
  ),
  weather: (
    <>
      <circle cx="9" cy="9" r="3" />
      <path d="M9 3v1.5M3 9h1.5M4.8 4.8l1 1M13.2 4.8l-1 1" />
      <path d="M8 19h9a3.5 3.5 0 0 0 .2-7A5 5 0 0 0 8.4 13 3 3 0 0 0 8 19z" />
    </>
  ),
  wiki: <path d="M3.5 6l3.5 12 5-11 5 11 3.5-12" />,
  read: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4M9 12h6M9 15.5h6M9 19h4" />
    </>
  ),
  calc: (
    <>
      <path d="M7 4v6M4 7h6" />
      <path d="M14 7h6" />
      <path d="M4.8 15.2l4.4 4.4M9.2 15.2l-4.4 4.4" />
      <path d="M14 15.5h6M14 19h6" />
    </>
  ),
  time: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  chart: (
    <>
      <path d="M6 4v16M6 8h-1.5v7H6M6 8h1.5v7H6" />
      <path d="M12 6v12M12 9h-1.5v5H12M12 9h1.5v5H12" />
      <path d="M18 3v14M18 5h-1.5v8H18M18 5h1.5v8H18" />
      <path d="M3 21h18" />
    </>
  ),
  price: (
    <>
      <path d="M3 17l5-5 4 3 7-8" />
      <path d="M15 7h4v4" />
      <path d="M3 21h18" />
    </>
  ),
  fx: (
    <>
      <path d="M4 8h14l-3.5-3.5" />
      <path d="M20 16H6l3.5 3.5" />
    </>
  ),
  macro: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.5 2.6 3.6 5.4 3.6 8.5s-1.1 5.9-3.6 8.5c-2.5-2.6-3.6-5.4-3.6-8.5s1.1-5.9 3.6-8.5z" />
    </>
  ),
  finance: (
    <>
      <path d="M18 6L6 18" />
      <circle cx="7" cy="7" r="2.5" />
      <circle cx="17" cy="17" r="2.5" />
    </>
  ),
  gauge: (
    <>
      <path d="M4 16a8 8 0 0 1 16 0" />
      <path d="M12 16l4-5" />
      <circle cx="12" cy="16" r="1.4" />
    </>
  ),
  core: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="1.5" />
      <path d="M9.5 9.5h5v5h-5zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
    </>
  ),
};

export const TOOL_KIND = {
  web_search: 'search',
  get_weather: 'weather',
  search_wikipedia: 'wiki',
  read_url: 'read',
  calculate: 'calc',
  get_current_time: 'time',
  market_quote: 'price',
  analyze_market: 'chart',
  fx_rate: 'fx',
  macro_indicator: 'macro',
  finance_calculator: 'finance',
  market_sentiment: 'gauge',
};

const FACES = ['front', 'back', 'right', 'left', 'top', 'bottom'];

export default function FeatureCube({ kind = 'core', size = 44, active = false, className = '' }) {
  const icon = ICONS[kind] || ICONS.core;
  return (
    <span
      className={`fcube fcube-${kind} ${active ? 'is-active' : ''} ${className}`}
      style={{ '--s': `${size}px` }}
      aria-hidden="true"
    >
      <span className="fcube-inner">
        {FACES.map((face) => (
          <span key={face} className={`fface fface-${face}`}>
            {(face === 'front' || face === 'back' || face === 'right' || face === 'left') && (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                {icon}
              </svg>
            )}
          </span>
        ))}
      </span>
    </span>
  );
}
