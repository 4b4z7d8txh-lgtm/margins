/* Margins — save, read clean, highlight, export to Obsidian.
   Everything is stored on the phone (IndexedDB). No account, no server of its own. */
{
'use strict';

/* ================= helpers ================= */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const fmtDate = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
const mins = w => Math.max(1, Math.round((w || 0) / 230));
const I = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z"/></svg>',
  archive: '<svg viewBox="0 0 24 24"><path d="M3 5h18v4H3z M5 9v10h14V9 M10 13h4"/></svg>',
  unarchive: '<svg viewBox="0 0 24 24"><path d="M3 5h18v4H3z M5 9v10h14V9 M12 18v-6 M9.5 14.5L12 12l2.5 2.5"/></svg>',
  notes: '<svg viewBox="0 0 24 24"><path d="M4 20h7 M14.5 4.5l5 5L10 19H5v-5z"/></svg>',
  aa: '<svg viewBox="0 0 24 24"><path d="M3 18l5-12 5 12 M4.8 14h6.4 M15 18v-5.5a2.5 2.5 0 0 1 5 0V18 M20 15h-3a2 2 0 0 0 0 3h3"/></svg>',
  restore: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7 M4 4v4.5h4.5"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>'
};

let toastT;
function toast(msg, ms = 2200, action) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('act', !!action);
  if (action) { const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { t.classList.remove('show'); action.fn(); }; t.appendChild(b); }
  t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}

/* ================= settings ================= */
const DEFAULTS = { theme: 'auto', font: 'serif', size: 19, vault: '', folder: '9. Inbox', tags: 'reading, highlights', overwrite: true, jinaKey: '' };
let S = { ...DEFAULTS };
try { S = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('margins.settings') || '{}') }; } catch {}
function saveSettings() { try { localStorage.setItem('margins.settings', JSON.stringify(S)); } catch {} applyLook(); }
function applyLook() {
  document.documentElement.dataset.theme = S.theme;
  document.documentElement.style.setProperty('--rsize', S.size + 'px');
  document.documentElement.style.setProperty('--rfont', S.font === 'sans' ? 'var(--sans)' : 'var(--serif)');
  // keep the iOS status bar tint in step with the chosen theme (auto keeps the two media-query tags)
  const fixed = { light: '#f6f1e7', sepia: '#f4ecd8', dark: '#161514' }[S.theme];
  document.querySelectorAll('meta[name=theme-color]').forEach((m, i) => {
    if (!m.dataset.media) m.dataset.media = m.getAttribute('media') || '';
    if (!m.dataset.color) m.dataset.color = m.content;
    if (fixed) { m.content = fixed; m.removeAttribute('media'); }
    else { m.content = m.dataset.color; if (m.dataset.media) m.setAttribute('media', m.dataset.media); }
  });
}
applyLook();

