// Getting pages. A web app may not read other websites, so there are several routes, best first:
//   relay    the user's own Cloudflare Worker (relay/worker.js), when it is set up
//   direct   the few sites that let any web page read them
//   reader   the free Jina Reader service
//   proxies  free public relays, often busy or down, so only as a last resort
// A route only counts as working when what it brought can really be used (see `viaRoutes`).

import { S } from './settings.js';

// What went wrong, as a code the app can explain (js/problems.js) and act on (js/queue.js)
export class Problem extends Error {
  constructor(code, detail = '') { super(detail || code); this.name = 'Problem'; this.code = code; }
}
export const asProblem = e => (e instanceof Problem ? e : new Problem(e?.name === 'QuotaExceededError' ? 'full' : 'unreachable', e?.message || String(e)));

/* ---------- one request ---------- */
export async function request(url, { ms = 20000, signal, ...init } = {}) {
  const ctrl = new AbortController();
  const stop = () => ctrl.abort(new Problem('cancelled'));
  const timer = setTimeout(() => ctrl.abort(new Problem('timeout')), ms);
  if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
  try {
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', ...init, signal: ctrl.signal });
    const bytes = await res.arrayBuffer(); // read here, so the time limit covers the whole download
    const type = res.headers.get('X-Original-Type') || res.headers.get('Content-Type') || '';
    return { ok: res.ok, status: res.status, headers: res.headers, type, url: res.url || url, text: decodeText(bytes, type) };
  } catch (e) {
    if (ctrl.signal.reason instanceof Problem) throw ctrl.signal.reason;
    throw new Problem(navigator.onLine === false ? 'offline' : 'unreachable', e.message);
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', stop);
  }
}

