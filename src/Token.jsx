import { useState } from 'react';

// $QUBE token on Base (deployed with Clanker).
export const TOKEN = {
  symbol: '$QUBE',
  chain: 'Base',
  ca: '0x5A600ad540DDD9Abee265E65Ba99D071C83ACccc',
};
export const TOKEN_LINKS = [
  ['Basescan', `https://basescan.org/token/${TOKEN.ca}`],
  ['Clanker', `https://clanker.world/clanker/${TOKEN.ca}`],
];

/** Contract address with a copy button and explorer links. */
export function TokenCA({ className = '', compact = false }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(TOKEN.ca);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = TOKEN.ca;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className={`token-ca ${compact ? 'is-compact' : ''} ${className}`}>
      <div className="token-ca-head">
        <b>{TOKEN.symbol}</b>
        <span>on {TOKEN.chain}</span>
      </div>
      <button className="token-ca-addr" onClick={copy} title="Copy contract address" aria-label="Copy contract address">
        <code>{TOKEN.ca}</code>
        <span className="token-ca-copy">{copied ? 'Copied' : 'Copy CA'}</span>
      </button>
      <div className="token-ca-links">
        {TOKEN_LINKS.map(([label, href]) => (
          <a key={label} href={href} target="_blank" rel="noreferrer">
            {label} ↗
          </a>
        ))}
      </div>
    </div>
  );
}

/** Small header chip: shows $QUBE and copies the contract address. */
export function TokenChip() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(TOKEN.ca); } catch { /* clipboard blocked */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <button className="token-chip" onClick={copy} title={`Copy ${TOKEN.symbol} contract address: ${TOKEN.ca}`}>
      <b>{TOKEN.symbol}</b>
      <span>{copied ? 'CA copied' : `CA ${TOKEN.ca.slice(0, 6)}…${TOKEN.ca.slice(-4)}`}</span>
    </button>
  );
}
