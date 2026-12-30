// The library: every saved article, with its state, a search that looks inside them, and Deleted.

import { $, esc, fold, fmtDate, readMins, plural, DAY, debounce } from '../util.js';
import { S, saveSettings } from '../settings.js';
import * as store from '../store.js';
import { downloading, retry } from '../queue.js';
import { explain } from '../problems.js';
import { hasRelay } from '../net.js';
import { deleteForGood } from '../pictures.js';
import { icons, BRAND, spinner, setBar, setTab, toast, openSheet, closeSheet, ask, iconButton, button } from './shell.js';
import { act, go } from './act.js';
import { gesture } from './gestures.js';

const STEP = 40; // rows drawn at a time
const at = { filter: 'unread', query: '', shown: STEP };
const LISTS = [['unread', 'Unread'], ['starred', 'Starred'], ['archive', 'Archive'], ['all', 'All'], ['deleted', 'Deleted']];
const inList = {
  unread: a => !a.deletedAt && !a.archived, starred: a => !a.deletedAt && a.starred, archive: a => !a.deletedAt && a.archived,
  all: a => !a.deletedAt, deleted: a => !!a.deletedAt
};
const ORDER = {
  new: ['Newest first', (a, b) => b.savedAt - a.savedAt], old: ['Oldest first', (a, b) => a.savedAt - b.savedAt],
  short: ['Shortest first', (a, b) => (a.words || 1e9) - (b.words || 1e9)], long: ['Longest first', (a, b) => (b.words || 0) - (a.words || 0)]
};

