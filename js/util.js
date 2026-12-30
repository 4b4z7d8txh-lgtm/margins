// Small helpers shared by the whole app. No state, no page access beyond the elements passed in.

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ENTITIES[c]);

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
export const host = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const plural = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
export const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

export function debounce(fn, ms) {
  let timer;
  const run = (...args) => { clearTimeout(timer); timer = setTimeout(() => { timer = 0; fn(...args); }, ms); };
  run.cancel = () => { clearTimeout(timer); timer = 0; };
  return run;
}

/* ---------- dates ---------- */
export const DAY = 864e5;
export const fmtDate = t => new Date(t).toLocaleDateString(undefined,
  { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });

// Whatever a site calls a date ("2024-05-01T…", "Wed, 01 May 2024 …", "May 1, 2024") → "2024-05-01", or ''
export function isoDate(value) {
  if (!value) return '';
  const s = String(value).trim();
  const plain = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (plain) return plain[0];
  const d = new Date(/^\d{10}$/.test(s) ? s * 1000 : /^\d{13}$/.test(s) ? +s : s);
  if (isNaN(d) || d.getFullYear() < 1900) return '';
  // a date without a time was read as local midnight, so read it back the same way
  const local = !/\d:\d|T\d/.test(s) && !/^\d+$/.test(s);
  const p = n => String(n).padStart(2, '0');
  return local ? `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` : d.toISOString().slice(0, 10);
}
// "2025-04-06" → "6 April 2025", in the reader's own language
export function longDate(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
}
// The date on the wall where you are, not in Greenwich
export function localDate(t = Date.now()) {
  const d = new Date(t), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// 83 → "1:23", 3725 → "1:02:05"
export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
}

/* ---------- text ---------- */
export const parseDoc = html => new DOMParser().parseFromString(String(html ?? ''), 'text/html');
export const squash = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const decode = s => (/&[#\w]+;/.test(s) ? parseDoc('<body>' + s.replace(/</g, '&lt;')).body.textContent : s);
export const tidy = s => squash(decode(String(s ?? '')));

// Words, with Chinese, Japanese, Korean and Thai counted by character (about two characters read like one word)
const DENSE = /[\u0E00-\u0E7F\u1000-\u109F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/g;
export function countWords(text) {
  const dense = (text.match(DENSE) || []).length;
  const rest = dense ? text.replace(DENSE, ' ') : text;
  return (rest.match(/[^\s]*[\p{L}\p{N}][^\s]*/gu) || []).length + Math.round(dense / 2);
}
export const readMins = words => Math.max(1, Math.round((words || 0) / 230));

// For searching: "Café" is found by "cafe". Keeps the length, so a position found here fits the original.
export const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');

// For comparing titles and quotes: lower case, letters and digits only
export const plain = s => tidy(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
