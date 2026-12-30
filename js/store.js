// Everything you save, in IndexedDB on this device.
//   articles   what the lists need (title, highlights, reading position…); all of it is in memory too
//   bodies     { id, html, images }: the article itself, read only when it is opened
//   meta       notes about the library, such as when the old one was copied

import { uid, host, cut, fold, isoDate, DAY } from './util.js';
import { youtubeId, substackPost, sameKey } from './extract/url.js';
import { sanitize } from './extract/clean.js';

const NAME = 'capture', OLD = 'margins'; // the app's first library; copied once, then kept a month to be safe
export const KEEP_DAYS = 30;

/* ================= the database ================= */
let opening = null;
function open() {
  return opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => { for (const [store, keyPath] of [['articles', 'id'], ['bodies', 'id'], ['meta', 'key']]) r.result.createObjectStore(store, { keyPath }); };
    r.onsuccess = () => { const db = r.result; db.onclose = () => { opening = null; }; db.onversionchange = () => { db.close(); opening = null; }; resolve(db); };
    r.onerror = () => { opening = null; reject(r.error); };
  });
}
// One transaction. iPhones sometimes drop the connection while an app sleeps, so that gets a second try.
async function tx(stores, mode, work, again = true) {
  try {
    const db = await open();
    return await new Promise((resolve, reject) => {
      const t = db.transaction(stores, mode); let request;
      t.oncomplete = () => resolve(request?.result);
      t.onabort = () => reject(t.error || new Error('Storage stopped'));
      request = work(...stores.map(s => t.objectStore(s)));
    });
  } catch (e) {
    if (again && e?.name !== 'QuotaExceededError' && e?.name !== 'DataCloneError') { opening?.then(db => db.close(), () => {}); opening = null; return tx(stores, mode, work, false); }
    throw e;
  }
}
export const getMeta = key => tx(['meta'], 'readonly', m => m.get(key)).then(r => r?.value);
export const setMeta = (key, value) => tx(['meta'], 'readwrite', m => m.put({ key, value }));

/* ================= the library in memory ================= */
const library = new Map(), listeners = new Set(), texts = new Map();
const unwritten = new Map(); // article texts on their way to storage; a screen that is open wants them right now
let textsReady = null, textsHere = false;
export const articles = () => [...library.values()];
export const get = id => library.get(id);
export const findByUrl = url => { const key = sameKey(url); return articles().find(a => a.url && sameKey(a.url) === key); };
export const hasNotes = a => a.highlights.length > 0 || a.ideas.length > 0 || !!a.note.trim();
export const notesChanged = a => hasNotes(a) && Math.max(a.notedAt || 0, ...a.highlights.map(h => h.createdAt || 0)) > (a.exportedAt || 0);

// Tells the screens what changed: { ids, gone, quiet }. "quiet" changes don't alter how anything looks.
export const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const tell = change => listeners.forEach(fn => { try { fn(change); } catch (e) { console.error(e); } });

// Other open windows of the app hear about changes too
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('capture') : null;
if (channel) channel.onmessage = async ({ data }) => {
  if (!data?.ids) return;
  for (const id of data.ids) {
    const a = await tx(['articles'], 'readonly', s => s.get(id)).catch(() => null);
    if (a) library.set(id, a); else library.delete(id);
    texts.delete(id); if (data.body) { textsReady = null; textsHere = false; }
  }
  tell({ ids: data.ids, elsewhere: true });
};

export function blankArticle(from = {}) {
  return {
    id: uid(), url: '', title: '', author: '', site: '', excerpt: '', published: '', source: 'web', thumb: '', lang: '', dir: '',
    words: 0, savedAt: Date.now(), archived: false, starred: false, progress: 0, pos: null,
    note: '', notedAt: 0, highlights: [], ideas: [], status: 'ready', engine: 0, ...from
  };
}

let warnFull = () => {};
export const onFull = fn => { warnFull = fn; };
async function write(work, stores = ['articles', 'bodies']) {
  try { await tx(stores, 'readwrite', work); }
  catch (e) { if (e?.name === 'QuotaExceededError') warnFull(); throw e; }
}

