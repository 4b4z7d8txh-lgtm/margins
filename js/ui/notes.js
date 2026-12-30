// One article's notes: your summary, ideas and highlights, and the ways to take them out of the app.

import { $, esc, fmtDate, debounce, plural, clock } from '../util.js';
import { S, saveSettings } from '../settings.js';
import * as store from '../store.js';
import { inOrder } from '../highlights.js';
import { noteFor, noteFiles, sendToObsidian, deliver, copyText, download, markExported } from '../export.js';
import { youtubeId } from '../extract/url.js';
import { icons, setBar, setTab, toast, openSheet, closeSheet, iconButton, button, autoGrow } from './shell.js';
import { act, goBack } from './act.js';
import { openHighlight, openIdea } from './reader.js';

let id = '';
const current = () => store.get(id);

export function show([wanted]) {
  id = wanted; setTab(''); const a = current();
  setBar({ left: iconButton('back', 'Back', icons.back), title: 'Notes', hand: true });
  if (!a) { $('#view').innerHTML = '<div class="empty"><h2>Not here any more</h2><p>This article was deleted.</p><div class="row"><a class="btn pri" href="#/">Back to the library</a></div></div>'; return; }
  $('#view').innerHTML = `<div class="wrap">
    <h1 class="note-h">${esc(a.title)}</h1><p class="meta">${a.site ? `<span>${esc(a.site)}</span>` : ''}<span>Saved ${fmtDate(a.savedAt)}</span><span id="when"></span></p>
    <h2 class="sec"><label for="sum">Summary</label></h2>
    <textarea class="in" id="sum" placeholder="In your own words: what is it about, and what do you take from it?"></textarea>
    <h2 class="sec">Ideas ${`<button type="button" class="mini" data-act="addIdea">Add an idea</button>`}</h2><ul class="qs" id="ideas"></ul>
    <h2 class="sec">Highlights</h2><ul class="qs" id="marks"></ul>
    <details class="more" id="peek" style="margin-top:22px"><summary>Preview the file</summary><pre class="md" tabindex="0"></pre></details>
    <div class="dock"><div class="row">${button('toObsidian', 'Obsidian', { cls: 'pri', icon: icons.open })}${button('shareNote', navigator.canShare && matchMedia('(pointer: coarse)').matches ? 'Share .md' : 'Save .md', { icon: icons.share })}${iconButton('moreExport', 'More ways to export', icons.more)}</div></div></div>`;
  const t = $('#sum'); t.value = a.note; autoGrow(t);
  t.addEventListener('input', () => saveNote(id, t.value)); t.addEventListener('blur', () => saveNote.flush());
  $('#peek').addEventListener('toggle', preview); lists();
}
export function leave() { saveNote.flush(); id = ''; }
export function changed(c) {
  if (!c.ids.includes(id)) return;
  const a = current(), t = $('#sum'); if (!a) return goBack();
  if (t && document.activeElement !== t && t.value !== a.note) { t.value = a.note; t.dispatchEvent(new Event('grow')); }
  lists(); preview();
}
const saveNote = (() => {
  let last = null;
  const write = () => { if (!last) return; const [aid, note] = last, a = store.get(aid); last = null; if (a && a.note !== note) store.update(aid, { note, notedAt: Date.now() }); };
  const later = debounce(write, 600), fn = (...x) => { last = x; later(); };
  fn.flush = () => { later.cancel(); write(); }; return fn;
})();
addEventListener('pagehide', () => saveNote.flush());
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNote.flush(); });

function lists() {
  const a = current(); if (!a) return;
  $('#when').textContent = !a.exportedAt || !store.hasNotes(a) ? '' : store.notesChanged(a) ? 'Changed since your last export' : `Exported ${fmtDate(a.exportedAt)}`;
  $('#ideas').innerHTML = a.ideas.map(i => ideaRow(a, i)).join('') || '<li class="hint">Thoughts of your own. The Idea button in the article adds them too.</li>';
  $('#marks').innerHTML = inOrder(a.highlights).map(h => markRow(a, h, { link: true })).join('') || '<li class="hint">Select a passage in the article to highlight it.</li>';
}
async function preview() {
  const box = $('#peek'), a = current(); if (!box?.open || !a) return;
  const md = await noteFor(a); if (id === a.id && $('#peek pre')) $('#peek pre').textContent = md;
}

