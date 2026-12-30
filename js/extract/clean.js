// From somebody's web page to the plain, predictable HTML the reader shows.
//   prepare()  before the article is picked out: real images, no comment sections
//   finish()   after: headings, figures, links and footnotes in one simple form, then sanitized
// Everything works on documents made by DOMParser: no scripts run and no images load.

import { lib } from '../libs.js';
import { parseDoc, squash, plain, countWords, host, cut } from '../util.js';
import { settleImage, sameImage, poorCover } from './images.js';

const absolute = (href, base) => { try { return new URL(href, base).href; } catch { return ''; } };
export const baseOf = (doc, url) => absolute(doc.querySelector('base[href]')?.getAttribute('href') || '', url) || url;

/* ================= before extraction ================= */

// Reader comments, reply forms and discussion threads, by the names the common systems give them
const COMMENTS = ['#comments', '#comment-section', '#comments-section', '#respond', '#disqus_thread', '#disqus-comments', '#livefyre-comments',
  '#coral_thread', '#coral-container', '#isso-thread', '#utterances', '#giscus', '#commento', '#remark42', '#hyvor-talk-view', '#cusdis_thread', '#webmentions', '#discussion',
  '.comments', '.comments-area', '.comments-section', '.comment-section', '.comments-list', '.comment-list', '.commentlist', '.comments-wrapper', '.comments-container',
  '.comment-respond', '.comments-page', '.article-comments', '.post-comments', '.entry-comments', '.user-comments', '.reader-comments', '.responses', '.webmentions',
  '.utterances', '.giscus', '.fb-comments', '.fyre', '.disqus', '[data-spotim-module]', '[data-testid="comments"]', '[data-component="comments"]', '[data-area="comments"]',
  '#comentarios', '.comentarios', '.lista-comentarios', '#commentaires', '.commentaires', '#kommentare', '.kommentare', '#commenti', '.commenti', '#reacties', '.reacties', '#kommentarer', '#komentarze', '.komentarze',
  '[itemprop="comment"]', '[itemtype*="schema.org/Comment"]', 'coral-comments', 'section[aria-label="Comments" i]', 'section[aria-label="Discussion" i]', 'section[id^="comments"]'].join(',');

export function removeComments(root) {
  for (const n of root.querySelectorAll(COMMENTS)) {
    // themes also mark whole pages with names like "comments", so never drop the article itself
    if (/^(HTML|BODY|MAIN|ARTICLE)$/.test(n.tagName) || n.querySelector('article:not([class*=comment]):not([id*=comment]), [itemprop=articleBody], h1')) continue;
    n.remove();
  }
}

export function prepare(doc, url) {
  const base = baseOf(doc, url); doc.querySelectorAll('base').forEach(n => n.remove()); // every address is made complete below
  removeComments(doc);
  // <noscript> often holds the real image next to a lazy placeholder
  for (const ns of doc.querySelectorAll('noscript')) {
    const inner = ns.querySelector('img') || (/<img/i.test(ns.textContent) ? parseDoc(ns.textContent).querySelector('img') : null);
    if (!inner) { ns.remove(); continue; }
    const before = ns.previousElementSibling;
    const twin = before && !squash(before.textContent) && (before.matches('img') ? before : before.querySelector('img'));
    const real = doc.importNode(inner, true);
    if ((twin && settleImage(twin, base)) || !settleImage(real, base)) ns.remove();
    else if (twin) { twin.replaceWith(real); ns.remove(); }
    else ns.replaceWith(real);
  }
  for (const img of doc.querySelectorAll('img')) if (!settleImage(img, base)) (img.closest('picture') || img).remove();
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href').trim();
    if (/^(javascript|data|vbscript):/i.test(href)) a.removeAttribute('href');
    else if (!href.startsWith('#')) a.setAttribute('href', absolute(href, base) || href);
  }
  return doc;
}

// Where links within the page lead. Extraction drops the ids, so targets are remembered by their text.
export function anchorsOf(doc) {
  const out = new Map();
  for (const a of doc.querySelectorAll('a[href^="#"]')) {
    let id = a.getAttribute('href').slice(1); try { id = decodeURIComponent(id); } catch {}
    if (!id || out.has(id)) continue;
    let n = doc.getElementById(id) || [...doc.getElementsByName(id)][0]; if (!n) continue;
    n = n.closest('h1,h2,h3,h4,h5,h6') || (squash(n.textContent).length > 200 && n.querySelector('h1,h2,h3,h4,h5,h6')) || (squash(n.textContent) ? n : n.nextElementSibling) || n;
    const text = plain(n.textContent); if (text && text.length < 200) out.set(id, text);
  }
  return out;
}

