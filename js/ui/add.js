// Saving: a link (or several at once), or text of your own.

import { $, esc, host, plural } from '../util.js';
import * as store from '../store.js';
import { saveLinks } from '../queue.js';
import { ENGINE } from '../extract/index.js';
import { fromPaste, firstLine } from '../extract/paste.js';
import { findUrls } from '../extract/url.js';
import { anchor, textOf } from '../highlights.js';
import { asProblem } from '../net.js';
import { icons, spinner, openSheet, closeSheet, toast, button, autoGrow } from './shell.js';
import { act, go } from './act.js';
import { showNew } from './library.js';

/* ================= links ================= */
export function openSave() {
  const box = openSheet(`<h2>Save</h2>
    <label class="f" for="al">Link</label>
    <textarea class="in one" id="al" rows="1" inputmode="url" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" placeholder="Paste a link" aria-describedby="ah" autofocus></textarea>
    <p class="hint" id="ah">An article, a YouTube video or a podcast episode. It is saved as soon as you paste it.</p>
    <p class="err" id="ae" role="alert"></p>
    <div class="row" style="margin-top:16px">${button('saveLink', 'Save', { cls: 'pri' })}${button('ownText', 'Text or file', { icon: icons.notes })}</div>`);
  const t = $('#al', box); autoGrow(t);
  t.addEventListener('input', () => { $('#ae').textContent = ''; });
  t.addEventListener('paste', () => setTimeout(() => {
    if (findUrls(t.value).length) saveTyped();
    else if (t.value.trim().length > 150) openText({ text: t.value }); // an article, not a link
  }));
  t.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); saveTyped(); } });
}
function saveTyped() {
  const t = $('#al'); if (!t) return;
  if (!findUrls(t.value).length) { $('#ae').textContent = t.value.trim() ? 'That is not a link. Links look like https://example.com/article.' : 'Paste or type a link first.'; return t.focus(); }
  const text = t.value; closeSheet(); save(text);
}
export async function save(text) {
  try {
    const { added, known } = await saveLinks(text), one = added[0] || known[0]; if (!one) return;
    if (added.length) showNew();
    if (added.length + known.length > 1) toast(added.length ? `${plural(added.length, 'link')} saved${known.length ? `, ${known.length} already here` : ''}` : 'These are already in your library');
    else toast(added.length ? 'Saved' : 'Already in your library', { action: { label: 'Open', run: () => go('#/read/' + encodeURIComponent(one.id)) } });
  } catch (e) { console.error(e); toast("Couldn't save. Is this device out of space?", { ms: 6000 }); }
}

/* ================= text ================= */
let draft = { id: '', title: '', text: '', html: '', file: '' }; // stays when the sheet is closed by accident

