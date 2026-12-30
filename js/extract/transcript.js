// Caption lines → a transcript that reads like an article.
// A line is { t: seconds, text, speaker? }. Chapters are { t: seconds, title }.

import { esc, tidy, squash, clock, countWords, cut, parseDoc } from '../util.js';

/* ================= reading caption files ================= */
const seconds = s => { const m = s.match(/(?:(\d+):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?/); return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] + (m[4] ? +m[4].padEnd(3, '0') / 1000 : 0) : null; };

// WebVTT and SRT: "00:01:02.500 --> …", then the words; <v Name> marks who speaks
export function parseCues(body) {
  const out = [];
  for (const block of String(body).replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n'), i = lines.findIndex(l => l.includes('-->')); if (i < 0) continue;
    const t = seconds(lines[i].split('-->')[0]); if (t === null) continue;
    let raw = lines.slice(i + 1).join(' ');
    const who = raw.match(/<v(?:\.[^\s>]*)?\s+([^>]+)>/);
    raw = raw.replace(/<[^>]+>/g, '');
    // rolling captions repeat the previous line before adding to it
    const last = out[out.length - 1], text = squash(raw);
    if (!text || (last && last.text === text)) continue;
    out.push({ t, text: last && text.startsWith(last.text + ' ') ? text.slice(last.text.length + 1) : text, speaker: who ? who[1].trim() : '' });
  }
  return out;
}
// YouTube's own caption files: JSON ("json3") or XML
export function parseCaptions(body) {
  const s = String(body).trim();
  if (s.startsWith('{')) return (JSON.parse(s).events || []).filter(e => e.segs).map(e => ({ t: (e.tStartMs || 0) / 1000, text: e.segs.map(x => x.utf8 || '').join('') }));
  if (/^WEBVTT/.test(s) || /-->/.test(s.slice(0, 500))) return parseCues(s);
  const doc = new DOMParser().parseFromString(s, 'text/xml');
  const one = [...doc.getElementsByTagName('text')].map(n => ({ t: parseFloat(n.getAttribute('start')) || 0, text: n.textContent }));
  return one.length ? one : [...doc.getElementsByTagName('p')].map(n => ({ t: (+n.getAttribute('t') || 0) / 1000, text: n.textContent }));
}
// A transcript someone copied from YouTube or another site: "0:05" on its own line or before the words
export function parsePasted(text) {
  const s = String(text).replace(/\r/g, '');
  if (/\d\s*-->\s*\d/.test(s)) return parseCues(s);
  const out = []; let cur = null;
  for (const line of s.split('\n')) {
    const l = line.trim();
    if (!l || /^\d+ (hours?|minutes?|seconds?)(, \d+ (minutes?|seconds?))*$/i.test(l)) continue; // read-aloud times that come along when copying
    const m = l.match(/^[[(]?((?:\d{1,2}:)?\d{1,3}:\d{2})[\])]?\s*[-–—:|]?\s*(.*)$/);
    if (m) { cur = { t: seconds(m[1]), text: m[2] }; out.push(cur); }
    else if (cur) cur.text += ' ' + l;
  }
  return out.filter(x => x.text.trim()).length >= 3 ? out : null;
}
// "0:00 Intro" lines in a video's description are its chapters (at least three, the first at 0:00)
export function descriptionChapters(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*[([]?((?:\d{1,2}:)?\d{1,2}:\d{2})[)\]]?\s*[-–—:|]?\s*(\S.*)$/);
    if (m) out.push({ t: seconds(m[1]), title: m[2].trim() });
  }
  return out.length >= 3 && out[0].t === 0 ? out : [];
}