/* ================= after extraction ================= */

const JUNK = ['script', 'style', 'template', 'form', 'input', 'button', 'select', 'textarea', 'nav', 'dialog', 'object', 'embed', 'canvas', 'link', 'meta', 'annotation', 'annotation-xml',
  '[hidden]', '.sr-only', '.visually-hidden', '.screen-reader-text', '[role=navigation]', '[role=dialog]', '[role=toolbar]',
  '.sharedaddy', '.jp-relatedposts', '.addtoany_share_save_container', '.social-share', '.share-buttons', '.newsletter-signup', '.wp-block-buttons'].join(',');
const LABELS = /^(advertisement|advertisment|sponsored|story continues below( advertisement)?|continue reading( the main story)?|skip advertisement|article continues (below|after advertisement).*|scroll to continue.*|share (this )?(article|story|post)?|sign up( now)?|subscribe( now)?|read more|loading\.{0,3}|image|enlarge( this image)?|toggle caption|hide caption|listen to this article|leave a comment|\d+ comments?)$/i;
const BLOCK = 'address,article,aside,blockquote,dd,details,div,dl,dt,figcaption,figure,footer,h1,h2,h3,h4,h5,h6,header,hr,li,main,ol,p,pre,section,table,ul,math[display=block]';
const isBlock = n => n.nodeType === 1 && (n.matches(BLOCK));

// { html } in, reader-ready { html, text, words, images, excerpt } out.
export async function finish(source, { url = '', title = '', cover = '', coverSmall = '', lead = true, ours = false, second = null, anchors = null } = {}) {
  const purify = await sanitizer();
  const doc = typeof source === 'string' ? parseDoc(source) : source.ownerDocument.implementation.createHTMLDocument('');
  if (typeof source !== 'string') doc.body.append(doc.importNode(source, true));
  const root = doc.body;
  if (!ours) { // our own transcripts are already in their final form
    const base = url || 'https://example.invalid/';
    root.querySelectorAll('noscript').forEach(n => n.replaceWith(...n.childNodes));
    embeds(root, base);
    root.querySelectorAll(JUNK).forEach(n => n.remove());
    root.querySelectorAll('iframe,video,audio,svg').forEach(n => n.remove());
    pictures(root, base);
    innerLinks(root, url, anchors);
    unwrap(root);
    headings(root, title);
    tables(root);
    paragraphs(root);
    trimEdges(root, second);
    if (lead) leadImage(root, cover, coverSmall);
    prune(root);
    space(root);
  }
  const html = purify.sanitize(root.innerHTML, SAFE).trim();
  const out = parseDoc(html).body;
  const words = out.cloneNode(true);
  words.querySelectorAll('[data-ts],a[data-to]').forEach(n => n.remove());
  const text = squash(words.textContent);
  const images = [...out.querySelectorAll('img[src^="https:"]')].map(i => i.getAttribute('src'));
  const first = [...words.querySelectorAll('p,li,blockquote')].map(n => squash(n.textContent)).find(t => t.length > 60);
  return { html, text, words: countWords(text), images: [...new Set(images)], excerpt: cut(first || text, 240) };
}

/* ---------- video, audio and social embeds become a picture or a plain link ---------- */
const NAMES = { 'youtube.com': 'YouTube', 'youtube-nocookie.com': 'YouTube', 'youtu.be': 'YouTube', 'player.vimeo.com': 'Vimeo', 'vimeo.com': 'Vimeo', 'open.spotify.com': 'Spotify', 'w.soundcloud.com': 'SoundCloud',
  'podcasts.apple.com': 'Apple Podcasts', 'embed.podcasts.apple.com': 'Apple Podcasts', 'platform.twitter.com': 'X', 'twitter.com': 'X', 'x.com': 'X', 'instagram.com': 'Instagram', 'tiktok.com': 'TikTok',
  'datawrapper.dwcdn.net': 'chart', 'flo.uri.sh': 'chart', 'google.com': 'Google', 'docs.google.com': 'Google Docs', 'codepen.io': 'CodePen', 'gist.github.com': 'GitHub', 'bandcamp.com': 'Bandcamp' };
