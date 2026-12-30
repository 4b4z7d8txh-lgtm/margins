// Podcast episodes from Apple Podcasts or Spotify links → their transcript.
// The show's public RSS feed often lists one; otherwise AssemblyAI can write it, with the user's own key.

import { S } from '../settings.js';
import { Problem, request, fetchText, fetchJson, viaRoutes } from '../net.js';
import { parseDoc, tidy, plain, isoDate, cut } from '../util.js';
import { applePodcast, spotifyEpisode } from './url.js';
import { finish } from './clean.js';
import { parseCues, transcriptHtml, plainTranscript } from './transcript.js';

const PODCAST_NS = 'https://podcastindex.org/namespace/1.0';
const textOf = (el, tag) => (el?.getElementsByTagName(tag)[0]?.textContent || '').trim();
const metaTag = (html, name) => tidy(parseDoc(html).querySelector(`meta[property="${name}"],meta[name="${name}"]`)?.getAttribute('content') || '');

/* ================= finding the episode ================= */
async function lookUpApple({ show, ep }, url) {
  if (!ep) throw new Problem('podcast-show');
  const found = (await fetchJson(`https://itunes.apple.com/lookup?id=${show}&entity=podcastEpisode&limit=200`)).results || [];
  const feed = found.find(r => r.feedUrl) || {}, e = found.find(r => String(r.trackId) === ep);
  const base = { show: feed.collectionName, thumb: feed.artworkUrl600 || feed.artworkUrl100 || '', feeds: feed.feedUrl ? [feed.feedUrl] : [] };
  if (e) return { ...base, guid: e.episodeGuid, title: e.trackName, audio: e.episodeUrl, about: e.description, published: e.releaseDate, thumb: e.artworkUrl600 || base.thumb };
  // older than the 200 newest: its Apple page still has the title
  const title = await viaRoutes(url, p => metaTag(p.text, 'og:title') || Promise.reject(new Problem('empty')), { direct: false }).catch(() => '');
  return { ...base, title: title.replace(/[\u200e\u200f]/g, '').replace(/\s+[-–|]\s+Apple Podcasts$/, '') };
}
async function lookUpSpotify(id) {
  const link = 'https://open.spotify.com/episode/' + id;
  const card = await fetchJson('https://open.spotify.com/oembed?url=' + encodeURIComponent(link)).catch(() => ({}));
  const page = await viaRoutes(link, p => (metaTag(p.text, 'og:title') ? p.text : Promise.reject(new Problem('empty'))), { direct: false }).catch(() => '');
  const about = metaTag(page, 'og:description') + ' ' + metaTag(page, 'description');
  const title = card.title || metaTag(page, 'og:title'), show = (about.match(/episode from (.+?) on Spotify/i) || about.match(/^(.+?) · Episode/i) || [])[1] || '';
  if (!title || !show) throw Object.assign(new Problem('spotify'), { known: { title, thumb: card.thumbnail_url || '' } });
  const s = await fetchJson('https://itunes.apple.com/search?media=podcast&entity=podcast&limit=5&term=' + encodeURIComponent(show));
  const shows = (s.results || []).filter(r => r.feedUrl).sort((a, b) => (plain(b.collectionName) === plain(show)) - (plain(a.collectionName) === plain(show)));
  return { title, show, thumb: card.thumbnail_url || '', feeds: shows.slice(0, 3).map(r => r.feedUrl) };
}

