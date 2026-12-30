// Text brought in by hand: copied from a web page (with its pictures), a transcript, a file or a note.

import { lib } from '../libs.js';
import { Problem } from '../net.js';
import { squash, parseDoc, isoDate, countWords, cut } from '../util.js';
import { finish, prepare, anchorsOf } from './clean.js';
import { fromHtml } from './index.js';
import { parsePasted, parseCaptions, transcriptHtml } from './transcript.js';
import { plainText } from './page.js';
import { youtubeId, youtubeUrl } from './url.js';

const NOWHERE = 'https://example.invalid/'; // when the text has no address of its own
const PAGE = /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<(!doctype html|html|head|body|article|main|section|div|p|h[1-3])\b/i;
const MARKDOWN = /(^|\n)#{1,4} \S|\[[^\]\n]+\]\(https?:|(^|\n)([-*+]|\d+[.)]) \S[^\n]*\n([-*+]|\d+[.)]) \S|\*\*\S[^*\n]*\*\*|(^|\n)> \S|(^|\n)```/;

// `text` is what was pasted, `html` the same with its formatting when there is any, `file` a file's name.
// → { html, words, excerpt, images, and what the text itself says: title, author, site, published, url }
export async function fromPaste({ text = '', html = '', file = '' }, { url = '', title = '' } = {}) {
  text = text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').trim();
  const out = await read(text, html, file, url, title);
  if (!out.words) throw new Problem('empty', 'no text');
  return { images: [], ...out };
}

async function read(text, html, file, url, title) {
  const lines = captions(text, file);
  if (lines && (!html || youtubeId(url))) { const id = youtubeId(url); return transcriptHtml(lines, { link: id ? t => `${youtubeUrl(id)}&t=${t}s` : null }); }

  if (html) {
    const doc = parseDoc(html), anchors = anchorsOf(doc); await keepPictures(doc); prepare(doc, url || NOWHERE);
    const out = await finish(doc.body.innerHTML, { url, title, lead: false, anchors });
    if (out.words >= countWords(text) * 0.6) return out;
  }
  if (PAGE.test(text)) {
    try { const { html, words, excerpt, images, ...about } = await fromHtml(text, url || NOWHERE); return { ...about, html, words, excerpt, images, url: about.canonical }; }
    catch { return finish(text, { url, title, lead: false }); }
  }
  const about = frontMatter(text);
  if (/\.(md|markdown)$/i.test(file) || MARKDOWN.test(about.text)) {
    const marked = await lib('marked'), page = marked.parse(about.text, { gfm: true }), first = parseDoc(page).querySelector('h1');
    const name = title || about.title || squash(first?.textContent);
    return { ...about, title: name, ...(await finish(page, { url: about.url || url, title: name, lead: false })) };
  }
  return { ...about, ...(await finish(plainText(joinLines(about.text)), { url, title, lead: false })) };
}

// Is this a transcript? Then its times stand at the start and come regularly.
function captions(text, file) {
  if (/\.(srt|vtt)$/i.test(file) || /^WEBVTT/.test(text)) return parseCaptions(text);
  const lines = parsePasted(text); if (!lines) return null;
  const first = text.search(/(^|\n)\s*[[(]?(\d{1,2}:)?\d{1,3}:\d{2}/);
  return first <= Math.max(200, text.length * 0.05) && countWords(text) / lines.length < 150 ? lines : null;
}

// The properties at the top of an Obsidian note
function frontMatter(text) {
  const m = text.match(/^---\n([\s\S]{0,4000}?)\n---[ \t]*(\n|$)/); if (!m) return { text };
  const get = names => { const v = m[1].match(new RegExp(`^(?:${names}):[ \\t]*(\\S.*)$`, 'mi')); return v ? squash(v[1].replace(/^(["'])(.*)\1$/, '$2')) : ''; };
  const link = get('source|url|link');
  return { text: text.slice(m[0].length), title: get('title'), author: get('author'), site: get('site'), published: isoDate(get('published|date')), url: /^https?:\/\//.test(link) ? link : '' };
}

// E-mails and PDFs break their text into short lines; put those back together
function joinLines(text) {
  const lines = text.split('\n').filter(l => l.trim());
  const broken = lines.length > 8 && /\n\s*\n/.test(text) && lines.filter(l => l.length > 45 && l.length < 100).length > lines.length * 0.6;
  return broken ? text.split(/\n\s*\n/).map(p => p.replace(/(\p{Ll})-\n(?=\p{Ll})/gu, '$1').replace(/\n/g, ' ')).join('\n\n') : text;
}

// Pictures copied in Safari only last as long as the app is open, so they are stored inside the text
async function keepPictures(doc) {
  let room = 15e6;
  for (const img of doc.querySelectorAll('img[src^="blob:"]')) {
    const data = room > 0 ? await smaller(img.getAttribute('src')).catch(() => '') : '';
    if (data) { room -= data.length; img.setAttribute('src', data); } else img.remove();
  }
}
async function smaller(src) {
  const img = new Image(); img.src = src; await img.decode();
  const scale = Math.min(1, 1400 / img.naturalWidth), c = document.createElement('canvas'), pen = c.getContext('2d');
  c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
  pen.fillStyle = '#fff'; pen.fillRect(0, 0, c.width, c.height); pen.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

// A name for text that has none: its first line
export const firstLine = text => cut(squash(String(text).trim().split('\n').find(l => /[\p{L}\p{N}]/u.test(l)) || '').replace(/^[#>*\s-]+/, ''), 90);