export async function add(list, bodies = []) {
  for (const a of list) library.set(a.id, a);
  for (const b of bodies) if (textsReady) texts.set(b.id, searchable(b.html));
  try { await write((A, B) => { list.forEach(a => A.put(a)); bodies.forEach(b => B.put(b)); }); }
  catch (e) { for (const a of list) library.delete(a.id); throw e; }
  const ids = list.map(a => a.id); channel?.postMessage({ ids, body: bodies.length > 0 }); tell({ ids });
}
// Change an article (and, with `body`, its text). The change shows at once and is written right after.
export async function update(id, changes, { body = null, quiet = false } = {}) {
  const a = library.get(id); if (!a) return null;
  const next = { ...a, ...changes }; for (const k in next) if (next[k] === undefined) delete next[k];
  library.set(id, next);
  const text = body && { id, html: body.html, images: body.images || [] };
  if (text) { unwritten.set(id, text); if (textsReady) texts.set(id, searchable(text.html)); }
  if (!quiet) tell({ ids: [id], body: !!text });
  try { await write((A, B) => { A.put(next); if (text) B.put(text); }); }
  catch (e) { // no room for the text: it isn't here, so don't say it is
    if (text) { unwritten.delete(id); texts.delete(id); if (library.get(id) === next) library.set(id, a); tell({ ids: [id], body: true }); }
    throw e;
  }
  if (unwritten.get(id) === text) unwritten.delete(id);
  if (!quiet || text) channel?.postMessage({ ids: [id], body: !!text });
  return next;
}
export const touch = id => tell({ ids: [id] }); // nothing to store, but it looks different now (downloading…)
export async function remove(ids) {
  for (const id of ids) { library.delete(id); texts.delete(id); unwritten.delete(id); }
  tell({ ids, gone: true });
  await write((A, B) => ids.forEach(id => { A.delete(id); B.delete(id); }));
  channel?.postMessage({ ids });
}
export const getBody = async id => unwritten.get(id) || await tx(['bodies'], 'readonly', b => b.get(id)) || { id, html: '', images: [] };
export const allBodies = () => tx(['bodies'], 'readonly', b => b.getAll());

/* ---------- searching inside the articles ---------- */
const searchable = html => {
  const raw = html.replace(/<[^>]+>/g, ' ').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (x, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' })[n]).replace(/\s+/g, ' ').normalize('NFC');
  return { raw, low: fold(raw) };
};
export function loadTexts() { // on the first search; kept up to date from then on
  return textsReady ??= allBodies().then(list => { for (const b of list) texts.set(b.id, searchable(b.html)); textsHere = true; }).catch(e => { textsReady = null; throw e; });
}
export const textsLoaded = () => textsHere;
const NOTHING = { raw: '', low: '' };
export const textFor = id => texts.get(id) || NOTHING; // { raw, low: the same for searching }

/* ================= starting ================= */
export async function load() {
  const { copied, problem } = await copyOldLibrary().catch(problem => ({ copied: 0, problem })); // tried again at the next start
  for (const a of await tx(['articles'], 'readonly', s => s.getAll())) library.set(a.id, a);
  const old = articles().filter(a => a.deletedAt && Date.now() - a.deletedAt > KEEP_DAYS * DAY).map(a => a.id);
  if (old.length) await remove(old);
  return { copied, removed: old, problem };
}

/* ---------- the first version's library ---------- */
// The next few of its articles that weren't copied before
function readOld(done, most) {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(OLD); let none = false;
    r.onupgradeneeded = () => { none = true; r.transaction.abort(); }; // there never was one: don't create it
    r.onerror = e => { e.preventDefault(); if (none) resolve([]); else reject(r.error); };
    r.onsuccess = () => {
      const db = r.result, out = []; if (!db.objectStoreNames.contains('articles')) { db.close(); return resolve(out); }
      const t = db.transaction('articles'), store = t.objectStore('articles'), keys = store.getAllKeys();
      keys.onsuccess = () => { for (const k of keys.result.filter(k => !done.has(k)).slice(0, most)) store.get(k).onsuccess = e => { if (e.target.result?.id) out.push(e.target.result); }; };
      t.oncomplete = () => { db.close(); resolve(out); }; t.onabort = () => { db.close(); reject(t.error); };
    };
  });
}
async function copyOldLibrary() {
  const before = await getMeta('copied');
  if (before?.finished) return { copied: 0 };
  if (before && Date.now() - before.at > 30 * DAY) { indexedDB.deleteDatabase(OLD); await setMeta('copied', { ...before, finished: true }); return { copied: 0 }; }
  const done = new Set(before?.ids || []), at = before?.at || Date.now(); let copied = 0;
  for (let old; (old = await readOld(done, 25)).length;) { // a few at a time: a big library must not fill the phone's memory
    const list = old.map(modernize); old.forEach(a => done.add(a.id));
    // each batch goes over whole or not at all, together with the note that it is done
    await tx(['articles', 'bodies', 'meta'], 'readwrite', (A, B, M) => {
      for (const { a, html } of list) { A.put(a); B.put({ id: a.id, html, images: [] }); }
      M.put({ key: 'copied', value: { at, ids: [...done] } });
    });
    copied += list.length;
  }
  if (!before && !copied) await setMeta('copied', { at, ids: [] });
  return { copied };
}

