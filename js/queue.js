// Saving never makes you wait: a link goes into the library at once and is downloaded in the background,
// two at a time, with new tries after a hiccup. Older articles get a better copy through the same queue.

import { S } from './settings.js';
import { Problem, asProblem, hasRelay, wakeRoutes } from './net.js';
import { fetchArticle, ENGINE } from './extract/index.js';
import { checkTranscription } from './extract/podcast.js';
import { findUrls, canonicalUrl, titleFromUrl, youtubeId, isPodcast } from './extract/url.js';
import { articles, get, getBody, update, add, touch, findByUrl, blankArticle, keepSafe, onChange } from './store.js';
import { anchor, textOf } from './highlights.js';
import { host, cut } from './util.js';

const TRIES = [8e3, 60e3, 5 * 60e3]; // how long to wait before each new try
const PASSING = new Set(['timeout', 'unreachable', 'busy', 'relay-down']); // may work a little later
const WITH_RELAY = new Set(['relay-needed', 'relay-down', 'relay-old', 'relay-refused', 'blocked', 'unreachable', 'busy', 'empty', 'timeout', 'no-transcript']); // worth another try once a relay is connected

export const downloading = new Set(); // ids being downloaded right now
// Told how each download ended: fn(article, outcome, problem?). Outcomes: saved, transcribing, waiting (for a
// relay), failed; and for articles that were already here: updated, improved (by itself), kept, unchanged.
const done = new Set();
export const onDone = fn => { done.add(fn); return () => done.delete(fn); };
const report = (id, outcome, problem = null) => done.forEach(fn => { try { fn(get(id), outcome, problem); } catch (e) { console.error(e); } });

/* ================= adding ================= */
// → { added: articles, known: articles that were already there }
export async function saveLinks(text) {
  const added = [], known = [];
  for (const url of [...new Set(findUrls(text).map(canonicalUrl))]) {
    const same = findByUrl(url);
    if (same) { known.push(same.deletedAt ? await update(same.id, { deletedAt: undefined, archived: false }) : same); if (same.status === 'failed') await retry(same.id); continue; }
    added.push(blankArticle({ url, title: titleFromUrl(url), site: host(url), savedAt: Date.now() - added.length, status: 'queued', source: youtubeId(url) ? 'youtube' : isPodcast(url) ? 'podcast' : 'web' }));
  }
  if (added.length) { await add(added); keepSafe(); run(); }
  return { added, known };
}

export async function retry(id) {
  const a = get(id); if (!a?.url) return;
  wakeRoutes(); await update(id, { status: 'queued', tries: 0, retryAt: 0, problem: undefined }); run();
}
// "Download again": a fresh copy for an article that is already here
export async function redownload(id) { wakeRoutes(); await update(id, { refresh: 2, retryAt: 0, tries: 0 }); run(); }

// A better way of fetching is available: everything that got stuck for lack of it goes again
export async function relayConnected() {
  wakeRoutes(); let n = 0;
  for (const a of articles()) {
    if (a.deletedAt) continue;
    if (a.status === 'waiting' || (a.status === 'failed' && WITH_RELAY.has(a.problem))) { n++; await update(a.id, { status: 'queued', tries: 0, retryAt: 0, problem: undefined }); }
    else if (a.refresh === 3) await update(a.id, { refresh: 1, retryAt: 0 });
  }
  run(); return n;
}

/* ================= older articles ================= */
// a.refresh: 1 = get a better copy when there is time, 2 = the user asked for it, 3 = when a relay is connected
export const outdated = a => a.source !== 'manual' && !!a.url && a.status === 'ready' && a.engine < ENGINE && !a.deletedAt;
export async function refreshOlder() {
  const list = articles().filter(a => outdated(a) && !a.refresh);
  for (const a of list) await update(a.id, { refresh: 1, retryAt: 0, tries: 0 }, { quiet: true });
  run(); return list.length;
}
export const refreshing = () => articles().filter(a => a.refresh === 1 && !a.deletedAt).length;