// With `id`: the text for an article that couldn't be downloaded
export function openText({ id = '', text = '' } = {}) {
  const a = id ? store.get(id) : null;
  if (text || draft.id !== id) draft = { id, title: '', text, html: '', file: '' };
  const box = openSheet(`<h2>${a ? 'Paste the text' : 'Text or file'}</h2>
    ${a ? '<p class="hint">Open the original, select the whole article, copy it, and paste it here. Formatting and pictures come along.</p>'
      : '<label class="f" for="tt">Title</label><input class="in" id="tt" autocomplete="off" placeholder="Optional">'}
    <label class="f" for="tx">Text</label><textarea class="in" id="tx" placeholder="${a ? 'Paste here' : 'Paste an article, a transcript, or write something yourself'}"${text ? '' : ' autofocus'}></textarea>
    <p class="hint" id="tk" hidden>Formatting and pictures are kept. If you edit the text here, only the words are.</p>
    <p class="err" id="te" role="alert"></p>
    <div class="row" style="margin-top:14px">${button('saveText', 'Save', { cls: 'pri' })}${button('pickFile', 'Choose a file', { icon: icons.open })}</div>
    <input id="tf" type="file" accept=".txt,.md,.markdown,.html,.htm,.srt,.vtt,text/plain,text/markdown,text/html" hidden>`);
  const t = $('#tx', box), name = $('#tt', box); t.value = draft.text; if (name) name.value = draft.title;
  t.style.maxHeight = '46vh'; autoGrow(t);
  const rich = () => { $('#tk').hidden = !draft.html; }; rich();
  name?.addEventListener('input', () => { draft.title = name.value; });
  let fresh = ''; // the formatted version of what is being pasted right now
  t.addEventListener('paste', e => {
    const html = e.clipboardData?.getData('text/html') || '', whole = !t.value.trim() || (t.selectionStart === 0 && t.selectionEnd === t.value.length);
    fresh = html && (whole ? html : draft.html && t.selectionStart === t.value.length ? draft.html + html : '');
  });
  t.addEventListener('input', () => { draft.text = t.value; draft.html = fresh; draft.file = ''; fresh = ''; $('#te').textContent = ''; rich(); });
  $('#tf', box).addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const text = await f.text().catch(() => ''); if (!text.trim() || /\u0000/.test(text.slice(0, 2000))) { $('#te').textContent = "Capture can't read that file. Text, Markdown, web pages and subtitles work."; return; }
    Object.assign(draft, { text, html: '', file: f.name, title: draft.title || f.name.replace(/\.\w+$/, '') });
    t.value = text; if (name) name.value = draft.title; t.dispatchEvent(new Event('input')); draft.file = f.name;
  });
}

async function saveText(el) {
  const d = draft, a = d.id ? store.get(d.id) : null, say = t => { const e = $('#te'); if (e) e.textContent = t; };
  if (!d.text.trim()) { say('There is no text here yet.'); return $('#tx').focus(); }
  const label = el.innerHTML; el.disabled = true; el.innerHTML = `${spinner}<span>Saving…</span>`;
  try {
    const r = await fromPaste(d, { url: a?.url || '', title: a?.title || d.title.trim() });
    const text = { words: r.words, excerpt: r.excerpt, status: 'ready', engine: ENGINE };
    draft = { id: '', title: '', text: '', html: '', file: '' }; closeSheet();
    if (a) {
      const list = a.highlights.length ? anchor(textOf(r.html), a.highlights) : a.highlights;
      await store.update(a.id, { ...text, excerpt: a.excerpt || r.excerpt, highlights: list, partial: undefined, problem: undefined, detail: undefined, tries: undefined, retryAt: undefined, refresh: undefined, pending: undefined, thumb: a.thumb || r.images[0] || '' }, { body: r });
      return toast('Saved');
    }
    const n = store.blankArticle({ ...text, source: 'manual', title: d.title.trim() || r.title || firstLine(d.text) || 'Untitled', author: r.author || '', url: r.url || '', site: r.site || host(r.url || ''), published: r.published || '', thumb: r.thumb || r.images[0] || '' });
    await store.add([n], [{ id: n.id, html: r.html, images: r.images }]); store.keepSafe();
    showNew(); toast('Saved'); go('#/read/' + encodeURIComponent(n.id));
  } catch (e) {
    console.warn(e); el.disabled = false; el.innerHTML = label;
    say(asProblem(e).code === 'empty' ? 'There is no readable text in this.' : "Couldn't save this text. Please try again.");
  }
}

Object.assign(act, {
  save: () => openSave(), saveLink: saveTyped, ownText: () => openText(), saveText,
  pasteText: el => openText({ id: el.dataset.id }), pickFile: () => $('#tf').click()
});

// On a computer: paste a link anywhere in the library
document.addEventListener('paste', e => {
  if (e.target.closest?.('input,textarea,[contenteditable]') || $('dialog[open]') || document.body.dataset.page !== 'library') return;
  const text = e.clipboardData?.getData('text/plain') || ''; if (findUrls(text).length) { e.preventDefault(); save(text); }
});
