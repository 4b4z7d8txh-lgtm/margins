// YouTube: the transcript and nothing else. The description and the comments are never even asked for.
//
// YouTube's own "Show transcript" panel is one small request (get_panel). Browsers may only send it from
// youtube.com itself, so it goes through the user's relay, or, without one, through the reader service,
// which opens a youtube.com page and sends the request from there.

import { Problem, request, relayPost, relayUrl, readerPost, hasRelay, fetchText, readJson } from '../net.js';
import { isoDate, tidy } from '../util.js';
import { youtubeUrl } from './url.js';
import { transcriptHtml, parseCaptions, descriptionChapters } from './transcript.js';

// YouTube expects a recent version number, and names its versions by date
function client() {
  const d = new Date(Date.now() - 10 * 864e5);
  return { clientName: 'WEB', clientVersion: `2.${d.toISOString().slice(0, 10).replace(/-/g, '')}.01.00`, hl: 'en', gl: 'US' };
}
export const panelBody = id => ({
  context: { client: client() }, panelId: 'PAmodern_transcript_view',
  params: btoa('\xaa\x09\x0f\x0a\x0b' + id + '\x18\x01') // "the transcript of video <id>", in YouTube's own coding
});

// The panel's answer → { lines: [[seconds, text]…], chapters: [[seconds, title]…] }. This function is also
// sent to the reader service as text, so it may not use anything from outside itself.
export function parsePanel(answer) {
  const lines = [], chapters = [];
  const find = (x, key) => {
    if (!x || typeof x !== 'object') return undefined;
    if (x[key] !== undefined) return x[key];
    for (const k in x) { const v = find(x[k], key); if (v !== undefined) return v; }
    return undefined;
  };
  const stamp = s => String(s || '').split(':').reduce((n, p) => n * 60 + (+p || 0), 0);
  const text = x => (typeof x === 'string' ? x : (x && (x.simpleText || x.content || (x.runs || []).map(r => r.text).join(''))) || '');
  const walk = x => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { x.forEach(walk); return; }
    const m = x.macroMarkersPanelItemViewModel;
    if (m) {
      const start = find(m.onTap, 'startTimeSeconds'), chapter = find(m.item, 'timelineChapterViewModel');
      if (chapter) chapters.push([+start || 0, text(chapter.title)]);
      for (const c of (find(m.item, 'timelineItemViewModel') || {}).contentItems || []) {
        const s = c.transcriptSegmentViewModel;
        if (s) lines.push([start === undefined ? stamp(s.timestamp) : +start, text(s.simpleText || s.snippet || s.text)]);
      }
      return;
    }
    const old = x.transcriptSegmentRenderer; // the panel's earlier form
    if (old) { lines.push([(+old.startMs || 0) / 1000, text(old.snippet)]); return; }
    const head = x.transcriptSectionHeaderRenderer;
    if (head) { chapters.push([(+head.startMs || 0) / 1000, text(find(head, 'headline')) || text(find(head, 'title'))]); return; }
    for (const k in x) walk(x[k]);
  };
  walk(answer);
  return { lines, chapters };
}

/* ================= routes ================= */
async function viaRelay(id, signal) {
  const got = parsePanel(await relayPost({ yt: 'get_panel' }, panelBody(id), { signal }));
  if (!got.lines.length) throw new Problem('no-transcript');
  return got;
}

// Runs inside a youtube.com page that the reader service opens: asks for the panel, keeps only the words,
// and leaves them in the page between two markers.
const pageScript = id => `(async () => {
  const out = document.createElement('pre'); out.id = 'capture-out';
  const pack = x => 'CAPTUREBEGIN' + btoa(unescape(encodeURIComponent(JSON.stringify(x)))) + 'CAPTUREEND';
  try {
    const r = await fetch('/youtubei/v1/get_panel?prettyPrint=false', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(panelBody(id)))} });
    const parse = ${parsePanel};
    out.textContent = pack(r.ok ? parse(await r.json()) : { error: r.status });
  } catch (e) { out.textContent = pack({ error: String(e) }); }
  (document.body || document.documentElement).prepend(out);
})()`;
export function readMarked(text) {
  const m = String(text).replace(/\s+/g, '').match(/CAPTUREBEGIN(.*?)CAPTUREEND/); if (!m) return null;
  try { return JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/[^A-Za-z0-9+/=]/g, ''))))); } catch { return null; }
}
async function viaReader(id, signal) {
  const r = await readerPost({
    url: 'https://www.youtube.com/embed/' + id, injectPageScript: [pageScript(id)],
    waitForSelector: '#capture-out', targetSelector: '#capture-out', noCache: true, timeout: 20
  }, { as: 'text', ms: 45000, signal });
  const got = readMarked(r.text);
  if (!got || got.error) throw new Problem('relay-needed', String(got?.error || 'no answer'));
  if (!got.lines.length) throw new Problem('no-transcript');
  return got;
}

