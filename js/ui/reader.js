// The reader: the article, its highlights, your place in it, and the ideas that come up on the way.

import { $, esc, readMins, longDate, plural, clamp, debounce, uid } from '../util.js';
import { S } from '../settings.js';
import * as store from '../store.js';
import { downloading, retry, redownload, outdated, run } from '../queue.js';
import { explain } from '../problems.js';
import { hasRelay } from '../net.js';
import { anchor, htmlBox, fullText, paint, unpaint, addHighlight, secondsAt, offsetOf } from '../highlights.js';
import { keepPictures } from '../pictures.js';
import { copyText } from '../export.js';
import { icons, spinner, setBar, setTab, toast, openSheet, closeSheet, iconButton, button, showPicture, autoGrow } from './shell.js';
import { act, goBack } from './act.js';
import { star, archive, remove, daysLeft } from './library.js';

let id = '', shown = null, turn = 0, moved = false, left = null;
const current = () => (id ? store.get(id) : null);
const content = () => $('#content');
const isTranscript = a => a.source === 'youtube' || a.source === 'podcast';

/* ================= the screen ================= */
export async function show([wanted, highlight], { place = null, back = false } = {}) {
  if (back && left?.id === wanted) place = left.place; // exactly where you were
  const mine = ++turn, a = store.get(wanted);
  id = wanted; setTab('');
  if (!a) { id = ''; bar(null); $('#view').innerHTML = '<div class="empty"><h2>Not here any more</h2><p>This article was deleted.</p><div class="row"><a class="btn pri" href="#/">Back to the library</a></div></div>'; return; }
  const body = a.status === 'ready' || a.words ? await store.getBody(a.id) : { html: '' };
  if (mine !== turn) return; // another screen was opened meanwhile
  shown = a; bar(a); draw(a, body.html);
  if (body.html) {
    fillContent(body.html);
    if (place) returnTo(place); else if (highlight) showHighlight(highlight); else resume(a);
    keepPictures(a.id);
  } else if (!place) scrollTo(0, 0);
  $('#ideaFab').hidden = !body.html; $('#ideaFab').classList.remove('away');
  if (!place) store.update(a.id, { openedAt: Date.now() }, { quiet: true });
  // saved by an earlier version: get a better copy, with pictures, while you read
  if (outdated(a) && !a.refresh) { await store.update(a.id, { refresh: 1, retryAt: 0, tries: 0 }, { quiet: true }); run(); }
}
export function leave() {
  left = content() ? { id, place: grabPlace() } : null;
  savePlace.flush(); saveSizes(); turn++; hideHlbar(); watcher?.disconnect();
  id = ''; shown = null; $('#ideaFab').hidden = true; $('#readprog').style.transform = '';
}
export function changed(c) {
  const a = current(); if (!c.ids.includes(id)) return;
  if (!a) return goBack();
  if (c.body || a.status !== shown.status || (a.status !== 'ready' && a !== shown) || a.partial !== shown.partial || !a.deletedAt !== !shown.deletedAt) return show([id], { place: grabPlace() });
  bar(a); if (a.highlights !== shown.highlights) repaint();
  if (a.title !== shown.title) $('.reader h1').textContent = a.title;
  shown = a;
}

function bar(a) {
  const back = iconButton('back', 'Back', icons.back); if (!a) return setBar({ left: back });
  const n = a.highlights.length + a.ideas.length;
  setBar({
    left: back, title: a.site || '',
    right: iconButton('star', a.starred ? 'Remove star' : 'Star', icons.star, { cls: a.starred ? 'on' : '', attrs: `data-id="${esc(a.id)}" aria-pressed="${!!a.starred}"` })
      + `<a class="ib" href="#/notes/${encodeURIComponent(a.id)}" aria-label="Highlights and export${n ? `, ${n}` : ''}" title="Highlights and export">${icons.notes}${n ? `<span class="badge">${n}</span>` : ''}</a>`
      + iconButton('more', 'More', icons.more)
  });
}

