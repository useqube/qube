// Half-circle Fear & Greed gauge (0 = extreme fear, 100 = extreme greed).
export const fgTone = (v) => (v == null ? 'neutral' : v < 25 ? 'down' : v < 45 ? 'warn' : v <= 55 ? 'neutral' : 'up');

export default function Gauge({ value, label, size = 220 }) {
  const v = Math.max(0, Math.min(100, value ?? 50));
  const a = Math.PI * (1 - v / 100); // 180° (left) .. 0° (right)
  const r = 80;
  const nx = 100 + Math.cos(a) * (r - 14);
  const ny = 100 - Math.sin(a) * (r - 14);
  return (
    <svg className="gauge" viewBox="0 0 200 118" width={size} role="img" aria-label={`Fear and Greed ${value ?? 'unknown'} of 100, ${label || ''}`}>
      <defs>
        <linearGradient id="fg-grad" x1="0" x2="1">
          <stop offset="0" stopColor="#d93a3a" />
          <stop offset="0.45" stopColor="#e0921b" />
          <stop offset="0.55" stopColor="#c9b27a" />
          <stop offset="1" stopColor="#1f9d55" />
        </linearGradient>
      </defs>
      <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--surface-2)" strokeWidth="16" strokeLinecap="round" />
      <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="url(#fg-grad)" strokeWidth="16" strokeLinecap="round" opacity="0.9" />
      {value != null && (
        <>
          <line x1="100" y1="100" x2={nx} y2={ny} stroke="var(--ink)" strokeWidth="3.5" strokeLinecap="round" className="gauge-needle" />
          <circle cx="100" cy="100" r="7" fill="var(--ink)" />
        </>
      )}
      <text x="20" y="116" className="gauge-end">fear</text>
      <text x="180" y="116" textAnchor="end" className="gauge-end">greed</text>
    </svg>
  );
}