/* ================= working through it ================= */
let timer = 0, interrupted = 0, busy = false, nudge = null, lastExtra = 0;
const online = () => navigator.onLine !== false;
const due = a => !a.deletedAt && !downloading.has(a.id) && (a.retryAt || 0) <= Date.now();
function next() {
  const list = articles();
  const fresh = list.filter(a => a.status === 'queued' && due(a)).sort((a, b) => b.savedAt - a.savedAt)[0];
  if (fresh) return fresh;
  const asked = list.find(a => a.refresh === 2 && a.status === 'ready' && due(a));
  if (asked) return asked;
  // better copies come one at a time, unhurried, when nothing else is waiting
  if (downloading.size || Date.now() - lastExtra < 5000) return null;
  const extra = list.filter(a => a.refresh === 1 && a.status === 'ready' && due(a)).sort((a, b) => b.savedAt - a.savedAt)[0] || null;
  if (extra) lastExtra = Date.now();
  return extra;
}

// Only one open window works at a time
export function run() {
  clearTimeout(timer);
  if (busy) return nudge?.();
  if (!online()) return;
  busy = true;
  const work = async lock => { if (lock) await drain(); };
  const locked = navigator.locks?.request ? navigator.locks.request('capture-queue', { ifAvailable: true }, work) : work(true);
  Promise.resolve(locked).catch(console.error).finally(() => { busy = false; wait(); });
}
async function drain() {
  const jobs = new Set();
  for (;;) {
    while (jobs.size < 2 && online()) {
      const a = next(); if (!a) break;
      downloading.add(a.id); touch(a.id);
      const job = download(a).catch(console.error).finally(() => { downloading.delete(a.id); jobs.delete(job); });
      jobs.add(job);
    }
    if (!jobs.size) return;
    await Promise.race([...jobs, new Promise(r => { nudge = r; })]); // until one ends, or something new comes in
  }
}
// Sleep until the next try is due
function wait() {
  clearTimeout(timer);
  const times = articles().filter(a => !a.deletedAt && (a.status === 'queued' || (a.status === 'ready' && (a.refresh === 1 || a.refresh === 2)))).map(a => a.retryAt || 0);
  if (times.length && online()) timer = setTimeout(run, Math.max(1500, Math.min(...times) - Date.now()));
}

async function download(a) {
  const began = interrupted, better = a.status === 'ready';
  try {
    const r = await fetchArticle(a.url, { fresh: a.refresh === 2 || (a.tries || 0) > 0 });
    downloading.delete(a.id);
    await (better ? replace(a.id, r) : fill(a.id, r));
  } catch (e) {
    if (!(e instanceof Problem)) console.warn(a.url, e);
    downloading.delete(a.id);
    const p = asProblem(e); if (p.all) console.info(a.url, p.all.join(' · '));
    await (better ? keep(a.id, p) : fail(a.id, p, began !== interrupted));
  }
}

