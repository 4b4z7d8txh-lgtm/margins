// Highlights are kept as positions in the article's plain text (every character of every text node),
// plus the words themselves, so they can be found again when the article's text changes.

import { uid } from './util.js';

/* ================= text and positions ================= */
export function textNodes(root) {
  const w = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT), out = []; let n;
  while ((n = w.nextNode())) out.push(n);
  return out;
}
export const fullText = root => textNodes(root).map(n => n.data).join('');
// The same text without showing the article (nothing loads or runs in this document)
export function htmlBox(html) {
  const box = document.implementation.createHTMLDocument('').createElement('div');
  box.innerHTML = html; return box;
}
export const textOf = html => fullText(htmlBox(html));

export function offsetOf(root, node, offset) {
  const r = root.ownerDocument.createRange(); r.selectNodeContents(root); r.setEnd(node, offset); return r.toString().length;
}
export function rangeAt(root, start, end) {
  const r = root.ownerDocument.createRange(); let pos = 0, started = false;
  for (const n of textNodes(root)) {
    const len = n.data.length;
    if (!started && start < pos + len) { r.setStart(n, start - pos); started = true; }
    if (started && end <= pos + len) { r.setEnd(n, end - pos); return r; }
    pos += len;
  }
  r.setEnd(root, root.childNodes.length); return r;
}

/* ================= finding a highlight again ================= */
// Quotes, dashes and spaces often change when a page is downloaded again
const PLAIN = { '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...' };
function simple(text) {
  let s = ''; const at = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i]; if (/[\s\u00AD\u200B-\u200D\uFEFF]/.test(c)) continue;
    for (const x of PLAIN[c] ?? c.toLowerCase()) { s += x; at.push(i); }
  }
  return { s, at };
}
function closest(full, words, near) {
  let best = -1;
  for (let i = full.indexOf(words); i >= 0; i = full.indexOf(words, i + 1)) { if (best < 0 || Math.abs(i - near) < Math.abs(best - near)) best = i; else break; }
  return best;
}
// → the same highlights with positions in `full`; the ones that can't be found are marked `orphan`
export function anchor(full, list, oldLength = 0) {
  let flat = null; const scale = oldLength ? full.length / oldLength : 1;
  return list.map(h => {
    if (full.slice(h.start, h.end) === h.text && h.text) return h.orphan ? { ...h, orphan: false } : h;
    const near = (h.start || 0) * scale, i = h.text ? closest(full, h.text, near) : -1;
    if (i >= 0) return { ...h, start: i, end: i + h.text.length, orphan: false };
    const want = simple(h.text || '').s;
    if (want.length > 11) {
      flat ??= simple(full);
      const nearFlat = flat.at.findIndex(p => p >= near), j = closest(flat.s, want, nearFlat < 0 ? 0 : nearFlat);
      if (j >= 0) { const start = flat.at[j], end = flat.at[j + want.length - 1] + 1; return { ...h, start, end, text: full.slice(start, end), orphan: false }; }
    }
    return { ...h, orphan: true };
  });
}
export const inOrder = list => [...list].sort((a, b) => (!!a.orphan - !!b.orphan) || (a.start - b.start));

/* ================= showing them ================= */
const BLOCK = /^(P|DIV|H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|FIGURE|FIGCAPTION|TABLE|THEAD|TBODY|TR|TD|TH|HR|SECTION|ARTICLE|HEADER|FOOTER|DL|DT|DD|ASIDE|IMG|PICTURE)$/;
const BLOCKY = /^(TABLE|TBODY|THEAD|TR|UL|OL|DL)$/;
export function paint(root, list) {
  const doc = root.ownerDocument;
  for (const h of inOrder(list)) {
    if (h.orphan) continue;
    let pos = 0, first = true;
    for (const n of textNodes(root)) {
      const len = n.data.length, from = pos; pos += len;
      if (pos <= h.start) continue;
      if (from >= h.end) break;
      const s = Math.max(h.start - from, 0), e = Math.min(h.end - from, len);
      if (e <= s) continue;
      if (!n.data.trim() && (n.parentNode === root || BLOCKY.test(n.parentNode.nodeName) || BLOCK.test(n.previousSibling?.nodeName || '') || BLOCK.test(n.nextSibling?.nodeName || ''))) continue; // spaces between blocks
      if (n.parentNode.closest?.('[data-ts]')) continue; // a transcript's times are not part of the words
      let t = n; if (e < len) t.splitText(e); if (s > 0) t = t.splitText(s);
      const m = doc.createElement('mark'); m.className = 'hl' + (h.note ? ' has-note' : ''); m.dataset.id = h.id;
      if (first) { m.tabIndex = 0; m.setAttribute('role', 'button'); m.setAttribute('aria-label', 'Highlight' + (h.note ? ' with a note' : '') + ': ' + h.text.slice(0, 80)); first = false; }
      t.parentNode.insertBefore(m, t); m.appendChild(t);
    }
  }
}
export function unpaint(root) {
  root.querySelectorAll('mark.hl').forEach(m => m.replaceWith(...m.childNodes)); root.normalize();
}

/* ================= making one ================= */
// The words of a range with paragraph breaks kept, without timestamps and footnote numbers
export function quoteOf(range) {
  const d = document.createElement('div'); d.appendChild(range.cloneContents());
  d.querySelectorAll('[data-ts], sup a[data-to], a[data-to] sup').forEach(t => (t.closest('sup') || t).remove());
  d.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  d.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,blockquote,div,pre,tr,figure,figcaption,dd,dt').forEach(el => el.append('\n\n'));
  return d.textContent.replace(/[ \t\u00A0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// In a transcript: the time shown at the start of the paragraph a position is in
export function secondsAt(root, position) {
  let pos = 0, found = null;
  for (const n of textNodes(root)) {
    if (pos > position) break;
    if (n.parentNode.closest('[data-ts]')) found = n.data;
    pos += n.data.length;
  }
  return found === null ? null : found.split(':').reduce((s, x) => s * 60 + (parseInt(x, 10) || 0), 0);
}
// A selected range → the new highlight and the list it goes in. It absorbs any highlight it touches.
export function addHighlight(root, range, list) {
  let start = offsetOf(root, range.startContainer, range.startOffset), end = offsetOf(root, range.endContainer, range.endOffset);
  const full = fullText(root);
  while (start < end && /\s/.test(full[start])) start++;
  while (end > start && /\s/.test(full[end - 1])) end--;
  if (end <= start) return null;
  const notes = [], keep = []; let createdAt = Date.now();
  for (const h of list) {
    if (!h.orphan && h.end > start && h.start < end) { start = Math.min(start, h.start); end = Math.max(end, h.end); createdAt = Math.min(createdAt, h.createdAt || createdAt); if (h.note) notes.push(h.note); }
    else keep.push(h);
  }
  const quote = quoteOf(rangeAt(root, start, end)); if (!quote) return null;
  const h = { id: uid(), start, end, text: full.slice(start, end), quote, note: notes.join('\n\n'), createdAt }, t = secondsAt(root, start);
  if (t !== null) h.t = t;
  return { h, list: [...keep, h] };
}