/* ================= storage (IndexedDB) ================= */
let db;
const openDB = () => new Promise((res, rej) => {
  const r = indexedDB.open('margins', 1);
  r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('articles')) d.createObjectStore('articles', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const req = (mode, fn) => new Promise((res, rej) => {
  const t = db.transaction('articles', mode); const r = fn(t.objectStore('articles'));
  t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error);
});
const dbAll = () => req('readonly', s => s.getAll());
const dbGet = id => req('readonly', s => s.get(id));
const dbPut = a => req('readwrite', s => s.put(a));
const dbDel = id => req('readwrite', s => s.delete(id));

/* ================= article extraction ================= */
DOMPurify.addHook('uponSanitizeElement', n => { // drop images together with their captions
  if (n.tagName === 'FIGURE' && n.parentNode) n.parentNode.removeChild(n);
});
DOMPurify.addHook('afterSanitizeAttributes', n => {
  if (n.tagName === 'A') { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
  if (n.tagName === 'IMG') n.setAttribute('loading', 'lazy');
});
const clean = html => DOMPurify.sanitize(html, {
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'script', 'noscript', 'svg', 'select', 'textarea',
    'img', 'picture', 'source', 'video', 'audio', 'figure'], // text-only reader: no images or media
  FORBID_ATTR: ['style', 'class', 'id', 'width', 'height', 'align', 'color', 'bgcolor']
});

function fetchT(url, opts = {}, ms = 25000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  return fetch(url, { ...opts, signal: c.signal }).finally(() => clearTimeout(t));
}

// 0) Substack: ask Substack's own API for just the post body (no comments, no subscribe boxes)
// Handles name.substack.com/p/slug, custom domains (…/p/slug), open.substack.com/pub/name/p/slug share links
// and the Substack app's substack.com/home/post/p-123456 (or /@name/p-123456) links.
function substackPost(url) {
  try {
    const u = new URL(url);
    let origin = u.origin, m;
    if (/(^|\.)substack\.com$/.test(u.hostname) && (m = u.pathname.match(/\/p-(\d+)(?:[/?#]|$)/)))
      return { api: 'https://substack.com/api/v1/posts/by-id/' + m[1], url: u.origin + u.pathname };
    if (u.hostname === 'open.substack.com' && (m = u.pathname.match(/^\/pub\/([^/]+)\/p\/([^/?#]+)/)))
      return { origin: 'https://' + m[1] + '.substack.com', slug: m[2], url: 'https://' + m[1] + '.substack.com/p/' + m[2] };
    if ((m = u.pathname.match(/^\/p\/([^/?#]+)/))) return { origin, slug: m[1], url: origin + '/p/' + m[1] };
  } catch {}
  return null;
}
const isSubstack = url => { try { return /(^|\.)substack\.com$/.test(new URL(url).hostname); } catch { return false; } };
const SUBSTACK_JUNK = ['.captioned-image-container', '.image-gallery-embed', '.subscription-widget-wrap', '.subscription-widget-wrap-editor', '.subscribe-widget', '.button-wrapper',
  '.captioned-button-wrap', '.share-dialog', '.post-ufi', '.embedded-post-wrap', '.digest-post-embed', '.paywall',
  '.paywall-jump', '.image-link-expand', '.comments-section', '.comment-list', '.post-footer', '.subscribe-footer',
  '[data-component-name="SubscribeWidgetToDOM"]', '[data-component-name="ButtonCreateButton"]',
  '[data-component-name="DigestPostEmbed"]', '[data-component-name="EmbeddedPostToDOM"]'];
function stripSubstackJunk(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(SUBSTACK_JUNK.join(',')).forEach(n => n.remove());
  return doc.body.innerHTML;
}
async function viaSubstack(url) {
  const p = substackPost(url); if (!p) throw new Error('not a Substack post link');
  const api = p.api || p.origin + '/api/v1/posts/' + encodeURIComponent(p.slug);
  // try Substack directly and every proxy at once; the first good answer wins
  const tries = [u => u, ...PROXIES].map(async mk => {
    const r = await fetchT(mk(api), {}, 12000); if (!r.ok) throw new Error('HTTP ' + r.status);
    let j = await r.json(); j = j && j.post ? j.post : j;
    if (!j || !j.body_html) throw new Error('no body'); return j;
  });
  let j;
  try { j = await Promise.any(tries); }
  catch (e) { throw new Error('Substack API: ' + ((e.errors || [e]).map(x => x.message).join(', '))); }
  const html = stripSubstackJunk(j.body_html);
  if (new DOMParser().parseFromString(html, 'text/html').body.textContent.replace(/\s+/g, ' ').length < 300)
    throw new Error('Substack API returned too little text (paywalled?)');
  const subtitle = j.subtitle ? '<p><em>' + esc(j.subtitle) + '</em></p>' : '';
  return {
    title: j.title, html: subtitle + html, url: j.canonical_url || p.url, excerpt: j.subtitle || j.description || '',
    author: (j.publishedBylines || []).map(b => b.name).filter(Boolean).join(', '),
    site: (j.publishedBylines && j.publishedBylines[0] && j.publishedBylines[0].publicationUsers &&
      ((j.publishedBylines[0].publicationUsers[0] || {}).publication || {}).name) || '',
    published: j.post_date || ''
  };
}

// 1) Jina Reader: a free service that turns any page into clean Markdown (works from a phone, no CORS issues)
async function viaJina(url, substack) {
  const headers = { Accept: 'application/json' };
  if (S.jinaKey) headers.Authorization = 'Bearer ' + S.jinaKey.trim();
  headers['X-Retain-Images'] = 'none';
  if (substack) { // only the article body, never the comments or subscribe boxes
    headers['X-Target-Selector'] = '.available-content';
    headers['X-Remove-Selector'] = SUBSTACK_JUNK.join(', ');
  }
  const r = await fetchT('https://r.jina.ai/' + url, { headers });
  if (!r.ok) throw new Error('reader service HTTP ' + r.status);
  const raw = await r.text();
  let d;
  try { const j = JSON.parse(raw); d = j.data || j; }
  catch { // plain-text answer: "Title: …\nURL Source: …\nMarkdown Content:\n…"
    const m = raw.match(/Markdown Content:\s*([\s\S]*)$/);
    d = { title: (raw.match(/^Title:\s*(.*)$/m) || [])[1], url: (raw.match(/^URL Source:\s*(.*)$/m) || [])[1], content: m ? m[1] : raw };
  }
  if (!d.content || d.content.replace(/\s+/g, ' ').length < 300) throw new Error('reader service returned too little text');
  return { title: d.title, html: marked.parse(d.content, { gfm: true }), excerpt: d.description || '', url: d.url || url, published: d.publishedTime || '' };
}

// 2) Fallback: fetch the raw page through a public CORS proxy and run Mozilla Readability (Firefox Reader View) on it
const PROXIES = [
  u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
  u => 'https://corsproxy.io/?url=' + encodeURIComponent(u),
  u => 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u)
];
function parseHtml(htmlText, url) {
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  const base = doc.createElement('base'); base.href = url; doc.head.prepend(base);
  const body = doc.querySelector('.available-content'); // Substack: keep the post body only
  if (body) { doc.querySelectorAll(SUBSTACK_JUNK.join(',')).forEach(n => n.remove()); doc.body.replaceChildren(body); }
  const art = new Readability(doc, { charThreshold: 300 }).parse();
  if (!art || !art.content || (art.textContent || '').length < 300) throw new Error('no readable article found');
  return { title: art.title, html: art.content, author: art.byline || '', site: art.siteName || '', excerpt: art.excerpt || '', published: art.publishedTime || '' };
}
async function viaProxy(url, mk) {
  const r = await fetchT(mk(url), {}, 20000);
  if (!r.ok) throw new Error('proxy HTTP ' + r.status);
  return parseHtml(await r.text(), url);
}

async function fetchArticle(url) {
  const errs = [];
  const sub = isSubstack(url) || !!substackPost(url);
  if (substackPost(url)) { try { return await viaSubstack(url); } catch (e) { errs.push(e.message); } }
  if (sub) { try { return await viaJina(url, true); } catch (e) { errs.push(e.message); } }
  try { return await viaJina(url); } catch (e) { errs.push(e.message); } // plain read (also when the Substack selectors don't match)
  for (const p of PROXIES) { try { return await viaProxy(url, p); } catch (e) { errs.push(e.message); } }
  throw new Error(errs.join(' · '));
}

function makeArticle({ title, html, author, site, excerpt, url, published, source = 'web' }) {
  const box = document.createElement('div'); box.innerHTML = clean(html || '');
  const t = (title || '').trim();
  // drop a leading heading that repeats the title
  const first = box.firstElementChild;
  if (first && /^H[1-3]$/.test(first.tagName) && first.textContent.trim().toLowerCase() === t.toLowerCase()) first.remove();
  const text = box.textContent.replace(/\s+/g, ' ').trim();
  return {
    id: uid(), url: url || '', title: t || (url ? host(url) : 'Untitled'), author: (author || '').trim(),
    site: site || host(url), excerpt: (excerpt || text.slice(0, 220)).trim(), html: box.innerHTML,
    words: text ? text.split(' ').length : 0, published, source,
    savedAt: Date.now(), archived: false, starred: false, progress: 0, note: '', highlights: []
  };
}

function findUrl(s) {
  if (!s) return '';
  const m = String(s).match(/https?:\/\/[^\s<>"']+/i);
  if (m) return m[0].replace(/[).,;]+$/, '');
  const t = String(s).trim();
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t)) return 'https://' + t;
  return '';
}

/* ================= router & views ================= */
const view = $('#view');
let filter = 'unread', query = '', current = null;

function setBar(left, title, right, plain) { $('#barLeft').innerHTML = left || ''; $('#barTitle').textContent = title || ''; $('#barTitle').classList.toggle('plain', !!plain); $('#barTitle').classList.toggle('brand', title === 'm.'); $('#barRight').innerHTML = right || ''; }
function setTab(name) { document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === name)); }
const go = h => { if (location.hash === h) render(); else location.hash = h; };

async function render() {
  hideHlBar(); stopReaderTracking();
  const h = location.hash || '#/';
  const parts = h.slice(2).split('/');
  document.body.classList.toggle('reading', parts[0] === 'read' || parts[0] === 'notes');
  $('#fab')?.remove();
  if (parts[0] === 'read') return renderReader(parts[1], parts[2]);
  if (parts[0] === 'notes') return renderNotes(parts[1]);
  if (parts[0] === 'highlights') return renderHighlights();
  if (parts[0] === 'settings') return renderSettings();
  return renderLibrary();
}

/* ---------- Library ---------- */
async function renderLibrary() {
  setTab('library'); current = null;
  setBar('', 'm.', `<button class="ib" data-act="add" aria-label="Save a link">${I.plus}</button>`);
  const every = (await dbAll()).sort((a, b) => b.savedAt - a.savedAt);
  const all = every.filter(a => !a.deletedAt), bin = every.filter(a => a.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
  const list = filter === 'deleted' ? bin : all.filter(a => filter === 'all' || (filter === 'unread' && !a.archived) || (filter === 'starred' && a.starred) || (filter === 'archive' && a.archived));
  const counts = { unread: all.filter(a => !a.archived).length, starred: all.filter(a => a.starred).length, archive: all.filter(a => a.archived).length, all: all.length, deleted: bin.length };
  const segs = [['unread', 'Unread'], ['starred', 'Starred'], ['archive', 'Archive'], ['all', 'All'], ['deleted', 'Deleted']];
  view.innerHTML = `<div class="wrap">
    <div class="seg">${segs.map(([k, l]) => `<button data-act="filter" data-v="${k}" class="${filter === k ? 'on' : ''}">${l} · ${counts[k]}</button>`).join('')}</div>
    ${filter === 'deleted' ? `<div class="binbar"><p class="hint">Articles here are deleted for good ${KEEP_DAYS} days after you delete them. Tap one to restore it.</p>${bin.length ? '<button class="btn danger" data-act="emptyBin">Empty now</button>' : ''}</div>` : ''}
    ${(filter === 'deleted' ? bin : all).length ? `<input class="search" id="q" type="search" placeholder="Search saved articles" value="${esc(query)}" autocomplete="off">` : ''}
    ${list.length ? `<ul class="list">${list.map(itemHtml).join('')}</ul>` : filter === 'deleted' ? '<div class="empty"><h2>Nothing in Deleted</h2><p>Articles you delete wait here for ' + KEEP_DAYS + ' days.</p></div>' : emptyHtml(all.length)}
  </div>`;
  const on = view.querySelector('.seg .on'); if (on) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  const fab = document.createElement('button');
  fab.id = 'fab'; fab.className = 'fab'; fab.dataset.act = 'add'; fab.innerHTML = I.plus + '<span>Save</span>';
  document.body.appendChild(fab);
  const qi = $('#q');
  if (qi) qi.oninput = () => { query = qi.value; const q = query.toLowerCase(); document.querySelectorAll('.item').forEach(li => li.hidden = q && !li.dataset.s.includes(q)); };
}
function itemHtml(a) {
  const n = a.highlights.length;
  const key = (a.title + ' ' + a.site + ' ' + a.excerpt + ' ' + a.author).toLowerCase();
  const q = query.toLowerCase();
  return `<li class="item" data-id="${a.id}" data-s="${esc(key)}"${q && !key.includes(q) ? ' hidden' : ''}>
    <button class="swdel${a.deletedAt ? ' forever' : ''}" data-act="delItem" data-id="${a.id}" tabindex="-1">${a.deletedAt ? 'Delete<br>forever' : 'Delete'}</button>
    <div class="slide">
    <a class="open" href="#/read/${a.id}"${a.deletedAt ? ` data-act="itemMenu" data-id="${a.id}"` : ''}>
      <h3>${esc(a.title)}</h3>
      <p>${esc(a.excerpt)}</p>
      <div class="meta"><span>${esc(a.site || 'Note')}</span><span>${mins(a.words)} min</span><span>${fmtDate(a.savedAt)}</span>${n ? `<span class="hlc">${n} highlight${n > 1 ? 's' : ''}</span>` : ''}${a.html ? '' : '<span>· not downloaded</span>'}${a.deletedAt ? `<span class="left">${daysLeftText(a)}</span>` : ''}</div>
      ${a.progress > 0.02 ? `<div class="prog"><i style="width:${Math.round(a.progress * 100)}%"></i></div>` : ''}
    </a>
    <div class="acts">${a.deletedAt ? `
      <button class="ib" data-act="itemRestore" data-id="${a.id}" aria-label="Restore">${I.restore}</button>` : `
      <button class="ib ${a.starred ? 'on' : ''}" data-act="star" data-id="${a.id}" aria-label="${a.starred ? 'Unstar' : 'Star'}">${I.star}</button>
      <button class="ib" data-act="archive" data-id="${a.id}" aria-label="${a.archived ? 'Move to unread' : 'Archive'}">${a.archived ? I.unarchive : I.archive}</button>`}
    </div></div></li>`;
}
function emptyHtml(any) {
  if (any) return `<div class="empty"><h2>Nothing here</h2><p>No articles in this list yet.</p></div>`;
  return `<div class="empty"><h2>Your reading list is empty</h2>
    <p>Tap <b>Save</b> and paste a link. On Android you can also share straight from Chrome to Margins once it's installed.</p>
    <p><button class="btn pri" data-act="add">Save your first article</button></p></div>`;
}

/* ---------- Reader ---------- */
let progTimer, onScroll;
function stopReaderTracking() { if (onScroll) window.removeEventListener('scroll', onScroll); onScroll = null; $('#readprog')?.remove(); }

async function renderReader(id, jumpTo) {
  setTab('');
  const a = await dbGet(id);
  if (!a) return go('#/');
  current = a;
  const n = a.highlights.length;
  setBar(`<a class="ib" href="#/" aria-label="Back">${I.back}</a>`, a.site || '',
    `<button class="ib" data-act="display" aria-label="Text settings">${I.aa}</button>
     <button class="ib ${a.starred ? 'on' : ''}" data-act="star" data-id="${a.id}" aria-label="Star">${I.star}</button>
     <a class="ib" href="#/notes/${a.id}" aria-label="Highlights and export">${I.notes}${n ? `<span class="badge">${n}</span>` : ''}</a>
     <button class="ib" data-act="more" aria-label="More">${I.more}</button>`, true);
  const kick = [a.site && `<span>${esc(a.site)}</span>`, a.words && `<span>${mins(a.words)} min read</span>`,
    a.url && `<a href="${esc(a.url)}" target="_blank" rel="noopener">Original ↗</a>`].filter(Boolean).join('');
  view.innerHTML = `<article class="reader">
    <div class="kicker">${kick}</div>
    <h1>${esc(a.title)}</h1>
    ${a.author ? `<p class="by">${esc(a.author)}</p>` : '<div style="height:14px"></div>'}
    ${a.html ? '<div id="content"></div>' : `<div class="empty" style="padding:24px 0"><h2>Not downloaded yet</h2>
      <p>The article text couldn't be fetched when it was saved (often a paywall or a site that blocks readers).</p>
      <div class="row"><button class="btn pri" data-act="refetch">Try again</button><button class="btn" data-act="pasteInto">Paste the text</button></div></div>`}
    <div class="endbar">
      <button class="btn" data-act="archive" data-id="${a.id}">${a.archived ? 'Move to unread' : 'Archive'}</button>
      <a class="btn pri" href="#/notes/${a.id}">Highlights &amp; export${n ? ` (${n})` : ''}</a>
    </div></article>`;
  if (a.html) renderContent();
  // reading progress
  const bar = document.createElement('div'); bar.id = 'readprog'; document.body.appendChild(bar);
  const max = () => Math.max(1, document.documentElement.scrollHeight - innerHeight);
  onScroll = () => {
    const f = Math.min(1, scrollY / max()); bar.style.width = (f * 100) + '%';
    clearTimeout(progTimer);
    progTimer = setTimeout(() => { if (current && current.id === a.id) { current.progress = f; dbPut(current); } }, 600);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  if (jumpTo) {
    const m = document.querySelector(`mark.hl[data-id="${CSS.escape(jumpTo)}"]`);
    if (m) { m.scrollIntoView({ block: 'center' }); m.classList.add('flash'); setTimeout(() => m.classList.remove('flash'), 1600); }
  } else {
    requestAnimationFrame(() => window.scrollTo(0, (a.progress > 0.98 ? 0 : a.progress) * max()));
  }
}

function renderContent() {
  const root = $('#content'); if (!root || !current) return;
  root.innerHTML = current.html;
  if (applyHighlights(root, current.highlights)) dbPut(current);
}

/* ================= highlighting ================= */
function textNodes(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const out = []; let n;
  while ((n = w.nextNode())) out.push(n);
  return out;
}
const fullText = root => textNodes(root).map(n => n.data).join('');
function offsetOf(root, node, off) {
  const r = document.createRange(); r.selectNodeContents(root); r.setEnd(node, off); return r.toString().length;
}
function rangeFromOffsets(root, start, end) {
  const r = document.createRange(); let pos = 0, started = false;
  for (const n of textNodes(root)) {
    const len = n.data.length;
    if (!started && start <= pos + len) { r.setStart(n, start - pos); started = true; }
    if (started && end <= pos + len) { r.setEnd(n, end - pos); return r; }
    pos += len;
  }
  r.setEnd(root, root.childNodes.length); return r;
}
// Text of a range with paragraph breaks kept (for the exported quote)
function quoteOf(range) {
  const d = document.createElement('div'); d.appendChild(range.cloneContents());
  d.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  d.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,blockquote,div,pre,tr,figure,figcaption,dd,dt').forEach(el => el.append('\n\n'));
  return d.textContent.replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function applyHighlights(root, hls) {
  const full = fullText(root); let changed = false;
  for (const h of hls) {
    h.orphan = false;
    if (full.slice(h.start, h.end) !== h.text) { // content changed (e.g. re-downloaded): re-anchor by text
      const i = full.indexOf(h.text);
      if (i >= 0) { h.start = i; h.end = i + h.text.length; changed = true; } else h.orphan = true;
    }
  }
  hls.filter(h => !h.orphan).sort((x, y) => x.start - y.start).forEach(h => wrap(root, h));
  return changed;
}
const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|FIGURE|FIGCAPTION|TABLE|THEAD|TBODY|TR|TD|TH|HR|SECTION|ARTICLE|HEADER|FOOTER|DL|DT|DD|ASIDE|IMG|PICTURE)$/;
const BLOCKY = /^(TABLE|TBODY|THEAD|TR|UL|OL|DL)$/;
function wrap(root, h) {
  let pos = 0;
  for (const n of textNodes(root)) {
    const len = n.data.length, ns = pos; pos += len;
    if (pos <= h.start) continue;
    if (ns >= h.end) break;
    const s = Math.max(h.start - ns, 0), e = Math.min(h.end - ns, len);
    if (e <= s) continue;
    if (!n.data.trim() && (BLOCKY.test(n.parentNode.nodeName) || BLOCK.test(n.previousSibling?.nodeName || '') || BLOCK.test(n.nextSibling?.nodeName || ''))) continue; // whitespace between blocks
    let t = n; if (e < len) t.splitText(e); if (s > 0) t = t.splitText(s);
    const m = document.createElement('mark'); m.className = 'hl' + (h.note ? ' has-note' : ''); m.dataset.id = h.id;
    t.parentNode.insertBefore(m, t); m.appendChild(t);
  }
}

// selection → floating "Highlight" bar
let lastRange = null, pressing = false, hideT;
const hlbar = $('#hlbar');
function hideHlBar() { hlbar.hidden = true; lastRange = null; }
document.addEventListener('selectionchange', () => {
  const root = $('#content'); const sel = getSelection();
  if (root && sel.rangeCount && !sel.isCollapsed && root.contains(sel.getRangeAt(0).commonAncestorContainer) && sel.toString().trim()) {
    clearTimeout(hideT); lastRange = sel.getRangeAt(0).cloneRange(); hlbar.hidden = false;
  } else if (!pressing) {
    clearTimeout(hideT); hideT = setTimeout(() => { if (!pressing) hideHlBar(); }, 450);
  }
});
hlbar.addEventListener('pointerdown', e => { pressing = true; e.preventDefault(); });
hlbar.addEventListener('pointerup', () => setTimeout(() => { pressing = false; }, 400));
$('#hlDo').onclick = () => createHighlight(false);
$('#hlNote').onclick = () => createHighlight(true);

async function createHighlight(withNote) {
  const root = $('#content'), r = lastRange;
  pressing = false;
  if (!root || !r || !current) return hideHlBar();
  let start = offsetOf(root, r.startContainer, r.startOffset), end = offsetOf(root, r.endContainer, r.endOffset);
  const full = fullText(root);
  while (start < end && /\s/.test(full[start])) start++;
  while (end > start && /\s/.test(full[end - 1])) end--;
  if (end <= start) return hideHlBar();
  let note = []; const keep = [];
  for (const h of current.highlights) { // merge with any overlapping highlight
    if (!h.orphan && h.end > start && h.start < end) { start = Math.min(start, h.start); end = Math.max(end, h.end); if (h.note) note.push(h.note); }
    else keep.push(h);
  }
  const h = { id: uid(), start, end, text: full.slice(start, end), quote: quoteOf(rangeFromOffsets(root, start, end)), note: note.join('\n\n'), createdAt: Date.now() };
  current.highlights = [...keep, h];
  await dbPut(current);
  getSelection().removeAllRanges(); hideHlBar();
  renderContent(); refreshBadge();
  if (withNote) openHighlight(h.id, true); else toast('Highlighted');
}
function refreshBadge() {
  const a = document.querySelector('#barRight a[href^="#/notes/"]'); if (!a || !current) return;
  const n = current.highlights.length; a.innerHTML = I.notes + (n ? `<span class="badge">${n}</span>` : '');
}

// tap an existing highlight → note / delete
view.addEventListener('click', e => {
  const m = e.target.closest('mark.hl');
  if (m && getSelection().isCollapsed && !e.target.closest('a')) openHighlight(m.dataset.id);
});

/* ================= bottom sheet ================= */
function openSheet(html) {
  $('#sheet').innerHTML = '<div class="grab"></div>' + html;
  $('#sheet').hidden = false; $('#scrim').hidden = false; $('#toast').classList.remove('show');
}
function closeSheet() { $('#sheet').hidden = true; $('#scrim').hidden = true; $('#sheet').innerHTML = ''; }
$('#scrim').onclick = closeSheet;
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

function openHighlight(hid, focusNote) {
  const h = current?.highlights.find(x => x.id === hid); if (!h) return;
  openSheet(`<h2>Highlight</h2><blockquote>${esc(h.quote || h.text)}</blockquote>
    <label class="f" for="hn">Your note</label>
    <textarea class="in" id="hn" placeholder="Why does this resonate?">${esc(h.note)}</textarea>
    <div class="row" style="margin-top:12px">
      <button class="btn pri" data-act="hlSave" data-id="${h.id}">Save note</button>
      <button class="btn" data-act="hlCopy" data-id="${h.id}">Copy</button>
      <button class="btn danger" data-act="hlDel" data-id="${h.id}">Remove</button>
    </div>`);
  if (focusNote) setTimeout(() => $('#hn')?.focus(), 250);
}

function openAdd(prefill = '', autoGo = false) {
  openSheet(`<h2>Save to read later</h2>
    <div class="opts" style="margin-top:10px"><button class="on" data-act="addMode" data-v="link">Link</button><button data-act="addMode" data-v="text">Text or file</button></div>
    <div id="mLink">
      <label class="f" for="au">Article link</label>
      <input class="in" id="au" type="url" inputmode="url" placeholder="https://…" value="${esc(prefill)}" autocomplete="off">
      <div class="row" style="margin-top:12px">
        <button class="btn pri wide" data-act="saveLink" id="ag">Save</button>
      </div>
      <p class="hint" id="aerr"></p>
    </div>
    <div id="mText" hidden>
      <label class="f" for="at">Title</label><input class="in" id="at" placeholder="e.g. Chapter 3 notes">
      <label class="f" for="as">Source (optional)</label><input class="in" id="as" placeholder="Book, PDF, link…">
      <label class="f" for="ax">Text</label><textarea class="in" id="ax" style="min-height:180px" placeholder="Paste text or Markdown"></textarea>
      <p class="hint">Or load a .md, .txt or .html file: <input type="file" id="af" accept=".md,.markdown,.txt,.html,.htm,text/*"></p>
      <button class="btn pri wide" style="margin-top:12px" data-act="saveText">Save</button>
    </div>`);
  const af = $('#af');
  af.onchange = async () => {
    const f = af.files[0]; if (!f) return;
    $('#ax').value = await f.text(); if (!$('#at').value) $('#at').value = f.name.replace(/\.[^.]+$/, '');
  };
  // a link pasted into the box saves straight away
  $('#au').addEventListener('paste', e => {
    const u = findUrl(e.clipboardData?.getData('text') || '');
    if (u) { e.preventDefault(); $('#au').value = u; saveLink(u); }
  });
  if (autoGo && prefill) saveLink(prefill);
  else if (!autoGo) setTimeout(() => $('#au')?.focus(), 250);
}
// Read a link from the clipboard as part of the tap on Save. Browsers only allow this during a tap,
// and iPhone always shows its own small "Paste" bubble to confirm — that bubble is the only extra tap.
async function pasteFromClipboard() {
  if (!navigator.clipboard?.readText) return false;
  try {
    const u = findUrl(await navigator.clipboard.readText());
    if (!u || !$('#au') || $('#mLink').hidden) return false;
    $('#au').value = u; saveLink(u); return true;
  } catch { return false; } // bubble dismissed or not allowed: just type or paste in the box
}

async function saveLink(raw) {
  const url = findUrl(raw);
  const err = $('#aerr'), btn = $('#ag');
  if (!url) { if (err) err.textContent = "That doesn't look like a web link."; return; }
  const dup = (await dbAll()).find(a => a.url === url);
  if (dup) {
    closeSheet();
    if (dup.deletedAt) { delete dup.deletedAt; await dbPut(dup); toast('Restored from Deleted'); }
    else toast('Already in your list');
    return go('#/read/' + dup.id);
  }
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Fetching…'; }
  if (err) err.textContent = '';
  try {
    const r = await fetchArticle(url);
    const a = makeArticle({ ...r, url: url });
    await dbPut(a); persist();
    closeSheet(); toast('Saved: ' + a.title.slice(0, 40));
    if ((location.hash || '#/') === '#/') render(); else go('#/');
  } catch (e) {
    console.warn(e);
    if (btn) { btn.disabled = false; btn.textContent = 'Try again'; }
    if (err) err.innerHTML = `Couldn't get the article text (it may be paywalled or block readers).<br>
      <span class="row" style="margin-top:10px"><button class="btn" data-act="saveBare">Save link anyway</button><button class="btn" data-act="addMode" data-v="text">Paste text instead</button></span>`;
  }
}

function persist() { try { navigator.storage?.persist?.(); } catch {} }

/* ---------- Notes / export for one article ---------- */
async function renderNotes(id) {
  setTab('');
  const a = await dbGet(id); if (!a) return go('#/');
  current = a;
  setBar(`<a class="ib" href="#/read/${a.id}" aria-label="Back to article">${I.back}</a>`, 'Highlights', '');
  const hs = sorted(a);
  view.innerHTML = `<div class="wrap">
    <h1 class="note-h">${esc(a.title)}</h1>
    <div class="meta" style="margin-bottom:6px"><span>${esc(a.site || '')}</span><span>${hs.length} highlight${hs.length === 1 ? '' : 's'}</span></div>
    <label class="f" for="an">Your summary / thoughts (optional, goes at the top of the note)</label>
    <textarea class="in" id="an" placeholder="Main takeaways…">${esc(a.note)}</textarea>
    ${hs.length ? `<ul class="qs">${hs.map(h => `<li>
        <blockquote>${esc(h.quote || h.text).replace(/\n/g, '<br>')}</blockquote>
        ${h.note ? `<p class="n">${esc(h.note).replace(/\n/g, '<br>')}</p>` : ''}
        <div class="qa"><a href="#/read/${a.id}/${h.id}">Show in article</a><button data-act="hlEdit" data-id="${h.id}">${h.note ? 'Edit note' : 'Add note'}</button><button data-act="hlDel" data-id="${h.id}">Remove</button>${h.orphan ? '<span class="hint">(text no longer found in article)</span>' : ''}</div>
      </li>`).join('')}</ul>`
      : `<div class="empty"><h2>No highlights yet</h2><p>In the article, select some text and tap <b>Highlight</b>.</p></div>`}
    <details><summary>Preview Markdown</summary><pre class="md" id="mdp"></pre></details>
    <div class="sticky-acts">
      <div class="row">
        <button class="btn pri" data-act="toObsidian">Send to Obsidian</button>
        <button class="btn" data-act="shareMd">Share .md file</button>
      </div>
      <div class="row" style="margin-top:8px">
        <button class="btn" data-act="copyMd">Copy Markdown</button>
        <button class="btn" data-act="downloadMd">Download .md</button>
      </div>
    </div></div>`;
  const an = $('#an');
  an.oninput = () => { clearTimeout(an.t); an.t = setTimeout(() => { a.note = an.value; dbPut(a); $('#mdp').textContent = buildMd(a); }, 400); };
  $('#mdp').textContent = buildMd(a);
}
const sorted = a => [...a.highlights].sort((x, y) => (x.orphan - y.orphan) || (x.start - y.start));

/* ---------- Markdown note ---------- */
const fileName = a => (a.title || 'Untitled').replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Untitled';
function buildMd(a) {
  const tags = S.tags.split(',').map(t => t.trim().replace(/^#/, '').replace(/\s+/g, '-')).filter(Boolean);
  const fm = ['---', 'title: ' + JSON.stringify(a.title)];
  if (a.author) fm.push('author: ' + JSON.stringify(a.author));
  if (a.site) fm.push('site: ' + JSON.stringify(a.site));
  if (a.url) fm.push('source: ' + JSON.stringify(a.url));
  if (a.published) fm.push('published: ' + String(a.published).slice(0, 10));
  fm.push('saved: ' + new Date(a.savedAt).toISOString().slice(0, 10));
  fm.push('exported: ' + new Date().toISOString().slice(0, 10));
  fm.push('highlights: ' + a.highlights.length);
  if (tags.length) fm.push('tags:', ...tags.map(t => '  - ' + t));
  fm.push('---', '');
  const out = [...fm, '# ' + a.title, ''];
  const by = [a.author, a.site].filter(Boolean).join(' · ');
  if (by || a.url) out.push([by, a.url ? `[Original](${a.url})` : ''].filter(Boolean).join(' — '), '');
  if (a.note && a.note.trim()) out.push('## Summary', '', a.note.trim(), '');
  out.push('## Highlights', '');
  if (!a.highlights.length) out.push('_No highlights yet._', '');
  for (const h of sorted(a)) {
    out.push((h.quote || h.text).split('\n').map(l => l ? '> ' + l : '>').join('\n'), '');
    if (h.note && h.note.trim()) out.push('**Note:** ' + h.note.trim(), '');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove(); return ok;
  }
}
function openLink(href) { const l = document.createElement('a'); l.href = href; l.rel = 'noopener'; document.body.appendChild(l); l.click(); l.remove(); }
function downloadFile(name, text, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const l = document.createElement('a'); l.href = url; l.download = name; document.body.appendChild(l); l.click(); l.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function shareFile(name, text, type = 'text/markdown') {
  const file = new File([text], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; }
    catch (e) { if (e.name === 'AbortError') return true; }
  }
  return false;
}
async function sendToObsidian(a) {
  const md = buildMd(a);
  const folder = S.folder.trim().replace(/^\/+|\/+$/g, '');
  const params = [];
  if (S.vault.trim()) params.push('vault=' + encodeURIComponent(S.vault.trim()));
  params.push('file=' + encodeURIComponent((folder ? folder + '/' : '') + fileName(a)));
  if (S.overwrite) params.push('overwrite=true');
  await copyText(md); // safety net: the note is also on the clipboard
  if (md.length > 30000) params.push('clipboard=true'); // very long notes go via clipboard
  else params.push('content=' + encodeURIComponent(md));
  a.exportedAt = Date.now(); dbPut(a);
  openLink('obsidian://new?' + params.join('&'));
  toast('Opening Obsidian… (note also copied)', 3000);
}

/* ---------- All highlights ---------- */
async function renderHighlights() {
  setTab('highlights'); current = null;
  setBar('', 'Highlights', '');
  const arts = (await dbAll()).filter(a => !a.deletedAt && a.highlights.length)
    .sort((x, y) => Math.max(...y.highlights.map(h => h.createdAt)) - Math.max(...x.highlights.map(h => h.createdAt)));
  const total = arts.reduce((s, a) => s + a.highlights.length, 0);
  view.innerHTML = `<div class="wrap">${arts.length ? `
    <p class="hint" style="margin-top:14px">${total} highlight${total === 1 ? '' : 's'} across ${arts.length} article${arts.length === 1 ? '' : 's'}. Tap a title to export its note.</p>
    <input class="search" id="hq" type="search" placeholder="Search highlights" style="margin-top:10px">
    <div id="hlist">${arts.map(a => `<div class="group" data-s="${esc((a.title + ' ' + a.highlights.map(h => h.text + ' ' + h.note).join(' ')).toLowerCase())}">
      <h3><a href="#/notes/${a.id}">${esc(a.title)}</a></h3><div class="meta"><span>${esc(a.site || '')}</span><span>${a.highlights.length} highlight${a.highlights.length > 1 ? 's' : ''}</span>${a.exportedAt ? `<span>sent ${fmtDate(a.exportedAt)}</span>` : ''}</div>
      <ul class="qs">${sorted(a).map(h => `<li><a href="#/read/${a.id}/${h.id}" style="text-decoration:none"><blockquote>${esc(h.quote || h.text).replace(/\n/g, '<br>')}</blockquote></a>${h.note ? `<p class="n">${esc(h.note)}</p>` : ''}</li>`).join('')}</ul></div>`).join('')}</div>`
    : `<div class="empty"><h2>No highlights yet</h2><p>Open an article, select a passage and tap <b>Highlight</b>. Everything you mark lands here.</p></div>`}</div>`;
  const hq = $('#hq');
  if (hq) hq.oninput = () => { const q = hq.value.toLowerCase(); document.querySelectorAll('.group').forEach(g => g.hidden = q && !g.dataset.s.includes(q)); };
}

/* ---------- Settings ---------- */
async function renderSettings() {
  setTab('settings'); current = null;
  setBar('', 'Settings', '');
  const all = await dbAll();
  let persisted = false; try { persisted = await navigator.storage?.persisted?.(); } catch {}
  view.innerHTML = `<div class="wrap" style="padding-bottom:24px">
    <h2 class="note-h" style="font-size:20px">Obsidian</h2>
    <label class="f" for="sv">Vault name</label>
    <input class="in" id="sv" value="${esc(S.vault)}" placeholder="Exactly as shown in Obsidian" autocomplete="off" autocapitalize="off">
    <p class="hint">Leave empty to use whichever vault Obsidian last had open.</p>
    <label class="f" for="sf">Folder inside the vault</label>
    <input class="in" id="sf" value="${esc(S.folder)}" placeholder="e.g. 9. Inbox" autocomplete="off">
    <label class="f" for="st">Tags (comma separated)</label>
    <input class="in" id="st" value="${esc(S.tags)}" autocomplete="off" autocapitalize="off">
    <label class="f" style="display:flex;gap:10px;align-items:center;font-weight:500"><input type="checkbox" id="so" ${S.overwrite ? 'checked' : ''} style="width:22px;height:22px"> Replace the note if it already exists (so re-sending updates it)</label>

    <h2 class="note-h" style="font-size:20px;margin-top:28px">Reading</h2>
    ${displayControls()}

    <h2 class="note-h" style="font-size:20px;margin-top:28px">Your data</h2>
    <p class="hint">${all.length} article${all.length === 1 ? '' : 's'} saved on this phone · storage ${persisted ? 'protected from clean-up' : 'not yet protected (save an article from the installed app)'}.
    Nothing is sent anywhere except the link you save (to fetch the article). Back up now and then.</p>
    <div class="row" style="margin-top:10px">
      <button class="btn" data-act="backup">Back up (.json)</button>
      <label class="btn" for="rf">Restore backup</label><input type="file" id="rf" accept=".json,application/json" hidden>
    </div>
    <details style="margin-top:20px"><summary>Advanced: article fetching</summary>
      <p class="hint">Articles are fetched with the free Jina Reader service, falling back to Firefox's Readability via a public proxy. If you save lots of articles and hit limits, paste a free Jina API key here.</p>
      <input class="in" id="sj" value="${esc(S.jinaKey)}" placeholder="jina_…" autocomplete="off" autocapitalize="off">
    </details>
  </div>`;
  const bind = (id, key, fn = v => v) => { const el = $(id); el.onchange = () => { S[key] = fn(el.type === 'checkbox' ? el.checked : el.value); saveSettings(); toast('Saved'); }; };
  bind('#sv', 'vault'); bind('#sf', 'folder'); bind('#st', 'tags'); bind('#so', 'overwrite'); bind('#sj', 'jinaKey');
  $('#rf').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text()); const arts = Array.isArray(data) ? data : data.articles;
      if (!Array.isArray(arts)) throw new Error('not a Margins backup');
      let n = 0; for (const a of arts) if (a && a.id && 'html' in a) { a.highlights = a.highlights || []; await dbPut(a); n++; }
      // settings are in backups from this version on; older backups have none, so current settings stay
      const set = data && !Array.isArray(data) && data.settings && typeof data.settings === 'object' ? data.settings : null;
      if (set) { for (const k of Object.keys(DEFAULTS)) if (k in set && typeof set[k] === typeof DEFAULTS[k]) S[k] = set[k]; saveSettings(); }
      toast(`Restored ${n} article${n === 1 ? '' : 's'}${set ? ' and your settings' : ''}`); renderSettings();
    } catch (err) { toast('Could not restore: ' + err.message, 4000); }
  };
}
function displayControls() {
  const o = (k, v, l) => `<button class="${S[k] === v ? 'on' : ''}" data-act="set" data-k="${k}" data-v="${v}">${l}</button>`;
  return `<label class="f">Theme</label><div class="opts">${o('theme', 'auto', 'Auto')}${o('theme', 'light', 'Light')}${o('theme', 'sepia', 'Sepia')}${o('theme', 'dark', 'Dark')}</div>
    <label class="f">Font</label><div class="opts">${o('font', 'serif', '<span style="font-family:var(--serif)">Serif</span>')}${o('font', 'sans', 'Sans')}</div>
    <label class="f">Text size · <span id="szv">${S.size}px</span></label>
    <div class="opts"><button data-act="size" data-v="-1" aria-label="Smaller">A−</button><button data-act="size" data-v="1" aria-label="Larger" style="font-size:20px">A+</button></div>`;
}

/* ---------- Library gestures: swipe left to delete, long press for options ---------- */
const KEEP_DAYS = 30, DAY = 864e5;
function daysLeftText(a) {
  const d = Math.max(0, Math.ceil((a.deletedAt + KEEP_DAYS * DAY - Date.now()) / DAY));
  return d <= 1 ? 'deleted for good tomorrow' : `deleted for good in ${d} days`;
}
// Articles deleted more than 30 days ago are removed for good (checked each time the app opens)
async function purgeDeleted() {
  const old = (await dbAll()).filter(a => a.deletedAt && Date.now() - a.deletedAt > KEEP_DAYS * DAY);
  for (const a of old) await dbDel(a.id);
}
function fadeOut(id, then) {
  const li = view.querySelector(`.item[data-id="${CSS.escape(id)}"]`);
  if (li) { li.classList.add('gone'); setTimeout(then, 220); } else then();
}
// First delete moves the article to Deleted; deleting it from there removes it for good
async function deleteArticle(id) {
  const a = await dbGet(id); if (!a) return;
  if (a.deletedAt) {
    if (!confirm('Delete this article for good? Its highlights and notes go too. This cannot be undone.')) return render();
    await dbDel(id); fadeOut(id, render); toast('Deleted for good'); return;
  }
  a.deletedAt = Date.now(); await dbPut(a);
  fadeOut(id, render);
  toast('Moved to Deleted', 5000, { label: 'Undo', fn: () => restoreArticle(id) });
}
async function restoreArticle(id, quiet) {
  const a = await dbGet(id); if (!a) return;
  delete a.deletedAt; await dbPut(a);
  if (!quiet) toast('Restored');
  render();
}
function itemMenu(id) {
  dbGet(id).then(a => {
    if (!a) return;
    if (a.deletedAt) return openSheet(`<h2 class="plain">${esc(a.title)}</h2><p class="hint">In Deleted · ${daysLeftText(a)}</p><div style="display:grid;gap:8px;margin-top:12px">
      <button class="btn pri" data-act="itemRestore" data-id="${a.id}">Restore</button>
      <button class="btn danger" data-act="itemDelete" data-id="${a.id}">Delete for good</button></div>`);
    openSheet(`<h2 class="plain">${esc(a.title)}</h2><div style="display:grid;gap:8px;margin-top:12px">
      <button class="btn" data-act="itemOpen" data-id="${a.id}">Open</button>
      <button class="btn" data-act="itemStar" data-id="${a.id}">${a.starred ? 'Unstar' : 'Star'}</button>
      <button class="btn" data-act="itemArchive" data-id="${a.id}">${a.archived ? 'Move to unread' : 'Archive'}</button>
      <button class="btn danger" data-act="itemDelete" data-id="${a.id}">Delete</button></div>`);
  });
}
{
  const OPEN = 88; // width of the revealed Delete button
  let li = null, sx = 0, sy = 0, dx = 0, mode = '', timer = 0, openLi = null, swallow = false;
  const slideOf = el => el.querySelector('.slide');
  const setX = (el, x, anim) => {
    const sl = slideOf(el), del = el.querySelector('.swdel'), tr = anim ? 'transform .2s ease' : 'none';
    sl.style.transition = tr; sl.style.transform = x ? `translateX(${x}px)` : '';
    if (del) { del.style.transition = anim ? 'width .2s ease' : 'none'; del.style.width = -x > OPEN ? -x + 'px' : ''; } // the red button fills the gap
  };
  const fullAt = el => el.offsetWidth * 0.5; // swipe past half the row and let go to delete straight away
  const closeOpen = () => { if (openLi) { setX(openLi, 0, true); openLi.classList.remove('open'); openLi = null; } };
  view.addEventListener('touchstart', e => {
    const t = e.target.closest('.item'); if (!t || e.touches.length > 1) return;
    if (openLi && !openLi.isConnected) openLi = null;
    if (openLi && openLi !== t) closeOpen();
    li = t; swallow = false; sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; mode = '';
    if (!e.target.closest('.swdel')) timer = setTimeout(() => { mode = 'long'; swallow = true; navigator.vibrate?.(12); closeOpen(); itemMenu(li.dataset.id); }, 500);
  }, { passive: true });
  view.addEventListener('touchmove', e => {
    if (!li || mode === 'long') return;
    const x = e.touches[0].clientX - sx, y = e.touches[0].clientY - sy;
    if (!mode && (Math.abs(x) > 8 || Math.abs(y) > 8)) { clearTimeout(timer); mode = Math.abs(x) > Math.abs(y) * 1.2 ? 'swipe' : 'scroll'; }
    if (mode !== 'swipe') return;
    e.preventDefault();
    const base = li === openLi ? -OPEN : 0;
    dx = Math.min(0, base + x);
    const full = -dx > fullAt(li);
    if (full !== li.classList.contains('full')) { li.classList.toggle('full', full); if (full) navigator.vibrate?.(10); }
    setX(li, dx, false);
  }, { passive: false });
  const end = e => {
    clearTimeout(timer);
    // stop the tap the browser would send after a swipe or long press (it would land on the menu's backdrop)
    if (li && (mode === 'long' || mode === 'swipe') && e.cancelable) e.preventDefault();
    if (li && mode === 'swipe') {
      swallow = true;
      li.classList.remove('full');
      if (-dx > fullAt(li)) { // full swipe: slide the row away and delete it
        const id = li.dataset.id; setX(li, -li.offsetWidth, true); if (openLi === li) openLi = null;
        setTimeout(() => deleteArticle(id), 180);
      }
      else if (dx < -OPEN / 2) { setX(li, -OPEN, true); li.classList.add('open'); openLi = li; }
      else { setX(li, 0, true); li.classList.remove('open'); if (openLi === li) openLi = null; }
    }
    li = null; mode = '';
  };
  view.addEventListener('touchend', end, { passive: false }); view.addEventListener('touchcancel', end);
  // a tap on an open row closes it; taps after a swipe or long press are ignored
  view.addEventListener('click', e => {
    if (openLi && !openLi.isConnected) openLi = null; // the list was redrawn
    if (swallow) { swallow = false; if (!e.target.closest('.swdel')) { e.preventDefault(); e.stopPropagation(); return; } }
    if (openLi && !e.target.closest('.swdel')) { e.preventDefault(); e.stopPropagation(); closeOpen(); }
  }, true);
  // right-click (computer) or long press on browsers that fire it
  view.addEventListener('contextmenu', e => {
    const t = e.target.closest('.item'); if (!t) return;
    e.preventDefault(); if (mode !== 'long' && !swallow) itemMenu(t.dataset.id);
  });
  addEventListener('hashchange', () => { openLi = null; });
}

/* ================= actions ================= */
const actions = {
  add() { openAdd('', !!navigator.clipboard?.readText); pasteFromClipboard().then(ok => { if (!ok) $('#au')?.focus(); }); },
  delItem: el => deleteArticle(el.dataset.id),
  itemOpen: el => { closeSheet(); go('#/read/' + el.dataset.id); },
  async itemStar(el) { closeSheet(); const a = await dbGet(el.dataset.id); a.starred = !a.starred; await dbPut(a); toast(a.starred ? 'Starred' : 'Unstarred'); renderLibrary(); },
  async itemArchive(el) { closeSheet(); const a = await dbGet(el.dataset.id); a.archived = !a.archived; await dbPut(a); toast(a.archived ? 'Archived' : 'Moved to unread'); renderLibrary(); },
  itemDelete: el => { closeSheet(); deleteArticle(el.dataset.id); },
  itemMenu: el => itemMenu(el.dataset.id),
  itemRestore: el => { closeSheet(); restoreArticle(el.dataset.id); },
  async emptyBin() {
    const bin = (await dbAll()).filter(a => a.deletedAt); if (!bin.length) return;
    if (!confirm(`Delete ${bin.length} article${bin.length === 1 ? '' : 's'} for good? This cannot be undone.`)) return;
    for (const a of bin) await dbDel(a.id);
    toast('Deleted is empty'); renderLibrary();
  },
  filter: el => { filter = el.dataset.v; renderLibrary(); },
  async star(el) {
    const a = await dbGet(el.dataset.id); a.starred = !a.starred; await dbPut(a);
    if (current && current.id === a.id) current.starred = a.starred;
    el.classList.toggle('on', a.starred); toast(a.starred ? 'Starred' : 'Unstarred');
    if (!current) renderLibrary();
  },
  async archive(el) {
    const a = await dbGet(el.dataset.id); a.archived = !a.archived; await dbPut(a);
    toast(a.archived ? 'Archived' : 'Moved to unread');
    if (current) go('#/'); else renderLibrary();
  },
  addMode(el) {
    document.querySelectorAll('#sheet .opts button').forEach(b => b.classList.toggle('on', b.dataset.v === el.dataset.v));
    $('#mLink').hidden = el.dataset.v !== 'link'; $('#mText').hidden = el.dataset.v !== 'text';
    if (el.dataset.v === 'text' && $('#au').value && !$('#as').value) $('#as').value = $('#au').value;
  },
  saveLink: () => saveLink($('#au').value),
  async saveBare() {
    const url = findUrl($('#au').value); if (!url) return;
    const a = makeArticle({ title: host(url), html: '', url }); a.excerpt = url;
    await dbPut(a); closeSheet(); toast('Link saved'); render();
  },
  async saveText() {
    const text = $('#ax').value.trim(); if (!text) return toast('Paste some text first');
    const src = $('#as').value.trim(); const isHtml = /^\s*</.test(text);
    const a = makeArticle({ title: $('#at').value.trim() || text.split('\n')[0].slice(0, 80), html: isHtml ? text : marked.parse(text, { gfm: true, breaks: true }),
      url: findUrl(src) && findUrl(src) === src ? src : '', site: findUrl(src) && findUrl(src) === src ? host(src) : src, source: 'manual' });
    if (current && current.html === '' && actions._pasteTarget === current.id) { // filling in an article that failed to download
      Object.assign(current, { html: a.html, words: a.words, excerpt: a.excerpt }); await dbPut(current); actions._pasteTarget = null;
      closeSheet(); return render();
    }
    await dbPut(a); persist(); closeSheet(); toast('Saved'); go('#/read/' + a.id);
  },
  pasteInto() {
    actions._pasteTarget = current.id; openAdd(current.url);
    actions.addMode({ dataset: { v: 'text' } }); $('#at').value = current.title; $('#as').value = current.url;
  },
  async refetch() {
    toast('Fetching…', 8000);
    try {
      const r = await fetchArticle(current.url); const fresh = makeArticle({ ...r, url: current.url });
      Object.assign(current, { html: fresh.html, words: fresh.words, excerpt: fresh.excerpt, author: current.author || fresh.author, title: current.title === host(current.url) ? fresh.title : current.title });
      await dbPut(current); closeSheet(); toast('Updated'); render();
    } catch { toast("Still couldn't fetch it. Try pasting the text.", 3500); }
  },
  display() { openSheet('<h2>Text</h2>' + displayControls()); },
  set(el) {
    S[el.dataset.k] = el.dataset.v; saveSettings();
    el.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === el));
  },
  size(el) {
    S.size = Math.min(28, Math.max(14, S.size + Number(el.dataset.v))); saveSettings();
    document.querySelectorAll('#szv').forEach(s => s.textContent = S.size + 'px');
  },
  more() {
    const a = current;
    openSheet(`<h2 class="plain">${esc(a.title)}</h2><div style="display:grid;gap:8px;margin-top:12px">
      ${a.url ? `<a class="btn" href="${esc(a.url)}" target="_blank" rel="noopener">Open original ↗</a><button class="btn" data-act="copyLink">Copy link</button><button class="btn" data-act="refetch">Download the article again</button>` : ''}
      <button class="btn" data-act="rename">Rename</button>
      <button class="btn danger" data-act="del">Delete (kept in Deleted for 30 days)</button></div>`);
  },
  async copyLink() { await copyText(current.url); closeSheet(); toast('Link copied'); },
  rename() {
    openSheet(`<h2>Rename</h2><input class="in" id="rn" value="${esc(current.title)}"><button class="btn pri wide" style="margin-top:12px" data-act="renameSave">Save</button>`);
  },
  async renameSave() { const v = $('#rn').value.trim(); if (v) { current.title = v; await dbPut(current); } closeSheet(); render(); },
  async del() {
    const id = current.id; closeSheet();
    if (current.deletedAt) return deleteArticle(id);
    current.deletedAt = Date.now(); await dbPut(current);
    go('#/'); toast('Moved to Deleted', 5000, { label: 'Undo', fn: () => restoreArticle(id) });
  },
  async hlSave(el) {
    const h = current.highlights.find(x => x.id === el.dataset.id); if (!h) return;
    h.note = $('#hn').value.trim(); await dbPut(current); closeSheet(); toast('Note saved');
    if (location.hash.startsWith('#/notes')) renderNotes(current.id); else renderContent();
  },
  hlEdit(el) { openHighlight(el.dataset.id, true); },
  async hlCopy(el) { const h = current.highlights.find(x => x.id === el.dataset.id); await copyText(h.quote || h.text); toast('Copied'); },
  async hlDel(el) {
    current.highlights = current.highlights.filter(x => x.id !== el.dataset.id); await dbPut(current); closeSheet(); toast('Highlight removed');
    if (location.hash.startsWith('#/notes')) renderNotes(current.id); else { renderContent(); refreshBadge(); }
  },
  toObsidian: () => sendToObsidian(current),
  async copyMd() { toast((await copyText(buildMd(current))) ? 'Markdown copied' : 'Copy failed'); },
  async shareMd() {
    if (!(await shareFile(fileName(current) + '.md', buildMd(current)))) { downloadFile(fileName(current) + '.md', buildMd(current)); toast('Sharing not supported here, downloaded instead'); }
  },
  downloadMd: () => downloadFile(fileName(current) + '.md', buildMd(current)),
  async backup() {
    const data = JSON.stringify({ app: 'margins', version: 2, exported: new Date().toISOString(), settings: S, articles: await dbAll() });
    const name = 'margins-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    if (!(await shareFile(name, data, 'application/json'))) downloadFile(name, data, 'application/json');
  }
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = actions[el.dataset.act]; if (!fn) return;
  e.preventDefault(); fn(el);
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'au') { e.preventDefault(); saveLink(e.target.value); } });

/* ================= start ================= */
addEventListener('hashchange', render);
(async () => {
  try { db = await openDB(); }
  catch (e) { view.innerHTML = `<div class="empty"><h2>Storage unavailable</h2><p>${esc(e.message)}. Private browsing blocks storage — open Margins in a normal tab.</p></div>`; return; }
  try { await purgeDeleted(); } catch {}
  await render();
  // Shared from another app (Android share sheet) or opened as …/index.html?url=…
  const p = new URLSearchParams(location.search);
  const shared = findUrl(p.get('url')) || findUrl(p.get('text')) || findUrl(p.get('title'));
  if (p.toString()) history.replaceState(null, '', location.pathname + location.hash);
  if (shared) openAdd(shared, true);
  else if (p.get('text')) { openAdd(); actions.addMode({ dataset: { v: 'text' } }); $('#ax').value = p.get('text'); $('#at').value = p.get('title') || ''; }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
