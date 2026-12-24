// Links to QUBE on X and GitHub.
export const SOCIAL = [
  {
    id: 'x',
    label: 'QUBE on X',
    short: 'X',
    handle: '@useqube',
    href: 'https://x.com/useqube',
    path: 'M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23Zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64Z',
  },
  {
    id: 'github',
    label: 'QUBE on GitHub',
    short: 'GitHub',
    handle: 'useqube/qube',
    href: 'https://github.com/useqube/qube',
    path: 'M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56v-2c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.18 1.76 1.18 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z',
  },
];

export const SocialIcon = ({ path, size = 16 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
    <path d={path} />
  </svg>
);

/** Round icon buttons, used in the top bars. */
export function SocialIcons({ className = '' }) {
  return (
    <div className={`social-icons ${className}`}>
      {SOCIAL.map((s) => (
        <a key={s.id} href={s.href} target="_blank" rel="noreferrer" aria-label={s.label} title={s.label} className="social-btn">
          <SocialIcon path={s.path} />
        </a>
      ))}
    </div>
  );
}