// An article from an older version or a backup → today's form, with every field of the kind the app
// expects. Its text and highlights stay exactly as they are.
const words = v => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const time = v => (Number.isFinite(v) && v > 0 ? v : 0);
const link = v => (/^https?:\/\//i.test(words(v)) ? words(v) : '');
const notes = list => (Array.isArray(list) ? list : []).filter(x => x && (x.text || x.quote));
export function modernize(old) {
  const html = words(old.html), url = link(old.url), video = !!youtubeId(url);
  const a = blankArticle({ savedAt: time(old.savedAt) || Date.now(), id: words(old.id) || uid(), url, title: words(old.title) || host(url) || 'Untitled', thumb: link(old.thumb) });
  for (const k of ['author', 'site', 'source', 'lang', 'dir', 'note', 'status', 'problem']) if (words(old[k])) a[k] = words(old[k]);
  for (const k of ['words', 'progress', 'engine', 'notedAt', 'exportedAt', 'deletedAt', 'openedAt', 'refresh']) if (time(old[k])) a[k] = old[k];
  for (const k of ['archived', 'starred', 'partial', 'renamed']) if (old[k]) a[k] = true;
  a.published = isoDate(old.published); a.excerpt = cut(words(old.excerpt), 300);
  a.highlights = notes(old.highlights).map(h => ({ id: words(h.id) || uid(), start: time(h.start), end: time(h.end), text: words(h.text || h.quote), quote: words(h.quote || h.text), note: words(h.note), createdAt: time(h.createdAt) || a.savedAt, ...(h.orphan ? { orphan: true } : {}), ...(Number.isFinite(h.t) ? { t: h.t } : {}) }));
  a.ideas = notes(old.ideas).map(i => ({ id: words(i.id) || uid(), text: words(i.text), createdAt: time(i.createdAt) || a.savedAt, ...(i.quote ? { quote: words(i.quote) } : {}), ...(Number.isFinite(i.t) ? { t: i.t } : {}) }));
  if (old.pending?.aai) a.pending = { aai: words(old.pending.aai) };
  if (old.pos && Number.isFinite(old.pos.block)) a.pos = { block: old.pos.block, part: +old.pos.part || 0 };
  if (old.status) return { a, html }; // already in today's form
  if (a.pending) a.status = 'transcribing';
  else if (!html && url) a.status = 'queued';
  else if (video && a.source !== 'youtube') { // its description and comments, saved as if they were the transcript
    if (a.highlights.length) a.refresh = 1;
    else { a.status = 'queued'; a.source = 'youtube'; a.excerpt = ''; a.words = 0; return { a, html: '' }; }
  } else if (a.source === 'web' && url && (substackPost(url)?.sure || /Discussion about this post/.test(html))) a.refresh = 1; // saved without pictures, or with comments
  return { a, html };
}

/* ================= backups ================= */
export async function makeBackup(settings) {
  const html = new Map((await allBodies()).map(b => [b.id, b]));
  return JSON.stringify({ app: 'margins', version: 3, exported: new Date().toISOString(), settings, articles: articles().map(({ small, ...a }) => ({ ...a, html: html.get(a.id)?.html || '', images: html.get(a.id)?.images || [] })) });
}
// Adds what is missing and never overwrites newer notes: articles that are already here keep their own
// text and get back any highlights, ideas and summary they lack.
export async function restoreBackup(text) {
  let data; try { data = JSON.parse(text); } catch { throw new Error('That file is not a Capture backup.'); }
  const list = (Array.isArray(data) ? data : data?.articles)?.filter?.(a => a && a.id && ('html' in a || a.url));
  if (!list) throw new Error('That file is not a Capture backup.');
  const fresh = [], bodies = []; let merged = 0;
  for (const x of list) {
    const { a, html } = modernize(x), here = get(a.id) || (a.url && findByUrl(a.url));
    if (!here) { fresh.push(a); bodies.push({ id: a.id, html: await sanitize(html), images: (Array.isArray(x.images) ? x.images : []).filter(i => /^https:/.test(i)) }); continue; }
    const lacks = (mine, theirs) => theirs.filter(t => !mine.some(m => m.id === t.id || (m.text && m.text === t.text)));
    const highlights = lacks(here.highlights, a.highlights), ideas = lacks(here.ideas, a.ideas), note = !here.note.trim() ? a.note : here.note;
    const back = here.deletedAt && !a.deletedAt;
    if (highlights.length || ideas.length || note !== here.note || back) {
      await update(here.id, { highlights: [...here.highlights, ...highlights], ideas: [...here.ideas, ...ideas], note, ...(back ? { deletedAt: undefined } : {}) });
      merged++;
    }
  }
  if (fresh.length) await add(fresh, bodies);
  return { added: fresh.length, merged, same: list.length - fresh.length - merged, settings: data && !Array.isArray(data) && typeof data.settings === 'object' ? data.settings : null };
}

/* ================= being kept ================= */
// Ask the browser not to clear the library when the device runs low on space
export async function keepSafe() { try { return await navigator.storage?.persist?.(); } catch { return false; } }
export async function storageInfo() {
  let persisted = false, usage = 0;
  try { persisted = !!(await navigator.storage?.persisted?.()); usage = (await navigator.storage?.estimate?.())?.usage || 0; } catch {}
  return { persisted, usage };
}
