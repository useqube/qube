import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { apiUrl } from '../api.js';

// The Desk: watchlist, portfolio and price alerts. Everything is kept in this browser
// (localStorage) only; prices come from the local API (/api/prices).

const KEY = 'qube-desk-v1';

const DEFAULT = {
  watch: [
    { asset: 'crypto', symbol: 'BTC' },
    { asset: 'crypto', symbol: 'ETH' },
    { asset: 'crypto', symbol: 'SOL' },
    { asset: 'stock', symbol: 'NVDA' },
  ],
  holdings: [],
  alerts: [],
  display: 'USD',
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    return saved && typeof saved === 'object' ? { ...DEFAULT, ...saved } : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

let state = load();
let toasts = [];
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

export function setDesk(fn) {
  state = { ...state, ...fn(state) };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage may be unavailable */
  }
  emit();
}

const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const useDesk = () => useSyncExternalStore(subscribe, () => state);

// Toasts (alert notifications shown on the page).
let toastSnap = toasts;
export const useToasts = () => useSyncExternalStore(subscribe, () => toastSnap);
export function pushToast(t) {
  const id = Math.random().toString(36).slice(2);
  toasts = [...toasts, { id, ...t }];
  toastSnap = toasts;
  emit();
  setTimeout(() => dismissToast(id), 12_000);
}
export function dismissToast(id) {
  toasts = toasts.filter((t) => t.id !== id);
  toastSnap = toasts;
  emit();
}

export const uid = () => Math.random().toString(36).slice(2, 10);
export const itemKey = (i) => `${i.asset}:${String(i.symbol).toUpperCase()}`;
export const sameItem = (a, b) => itemKey(a) === itemKey(b);

export async function fetchPrices(items) {
  const res = await fetch(apiUrl('/api/prices'), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ items }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The server answered ${res.status}.`);
  return data;
}

/**
 * Live prices for a list of { asset, symbol }, refreshed every `every` ms while
 * `active`. Returns { byKey, usdIdr, time, loading, error, refresh }.
 */
export function usePrices(items, { every = 15_000, active = true } = {}) {
  const [out, setOut] = useState({ byKey: {}, usdIdr: null, time: null, loading: false, error: null });
  const sig = items.map(itemKey).sort().join(',');
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const refresh = useCallback(async () => {
    const list = itemsRef.current;
    if (!list.length) return setOut((o) => ({ ...o, loading: false, error: null }));
    setOut((o) => ({ ...o, loading: true }));
    try {
      const data = await fetchPrices(list);
      const byKey = Object.fromEntries(data.items.map((i) => [i.key, i]));
      setOut({ byKey, usdIdr: data.usdIdr, time: data.time, loading: false, error: null });
    } catch (e) {
      setOut((o) => ({ ...o, loading: false, error: e.message }));
    }
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    refresh();
    const t = setInterval(() => document.visibilityState === 'visible' && refresh(), every);
    return () => clearInterval(t);
  }, [sig, active, every, refresh]);

  return { ...out, refresh };
}

// ---------- formatting ----------
export const fmtPrice = (n) => {
  if (n == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  const d = a >= 1000 ? 2 : a >= 1 ? 2 : a >= 0.01 ? 4 : 8;
  return n.toLocaleString('en-US', { maximumFractionDigits: d });
};
export const fmtPct = (n) => (n == null || !Number.isFinite(n) ? '—' : `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`);
export const fmtMoney = (n, cur) => {
  if (n == null || !Number.isFinite(n)) return '—';
  if (cur === 'IDR') return `Rp ${Math.round(n).toLocaleString('id-ID')}`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
};

/**
 * Portfolio maths, shared by the Desk and the dashboard so both always agree.
 * Everything is in USD (prices are USD); buy prices in IDR use today's USD/IDR rate.
 */
export function computePortfolio(holdings, byKey, usdIdr) {
  const toUSD = (v, c) => (c === 'IDR' ? (usdIdr ? v / usdIdr : null) : v);
  const rows = holdings.map((h) => {
    const p = byKey[itemKey(h)];
    const price = p?.price;
    const value = price != null ? h.qty * price : null;
    const costUSD = toUSD(h.cost, h.costCurrency);
    const basis = costUSD != null ? h.qty * costUSD : null;
    const pl = value != null && basis != null ? value - basis : null;
    const day = value != null && p?.change != null ? value - value / (1 + p.change / 100) : null;
    return { h, p, value, basis, pl, plPct: pl != null && basis ? (pl / basis) * 100 : null, day };
  });
  const total = rows.reduce((s, r) => s + (r.value || 0), 0);
  const basis = rows.reduce((s, r) => s + (r.basis || 0), 0);
  const day = rows.reduce((s, r) => s + (r.day || 0), 0);
  return {
    rows,
    total,
    basis,
    pl: total - basis,
    plPct: basis ? ((total - basis) / basis) * 100 : null,
    day,
    dayPct: total - day ? (day / (total - day)) * 100 : null,
    ready: rows.length > 0 && rows.every((r) => r.value != null),
  };
}

// Show a USD amount in the chosen display currency.
export const inCurrency = (usd, cur, usdIdr) => (usd == null ? null : cur === 'IDR' ? (usdIdr ? usd * usdIdr : null) : usd);