/* ================= the screen ================= */
export function show() {
  setTab('library');
  setBar({ title: BRAND, main: true, right: iconButton('sort', 'Sort the list', icons.sort) });
  $('#view').innerHTML = `<div class="wrap">
    <div class="chips" role="group" aria-label="Lists"></div>
    <div id="notice"></div>
    <div class="find" id="find">${icons.search}<input id="q" type="search" placeholder="Search your articles" aria-label="Search your articles" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"></div>
    <p class="hint found" id="found" role="status" hidden></p>
    <ul class="list" id="list"></ul><div id="more"></div><div id="none"></div></div>`;
  const q = $('#q'); q.value = at.query;
  q.addEventListener('input', () => { at.query = q.value; at.shown = STEP; look(); });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') q.blur(); });
  draw();
  $('.chip.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  watch = new IntersectionObserver(seen => { if (seen.some(s => s.isIntersecting) && at.shown < total) { at.shown += STEP; draw(); } }, { rootMargin: '900px' });
  watch.observe($('#more'));
}
let watch = null, total = 0;
// After saving something: make sure it can be seen
export function showNew() {
  Object.assign(at, { filter: 'unread', query: '', shown: STEP });
  if (watch) { $('#q').value = ''; scrollTo(0, 0); draw(); }
}
export function leave() { watch?.disconnect(); watch = null; look.cancel(); }
export function changed() { gesture.after(() => { if (watch) draw(); }); }
const look = debounce(async () => {
  const deeper = fold(at.query).trim().length > 2 && !store.textsLoaded();
  if (watch) draw(deeper); // titles and notes at once; the articles themselves take a moment the first time
  if (deeper) { await store.loadTexts().catch(() => {}); if (watch) draw(); }
}, 120);

function draw(searching = false) {
  const all = store.articles(), counts = Object.fromEntries(LISTS.map(([k]) => [k, all.filter(inList[k]).length]));
  const q = words(at.query), bin = at.filter === 'deleted';
  $('.chips').hidden = !all.length; $('.chips').innerHTML = LISTS.filter(([k]) => k !== 'deleted' || counts.deleted || bin).map(([k, name]) =>
    `<button type="button" class="chip${!q.length && k === at.filter ? ' on' : ''}" data-act="list" data-v="${k}" aria-pressed="${k === at.filter}">${name} <b>${counts[k]}</b></button>`).join('');
  $('#notice').innerHTML = notice(all, bin, counts);
  $('#find').hidden = !(bin ? counts.deleted : counts.all) && !q.length;

  // a search looks everywhere, not only in the chosen list
  const list = all.filter(q.length ? a => !a.deletedAt === !bin && matches(a, q) : inList[at.filter])
    .sort(bin ? (a, b) => b.deletedAt - a.deletedAt : ORDER[S.sort]?.[1] || ORDER.new[1]);
  total = list.length;
  $('#found').hidden = !q.length; if (q.length) $('#found').textContent = searching ? 'Searching the articles…' : total ? plural(total, 'article') + ' found' : '';
  fill($('#list'), list.slice(0, at.shown), q);
  $('#none').innerHTML = total || searching ? '' : q.length ? empty('Nothing found', 'No article has all of those words, in its title, your notes or its text.') : nothing(counts);
}

function notice(all, bin, counts) {
  if (bin) return `<div class="binbar"><p class="hint">Deleted for good ${store.KEEP_DAYS} days after you delete them.</p>${counts.deleted ? button('emptyBin', 'Empty now', { cls: 'danger' }) : ''}</div>`;
  const waiting = all.filter(a => !a.deletedAt && a.status === 'waiting').length;
  if (waiting && !hasRelay()) return `<div class="callout warm">${icons.play}<p><b>${plural(waiting, 'video')} waiting for a transcript</b>YouTube only gives them out through a relay of your own. It is free and you set it up once.</p><div class="row"><a class="btn pri" href="#/settings/relay">Set it up</a></div></div>`;
  return '';
}
const empty = (title, text, more = '') => `<div class="empty"><h2>${title}</h2><p>${text}</p>${more}</div>`;
function nothing(counts) {
  if (at.filter === 'deleted') return empty('Nothing in Deleted', `What you delete waits here for ${store.KEEP_DAYS} days.`);
  if (counts.all && at.filter === 'unread') return empty('All read', 'Everything you saved is in the archive. Time for something new?');
  if (counts.all) return empty('Nothing here yet', at.filter === 'starred' ? 'Tap the star on an article to keep it close.' : 'Archive an article when you are done with it, and it moves here.');
  const phone = /iPhone|iPad/.test(navigator.userAgent), installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  return empty('Read later, properly', 'Save a link and read it without the clutter, online or off.', `<ol class="steps">
    <li><span><b>Save</b>Copy a link, tap Save and paste it. Articles come with their pictures, videos and podcasts as a transcript.</span></li>
    <li><span><b>Highlight</b>Select a passage to mark it, add a note, or jot down an idea.</span></li>
    <li><span><b>Export</b>Send your notes to Obsidian, or share them as .md files.</span></li></ol>
    ${phone && !installed ? '<p class="hint" style="margin-top:22px">First add Capture to your Home Screen: tap Share, then “Add to Home Screen”. That keeps your library safe, and separate from Safari.</p>' : ''}`);
}

/* ================= one row ================= */
const words = q => fold(q).split(/\s+/).filter(Boolean);
const label = a => fold([a.title, a.site, a.author, a.excerpt, a.note, ...a.highlights.map(h => h.text + ' ' + h.note), ...a.ideas.map(i => i.text)].join(' '));
const matches = (a, q) => { const l = label(a), t = store.textFor(a.id).low; return q.every(w => l.includes(w) || t.includes(w)); };

// Where the search words are in the text, when the title and description don't show them
function passage(a, q) {
  const seen = fold(a.title + ' ' + a.excerpt), word = q.find(w => !seen.includes(w)), { raw, low } = store.textFor(a.id), i = word ? low.indexOf(word) : -1;
  if (i < 0) return '';
  const from = i < 50 ? 0 : Math.min(i, low.indexOf(' ', i - 50) + 1);
  return `…${esc(raw.slice(from, i))}<mark>${esc(raw.slice(i, i + word.length))}</mark>${esc(raw.slice(i + word.length, i + word.length + 90))}…`;
}
function state(a) {
  const transcript = a.source === 'youtube' || a.source === 'podcast', busy = t => `<span class="state">${spinner}${t}</span>`;
  if (downloading.has(a.id)) return a.status === 'ready' ? '' : busy(transcript ? 'Getting the transcript…' : 'Downloading…');
  if (a.status === 'queued') return navigator.onLine === false ? `<span class="state">${icons.download}Waiting for internet</span>` : a.tries ? `<span class="state">${icons.refresh}Trying again soon</span>` : busy('Up next…');
  if (a.status === 'transcribing') return busy('Transcribing…');
  if (a.status === 'waiting') return `<span class="state">${icons.warn}Needs your relay</span>`;
  if (a.status === 'failed') return `<span class="state bad">${icons.warn}${esc(explain(a.problem).short)}</span>`;
  return '';
}
export function daysLeft(a) {
  const d = Math.max(0, Math.ceil((a.deletedAt + store.KEEP_DAYS * DAY - Date.now()) / DAY));
  return d <= 1 ? 'gone tomorrow' : `gone in ${d} days`;
}
function row(a, q) {
  const id = esc(a.id), n = a.highlights.length + a.ideas.length, now = state(a), kind = a.source === 'youtube' ? icons.play : a.source === 'podcast' ? icons.mic : '';
  const facts = now ? [now] : [
    a.progress > 0.97 ? `<span class="state">${icons.check}Read</span>` : a.words ? `<span>${readMins(a.words)} min</span>` : '', `<span>${fmtDate(a.savedAt)}</span>`,
    a.partial ? '<span>Preview</span>' : '', n ? `<span class="hlc">${plural(n, a.highlights.length ? 'highlight' : 'idea', a.highlights.length && a.ideas.length ? 'notes' : undefined)}</span>` : ''];
  if (a.deletedAt) facts.push(`<span class="left">${daysLeft(a)}</span>`);
  const buttons = a.deletedAt ? iconButton('restore', 'Restore', icons.restore, { attrs: `data-id="${id}"` })
    : (a.status === 'failed' && !downloading.has(a.id) ? `<button type="button" class="mini" data-act="retry" data-id="${id}">Try again</button>` : '')
      + iconButton('star', a.starred ? 'Remove star' : 'Star', icons.star, { cls: a.starred ? 'on' : '', attrs: `data-id="${id}" aria-pressed="${!!a.starred}"` })
      + iconButton('archive', a.archived ? 'Move to unread' : 'Archive', a.archived ? icons.unarchive : icons.archive, { attrs: `data-id="${id}"` });
  const text = q.length && passage(a, q) || esc(a.excerpt);
  return `<button type="button" class="swdel" data-act="delete" data-id="${id}" tabindex="-1" aria-hidden="true">${a.deletedAt ? 'Delete<br>for good' : 'Delete'}</button>
    <div class="slide"><a class="open" href="#/read/${encodeURIComponent(a.id)}"${a.deletedAt ? ` data-act="menu" data-id="${id}"` : ''}>
      <div><p class="src">${esc(a.site || 'Your text')}</p><h2>${esc(a.title)}</h2>${text ? `<p class="ex">${text}</p>` : ''}</div>
      ${a.thumb && S.images ? `<span class="thumb ${esc(a.source)}"><img src="${esc(a.small?.of === a.thumb ? a.small.src : a.thumb)}" alt="" loading="lazy" decoding="async">${kind}</span>` : ''}</a>
      <div class="foot"><div class="meta">${facts.filter(Boolean).join('')}</div><div class="acts">${buttons}</div></div>
      ${a.progress > 0.02 && a.progress <= 0.97 && a.status === 'ready' ? `<div class="prog"><i style="width:${Math.round(a.progress * 100)}%"></i></div>` : ''}</div>`;
}
// Only rows that look different are drawn again, so pictures don't flicker and your place is kept
const markup = new WeakMap();
function fill(ul, list, q) {
  const have = new Map([...ul.children].map(li => [li.dataset.id, li])); let next = ul.firstElementChild;
  for (const a of list) {
    const html = row(a, q), old = have.get(a.id), inPlace = !!old && old === next; have.delete(a.id);
    if (inPlace) next = next.nextElementSibling;
    if (old && markup.get(old) === html) { if (!inPlace) ul.insertBefore(old, next); continue; }
    const li = document.createElement('li'); li.className = 'item'; li.dataset.id = a.id; li.innerHTML = html; markup.set(li, html);
    old?.remove(); ul.insertBefore(li, next);
  }
  for (const li of have.values()) li.remove();
}

/* ================= what you can do with an article ================= */
const slideAway = (id, then) => { const li = $(`.item[data-id="${CSS.escape(id)}"]`); if (!li) return then(); li.classList.add('gone'); setTimeout(then, 200); };
const undo = (id, changes) => ({ label: 'Undo', run: () => store.update(id, changes) });

export async function star(id) {
  const a = await store.update(id, { starred: !store.get(id).starred }); toast(a.starred ? 'Starred' : 'Star removed', { ms: 1600 });
}
export function archive(id, then = () => {}) {
  const archived = !store.get(id).archived, away = at.filter !== 'all' && at.filter !== 'starred';
  (away ? slideAway : (_, fn) => fn())(id, () => store.update(id, { archived }));
  toast(archived ? 'Archived' : 'Moved to unread', { action: undo(id, { archived: !archived }) }); then();
}
// The first delete moves an article to Deleted; from there it goes for good
export async function remove(id, then = () => {}) {
  const a = store.get(id); if (!a) return;
  if (a.deletedAt) {
    if (!(await ask({ title: 'Delete for good?', text: `“${a.title}” and its highlights and notes will be gone. This can't be undone.`, yes: 'Delete', danger: true }))) return changed();
    slideAway(id, () => deleteForGood([id])); toast('Deleted for good'); return then();
  }
  slideAway(id, () => store.update(id, { deletedAt: Date.now() }));
  toast('Moved to Deleted', { action: undo(id, { deletedAt: undefined }) }); then();
}

export function menu(id) {
  const a = store.get(id); if (!a) return;
  const b = (name, text, icon, cls = '') => button(name, text, { icon, cls, attrs: `data-id="${esc(id)}"` });
  openSheet(`<h2 class="plain">${esc(a.title)}</h2>${a.deletedAt ? `<p class="hint">In Deleted, ${daysLeft(a)}.</p>` : ''}<div class="stack">${a.deletedAt
    ? b('restore', 'Restore', icons.restore, 'pri') + b('delete', 'Delete for good', icons.trash, 'danger')
    : b('openItem', 'Open', icons.open) + b('star', a.starred ? 'Remove star' : 'Star', icons.star) + b('archive', a.archived ? 'Move to unread' : 'Archive', a.archived ? icons.unarchive : icons.archive) + b('delete', 'Delete', icons.trash, 'danger')}</div>`);
}
gesture.on({ remove, menu });

Object.assign(act, {
  list: el => { at.filter = el.dataset.v; at.shown = STEP; if (at.query) { at.query = ''; $('#q').value = ''; } scrollTo(0, 0); draw(); },
  star: el => { closeSheet(); star(el.dataset.id); },
  archive: el => { closeSheet(); archive(el.dataset.id); },
  delete: el => { closeSheet(); remove(el.dataset.id); },
  menu: el => menu(el.dataset.id),
  retry: el => retry(el.dataset.id),
  openItem: el => { closeSheet(); go('#/read/' + encodeURIComponent(el.dataset.id)); },
  restore: async el => { closeSheet(); await store.update(el.dataset.id, { deletedAt: undefined }); toast('Restored'); },
  async emptyBin() {
    const bin = store.articles().filter(a => a.deletedAt); if (!bin.length) return;
    if (await ask({ title: `Delete ${plural(bin.length, 'article')} for good?`, text: "Their highlights and notes go too. This can't be undone.", yes: 'Delete', danger: true })) { await deleteForGood(bin.map(a => a.id)); toast('Deleted is empty'); }
  },
  sort: () => openSheet(`<h2>Sort by</h2><div class="stack">${Object.entries(ORDER).map(([k, [name]]) => button('sortBy', name, { icon: S.sort === k ? icons.check : '', attrs: `data-v="${k}" aria-pressed="${S.sort === k}"` })).join('')}</div>`),
  sortBy: el => { saveSettings({ sort: el.dataset.v }); closeSheet(); scrollTo(0, 0); draw(); }
});

// A picture that is gone leaves no empty box behind
document.addEventListener('error', e => { if (e.target.matches?.('.thumb img')) e.target.closest('.thumb').hidden = true; }, true);