const facts = (a, r) => ({
  title: a.renamed ? a.title : r.title || a.title, author: r.author || a.author, site: r.site || a.site || host(a.url), published: r.published || a.published,
  excerpt: r.excerpt || a.excerpt, thumb: r.thumb || a.thumb, lang: r.lang || '', dir: r.dir || '', source: r.source || a.source
});
async function fill(id, r) {
  const a = get(id); if (!a) return;
  if (r.pending) { await update(id, { ...facts(a, r), status: 'transcribing', pending: r.pending, engine: ENGINE, tries: undefined, retryAt: undefined }); checkTranscriptions(); return report(id, 'transcribing'); }
  const list = a.highlights.length ? anchor(textOf(r.html), a.highlights) : a.highlights;
  await update(id, { ...facts(a, r), words: r.words, partial: r.partial || undefined, highlights: list, status: 'ready', engine: ENGINE, problem: undefined, tries: undefined, retryAt: undefined, refresh: undefined, pending: undefined }, { body: r });
  report(id, 'saved');
}
// Swap in a better copy, but never at the cost of a highlight or of text you already have
async function replace(id, r) {
  const a = get(id); if (!a) return;
  if (r.pending) return keep(id, new Problem('podcast-transcript'));
  const asked = a.refresh === 2, old = (await getBody(id)).html, list = anchor(textOf(r.html), a.highlights, textOf(old).length);
  const lost = list.some((h, i) => h.orphan && !a.highlights[i].orphan);
  const less = (r.partial && !a.partial) || (a.engine >= ENGINE - 1 && r.words < a.words * 0.5) || (r.words < 120 && a.words > 500);
  if (less || (lost && !asked)) { await update(id, { refresh: undefined, engine: ENGINE, tries: undefined }); return report(id, asked ? 'kept' : 'unchanged'); }
  await update(id, { ...facts(a, r), words: r.words, partial: r.partial || undefined, highlights: list, engine: ENGINE, refresh: undefined, tries: undefined, retryAt: undefined }, { body: r });
  report(id, asked ? 'updated' : 'improved');
}
// No better copy this time: the one we have stays
async function keep(id, p) {
  const a = get(id); if (!a) return;
  const tries = (a.tries || 0) + 1, asked = a.refresh === 2;
  if (p.code === 'offline') return;
  if (p.code === 'relay-needed' && !asked) return update(id, { refresh: 3 }, { quiet: true }); // again when a relay is connected
  if (PASSING.has(p.code) && !asked && tries <= 2) return update(id, { tries, retryAt: Date.now() + tries * 60e3 }, { quiet: true });
  await update(id, { refresh: undefined, tries: undefined, retryAt: undefined });
  report(id, 'unchanged', asked ? p : null);
}
async function fail(id, p, wasInterrupted) {
  const a = get(id); if (!a) return;
  const known = p.known ? { ...facts(a, p.known), source: p.known.source || a.source } : {};
  if (p.code === 'offline' || p.code === 'cancelled' || (wasInterrupted && PASSING.has(p.code))) return update(id, { ...known, retryAt: Date.now() + 3000 }); // the phone went to sleep: not the site's fault
  const tries = (a.tries || 0) + 1;
  if (PASSING.has(p.code) && tries <= TRIES.length) return update(id, { ...known, tries, retryAt: Date.now() + TRIES[tries - 1], problem: p.code });
  const waiting = p.code === 'relay-needed' && !hasRelay();
  await update(id, { ...known, status: waiting ? 'waiting' : 'failed', problem: p.code, detail: cut(String(p.message || ''), 200), tries: undefined, retryAt: undefined });
  report(id, waiting ? 'waiting' : 'failed', p);
}

/* ================= podcasts being transcribed at AssemblyAI ================= */
let checking = false, checkTimer = 0;
export async function checkTranscriptions() {
  clearTimeout(checkTimer);
  const list = articles().filter(a => a.status === 'transcribing' && a.pending?.aai && !a.deletedAt);
  if (!list.length || checking || !S.aaiKey.trim() || document.hidden) return;
  checking = true;
  try {
    for (const a of list) {
      try {
        const t = await checkTranscription(a.pending.aai);
        if (t.done) { if (t.words < 5) throw new Problem('aai'); await update(a.id, { words: t.words, excerpt: a.excerpt || t.excerpt, status: 'ready', engine: ENGINE, pending: undefined }, { body: { html: t.html } }); report(a.id, 'saved'); }
      } catch (e) {
        const p = asProblem(e); if (p.code !== 'aai' && p.code !== 'aai-key') continue; // no connection: next round
        await update(a.id, { status: 'failed', problem: p.code, detail: cut(p.message, 200), ...(p.code === 'aai' ? { pending: undefined } : {}) }); report(a.id, 'failed', p);
      }
    }
  } finally { checking = false; }
  checkTimer = setTimeout(checkTranscriptions, 20e3);
}

/* ================= waking up ================= */
export function startQueue() {
  addEventListener('online', () => { wakeRoutes(); for (const a of articles()) if (a.status === 'queued' && a.retryAt) update(a.id, { retryAt: 0 }, { quiet: true }); run(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) interrupted++; else { run(); checkTranscriptions(); } });
  onChange(c => { if (c.elsewhere) run(); });
  run(); checkTranscriptions();
}