export function embedLink(doc, src, label = '') {
  const p = doc.createElement('p'), a = doc.createElement('a'), h = host(src);
  a.href = src; a.textContent = (label || (NAMES[h] === 'chart' ? 'Interactive chart' : 'Embedded from ' + (NAMES[h] || h))) + ' ↗';
  p.setAttribute('data-embed', ''); p.append(a);
  return p;
}
export function videoFigure(doc, id, caption = '') {
  const f = doc.createElement('figure'), a = doc.createElement('a'), img = doc.createElement('img'), c = doc.createElement('figcaption');
  a.href = 'https://www.youtube.com/watch?v=' + id;
  img.setAttribute('src', `https://i.ytimg.com/vi/${id}/hqdefault.jpg`); img.setAttribute('alt', 'Video thumbnail'); img.setAttribute('data-settled', '');
  c.textContent = caption || 'Video on YouTube ↗';
  f.setAttribute('data-embed', ''); a.append(img); f.append(a, c);
  return f;
}
function embeds(root, base) {
  const doc = root.ownerDocument;
  for (const f of root.querySelectorAll('iframe')) {
    const src = absolute(f.getAttribute('src') || f.getAttribute('data-src') || f.getAttribute('data-lazy-src') || '', base).replace(/^http:/, 'https:');
    const yt = src.match(/youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})/);
    if (yt) f.replaceWith(videoFigure(doc, yt[1], squash(f.title).replace(/^YouTube video player$/i, '')));
    else if (/^https:/.test(src) && NAMES[host(src)] && !/^(platform\.twitter|google)\.com$/.test(host(src))) f.replaceWith(embedLink(doc, src, squash(f.title).length > 8 ? cut(squash(f.title), 90) : ''));
    else f.remove();
  }
  for (const v of root.querySelectorAll('video,audio')) {
    const src = absolute(v.getAttribute('src') || v.querySelector('source')?.getAttribute('src') || '', base);
    const poster = v.getAttribute('poster');
    if (poster) { const img = doc.createElement('img'); img.setAttribute('src', absolute(poster, base)); img.setAttribute('alt', 'Video still'); v.before(img); }
    if (/^https:/.test(src)) v.replaceWith(embedLink(doc, src, v.tagName === 'VIDEO' ? 'Play the video' : 'Play the audio')); else v.remove();
  }
}

