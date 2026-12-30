// Starts the app, and shows the screen that belongs to the address (#/read/…, #/settings, …).

import { $, esc } from './util.js';
import { applyLook } from './settings.js';
import * as store from './store.js';
import { startQueue, onDone } from './queue.js';
import { keepPictures } from './pictures.js';
import { explain } from './problems.js';
import { findUrl } from './extract/url.js';
import { toast, closeSheet, setBar, BRAND } from './ui/shell.js';
import { act, go } from './ui/act.js';
import * as library from './ui/library.js';
import * as reader from './ui/reader.js';
import * as notes from './ui/notes.js';
import * as highlights from './ui/highlights.js';
import * as settings from './ui/settings.js';
import { save, openSave, openText } from './ui/add.js';

/* ================= which screen ================= */
const SCREENS = { library, read: reader, notes, highlights, settings };
const decode = s => { try { return decodeURIComponent(s); } catch { return s; } };
const scrolls = new Map(); // how far each earlier screen was scrolled, by its place in the history
let screen = null, place = 0;
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

async function route() {
  const [name, ...args] = location.hash.replace(/^#\/?/, '').split('/').map(decode), key = SCREENS[name] ? name : 'library';
  if (screen) scrolls.set(place, scrollY);
  const back = !!screen && Number.isInteger(history.state?.n) && history.state.n !== place;
  if (Number.isInteger(history.state?.n)) place = history.state.n;
  else { place = screen ? place + 1 : 0; for (const n of scrolls.keys()) if (n >= place) scrolls.delete(n); history.replaceState({ n: place }, ''); }
  closeSheet(); screen?.leave(); screen = SCREENS[key];
  document.body.dataset.page = key;
  const top = back ? scrolls.get(place) : 0, first = !window.captureReady;
  const shown = screen.show(args, { back });
  document.title = key === 'read' || key === 'notes' ? store.get(args[0])?.title || 'Capture' : 'Capture';
  if (key !== 'read' && !(key === 'settings' && args[0])) scrollTo(0, top || 0);
  if (!first) $('#view').focus({ preventScroll: true });
  await shown;
}
addEventListener('hashchange', route);
store.onChange(change => screen?.changed(change));

/* ================= what happens in the background ================= */
onDone((a, outcome, problem) => {
  if (['saved', 'updated', 'improved'].includes(outcome)) keepPictures(a.id);
  const here = location.hash.startsWith('#/read/' + encodeURIComponent(a.id)), say = (text, ms = 4000) => toast(text, { ms });
  if (outcome === 'updated') say('Fresh copy saved', 2600);
  if (outcome === 'kept') say('Your copy was kept: the new one is missing text you highlighted', 5000);
  if (outcome === 'unchanged' && problem) say(`No fresh copy: ${explain(problem.code).title.replace(/^./, c => c.toLowerCase())}`, 5000);
  if (outcome === 'transcribing' && !here) say('AssemblyAI is transcribing it. This takes a few minutes.');
});
store.onFull(() => toast('This device is out of space. Make room, or delete articles you no longer need.', { ms: 9000 }));

/* ================= the app itself, offline and up to date ================= */
function keepApp() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.type === 'updated') toast('A new version of Capture is ready', { ms: 12000, action: { label: 'Restart', run: () => location.reload() } });
  });
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline use is not available:', e.message));
}

/* ================= start ================= */
function shared() { // from another app's share menu, a shortcut, or a link like …/?url=…
  const p = new URLSearchParams(location.search); if (!p.toString()) return;
  history.replaceState(history.state, '', location.pathname + location.hash);
  const get = k => p.get(k) || '', link = findUrl(get('url')) || findUrl(get('text')) || findUrl(get('title'));
  if (link) save(link); else if (get('text').trim()) openText({ text: get('text') }); else if (p.has('save')) openSave();
}
async function start() {
  applyLook();
  let copied = { problem: null };
  try { copied = await store.load(); }
  catch (e) {
    window.captureReady = true; setBar({ title: BRAND });
    $('#view').innerHTML = `<div class="empty"><h2>No access to storage</h2><p>Capture keeps your articles in this browser's storage, and it isn't available right now. Private browsing often blocks it. Otherwise, closing and reopening the app usually helps.</p><p class="hint">${esc(e?.message || e)}</p><div class="row"><button class="btn pri" data-act="reload">Try again</button></div></div>`;
    return;
  }
  const drawn = route(); window.captureReady = true; await drawn;
  if (copied.problem) { console.error(copied.problem); toast("Your earlier articles couldn't be opened yet. They are safe, and Capture tries again next time.", { ms: 9000 }); }
  startQueue(); shared(); keepApp();
}
act.home = () => go('#/');
start();