// Older pages use other encodings than UTF-8; the header or the page's first lines say which
export function decodeText(bytes, type = '') {
  let label = (type.match(/charset=["']?([\w-]+)/i) || [])[1];
  if (!label && /html|xml|^$/.test(type)) {
    const head = new TextDecoder('windows-1252').decode(bytes.slice(0, 3000));
    label = (head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || head.match(/<\?xml[^>]+encoding=["']([\w-]+)/i) || [])[1];
  }
  try { return new TextDecoder(label || 'utf-8').decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

const json = text => { try { return JSON.parse(text); } catch { return null; } };
export const readJson = text => { const j = json(text); if (!j || typeof j !== 'object') throw new Problem('unreachable', 'expected JSON'); return j; };

// How a website said no
function siteProblem(status) {
  if (status === 404 || status === 410) return new Problem('gone', 'HTTP ' + status);
  if ([401, 402, 403, 406, 429, 451, 503].includes(status)) return new Problem('blocked', 'HTTP ' + status);
  return new Problem('unreachable', 'HTTP ' + status);
}

/* ---------- the user's own relay ---------- */
export const hasRelay = () => /^https?:\/\/[^\s/]+/.test(S.ytRelay.trim());
export function relayUrl(params, base = S.ytRelay) {
  const u = new URL(base.trim());
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.href;
}
export async function relayGet(url, opts) {
  const r = await request(relayUrl({ url }), { ms: 25000, ...opts }).catch(relayDown);
  if (!r.headers.has('X-Final-Url') && /json/.test(r.type)) throw relayProblem(json(r.text), r.status);
  if (!r.ok) throw siteProblem(r.status);
  return { ...r, url: r.headers.get('X-Final-Url') || url };
}
export async function relayPost(params, body, opts) {
  const r = await request(relayUrl(params), { ms: 25000, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...opts }).catch(relayDown);
  const j = json(r.text);
  if (r.status === 405 || (r.ok && j?.about)) throw new Problem('relay-old'); // the relay's first version
  if (r.status === 403 && j?.code) throw relayProblem(j, r.status);
  if (!r.ok || !j) throw new Problem('unreachable', 'relay HTTP ' + r.status);
  return j;
}
const relayDown = e => { throw e.code === 'unreachable' ? new Problem('relay-down', e.message) : e; };
function relayProblem(j, status) {
  if (j?.about) return new Problem('relay-old');
  if (j?.code === 'origin') return new Problem('relay-refused');
  if (j?.code === 'type') return new Problem('type', j.type);
  if (j?.code === 'timeout') return new Problem('timeout');
  return new Problem('unreachable', j?.error || 'relay HTTP ' + status);
}

// Is this address a working relay, and which version? Used when it is entered in Settings.
export async function testRelay(address) {
  let base;
  try { base = new URL(address.trim()); } catch { throw new Problem('relay-address'); }
  if (base.protocol !== 'https:' && base.hostname !== 'localhost') throw new Problem('relay-address');
  if (/(^|\.)(dash|deploy\.workers)\.cloudflare\.com$/.test(base.hostname)) throw new Problem('relay-dashboard');
  const r = await request(base.origin + base.pathname, { ms: 12000 }).catch(relayDown);
  const j = json(r.text);
  if (!j?.ok) throw new Problem('relay-not');
  if (j.allowed === false) throw new Problem('relay-refused');
  return { address: (base.origin + base.pathname).replace(/\/$/, ''), version: j.version || 1 };
}

/* ---------- the free reader service ---------- */
export async function readerGet(url, { as = 'html', fresh = false, headers = {}, ...opts } = {}) {
  const h = { Accept: 'application/json', ...headers };
  if (as !== 'markdown') h['X-Respond-With'] = as;
  if (fresh) h['X-No-Cache'] = 'true';
  return readerAnswer(await request('https://r.jina.ai/' + url, { ms: 40000, headers: withKey(h), ...opts }), as, url);
}
export async function readerPost(body, { as = 'html', ...opts } = {}) {
  const h = { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Respond-With': as };
  return readerAnswer(await request('https://r.jina.ai/', { ms: 40000, method: 'POST', headers: withKey(h), body: JSON.stringify(body), ...opts }), as, body.url);
}
const withKey = h => { if (S.jinaKey.trim()) h.Authorization = 'Bearer ' + S.jinaKey.trim(); return h; };
function readerAnswer(r, as, url) {
  const j = json(r.text);
  if (r.status === 429) { rest('reader', 60e3); throw new Problem('busy'); }
  if (r.status === 401 || r.status === 402) { rest('reader', 30 * 60e3); throw new Problem(S.jinaKey.trim() ? 'reader-key' : 'busy', j?.message); }
  if (!r.ok) throw new Problem(r.status === 451 || r.status === 403 ? 'blocked' : 'unreachable', 'reader HTTP ' + r.status);
  const d = j ? j.data || j : null;
  if (!d) return { text: r.text, url, title: '' };
  const status = +((d.warning || '').match(/error (\d{3})/) || [])[1]; // "Target URL returned error 404: Not Found"
  if (status) throw siteProblem(status);
  return { text: d[as] || d.html || d.content || d.text || '', url: d.url || url, title: d.title || '', excerpt: d.description || '', published: d.publishedTime || '' };
}

/* ---------- free public relays ---------- */
const PROXIES = {
  allorigins: u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  codetabs: u => 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u)
};
async function proxyGet(name, url, opts) {
  const r = await request(PROXIES[name](url), { ms: 20000, ...opts }).catch(e => { if (e.code !== 'cancelled') rest(name, 5 * 60e3); throw e; });
  if (!r.ok) { if (r.status !== 404) rest(name, 60e3); throw siteProblem(r.status === 404 ? 404 : 500); }
  return { ...r, url };
}

/* ---------- routes that just failed get a rest ---------- */
const resting = new Map();
const rest = (route, ms) => resting.set(route, Date.now() + ms);
const awake = route => (resting.get(route) || 0) < Date.now();
export const wakeRoutes = () => resting.clear(); // the user asked to try again, or something changed

/* ---------- several routes, one result ---------- */
// Starts the first route; starts the next when it fails or takes longer than its `gap`. The first
// result that `run` accepts wins and the rest are cancelled.
export function hedge(tasks) {
  return new Promise((resolve, reject) => {
    const problems = [], running = new Set(); let i = 0, done = false, timer;
    const next = () => {
      clearTimeout(timer);
      if (done) return;
      if (i >= tasks.length) { if (!running.size) { done = true; reject(worst(problems)); } return; }
      const task = tasks[i++], ctrl = new AbortController();
      running.add(ctrl);
      Promise.resolve().then(() => task.run(ctrl.signal)).then(value => {
        if (done) return;
        done = true; clearTimeout(timer); running.delete(ctrl); running.forEach(c => c.abort());
        resolve(value);
      }, e => {
        running.delete(ctrl); if (done) return;
        const p = asProblem(e); p.route = task.name; problems.push(p); next();
      });
      if (i < tasks.length) timer = setTimeout(next, task.gap ?? 6000);
    };
    next();
  });
}
// When every route failed, report the reason that says most about the page itself
const TELLING = ['offline', 'gone', 'relay-refused', 'relay-down', 'type', 'preview', 'blocked', 'empty', 'reader-key', 'busy', 'timeout', 'relay-old'];
function worst(problems) {
  const rank = p => { const n = TELLING.indexOf(p.code); return n < 0 ? 99 : n; };
  const p = [...problems].sort((a, b) => rank(a) - rank(b))[0] || new Problem('unreachable', 'no route left');
  p.all = problems.map(x => `${x.route}: ${x.code}${x.message !== x.code ? ` (${x.message})` : ''}`);
  return p;
}

// Fetch `url` by every route that makes sense. `use(page, route)` turns the page into a result, or throws
// when the page is no good (a robot check, an empty shell…), which moves on to the next route.
export function viaRoutes(url, use, { relay = true, reader = true, direct = true, proxies = true, as = 'html', fresh = false } = {}) {
  const secure = url.replace(/^http:/, 'https:');
  const go = (name, gap, get) => ({ name, gap, run: async signal => use(await get(signal), name) });
  const tasks = [];
  if (relay && hasRelay()) tasks.push(go('relay', 9000, signal => relayGet(url, { signal })));
  if (direct) tasks.push(go('direct', 0, async signal => { const r = await request(secure, { ms: 15000, signal }); if (!r.ok) throw siteProblem(r.status); return r; }));
  if (reader && awake('reader')) tasks.push(go('reader', 9000, signal => readerGet(url, { as, fresh, signal })));
  if (proxies) for (const name of Object.keys(PROXIES)) if (awake(name)) tasks.push(go(name, 4000, signal => proxyGet(name, url, { signal })));
  return hedge(tasks);
}

// Plain data (feeds, caption files, lookups): the same routes, without the reader service
export const fetchText = (url, { check = t => t.trim().length > 0, ...opts } = {}) =>
  viaRoutes(url, page => { if (!check(page.text)) throw new Problem('empty', 'unexpected answer'); return page.text; }, { reader: false, ...opts });
export const fetchJson = (url, opts) => fetchText(url, { check: t => !!json(t), ...opts }).then(JSON.parse);
