import { useEffect } from 'react';
import Machine from '../chat/Machine.jsx';
import { dismissToast, fetchPrices, fmtPrice, itemKey, pushToast, setDesk, useDesk, useToasts } from './store.js';

// Checks active price alerts every 30 s while the site is open, and shows the
// pop-ups. Mounted once in App, so alerts work whether or not the chat is open.

const CHECK_EVERY = 30_000;

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.18].forEach((t, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = i ? 1175 : 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.16);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.18);
    });
    setTimeout(() => ctx.close(), 800);
  } catch {
    /* audio may be blocked until the user interacts with the page */
  }
}

export function AlertWatcher() {
  const desk = useDesk();
  const active = desk.alerts.filter((a) => a.status === 'active');
  const sig = active.map((a) => a.id).join(',');

  useEffect(() => {
    if (!active.length) return undefined;
    let stopped = false;
    const check = async () => {
      const items = [...new Map(active.map((a) => [itemKey(a), { asset: a.asset, symbol: a.symbol }])).values()];
      let data;
      try {
        data = await fetchPrices(items);
      } catch {
        return;
      }
      if (stopped) return;
      const byKey = Object.fromEntries(data.items.map((i) => [i.key, i]));
      const hits = active.filter((a) => {
        const p = byKey[itemKey(a)]?.price;
        return p != null && (a.op === 'above' ? p >= a.price : p <= a.price);
      });
      if (!hits.length) return;
      const now = Date.now();
      setDesk((d) => ({
        alerts: d.alerts.map((a) => {
          const hit = hits.find((h) => h.id === a.id);
          return hit ? { ...a, status: 'triggered', triggeredAt: now, hitPrice: byKey[itemKey(a)].price } : a;
        }),
      }));
      beep();
      hits.forEach((a) => {
        const p = byKey[itemKey(a)].price;
        const text = `${a.symbol} ${a.op === 'above' ? 'rose above' : 'fell below'} ${fmtPrice(a.price)} · now ${fmtPrice(p)}`;
        pushToast({ title: 'Price alert', text });
        try {
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('QUBE price alert', { body: text, tag: a.id });
          }
        } catch {
          /* some mobile browsers only allow notifications from a service worker */
        }
      });
    };
    check();
    const t = setInterval(check, CHECK_EVERY);
    return () => {
      stopped = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  return null;
}

export function Toasts({ onOpen }) {
  const toasts = useToasts();
  if (!toasts.length) return null;
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <Machine kind="alerts" state="running" scale={0.22} className="is-ringing" />
          <button className="toast-body" onClick={() => { dismissToast(t.id); onOpen?.(); }}>
            <b>{t.title}</b>
            <span>{t.text}</span>
          </button>
          <button className="toast-x" aria-label="Dismiss" onClick={() => dismissToast(t.id)}>✕</button>
        </div>
      ))}
    </div>
  );
}
