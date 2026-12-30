// Every highlight and idea you have, together: search them, and export many at once.

import { $, esc, fold, plural, fmtDate, debounce } from '../util.js';
import * as store from '../store.js';
import { inOrder } from '../highlights.js';
import { withNotes, noteFiles, deliver, markExported } from '../export.js';
import { icons, spinner, setBar, setTab, toast, openSheet, closeSheet, button } from './shell.js';
import { act } from './act.js';
import { markRow, ideaRow, fullTextSwitch, wireSwitch } from './notes.js';

const STEP = 20, FEW = 4; // articles drawn at a time, and highlights shown of each
const at = { query: '', shown: STEP };
let watch = null, total = 0;

export function show() {
  setTab('highlights'); setBar({ title: 'Highlights', hand: true, main: true });
  $('#view').innerHTML = `<div class="wrap" style="padding-top:12px">
    <div class="find" id="find">${icons.search}<input id="hq" type="search" placeholder="Search highlights and notes" aria-label="Search highlights and notes" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"></div>
    <div id="out"></div><p class="hint found" id="found" role="status" hidden></p><div id="groups"></div><div id="more"></div></div>`;
  const q = $('#hq'); q.value = at.query;
  q.addEventListener('input', () => { at.query = q.value; at.shown = STEP; look(); });
  q.addEventListener('keydown', e => { if (e.key === 'Enter') q.blur(); });
  draw();
  watch = new IntersectionObserver(seen => { if (seen.some(s => s.isIntersecting) && at.shown < total) { at.shown += STEP; draw(); } }, { rootMargin: '900px' });
  watch.observe($('#more'));
}
export function leave() { watch?.disconnect(); watch = null; look.cancel(); }
export function changed() { if (watch) draw(); }
const look = debounce(() => { if (watch) draw(); }, 120);

const latest = a => Math.max(a.notedAt || 0, ...a.highlights.map(h => h.createdAt || 0), ...a.ideas.map(i => i.createdAt || 0));

function draw() {
  const all = withNotes(store.articles()).sort((a, b) => latest(b) - latest(a)), fresh = all.filter(store.notesChanged);
  const q = fold(at.query).split(/\s+/).filter(Boolean), has = (a, text) => { const l = fold(a.title + ' ' + a.site + ' ' + text); return q.every(w => l.includes(w)); };
  const groups = [];
  for (const a of all) {
    const marks = inOrder(a.highlights).filter(h => has(a, (h.quote || h.text) + ' ' + h.note)), ideas = a.ideas.filter(i => has(a, i.text)), note = a.note.trim() && has(a, a.note);
    if (marks.length || ideas.length || note) groups.push({ a, marks, ideas, note });
  }
  total = groups.length; const n = groups.reduce((s, g) => s + g.marks.length + g.ideas.length, 0);
  $('#find').hidden = !all.length;
  $('#found').hidden = !q.length; if (q.length) $('#found').textContent = total ? `${plural(n, 'passage')} in ${plural(total, 'article')}` : 'Nothing found with all of those words.';
  $('#out').innerHTML = !all.length || q.length ? '' : `<div class="callout">${icons.share}<p><b>${fresh.length ? `${plural(fresh.length, 'article')} with new notes` : 'Everything is exported'}</b>${fresh.length ? 'Not exported yet, or changed since.' : `${plural(all.length, 'article')} with notes in all.`}</p>
    <div class="row">${fresh.length ? button('exportNew', `Export new (${fresh.length})`, { cls: 'pri' }) : ''}${fresh.length < all.length ? button('exportAll', `Export all (${all.length})`) : ''}</div></div>`;
  $('#groups').innerHTML = groups.slice(0, at.shown).map(g => group(g, q.length > 0)).join('')
    || (all.length ? '' : '<div class="empty"><h2>No highlights yet</h2><p>Open an article and select a passage. A Highlight button appears, and what you mark is collected here.</p></div>');
}
function group({ a, marks, ideas, note }, found) {
  const few = found ? marks : marks.slice(0, FEW), rest = marks.length - few.length;
  return `<section class="group"><h2><a href="#/notes/${encodeURIComponent(a.id)}">${esc(a.title)}</a></h2>
    <p class="meta">${a.site ? `<span>${esc(a.site)}</span>` : ''}<span>${fmtDate(latest(a) || a.savedAt)}</span>${store.notesChanged(a) ? '<span class="new">New</span>' : ''}</p>
    ${note ? `<p class="n" style="margin:10px 0 0;white-space:pre-line">${esc(a.note.trim())}</p>` : ''}
    <ul class="qs">${ideas.map(i => ideaRow(a, i, { actions: false })).join('')}${few.map(h => markRow(a, h, { actions: false })).join('')}</ul>
    <p class="qa" style="margin-left:-10px"><a href="#/notes/${encodeURIComponent(a.id)}">${rest ? `${plural(rest, 'more highlight')}, notes and export` : 'Notes and export'}</a></p></section>`;
}

/* ================= many notes at once ================= */
let chosen = [];
function openExport(list) {
  chosen = list; const n = plural(list.length, 'note');
  wireSwitch(openSheet(`<h2>Export ${n}</h2><p class="hint">Each article becomes one Markdown note with your summary, ideas and highlights.</p>
    <div class="stack">${button('exportFiles', list.length > 1 ? 'A separate .md file for each' : 'As an .md file', { icon: icons.notes, cls: 'pri' })}${list.length > 1 ? button('exportOne', 'All together in one .md file', { icon: icons.copy }) : ''}</div>${fullTextSwitch()}`));
}
async function out(el, make) {
  const list = chosen; el.disabled = true; el.innerHTML = `${spinner}<span>Preparing…</span>`;
  try {
    const how = await deliver(await make(list)); closeSheet(); if (how === 'cancelled') return;
    await markExported(list); toast(`${plural(list.length, 'note')} ${how === 'shared' ? 'exported' : 'saved to your downloads'}`);
  } catch (e) { console.error(e); closeSheet(); toast("Couldn't export. Please try again.", { ms: 4000 }); }
}
Object.assign(act, {
  exportNew: () => openExport(withNotes(store.articles()).filter(store.notesChanged)),
  exportAll: () => openExport(withNotes(store.articles())),
  exportFiles: el => out(el, noteFiles),
  exportOne: el => out(el, async list => [{ name: `Capture highlights ${fmtDate(Date.now())}.md`.replace(/[\\/:]/g, '-'), text: (await noteFiles(list)).map(f => f.text.replace(/^---\n[\s\S]*?\n---\n+/, '')).join('\n---\n\n') }])
});