/* ================= the show's feed ================= */
async function readFeed(url) {
  const xml = await fetchText(url, { check: t => /<(rss|feed|channel)[\s>]/i.test(t.slice(0, 5000)) });
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (!doc.getElementsByTagName('item').length) throw new Problem('podcast-feed');
  return doc;
}
// by id, then audio file, then title
function findItem(doc, ep) {
  const items = [...doc.getElementsByTagName('item')];
  const audio = i => i.getElementsByTagName('enclosure')[0]?.getAttribute('url') || '', bare = u => (u || '').split('?')[0].replace(/^https?:\/\//, '').toLowerCase();
  const want = plain(ep.title || '');
  return (ep.guid && items.find(i => textOf(i, 'guid') === ep.guid)) || (ep.audio && items.find(i => bare(audio(i)) === bare(ep.audio)))
    || (want && items.find(i => plain(textOf(i, 'title')) === want))
    || (want.length > 12 && items.find(i => { const t = plain(textOf(i, 'title')); return t.length > 8 && (t.includes(want) || want.includes(t)); })) || null;
}
function itemInfo(doc, item) {
  const channel = doc.getElementsByTagName('channel')[0];
  const tags = new Set([...item.getElementsByTagNameNS(PODCAST_NS, 'transcript'), ...item.getElementsByTagName('podcast:transcript')]);
  return {
    title: textOf(item, 'title'), show: channel ? [...channel.children].find(c => c.tagName === 'title')?.textContent.trim() || '' : '', author: textOf(item, 'itunes:author') || textOf(channel, 'itunes:author'),
    audio: item.getElementsByTagName('enclosure')[0]?.getAttribute('url') || '', published: textOf(item, 'pubDate'),
    thumb: item.getElementsByTagName('itunes:image')[0]?.getAttribute('href') || channel?.getElementsByTagName('itunes:image')[0]?.getAttribute('href') || '',
    about: tidy(parseDoc(textOf(item, 'description') || textOf(item, 'itunes:summary')).body.textContent),
    transcripts: [...tags].map(t => ({ url: t.getAttribute('url') || '', type: (t.getAttribute('type') || '').toLowerCase() })).filter(t => t.url)
  };
}

/* ================= published transcripts ================= */
const KINDS = ['vtt', 'json', 'srt', 'html', 'text'];
function kindOf({ url, type }) {
  const u = url.toLowerCase().split('?')[0];
  if (/vtt/.test(type) || u.endsWith('.vtt')) return 'vtt';
  if (/json/.test(type) || u.endsWith('.json')) return 'json';
  if (/srt|subrip/.test(type) || u.endsWith('.srt')) return 'srt';
  if (/html/.test(type) || /\.html?$/.test(u)) return 'html';
  return 'text';
}
async function readTranscript(t) {
  const kind = kindOf(t), body = await fetchText(t.url, { check: b => b.trim().length > 50 });
  if (kind === 'vtt' || kind === 'srt' || /-->/.test(body.slice(0, 2000))) return transcriptHtml(parseCues(body));
  if (kind === 'json') return transcriptHtml((JSON.parse(body).segments || []).map(s => ({ t: +s.startTime || 0, text: s.body || '', speaker: s.speaker || '' })));
  if (kind === 'html') { const r = await finish(parseDoc(body).body, { url: t.url, lead: false }); return { html: r.html, words: r.words, excerpt: r.excerpt }; }
  return plainTranscript(body);
}

/* ================= AssemblyAI (optional, the user's own key) ================= */
const AAI = 'https://api.assemblyai.com/v2/transcript';
async function assembly(path, init = {}) {
  const r = await request(AAI + path, { ...init, headers: { authorization: S.aaiKey.trim(), 'content-type': 'application/json' } });
  let j = {}; try { j = JSON.parse(r.text); } catch {}
  if (r.status === 401) throw new Problem('aai-key');
  if (!r.ok) throw new Problem('aai', j.error || 'HTTP ' + r.status);
  return j;
}
// → { done: false } while it is being written, or the finished transcript
export async function checkTranscription(id) {
  const j = await assembly('/' + encodeURIComponent(id));
  if (j.status === 'error') throw new Problem('aai', j.error || '');
  if (j.status !== 'completed') return { done: false };
  const said = (j.utterances?.length ? j.utterances : j.words || []).map(u => ({ t: (u.start || 0) / 1000, text: u.text, speaker: u.speaker ? 'Speaker ' + u.speaker : '' }));
  return { done: true, ...transcriptHtml(said.length ? said : [{ t: 0, text: j.text || '' }]) };
}

/* ================= all together ================= */
export async function fetchPodcast(url) {
  const apple = applePodcast(url);
  const ep = apple ? await lookUpApple(apple, url) : await lookUpSpotify(spotifyEpisode(url));
  const known = { title: ep.title || '', site: ep.show || 'Podcast', thumb: ep.thumb || '', source: 'podcast', excerpt: cut(tidy(ep.about || ''), 240), published: isoDate(ep.published) };
  const fail = (code, detail) => Object.assign(new Problem(code, detail), { known });
  if (!ep.feeds.length) throw fail('podcast-feed');
  let info = null, reached = false;
  for (const f of ep.feeds) {
    try { const doc = await readFeed(f), item = findItem(doc, ep); reached = true; if (item) { info = itemInfo(doc, item); break; } } catch (e) { if (e.code === 'offline') throw e; console.warn('feed', e); }
  }
  const base = {
    ...known, title: info?.title || known.title, author: info?.author || '', site: info?.show || known.site, published: known.published || isoDate(info?.published),
    excerpt: known.excerpt || cut(info?.about || '', 240), thumb: known.thumb || info?.thumb || '', canonical: url, images: []
  };
  Object.assign(known, base);
  for (const t of (info?.transcripts || []).sort((a, b) => KINDS.indexOf(kindOf(a)) - KINDS.indexOf(kindOf(b)))) {
    try { const r = await readTranscript(t); if (r.words > 60) return { ...base, html: r.html, words: r.words, excerpt: base.excerpt || r.excerpt }; } catch (e) { console.warn('transcript', t.url, e); }
  }
  const audio = info?.audio || ep.audio || '';
  if (S.aaiKey.trim() && audio) {
    const j = await assembly('', { method: 'POST', body: JSON.stringify({ audio_url: audio, speaker_labels: true, language_detection: true }) }).catch(e => { e.known = known; throw e; });
    if (!j.id) throw fail('aai');
    return { ...base, html: '', words: 0, pending: { aai: j.id } };
  }
  throw fail(info ? 'podcast-transcript' : reached ? 'podcast-episode' : 'podcast-feed');
}
