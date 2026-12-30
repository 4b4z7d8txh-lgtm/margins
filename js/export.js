// Notes as Markdown files, made for Obsidian but plain enough for any other app.

import { S } from './settings.js';
import { getBody, update, hasNotes } from './store.js';
import { inOrder, htmlBox, paint } from './highlights.js';
import { squash, clock, localDate } from './util.js';
import { youtubeId } from './extract/url.js';

/* ================= one note ================= */
export const fileName = a => (a.title || 'Untitled').replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/[\u0000-\u001F]/g, '').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 100).trim() || 'Untitled';
const tagList = () => S.tags.split(',').map(t => t.trim().replace(/^#/, '').replace(/\s+/g, '-')).filter(Boolean);
const quote = text => text.split('\n').map(l => (l ? '> ' + l : '>')).join('\n');

// A moment in a video, as a link that starts there
export function momentLink(a, seconds) {
  if (!Number.isFinite(seconds)) return '';
  return youtubeId(a.url) ? `[${clock(seconds)}](${a.url}&t=${Math.floor(seconds)}s)` : clock(seconds);
}

export function buildMd(a, html = '') {
  const text = v => JSON.stringify(squash(v)), tags = tagList();
  const top = ['---', 'title: ' + text(a.title)];
  if (a.author) top.push('author: ' + text(a.author));
  if (a.site) top.push('site: ' + text(a.site));
  if (a.url) top.push('source: ' + JSON.stringify(a.url));
  if (a.published) top.push('published: ' + a.published);
  top.push('saved: ' + localDate(a.savedAt), 'exported: ' + localDate(), 'highlights: ' + a.highlights.length);
  if (tags.length) top.push('tags:', ...tags.map(t => '  - ' + t));
  const out = [...top, '---', '', '# ' + squash(a.title), ''];
  const by = [a.author, a.site].filter(Boolean).join(' · ');
  if (by || a.url) out.push([by, a.url ? `[Original](${a.url})` : ''].filter(Boolean).join(' — '), '');
  if (a.note.trim()) out.push('## Summary', '', a.note.trim(), '');
  if (a.ideas.length) {
    out.push('## Ideas', '');
    for (const i of a.ideas) out.push('- ' + i.text.trim().replace(/\n+/g, '\n  ') + (Number.isFinite(i.t) ? ` (${momentLink(a, i.t)})` : ''));
    out.push('');
  }
  out.push('## Highlights', '');
  if (!a.highlights.length) out.push('_No highlights yet._', '');
  for (const h of inOrder(a.highlights)) {
    out.push(quote(h.quote || h.text) + (Number.isFinite(h.t) ? `\n>\n> — ${momentLink(a, h.t)}` : ''), '');
    if (h.note?.trim()) out.push('**Note:** ' + h.note.trim(), '');
  }
  if (html) out.push('## Full text', '', toMarkdown(html, a.highlights), '');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
// With the whole article when that is switched on in Settings
export const noteFor = async a => buildMd(a, S.fullText ? (await getBody(a.id)).html : '');

/* ================= the article's own text as Markdown ================= */
const safe = s => s.replace(/[\\`*_[\]<]/g, '\\$&');
export function toMarkdown(html, highlights = []) {
  const box = htmlBox(html); if (highlights.length) paint(box, highlights);
  const notes = new Map(); // footnotes: key → its number
  for (const a of box.querySelectorAll('sup a[data-to], a[data-to]:has(sup)')) { const k = a.dataset.to, n = squash(a.textContent).replace(/[^\p{L}\p{N}-]/gu, ''); if (n && n.length < 5 && [...box.querySelectorAll('li[data-key]')].some(li => li.dataset.key === k)) notes.set(k, n); }

  const inline = node => {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { out += safe(n.data.replace(/\s+/g, ' ')); continue; }
      if (n.nodeType !== 1) continue;
      const around = mark => { const [, a, x, b] = inline(n).match(/^(\s*)([\s\S]*?)(\s*)$/); return x ? a + mark + x + mark + b : a + b; };
      switch (n.tagName) {
        case 'BR': out += '  \n'; break;
        case 'STRONG': case 'B': out += around('**'); break;
        case 'EM': case 'I': out += around('*'); break;
        case 'S': case 'DEL': out += around('~~'); break;
        case 'MARK': out += around('=='); break;
        case 'CODE': case 'KBD': case 'SAMP': { const t = squash(n.textContent), f = t.includes('`') ? '``' : '`'; out += t ? f + (f.length > 1 ? ` ${t} ` : t) + f : ''; break; }
        case 'IMG': out += picture(n); break;
        case 'A': {
          if (notes.has(n.dataset.to)) { out += `[^${notes.get(n.dataset.to)}]`; break; }
          const t = inline(n), href = n.getAttribute('href'); out += href && t.trim() ? `[${t.trim()}](${href.replace(/[()\s]/g, encodeURIComponent).replace(/\(/g, '%28').replace(/\)/g, '%29')})${/\s$/.test(t) ? ' ' : ''}` : t; break;
        }
        case 'MATH': case 'math': out += `$${squash(n.textContent)}$`; break;
        default: out += inline(n);
      }
    }
    return out;
  };
  const picture = n => `![${(n.getAttribute('alt') || '').replace(/[[\]\n]/g, ' ').trim()}](${(n.getAttribute('src') || '').replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29')})`;
  const line = n => inline(n).replace(/[ \t]+/g, ' ').replace(/ ?  \n ?/g, '  \n').trim();
  const start = s => s.replace(/^(#{1,6}\s|[-+]\s|>|\d+[.)]\s)/, x => (/^\d/.test(x) ? x.replace(/[.)]/, '\\$&') : '\\' + x));
  const blockish = 'p,h2,h3,h4,h1,h5,h6,ul,ol,blockquote,pre,figure,table,hr,dl,div,section';

  const blocks = (node, tight = false) => {
    const out = []; let loose = [];
    const flush = () => { if (!loose.length) return; const p = document.implementation.createHTMLDocument('').createElement('p'); loose.forEach(x => p.append(x.cloneNode(true))); const t = line(p); if (t) out.push(start(t)); loose = []; };
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3 || (n.nodeType === 1 && !n.matches(blockish))) { loose.push(n); continue; }
      flush(); if (n.nodeType !== 1) continue;
      const tag = n.tagName;
      if (/^H\d$/.test(tag)) out.push('#'.repeat(Math.min(6, +tag[1] + 1)) + ' ' + line(n).replace(/\n/g, ' '));
      else if (tag === 'P') { const t = line(n); if (t) out.push(start(t)); }
      else if (tag === 'HR') out.push('---');
      else if (tag === 'PRE') out.push('```\n' + n.textContent.replace(/\n+$/, '') + '\n```');
      else if (tag === 'BLOCKQUOTE') out.push(quote(blocks(n).join('\n\n')));
      else if (tag === 'FIGURE') out.push([...n.children].filter(c => c.tagName !== 'FIGCAPTION').map(c => line({ childNodes: [c] })).concat(n.querySelector('figcaption') ? '*' + line(n.querySelector('figcaption')).replace(/\*/g, '') + '*' : []).filter(Boolean).join('\n\n'));
      else if (tag === 'UL' || tag === 'OL') {
        let i = +(n.getAttribute('start') || 1); const items = [];
        for (const li of n.children) {
          const k = li.dataset?.key, body = blocks(li, true).join(li.querySelector('p') ? '\n\n' : '\n');
          if (notes.has(k)) { out.push(`[^${notes.get(k)}]: ` + body.replace(/\n(?=.)/g, '\n    ')); continue; }
          const mark = tag === 'OL' ? `${i++}. ` : '- '; items.push(mark + body.replace(/\n(?=.)/g, '\n' + ' '.repeat(mark.length)));
        }
        if (items.length) out.push(items.join('\n'));
      }
      else if (tag === 'TABLE') {
        const rows = [...n.rows].map(r => [...r.cells].map(c => line(c).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|')));
        const wide = Math.max(...rows.map(r => r.length)), row = r => '| ' + Array.from({ length: wide }, (_, i) => r[i] || '').join(' | ') + ' |';
        if (rows.length) out.push([row(rows[0]), '|' + ' --- |'.repeat(wide), ...rows.slice(1).map(row)].join('\n'));
      }
      else if (tag === 'DL') out.push([...n.children].map(c => (c.tagName === 'DT' ? `**${line(c)}**` : blocks(c).join('\n\n'))).join('\n\n'));
      else out.push(...blocks(n));
    }
    flush();
    return tight ? out : out.filter(Boolean);
  };
  return blocks(box).join('\n\n');
}

/* ================= getting files out ================= */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch {} t.remove(); return ok;
}
export function openLink(href, tab = false) { const l = document.createElement('a'); l.href = href; l.rel = 'noopener noreferrer'; if (tab) l.target = '_blank'; document.body.append(l); l.click(); l.remove(); }
export function download(name, data, type = 'text/markdown') {
  const l = document.createElement('a'), url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  l.href = url; l.download = name; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 30e3);
}
// [{ name, text }] → the share sheet where there is one, otherwise a download (several files as one .zip).
// Answers 'shared', 'downloaded' or 'cancelled'.
export async function deliver(files, { type = 'text/markdown', zipName = 'capture-notes' } = {}) {
  const list = files.map(f => new File([f.text], f.name, { type }));
  if (navigator.canShare?.({ files: list }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: list }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; console.warn('share', e); }
  }
  if (list.length === 1) download(files[0].name, list[0], type);
  else download(`${zipName}-${localDate()}.zip`, zip(files), 'application/zip');
  return 'downloaded';
}
// Several notes at once, each with a name of its own
export async function noteFiles(list) {
  const used = new Set(), out = [];
  for (const a of list) {
    const base = fileName(a); let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} ${i}`;
    used.add(name.toLowerCase()); out.push({ name: name + '.md', text: await noteFor(a) });
  }
  return out;
}
export const markExported = list => Promise.all(list.map(a => update(a.id, { exportedAt: Date.now() })));
export const withNotes = list => list.filter(a => !a.deletedAt && hasNotes(a));

/* ---------- Obsidian ---------- */
export async function sendToObsidian(a) {
  const md = await noteFor(a), folder = S.folder.trim().replace(/^\/+|\/+$/g, ''), q = [];
  if (S.vault.trim()) q.push('vault=' + encodeURIComponent(S.vault.trim()));
  q.push('file=' + encodeURIComponent((folder ? folder + '/' : '') + fileName(a)));
  if (S.overwrite) q.push('overwrite=true');
  const copied = await copyText(md); // also a safety net: the note is on the clipboard whatever happens
  q.push(copied && md.length > 30000 ? 'clipboard=true' : 'content=' + encodeURIComponent(md)); // a link can only be so long
  openLink('obsidian://new?' + q.join('&'));
  await markExported([a]);
  return copied;
}

/* ---------- a small .zip, stored without compression ---------- */
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export function zip(files) {
  const enc = new TextEncoder(), parts = [], index = []; let at = 0;
  const d = new Date(), time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, date = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
  const head = (sig, size, fill) => { const v = new DataView(new ArrayBuffer(size)); v.setUint32(0, sig, true); fill(v); return new Uint8Array(v.buffer); };
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.text); let crc = 0xFFFFFFFF; for (const b of data) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8); crc = (crc ^ 0xFFFFFFFF) >>> 0;
    const common = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, date, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, data.length, true); v.setUint16(o + 22, name.length, true); };
    const local = head(0x04034B50, 30, v => common(v, 4)), start = at;
    index.push(head(0x02014B50, 46, v => { v.setUint16(4, 20, true); common(v, 6); v.setUint32(42, start, true); }), name);
    parts.push(local, name, data); at += local.length + name.length + data.length;
  }
  const size = index.reduce((s, x) => s + x.length, 0);
  return new Blob([...parts, ...index, head(0x06054B50, 22, v => { v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true); })], { type: 'application/zip' });
}