/* ---------- pictures: every image in a <figure>, captions kept, icons and trackers gone ---------- */
function pictures(root, base) {
  const doc = root.ownerDocument;
  for (const img of root.querySelectorAll('img')) {
    const emoji = img.getAttribute('alt') || '';
    if (/emoji|wp-smiley/i.test(img.className) || (/^\p{Extended_Pictographic}/u.test(emoji) && emoji.length < 9)) { img.replaceWith(emoji); continue; }
    if (!settleImage(img, base)) { (img.closest('picture') || img).remove(); continue; }
    const w = +img.getAttribute('width') || 0, h = +img.getAttribute('height') || 0;
    if ((w && w < 40) || (h && h < 40)) { img.remove(); continue; }
    // a link around a picture that only opens the picture (or nothing) adds nothing
    const a = img.closest('a');
    if (a && !squash(a.textContent) && !a.closest('[data-embed]')) {
      const href = a.getAttribute('href') || '';
      if (!href || /\.(jpe?g|png|webp|gif|avif)([?#]|$)|\/image\/fetch\//i.test(href) || sameImage(href, img.getAttribute('src'))) a.replaceWith(...a.childNodes);
    }
  }
  root.querySelectorAll('picture').forEach(p => p.replaceWith(...p.childNodes));
  // the same picture twice in a row (a preview and its full version)
  let last = null;
  for (const img of root.querySelectorAll('img')) {
    if (last && last.getAttribute('src') === img.getAttribute('src') && !squash(between(last, img))) { img.remove(); continue; }
    last = img;
  }
  // WordPress and older editors write captions as plain blocks
  for (const c of root.querySelectorAll('.wp-caption')) {
    const text = c.querySelector('.wp-caption-text'); if (!text || c.tagName === 'FIGURE') continue;
    const f = doc.createElement('figure'), cap = doc.createElement('figcaption');
    cap.append(...text.childNodes); text.remove(); f.append(...c.childNodes, cap); c.replaceWith(f);
  }
  for (const f of root.querySelectorAll('figure')) {
    if (f.querySelector('figure')) { f.replaceWith(...f.childNodes); continue; }
    const imgs = [...f.querySelectorAll('img')], cap = f.querySelector('figcaption');
    if (!imgs.length) { if (!cap || f.querySelector('table,pre,blockquote,math')) continue; f.remove(); continue; }
    if (f.querySelector('table,pre,blockquote,p')?.closest('figcaption') === null && squash(f.textContent).length > 600) { f.replaceWith(...f.childNodes); continue; }
    const caption = doc.createElement('figcaption');
    if (cap) caption.append(...cap.childNodes);
    const keep = imgs.map(i => { const link = i.closest('a'); return link && f.contains(link) && link.getAttribute('href') ? link : i; });
    keep.forEach(k => { if (k.tagName === 'A') k.replaceChildren(...k.querySelectorAll('img')); });
    if (f.hasAttribute('data-embed')) f.replaceChildren(...new Set(keep)); else { f.replaceChildren(...new Set(keep)); for (const x of [...f.attributes]) f.removeAttribute(x.name); }
    caption.querySelectorAll('p,div,br,h1,h2,h3,h4,h5,h6').forEach(n => { n.tagName === 'BR' ? n.replaceWith(' ') : n.replaceWith(...n.childNodes, ' '); });
    if (squash(caption.textContent)) f.append(caption);
  }
}
function between(a, b) {
  const r = a.ownerDocument.createRange(); r.setStartAfter(a); r.setEndBefore(b); return r.toString();
}

/* ---------- links within the page (footnotes, contents lists) become data-to → data-key ---------- */
function innerLinks(root, url, anchors) {
  const page = url.split('#')[0].replace(/\/$/, '');
  const ids = new Map(), heads = anchors?.size ? [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')] : [];
  for (const n of root.querySelectorAll('[id],a[name]')) for (const k of [n.id, n.getAttribute('name')]) if (k && !ids.has(k)) ids.set(k, n);
  for (const a of root.querySelectorAll('a[href*="#"]')) {
    const href = a.getAttribute('href'), i = href.indexOf('#');
    if (i > 0 && (!page || href.slice(0, i).replace(/\/$/, '') !== page)) continue;
    let id = href.slice(i + 1); try { id = decodeURIComponent(id); } catch {}
    const target = ids.get(id) || (anchors?.has(id) ? heads.find(h => plain(h.textContent) === anchors.get(id)) : null);
    a.removeAttribute('href');
    if (!target || target.contains(a) && squash(target.textContent) === squash(a.textContent)) { if (/^[#¶§\s]*$/.test(a.textContent)) a.remove(); else if (!target) a.replaceWith(...a.childNodes); continue; }
    a.setAttribute('data-to', id); target.setAttribute('data-key', id);
  }
}

/* ---------- structure ---------- */
function unwrap(root) {
  const doc = root.ownerDocument;
  for (const n of root.querySelectorAll('span,font,center,big,u,label,ins,time,abbr,mark')) { if (keyed(n)) moveKey(n); n.replaceWith(...n.childNodes); }
  for (const n of root.querySelectorAll('b')) rename(n, 'strong');
  for (const n of root.querySelectorAll('i')) rename(n, 'em');
  // <div>s with only text in them are paragraphs, the rest are only wrappers
  for (const n of [...root.querySelectorAll('div,section,article,main,aside,header,footer,address,hgroup,details,summary')].reverse()) {
    if ([...n.children].some(c => isBlock(c) || c.querySelector(BLOCK))) wrapLoose(n);
    else if (squash(n.textContent) || n.querySelector('img,math')) { const p = rename(n, 'p'); if (p.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,figcaption,dt')) p.replaceWith(' ', ...p.childNodes, ' '); continue; }
    if (keyed(n)) moveKey(n);
    n.replaceWith(...n.childNodes);
  }
  wrapLoose(root);
  function rename(n, tag) {
    const x = doc.createElement(tag);
    for (const a of ['data-key', 'data-embed', 'dir', 'lang']) if (n.hasAttribute(a)) x.setAttribute(a, n.getAttribute(a));
    x.append(...n.childNodes); n.replaceWith(x); return x;
  }
}
const keyed = n => n.hasAttribute('data-key');
function moveKey(n) { const to = n.firstElementChild || (n.nextElementSibling ?? n.parentElement); if (to && !keyed(to)) to.setAttribute('data-key', n.getAttribute('data-key')); }

// Text sitting directly between blocks gets its own paragraph; <br><br> separates paragraphs too
function wrapLoose(box) {
  const doc = box.ownerDocument; let run = [];
  const close = before => {
    while (run.length && blank(run[0])) run.shift().remove();
    while (run.length && blank(run[run.length - 1])) run.pop().remove();
    if (run.length) { const p = doc.createElement('p'); if (before) before.before(p); else box.append(p); p.append(...run); }
    run = [];
  };
  for (const n of [...box.childNodes]) {
    if (n.nodeType === 8) { n.remove(); continue; }
    if (isBlock(n) || (n.nodeType === 1 && n.querySelector(BLOCK))) close(n);
    else run.push(n);
  }
  close(null);
}
const blank = n => (n.nodeType === 3 && !n.data.trim()) || n.nodeName === 'BR';

function headings(root, title) {
  const doc = root.ownerDocument;
  const set = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')];
  const same = t => { const a = plain(t), b = plain(title); return a && b && (a === b || (a.length > 12 && (b.startsWith(a) || a.startsWith(b)))); };
  for (const h of set.slice(0, 2)) if (same(h.textContent) && squash(textBefore(root, h)).length < 200) { h.remove(); break; }
  const live = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')];
  for (const h of live) if (!squash(h.textContent) && !h.querySelector('img')) h.remove();
  // the title is the only top heading, so the article's own start one below it
  const top = Math.min(9, ...live.filter(h => h.isConnected).map(h => +h.tagName[1]));
  const shift = top === 9 ? 0 : 2 - top;
  for (const h of live) {
    if (!h.isConnected) continue;
    const x = doc.createElement('h' + Math.min(4, Math.max(2, +h.tagName[1] + shift)));
    if (keyed(h)) x.setAttribute('data-key', h.getAttribute('data-key'));
    h.querySelectorAll('strong,p').forEach(s => s.replaceWith(...s.childNodes));
    x.append(...h.childNodes); h.replaceWith(x);
  }
}
function textBefore(root, node) { const r = root.ownerDocument.createRange(); r.selectNodeContents(root); r.setEndBefore(node); return r.toString(); }

function tables(root) {
  for (const t of [...root.querySelectorAll('table')].reverse()) {
    const rows = [...t.rows], cells = Math.max(0, ...rows.map(r => r.cells.length));
    if (t.getAttribute('role') === 'presentation' || cells < 2 || t.querySelector('table') || (rows.length < 2 && !t.querySelector('th'))) {
      const box = root.ownerDocument.createElement('section');
      for (const r of rows) for (const c of r.cells) box.append(...c.childNodes, '\n');
      wrapLoose(box); t.replaceWith(...box.childNodes);
    }
  }
}

function paragraphs(root) {
  const doc = root.ownerDocument;
  // pictures come out of paragraphs and links stay on them
  for (const img of root.querySelectorAll('img')) {
    if (img.closest('figure')) continue;
    const unit = img.closest('a') || img, p = unit.closest('p,h2,h3,h4');
    const f = doc.createElement('figure');
    if (p && root.contains(p)) {
      if (squash(textBefore(p, unit))) p.after(f); else p.before(f);
    } else if (unit.closest('table')) continue;
    else unit.before(f);
    f.append(unit);
  }
  for (const p of root.querySelectorAll('p')) {
    // <br><br> is a paragraph break
    const cuts = [...p.querySelectorAll('br')].filter(b => { let n = b.nextSibling; while (n && n.nodeType === 3 && !n.data.trim()) n = n.nextSibling; return n?.nodeName === 'BR' && b.parentNode === p; });
    if (cuts.length) {
      const parts = [[]];
      for (const n of [...p.childNodes]) { if (n.nodeName === 'BR' && cuts.includes(n)) parts.push([]); else parts[parts.length - 1].push(n); }
      p.after(...parts.slice(1).map(nodes => { const x = doc.createElement('p'); while (nodes[0] && blank(nodes[0])) nodes.shift().remove(); x.append(...nodes); return x; }));
      cuts.forEach(b => b.remove());
    }
  }
  for (const p of root.querySelectorAll('p')) if (LABELS.test(squash(p.textContent)) && !p.closest('blockquote,li')) p.remove();
  for (const li of root.querySelectorAll('li')) if (li.children.length === 1 && li.firstElementChild.tagName === 'P' && squash(li.textContent) === squash(li.firstElementChild.textContent)) { if (keyed(li.firstElementChild)) moveKeyUp(li.firstElementChild, li); li.firstElementChild.replaceWith(...li.firstElementChild.childNodes); }
}
function moveKeyUp(from, to) { if (!keyed(to)) to.setAttribute('data-key', from.getAttribute('data-key')); }

// Menus, share rows, "more stories" and legal lines gather before the first and after the last real
// paragraph. `second` is what another extractor found on the same page: a short or link-heavy block at
// the edge that it left out is not part of the article.
const EDGE_IMAGE = /logo|share|icon|sprite|avatar|button|qr-?code|banner|badge|ewm/i;
const MENU = /^(actions|share|print|e-?mail|tweet|facebook|twitter|whatsapp|linkedin|menu|home|search|skip to.*|updated|posted|published|tags?|topics?|related( (stories|articles|posts|content|links|topics))?|more (from|on|in|stories).*|recommended.*|you (may|might) also (like|enjoy).*|read (more|next).*|most (read|popular).*|trending.*|editor'?s?.? picks?.*|latest( news)?|up next|about (us|the author)|follow us.*|sign up.*|subscribe.*|newsletters?|contact us|advertise.*|©.*|copyright.*|all rights reserved.*|terms.*|privacy.*|cookies?.*)$/i;
function trimEdges(root, second) {
  const ref = second ? plain(second.text) : null, refImages = second?.images || [];
  const total = squash(root.textContent).length;
  const junk = (n, atEnd) => {
    const t = squash(n.textContent), imgs = [...n.querySelectorAll('img')];
    if (n.hasAttribute('data-embed')) return false;
    if (!t && imgs.length) {
      const known = imgs.some(i => refImages.some(r => sameImage(r, i.getAttribute('src'))));
      return imgs.every(i => EDGE_IMAGE.test(i.getAttribute('src').split('/').pop())) || (atEnd && ref !== null && !known);
    }
    if (n.tagName === 'HR') return atEnd;
    const linked = [...n.querySelectorAll('a')].reduce((s, a) => s + squash(a.textContent).length, 0) / (t.length || 1);
    if (n.querySelector('[data-key]') && !/^h\d$/i.test(n.tagName)) return false; // footnotes
    if (MENU.test(t) && t.length < 90) return true;
    if (linked > 0.7 && (t.length < 300 || /^(UL|OL)$/.test(n.tagName)) && (atEnd || !ref?.includes(plain(t)))) return true;
    if (ref === null || ref.includes(plain(t))) return false;
    return atEnd ? t.length < 160 || linked > 0.4 : t.length < 40 || linked > 0.5;
  };
  if (ref?.length > 700) trimRuns(root, ref);
  for (const atEnd of [true, false]) {
    let gone = 0; const drop = [];
    for (const n of atEnd ? [...root.children].reverse() : [...root.children]) {
      if (!junk(n, atEnd)) break;
      gone += squash(n.textContent).length; if (gone > total * 0.4) break;
      drop.push(n);
    }
    if (drop.length < root.children.length) drop.forEach(n => n.remove());
  }
}
// Everything after the last paragraph both extractors agree on: a missed part of the article reads like
// prose, while comment threads and link lists are made of many short pieces.
function trimRuns(root, ref) {
  const blocks = [...root.children], known = n => { const t = plain(n.textContent); return t.length > 30 && ref.includes(t); };
  const first = blocks.findIndex(known), last = blocks.findLastIndex(known);
  if (last < 0) return;
  const words = blocks.slice(first, last + 1).reduce((s, n) => s + squash(n.textContent).length, 0);
  const stats = run => {
    const texts = run.filter(n => !/^(FIGURE|H\d|HR)$/.test(n.tagName)).map(n => squash(n.textContent)), all = texts.join('').length;
    const linked = run.reduce((s, n) => s + [...n.querySelectorAll('a')].reduce((x, a) => x + squash(a.textContent).length, 0), 0);
    return { all, short: texts.filter(t => t.length < 60).length / (texts.length || 1), linked: linked / (all || 1), notes: run.some(n => n.querySelector('[data-key]') || n.matches('[data-key]')) };
  };
  const tail = blocks.slice(last + 1), t = stats(tail);
  if (tail.length > 1 && !t.notes && words > 700 && (t.short >= 0.35 || t.linked > 0.4)) tail.forEach(n => n.remove());
  const head = blocks.slice(0, first), h = stats(head);
  if (head.length && h.all < 700 && (h.short > 0.6 || h.linked > 0.5)) head.filter(n => n.tagName !== 'FIGURE' || EDGE_IMAGE.test(n.querySelector('img')?.getAttribute('src') || '')).forEach(n => n.remove());
}

// The article's cover goes on top when the text itself has no picture to open with
function leadImage(root, cover, small) {
  if (!cover || poorCover(cover)) return;
  if ([...root.querySelectorAll('img')].some(i => sameImage(i.getAttribute('src'), cover))) return;
  const first = root.querySelector('img');
  if (first && squash(textBefore(root, first)).length < 1500) return;
  const doc = root.ownerDocument, f = doc.createElement('figure'), img = doc.createElement('img');
  img.setAttribute('src', cover.replace(/^http:/, 'https:')); img.setAttribute('alt', ''); if (small) img.setAttribute('data-small', small);
  f.setAttribute('data-lead', ''); f.append(img); root.prepend(f);
}

function prune(root) {
  for (let pass = 0; pass < 3; pass++)
    for (const n of [...root.querySelectorAll('p,li,ul,ol,dl,dt,dd,blockquote,figure,figcaption,strong,em,a,sup,sub,h2,h3,h4,tr,table,code,pre')].reverse())
      if (!squash(n.textContent) && !n.querySelector('img,hr,math,br') && !keyed(n)) n.remove();
  // no rules at the very start or end, or two in a row
  for (const hr of root.querySelectorAll('hr')) { const p = hr.previousElementSibling; if (!p || p.tagName === 'HR' || !hr.nextElementSibling) hr.remove(); }
}

// A line break between blocks, so words of neighbouring paragraphs never run together
function space(root) {
  for (const n of root.querySelectorAll('p,h2,h3,h4,ul,ol,li,blockquote,figure,figcaption,pre,table,tr,hr,dl,dt,dd')) if (n.nextSibling && !(n.nextSibling.nodeType === 3 && /\n/.test(n.nextSibling.data))) n.after('\n');
}

/* ================= safety ================= */
const MATH = ['math', 'mi', 'mo', 'mn', 'ms', 'mtext', 'mrow', 'mfrac', 'msqrt', 'mroot', 'msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover', 'mtable', 'mtr', 'mtd', 'mspace', 'mstyle', 'mpadded', 'mphantom', 'menclose', 'semantics'];
const SAFE = {
  ALLOWED_TAGS: ['p', 'br', 'hr', 'h2', 'h3', 'h4', 'a', 'strong', 'b', 'em', 'i', 's', 'del', 'code', 'pre', 'kbd', 'samp', 'var', 'sub', 'sup', 'small', 'blockquote', 'q', 'cite', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
    'figure', 'figcaption', 'img', 'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'ruby', 'rt', 'rp', 'wbr', 'span', '#text', ...MATH],
  ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'width', 'height', 'colspan', 'rowspan', 'dir', 'lang', 'start', 'reversed', 'type', 'display', 'mathvariant', 'stretchy', 'fence', 'separator', 'accent', 'accentunder', 'columnalign', 'rowspacing', 'columnspacing', 'linethickness', 'lspace', 'rspace',
    'data-ts', 'data-to', 'data-key', 'data-lead', 'data-embed', 'data-small'],
  ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|data:image\/(?:png|jpe?g|gif|webp);)/i
};
// DOMPurify tests every attribute against that pattern unless told that it can't hold an address
SAFE.ADD_URI_SAFE_ATTR = SAFE.ALLOWED_ATTR.filter(a => !['href', 'src', 'data-small'].includes(a));
let ready = null;
async function sanitizer() {
  if (ready) return ready;
  const p = await lib('purify');
  p.addHook('afterSanitizeAttributes', n => {
    if (n.tagName === 'A' && n.hasAttribute('href')) { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); }
    if (n.tagName === 'IMG' && !n.getAttribute('src')) n.remove();
  });
  return (ready = p);
}
// For HTML that is already in the reader's form (older saves, backups): make it safe, change nothing else
export async function sanitize(html) {
  const p = await sanitizer();
  return p.sanitize(String(html || ''), { ...SAFE, ALLOWED_TAGS: [...SAFE.ALLOWED_TAGS, 'h1', 'h5', 'h6', 'div', 'section', 'article', 'u', 'ins', 'mark', 'abbr', 'time', 'details', 'summary', 'aside', 'header', 'footer', 'main', 'center', 'font', 'address'] });
}
