// Where the QUBE API lives. On useqube.org the API runs on Railway; locally, Vite proxies /api
// to the Node server, so the base is empty. VITE_API_URL overrides both.
const host = typeof location !== 'undefined' ? location.hostname : '';
const PROD_API = 'https://api-production-43d7e88b.up.railway.app';
export const API_BASE = import.meta.env.VITE_API_URL ?? (host === 'useqube.org' || host === 'www.useqube.org' ? PROD_API : '');
export const apiUrl = (path) => `${API_BASE}${path}`;