// The relay's first version could only list caption files, which YouTube often refuses to servers
async function viaOldRelay(id, signal) {
  const r = await request(relayUrl({ v: id }), { ms: 20000, signal });
  const j = readJson(r.text), tracks = j.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  if (!tracks.length) throw new Problem(j.playabilityStatus?.status && j.playabilityStatus.status !== 'OK' ? 'relay-old' : 'no-transcript', j.playabilityStatus?.reason);
  const auto = tracks.find(t => t.kind === 'asr'), made = tracks.filter(t => t.kind !== 'asr');
  const pick = made.find(t => auto && t.languageCode === auto.languageCode) || made.find(t => /^en/.test(t.languageCode)) || auto || made[0];
  const file = new URL(pick.baseUrl, 'https://www.youtube.com'); file.searchParams.set('fmt', 'json3');
  const ok = t => t.trim().length > 20;
  const body = await fetchText(file.href, { relay: false, check: ok }).catch(() => request(relayUrl({ caption: file.href }), { signal }).then(x => x.text));
  return { lines: parseCaptions(body).map(l => [l.t, l.text]), chapters: descriptionChapters(j.videoDetails?.shortDescription).map(c => [c.t, c.title]), info: { published: isoDate(j.microformat?.playerMicroformatRenderer?.publishDate) } };
}

/* ================= title, channel, date ================= */
// Works from any web page, so a video always gets its name even when the transcript has to wait
export async function videoInfo(id, signal) {
  const base = { site: 'YouTube', source: 'youtube', thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
  const r = await request('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(youtubeUrl(id)), { ms: 12000, signal });
  if (r.status === 400 || r.status === 404) throw new Problem('video-gone');
  if (!r.ok) return base; // 401/403: private, or its owner turned sharing off
  const j = readJson(r.text);
  return { ...base, title: tidy(j.title), author: tidy(j.author_name) };
}
async function published(id, signal) {
  if (!hasRelay()) return '';
  const fields = 'contents.twoColumnWatchNextResults.results.results.contents.videoPrimaryInfoRenderer.dateText';
  const j = await relayPost({ yt: 'next', fields }, { context: { client: client() }, videoId: id }, { ms: 12000, signal });
  return isoDate((JSON.stringify(j).match(/[A-Z][a-z]{2} \d{1,2}, \d{4}/) || [])[0]);
}

export async function fetchYouTube(id, { signal } = {}) {
  const url = youtubeUrl(id), link = s => `${url}&t=${s}s`;
  const info = videoInfo(id, signal).then(v => ({ v }), e => ({ e })), date = published(id, signal).catch(() => '');
  let got;
  try {
    if (!hasRelay()) got = await viaReader(id, signal).catch(e => { throw ['no-transcript', 'offline', 'cancelled'].includes(e.code) ? e : new Problem('relay-needed', e.message); });
    else got = await viaRelay(id, signal).catch(async e => {
      if (e.code === 'relay-old') return viaOldRelay(id, signal);
      if (['no-transcript', 'offline', 'cancelled'].includes(e.code)) throw e;
      return viaReader(id, signal).catch(() => { throw e; });
    });
    const t = transcriptHtml(got.lines.map(([s, text]) => ({ t: s, text })), { link, chapters: got.chapters.map(([s, title]) => ({ t: s, title })) });
    if (t.words < 5) throw new Problem('no-transcript');
    const { v = {}, e } = await info;
    if (e?.code === 'video-gone') throw e;
    return { site: 'YouTube', thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, ...v, title: v.title || 'YouTube video', canonical: url, source: 'youtube', html: t.html, words: t.words, excerpt: t.excerpt, images: [], published: got.info?.published || await date };
  } catch (e) {
    const { v, e: gone } = await info;
    const problem = gone?.code === 'video-gone' ? gone : e; problem.known = v; // so the list can already show its title
    throw problem;
  }
}