function draw(a, html) {
  const facts = [isTranscript(a) && 'Transcript', a.words > 0 && `${readMins(a.words)} min read`].filter(Boolean);
  const by = [a.author && a.author !== a.site ? esc(a.author) : '', esc(longDate(a.published)), a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Original ↗</a>` : ''].filter(Boolean).join(' · ');
  const n = a.highlights.length + a.ideas.length, link = `data-id="${esc(a.id)}"`;
  $('#view').innerHTML = `<article class="reader"${a.lang ? ` lang="${esc(a.lang)}"` : ''}${a.dir ? ` dir="${esc(a.dir)}"` : ''}>
    ${facts.length ? `<p class="kicker">${facts.map(f => `<span>${f}</span>`).join('')}</p>` : ''}
    <h1>${esc(a.title)}</h1>${by ? `<p class="by">${by}</p>` : ''}
    <div id="panel">${panel(a, html)}</div>${html ? '<div id="content"></div>' : ''}
    <div class="endbar">${html ? `<a class="btn pri" href="#/notes/${encodeURIComponent(a.id)}">${icons.notes}<span>Highlights and export${n ? ` (${n})` : ''}</span></a>` : ''}
      ${button('readerArchive', a.archived ? 'Move to unread' : 'Archive', { icon: a.archived ? icons.unarchive : icons.archive, attrs: link })}</div></article>`;
}

/* ---------- what is going on, when there is no text yet ---------- */
function panel(a, html) {
  const box = (title, text, more = '') => `<section class="panel"><h2>${title}</h2><p>${text}</p>${more}</section>`;
  if (a.deletedAt) return box('In Deleted', `This article is ${daysLeft(a)}.`, `<div class="row">${button('restore', 'Restore', { cls: 'pri', attrs: `data-id="${esc(a.id)}"` })}</div>`);
  if (a.status === 'ready') {
    if (!html) return box('No text yet', 'There is nothing saved under this title.', actions(['retry', 'paste', 'open'], a));
    return a.partial ? box('Only a preview', `The site shows the rest to subscribers only. If you are one, open the original, copy the text and paste it here.`, actions(['open', 'paste'], a)) : '';
  }
  if (a.status === 'transcribing') return box(`${spinner} Transcribing…`, S.aaiKey.trim() ? 'This usually takes a few minutes. It carries on while Capture is closed.' : 'Add your AssemblyAI key in Settings to finish this transcript.', S.aaiKey.trim() ? '' : actions(['key'], a));
  if (a.status === 'queued') {
    if (navigator.onLine === false) return problem('offline', a);
    if (a.tries && !downloading.has(a.id)) return box('Trying again soon', `${esc(explain(a.problem).title)}. Capture tries a few times by itself.`, actions(['retry', 'paste', 'open'], a, 'Try now'));
    return box(`${spinner} ${isTranscript(a) ? 'Getting the transcript…' : 'Downloading…'}`, 'It finishes by itself. You can go on and save something else.');
  }
  return problem(a.problem, a);
}
function problem(code, a) {
  const p = explain(code, { relay: hasRelay() });
  return `<section class="panel"><h2>${esc(p.title)}</h2><p>${esc(p.text)}</p>${actions(p.actions, a)}${a.detail && /^HTTP|[a-z] /.test(a.detail) && a.detail !== code ? `<details class="detail"><summary>Details</summary><p>${esc(a.detail)}</p></details>` : ''}</section>`;
}
function actions(list, a, retryLabel = 'Try again') {
  const make = {
    retry: cls => button('retryOpen', retryLabel, { cls }), paste: cls => button('pasteText', 'Paste the text', { cls, attrs: `data-id="${esc(a.id)}"` }),
    open: cls => (a.url ? `<a class="btn ${cls}" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Open original</a>` : ''),
    relay: cls => `<a class="btn ${cls}" href="#/settings/relay"><span>${hasRelay() ? 'Check the relay' : 'Set up a relay'}</span></a>`, key: cls => `<a class="btn ${cls}" href="#/settings/keys"><span>Open Settings</span></a>`
  };
  return `<div class="row">${list.map((k, i) => make[k](i ? '' : 'pri')).join('')}</div>`;
}

/* ================= the article's text ================= */
let watcher = null; const heights = new WeakMap(), sizes = new Map();
function fillContent(html) {
  const box = htmlBox(html), root = content(); // prepared where nothing loads yet
  for (const img of box.querySelectorAll('img')) {
    img.setAttribute('loading', 'lazy'); img.setAttribute('decoding', 'async');
    if (!S.images) img.removeAttribute('src');
  }
  root.replaceChildren(...[...box.childNodes].map(n => document.importNode(n, true)));
  repaint();
  // Pictures that load above the line you are reading must not push it away. Safari needs help with that.
  watcher?.disconnect(); watcher = null;
  if (!CSS.supports('overflow-anchor', 'auto')) {
    watcher = new ResizeObserver(list => {
      let grown = 0; const line = barHeight();
      for (const { target } of list) {
        const h = target.offsetHeight, was = heights.get(target); heights.set(target, h);
        if (was !== undefined && target.getBoundingClientRect().top - grown + was <= line) grown += h - was;
      }
      if (grown) scrollBy(0, grown);
    });
    root.querySelectorAll('figure').forEach(f => { heights.set(f, f.offsetHeight); watcher.observe(f); });
  }
}
function repaint() {
  const root = content(), a = current(); if (!root || !a) return;
  unpaint(root);
  const list = anchor(fullText(root), a.highlights);
  if (list.some((h, i) => h !== a.highlights[i])) store.update(a.id, { highlights: list }, { quiet: true });
  paint(root, list); shown = store.get(a.id);
}
document.addEventListener('load', e => {
  const img = e.target; if (img.tagName !== 'IMG' || !content()?.contains(img)) return;
  img.closest('figure')?.classList.remove('broken');
  if (!img.hasAttribute('width') && img.naturalWidth > 1) { img.setAttribute('width', img.naturalWidth); img.setAttribute('height', img.naturalHeight); sizes.set(img.getAttribute('src'), [img.naturalWidth, img.naturalHeight]); }
}, true);
document.addEventListener('error', e => { if (e.target.tagName === 'IMG' && content()?.contains(e.target)) e.target.closest('figure')?.classList.add('broken'); }, true);
// Next time the page is laid out right from the start
async function saveSizes() {
  if (!sizes.size || !id) return;
  const found = new Map(sizes), mine = id; sizes.clear();
  const { html, images } = await store.getBody(mine), box = htmlBox(html); let n = 0;
  for (const img of box.querySelectorAll('img:not([width])')) { const s = found.get(img.getAttribute('src')); if (s) { img.setAttribute('width', s[0]); img.setAttribute('height', s[1]); n++; } }
  if (n && store.get(mine)) store.update(mine, {}, { body: { html: box.innerHTML, images }, quiet: true });
}

/* ================= your place ================= */
const barHeight = () => $('#bar').offsetHeight + 6;
function topBlock() {
  const kids = content()?.children; if (!kids?.length) return null;
  const line = barHeight(); let lo = 0, hi = kids.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (kids[mid].getBoundingClientRect().bottom > line) hi = mid; else lo = mid + 1; }
  return { el: kids[lo], block: lo, rect: kids[lo].getBoundingClientRect(), line };
}
function readPlace() {
  const root = content(); if (!root) return null;
  const r = root.getBoundingClientRect(), t = topBlock(); if (!t) return null;
  return { progress: clamp((innerHeight - r.top) / (r.height || 1), 0, 1), pos: r.top > t.line ? null : { block: t.block, part: clamp((t.line - t.rect.top) / (t.rect.height || 1), 0, 1) } };
}
const savePlace = (() => {
  const write = () => { const p = moved && readPlace(); if (p && id) store.update(id, { ...p, pos: p.pos || undefined }, { quiet: true }); };
  const later = debounce(write, 500); later.flush = () => { later.cancel(); write(); moved = false; }; return later;
})();
function resume(a) {
  moved = false;
  if (a.progress > 0.97 || !(a.progress > 0)) return scrollTo(0, 0);
  const el = a.pos && content().children[a.pos.block];
  if (el) { const r = el.getBoundingClientRect(); scrollTo(0, r.top + scrollY + a.pos.part * r.height - barHeight()); }
  else if (!a.pos && a.engine < 3) scrollTo(0, a.progress * (document.documentElement.scrollHeight - innerHeight)); // the first version only kept a percentage
  else scrollTo(0, 0);
}
// While the text is swapped for a better copy: remember the words at the top of the screen, find them again
function grabPlace() {
  const t = topBlock(); if (!t || scrollY < 40) return { top: scrollY };
  return { text: t.el.textContent.trim().slice(0, 60), dy: t.rect.top, ratio: scrollY / document.documentElement.scrollHeight };
}
function returnTo(p) {
  if (p.top !== undefined) return scrollTo(0, p.top);
  const el = p.text && [...(content()?.children || [])].find(x => x.textContent.includes(p.text));
  scrollTo(0, el ? el.getBoundingClientRect().top + scrollY - p.dy : p.ratio * document.documentElement.scrollHeight);
}
let lastY = 0, ticking = false;
addEventListener('scroll', () => {
  if (!id || ticking) return; ticking = true;
  requestAnimationFrame(() => {
    ticking = false; const p = id && readPlace(); if (!p) return;
    $('#readprog').style.transform = `scaleX(${p.pos || p.progress === 1 ? p.progress : 0})`;
    const y = scrollY; if (Math.abs(y - lastY) > 8) { $('#ideaFab').classList.toggle('away', y > lastY && y > 120 && p.progress < 1); lastY = y; }
    savePlace();
  });
}, { passive: true });
for (const e of ['touchmove', 'wheel', 'keydown']) addEventListener(e, () => { moved = true; }, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden && id) savePlace.flush(); });

function showHighlight(hid) {
  const m = $(`mark.hl[data-id="${CSS.escape(hid)}"]`); if (!m) return scrollTo(0, 0);
  m.scrollIntoView({ block: 'center' }); m.classList.add('flash'); setTimeout(() => m.classList.remove('flash'), 1800); moved = true;
}

/* ================= selecting text ================= */
let range = null, pressing = false, hideTimer = 0; const hlbar = $('#hlbar');
function hideHlbar() { if (!hlbar.hidden) $('#ideaFab').classList.remove('away'); hlbar.hidden = true; range = null; }
// The selected part of the article, also when the selection runs on past its beginning or end
function selected() {
  const root = content(), sel = getSelection(); if (!root || !sel.rangeCount || sel.isCollapsed) return null;
  const r = sel.getRangeAt(0).cloneRange(), all = document.createRange(); all.selectNodeContents(root);
  if (!r.intersectsNode(root)) return null;
  if (r.compareBoundaryPoints(Range.START_TO_START, all) < 0) r.setStart(root, 0);
  if (r.compareBoundaryPoints(Range.END_TO_END, all) > 0) r.setEnd(root, root.childNodes.length);
  return r.toString().trim() ? r : null;
}
document.addEventListener('selectionchange', () => {
  const r = selected();
  if (r) { clearTimeout(hideTimer); range = r; hlbar.hidden = false; $('#ideaFab').classList.add('away'); }
  else if (!pressing) { clearTimeout(hideTimer); hideTimer = setTimeout(() => { if (!pressing) hideHlbar(); }, 450); }
});
hlbar.addEventListener('pointerdown', e => { pressing = true; e.preventDefault(); });
hlbar.addEventListener('pointerup', () => setTimeout(() => { pressing = false; }, 400));
$('#hlDo').onclick = () => mark(false);
$('#hlNote').onclick = () => mark(true);
// with a keyboard: H highlights, N adds a note to it, I captures an idea
document.addEventListener('keydown', e => {
  if (!content() || e.metaKey || e.ctrlKey || e.altKey || $('dialog[open]') || e.target.closest?.('input,textarea')) return;
  const k = e.key.toLowerCase();
  if (k === 'h' && range) mark(false); else if (k === 'n' && range) mark(true); else if (k === 'i') openIdea(); else return;
  e.preventDefault();
});

function mark(withNote) {
  const a = current(), root = content(), r = range; pressing = false;
  if (!a || !root || !r) return hideHlbar();
  const made = addHighlight(root, r, a.highlights), before = a.highlights;
  getSelection().removeAllRanges(); hideHlbar(); if (!made) return;
  store.update(a.id, { highlights: made.list, notedAt: Date.now() });
  if (withNote) openHighlight(made.h.id, true);
  else toast('Highlighted', { ms: 1800, action: { label: 'Undo', run: () => store.update(a.id, { highlights: before }) } });
}

/* ---------- a highlight and its note ---------- */
export function openHighlight(hid, write = false, aid = id) {
  const a = store.get(aid), h = a?.highlights.find(x => x.id === hid); if (!h) return;
  const at = `data-id="${esc(hid)}" data-article="${esc(aid)}"`;
  const box = openSheet(`<h2>Highlight</h2><blockquote class="quoted">${esc(h.quote || h.text)}</blockquote>
    <label class="f" for="hn">Your note</label><textarea class="in" id="hn" placeholder="Why does this matter to you?"${write ? ' autofocus' : ''}>${esc(h.note)}</textarea>
    <div class="row" style="margin-top:14px">${button('closeSheet', 'Done', { cls: 'pri' })}${button('hlCopy', 'Copy', { icon: icons.copy, attrs: at })}${button('hlRemove', 'Remove', { icon: icons.trash, cls: 'danger', attrs: at })}</div>`,
  { closed: () => saveNote(aid, hid, text) });
  let text = h.note; const t = $('#hn', box); t.addEventListener('input', () => { text = t.value; }); autoGrow(t);
}
// However the sheet is closed, what you typed is kept
function saveNote(aid, hid, text) {
  const a = store.get(aid), h = a?.highlights.find(x => x.id === hid), note = text.trim(); if (!h || h.note === note) return;
  store.update(aid, { highlights: a.highlights.map(x => (x === h ? { ...h, note } : x)), notedAt: Date.now() }); toast('Note saved', { ms: 1600 });
}
export function removeHighlight(aid, hid) {
  const a = store.get(aid), before = a.highlights;
  store.update(aid, { highlights: before.filter(x => x.id !== hid), notedAt: Date.now() });
  toast('Highlight removed', { action: { label: 'Undo', run: () => store.update(aid, { highlights: before }) } });
}

/* ---------- an idea ---------- */
export function openIdea(aid = id, iid = '') {
  const a = store.get(aid), old = a?.ideas.find(i => i.id === iid); if (!a) return;
  const t = !old && content() && topBlock() ? secondsAt(content(), offsetOf(content(), topBlock().el, 0) + 1) : null;
  let text = old?.text || '', gone = false;
  const box = openSheet(`<h2>${old ? 'Your idea' : 'Capture an idea'}</h2><textarea class="in" id="it" aria-label="Your idea" placeholder="What does this make you think of?" autofocus>${esc(text)}</textarea>
    <p class="hint">Kept with this article, and exported under “Ideas”.</p>
    <div class="row" style="margin-top:14px">${button('closeSheet', 'Save', { cls: 'pri' })}${old ? button('ideaRemove', 'Remove', { icon: icons.trash, cls: 'danger' }) : ''}</div>`,
  { closed: () => { if (!gone) saveIdea(aid, old, text.trim(), t); } });
  const input = $('#it', box); input.addEventListener('input', () => { text = input.value; }); autoGrow(input);
  act.ideaRemove = () => { gone = true; closeSheet(); removeIdea(aid, iid); };
}
function saveIdea(aid, old, text, t) {
  const a = store.get(aid); if (!a || !text || text === old?.text) return;
  const ideas = old ? a.ideas.map(i => (i.id === old.id ? { ...i, text } : i)) : [...a.ideas, { id: uid(), text, createdAt: Date.now(), ...(t !== null ? { t } : {}) }];
  store.update(aid, { ideas, notedAt: Date.now() }); toast('Idea saved', { ms: 1600 });
}
export function removeIdea(aid, iid) {
  const before = store.get(aid).ideas;
  store.update(aid, { ideas: before.filter(i => i.id !== iid), notedAt: Date.now() });
  toast('Idea removed', { action: { label: 'Undo', run: () => store.update(aid, { ideas: before }) } });
}

/* ================= taps in the text ================= */
$('#view').addEventListener('click', e => {
  const root = content(); if (!root?.contains(e.target) || !getSelection().isCollapsed) return;
  const inner = e.target.closest('a[data-to]');
  if (inner) { e.preventDefault(); return followInner(root, inner); }
  if (e.target.closest('a')) return;
  const m = e.target.closest('mark.hl'); if (m) return openHighlight(m.dataset.id);
  const broken = e.target.closest('figure.broken');
  if (broken) return broken.querySelectorAll('img').forEach(i => { broken.classList.remove('broken'); i.loading = 'eager'; i.src = i.getAttribute('src'); });
  if (e.target.tagName === 'IMG') showPicture(e.target, e.target.closest('figure')?.querySelector('figcaption')?.textContent || '');
});
$('#view').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('mark.hl')) { e.preventDefault(); openHighlight(e.target.dataset.id); } });

// A footnote opens where you are; a link to a heading goes there
function followInner(root, link) {
  const to = [...root.querySelectorAll('[data-key]')].find(n => n.dataset.key === link.dataset.to); if (!to) return;
  if (to.tagName !== 'LI') { to.scrollIntoView({ block: 'start', behavior: 'smooth' }); moved = true; return; }
  const copy = to.cloneNode(true); copy.querySelectorAll('mark').forEach(m => m.replaceWith(...m.childNodes));
  openSheet(`<h2>Note ${esc(link.textContent.trim())}</h2><div class="passage"></div><div class="row" style="margin-top:16px">${button('closeSheet', 'Back to the text', { cls: 'pri' })}</div>`);
  $('.passage').append(...copy.childNodes);
}

/* ================= actions ================= */
Object.assign(act, {
  back: () => goBack(), closeSheet: () => closeSheet(),
  idea: () => openIdea(),
  hlCopy: async el => { const h = store.get(el.dataset.article)?.highlights.find(x => x.id === el.dataset.id); toast(h && await copyText(h.quote || h.text) ? 'Copied' : "Couldn't copy", { ms: 1600 }); },
  hlRemove: el => { closeSheet(); removeHighlight(el.dataset.article, el.dataset.id); },
  retryOpen: () => retry(id), readerArchive: el => archive(el.dataset.id, () => goBack()),
  more() {
    const a = current(); if (!a) return; const b = (name, label, icon, cls = '') => button(name, label, { icon, cls });
    openSheet(`<h2 class="plain">${esc(a.title)}</h2><div class="stack">${a.url ? `<a class="btn" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${icons.open}<span>Open original</span></a>${navigator.share ? b('shareLink', 'Share the link', icons.share) : b('copyLink', 'Copy the link', icons.copy)}${a.source === 'manual' ? '' : b('again', 'Download again', icons.refresh)}` : ''}
      ${b('rename', 'Rename', icons.edit)}${b('deleteOpen', 'Delete', icons.trash, 'danger')}</div>${a.words ? `<p class="hint" style="margin-top:14px">${plural(a.words, 'word')} · saved ${new Date(a.savedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</p>` : ''}`);
  },
  async shareLink() { const a = current(); closeSheet(); try { await navigator.share({ url: a.url, title: a.title }); } catch (e) { if (e.name !== 'AbortError') toast(await copyText(a.url) ? 'Link copied' : "Couldn't share"); } },
  async copyLink() { const ok = await copyText(current().url); closeSheet(); toast(ok ? 'Link copied' : "Couldn't copy"); },
  again() { const a = current(); closeSheet(); if (a.status !== 'ready') return retry(id); toast(navigator.onLine === false ? 'You are offline. It downloads again when you are back.' : 'Getting a fresh copy…'); redownload(id); },
  rename() {
    const a = current(), box = openSheet(`<h2>Rename</h2><textarea class="in one" id="rn" rows="1" aria-label="Title" autofocus>${esc(a.title)}</textarea><div class="row" style="margin-top:14px">${button('renameSave', 'Save', { cls: 'pri' })}</div>`);
    const t = $('#rn', box); autoGrow(t); t.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); act.renameSave(); } });
  },
  renameSave() { const t = $('#rn').value.replace(/\s+/g, ' ').trim(); if (t && t !== current().title) store.update(id, { title: t, renamed: true }); closeSheet(); },
  deleteOpen() { const it = id; closeSheet(); remove(it, () => goBack()); }
});