/* ================= rows, also used on the Highlights page ================= */
const moment = (a, t) => (Number.isFinite(t) && youtubeId(a.url) ? `<a href="${esc(a.url)}&t=${Math.floor(t)}s" target="_blank" rel="noopener noreferrer" aria-label="Watch from ${clock(t)}">${clock(t)} ↗</a>` : '');
export function markRow(a, h, { actions = true } = {}) {
  const at = `data-id="${esc(h.id)}" data-article="${esc(a.id)}"`, quote = `<blockquote>${esc(h.quote || h.text)}</blockquote>`;
  return `<li>${h.orphan ? quote : `<a class="go" href="#/read/${encodeURIComponent(a.id)}/${encodeURIComponent(h.id)}">${quote}</a>`}${h.note ? `<p class="n">${esc(h.note)}</p>` : ''}
    ${actions ? `<div class="qa"><button type="button" data-act="editNote" ${at}>${h.note ? 'Edit note' : 'Add a note'}</button><button type="button" data-act="hlCopy" ${at}>Copy</button><button type="button" data-act="hlRemove" ${at}>Remove</button>${moment(a, h.t)}</div>` : ''}
    ${h.orphan ? '<p class="hint">Kept from an earlier copy. These words are no longer in the article.</p>' : ''}</li>`;
}
export function ideaRow(a, i, { actions = true } = {}) {
  return `<li><p class="idea">${icons.idea}<span>${esc(i.text)}</span></p>${actions ? `<div class="qa" style="margin-left:24px"><button type="button" data-act="editIdea" data-id="${esc(i.id)}" data-article="${esc(a.id)}">Edit</button>${moment(a, i.t)}</div>` : ''}</li>`;
}

/* ================= taking it out ================= */
const done = (a, how) => { if (how === 'cancelled') return; markExported([a]); if (how === 'downloaded') toast('Saved to your downloads'); };
function exportable() {
  saveNote.flush(); const a = current();
  return a;
}
export const fullTextSwitch = () => `<label class="switch"><span>Include the full text<small>The whole article goes below your notes</small></span><input type="checkbox" role="switch" data-set="fullText"${S.fullText ? ' checked' : ''}></label>`;
export const wireSwitch = (box, then = () => {}) => $('[data-set=fullText]', box)?.addEventListener('change', e => { saveSettings({ fullText: e.target.checked }); then(); });

Object.assign(act, {
  addIdea: () => openIdea(id), editIdea: el => openIdea(el.dataset.article, el.dataset.id), editNote: el => openHighlight(el.dataset.id, true, el.dataset.article),
  async toObsidian() {
    const a = exportable(); if (!a) return; const copied = await sendToObsidian(a);
    toast(copied ? 'Opening Obsidian. The note is on your clipboard too.' : 'Opening Obsidian…', { ms: 4000 });
  },
  async shareNote() { const a = exportable(); if (a) done(a, await deliver(await noteFiles([a]))); },
  moreExport() {
    const box = openSheet(`<h2>Export</h2><div class="stack">${button('copyNote', 'Copy as Markdown', { icon: icons.copy })}${button('downloadNote', 'Download the .md file', { icon: icons.download })}</div>${fullTextSwitch()}`);
    wireSwitch(box, preview);
  },
  async copyNote() { const a = exportable(), ok = await copyText(await noteFor(a)); closeSheet(); if (ok) markExported([a]); toast(ok ? `Copied ${plural(a.highlights.length, 'highlight')} as Markdown` : "Couldn't copy"); },
  async downloadNote() { const a = exportable(), [f] = await noteFiles([a]); closeSheet(); download(f.name, f.text); done(a, 'downloaded'); }
});