/* ================= lines → clean pieces ================= */
const SOUND = /music|applause|laugh|chuckl|cheer|sigh|gasp|cough|sniff|crying|silence|inaudible|crosstalk|clears? throat|whoosh|beep|bell|ding|static|noise|background|foreign|singing|groan|yawn|snor|whistl|clap/i;
function cleanLine(raw) {
  return tidy(raw)
    .replace(/[♪♫♬]+/g, ' ')
    .replace(/\[\s*_+\s*\]/g, '…') // a word YouTube blanked out
    .replace(/\[([^\]]{1,60})\]/g, (all, x) => (SOUND.test(x) || /^[A-Z][A-Z\s,'-]*$/.test(x) ? ' ' : all))
    .replace(/\(([^)]{1,60})\)/g, (all, x) => (SOUND.test(x) && x.split(' ').length < 5 || /^[A-Z][A-Z\s,'-]{3,}$/.test(x) ? ' ' : all))
    .replace(/\s+/g, ' ').trim();
}
const NAME = /^((?:[A-Z][A-Z.'’-]+|[A-Z]\.)(?:\s+(?:[A-Z][A-Z.'’-]+|[A-Z]\.|\d{1,2})){0,3}|Speaker \d{1,2}):\s+(?=\S)/;
const titleCase = s => (/^Speaker/.test(s) ? s : s.toLowerCase().replace(/(^|[\s.'’-])\p{L}/gu, c => c.toUpperCase()));
const DENSE = /[\u0E00-\u0E7F\u3040-\u30FF\u3400-\u9FFF]/;
const END = /[.!?…。！？]["'”’)\]»]*$/;

// Automatic captions often come without any punctuation. People do start new thoughts with these words.
const TURN = /^(so|now|okay|ok|but|alright|anyway|and (so|then|now)|next|finally|let's|first of all|well)\b/i;
const SPLIT_PROSE = /(?<=[.!?…]["'”’)\]]*)\s+(?=["'“‘(\[¿¡]*[\p{Lu}\p{N}])|(?<=[。！？][」』”]?)/u;
const SPLIT_BARE = /\s+(?=(?:so|now|okay|ok|but|alright|anyway|and so|and then|and now|let's|first of all)\s)/i;

// Split at sentence ends and speaker changes, giving every piece its own (estimated) time
function pieces(lines, prose, marks) {
  const out = [];
  lines.forEach((l, i) => {
    let text = cleanLine(l.text); if (!text || !/[\p{L}\p{N}]/u.test(text)) return;
    const next = lines[i + 1]?.t ?? l.t + 4, span = Math.min(12, Math.max(0.5, next - l.t)), full = text.length;
    let at = 0;
    const turns = text.split(/(?:^|\s)(?:>>+|&gt;&gt;)\s*|(?:^|\s)[-–—]\s(?=["“¿¡]?\p{Lu})/u);
    const dashes = /^[-–—]\s/.test(text) || />>/.test(text);
    (dashes ? turns : [text]).forEach((turn, k) => {
      const name = turn.match(NAME); let speaker = l.speaker || '';
      if (name) { speaker = titleCase(name[1]); turn = turn.slice(name[0].length); }
      const fresh = (dashes && (k > 0 || !/^\s*$/.test(turns[0]))) || !!name;
      let parts = turn.split(prose ? SPLIT_PROSE : SPLIT_BARE).filter(s => s.trim());
      if (!prose) parts = parts.flatMap(s => { const from = at; at += s.length + 1; return atChapter(s, l.t + span * (from / full), span / full, marks); });
      if (!prose) at -= turn.length + 1;
      parts.forEach((s, j) => {
        out.push({ t: l.t + span * (at / full), text: s.trim(), speaker, turn: fresh && j === 0, words: countWords(s), slow: 0 });
        at += s.length + 1;
      });
    });
    const last = out[out.length - 1]; if (last) last.slow = span - countWords(text) / 2.7; // time left over = a pause
  });
  return out;
}

// A chapter that begins in the middle of an unpunctuated line: cut the line where the time says so
function atChapter(text, from, perChar, marks) {
  const mark = marks.find(m => m.t > from + 0.75 && m.t < from + text.length * perChar - 0.75); if (!mark) return [text];
  const cutAt = text.indexOf(' ', Math.max(0, Math.round((mark.t - from) / perChar) - 4));
  return cutAt > 0 ? [text.slice(0, cutAt), text.slice(cutAt + 1)] : [text];
}

/* ================= pieces → paragraphs ================= */
export function transcriptHtml(lines, { link = null, chapters = [] } = {}) {
  const marks = chapters.filter(c => c && c.title).sort((a, b) => a.t - b.t);
  const sorted = [...lines].filter(l => l.text && isFinite(l.t)).sort((a, b) => a.t - b.t);
  const raw = sorted.map(l => cleanLine(l.text)).join(' ');
  const prose = (raw.match(/[.!?…。！？](?=["'”’)\]»]*(\s|$|[\u3040-\u9FFF]))/g) || []).length > Math.max(2, countWords(raw) / 70); // automatic captions often have no punctuation
  const list = pieces(sorted, prose, marks), words = list.reduce((s, p) => s + p.words, 0);
  const voices = new Set(list.map(p => p.speaker).filter(Boolean));
  const out = []; let para = null, ci = 0, said = '', open = '';
  const flush = () => {
    if (!para) return;
    if (open) { out.push(`<h2>${esc(open)}</h2>`); open = ''; }
    const text = para.text.reduce((s, x) => s + (s && !(DENSE.test(s.slice(-1)) && DENSE.test(x[0])) ? ' ' : '') + x, '');
    const time = clock(para.t), stamp = link ? `<a data-ts href="${esc(link(Math.floor(para.t)))}">${time}</a> ` : `<span data-ts>${time}</span> `;
    const label = para.speaker && para.speaker !== said ? `<strong>${esc(para.speaker)}:</strong> ` : '';
    said = para.speaker || said;
    out.push(`<p>${stamp}${label}${esc(text)}</p>`); para = null;
  };
  list.forEach((p, i) => {
    const before = list[i - 1], sentence = !before || END.test(before.text);
    // a chapter starts at the next sentence, unless that takes too long
    if (ci < marks.length && marks[ci].t <= p.t + 0.75 && (!prose || sentence || p.t - marks[ci].t > 10)) {
      while (ci + 1 < marks.length && marks[ci + 1].t <= p.t + 0.75) ci++;
      flush(); open = chapterName(marks[ci++].title); if (voices.size) said = '';
    }
    if (para) {
      const paused = before.slow > 1.5;
      if ((p.speaker && p.speaker !== para.speaker) || p.turn) flush();
      else if (prose ? sentence && (para.words >= 75 || (para.words >= 40 && paused)) : (para.words >= 60 && TURN.test(p.text)) || (para.words >= 40 && paused) || para.words >= 110) flush();
      else if (para.words >= 170) flush();
    }
    para ??= { t: p.t, speaker: p.speaker, words: 0, text: [] };
    para.text.push(p.text); para.words += p.words;
  });
  flush();
  const all = list.map(p => p.text).join(' ');
  return { html: out.join('\n'), words, excerpt: cut(all, 240) };
}
const chapterName = t => tidy(t).replace(/^chapter \d+:\s+/i, '');

/* ================= transcripts published as text or a web page ================= */
export function plainTranscript(body) {
  const pasted = parsePasted(body); if (pasted) return transcriptHtml(pasted);
  const s = String(body).replace(/\r/g, ''), parts = s.split(/\n\s*\n/).length > 2 ? s.split(/\n\s*\n/) : s.split('\n');
  const html = parts.map(squash).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('\n'), text = squash(parseDoc(html).body.textContent);
  return { html, words: countWords(text), excerpt: cut(text, 240) };
}
