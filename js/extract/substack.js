// Substack: only the post itself, with its pictures. Comments, "Subscribe" boxes and share buttons live
// outside the post's own HTML, so they never get in.
//
// Three places hold a post, tried in this order:
//   the API      /api/v1/posts/<slug> or /api/v1/posts/by-id/<id>
//   page data    the JSON every Substack page carries for its own scripts
//   the page     the rendered text in .available-content

import { Problem, hedge, viaRoutes, relayGet, readerGet, hasRelay, fetchText, readJson } from '../net.js';
import { parseDoc, squash, tidy, esc, isoDate, cut, countWords } from '../util.js';
import { substackPost, substackNote } from './url.js';
import { finish, embedLink, videoFigure } from './clean.js';
import { parseSrcset } from './images.js';
import { parseCues, transcriptHtml } from './transcript.js';

const JUNK = ['.subscription-widget-wrap', '.subscription-widget-wrap-editor', '.subscription-widget', '.subscribe-widget', '.button-wrapper', '.captioned-button-wrap', '.install-substack-app-embed',
  '.share-dialog', '.post-ufi', '.comments-section', '.comment-list', '#comments-for-scroll', '.comments-page', '.post-footer', '.subscribe-footer', '.paywall-jump', '.paywall', '.poll-embed', '.community-chat', '.directMessage', '.message-button',
  '.image-link-expand', '.header-anchor-parent', '.header-anchor-widget', '.audio-embed-player', '[aria-label="Voiceover player"]',
  '[data-component-name="SubscribeWidgetToDOM"]', '[data-component-name="ButtonCreateButton"]', '[data-component-name="DonationWidget"]', '[data-component-name="SurveyEmbed"]'].join(',');

/* ================= getting a post ================= */
export async function fetchSubstack(url, { fresh = false } = {}) {
  const note = substackNote(url); if (note) return fetchNote(note, url);
  const p = substackPost(url);
  const api = p.id ? 'https://substack.com/api/v1/posts/by-id/' + p.id : `${p.origin}/api/v1/posts/${encodeURIComponent(p.slug)}`;
  const page = p.id ? '' : `${p.origin}/p/${p.slug}`;
  const fromApi = text => fromPost(...unpack(readJson(jsonIn(text))), { url: page || url });
  const fromPage = async text => {
    const doc = parseDoc(text), found = pagePost(doc);
    if (!found) throw new Problem(looksLikeSubstack(doc) ? 'empty' : 'not-substack');
    return fromPost(found.post, found.pub, { url: page });
  };
  const tasks = [];
  if (hasRelay()) {
    tasks.push({ name: 'relay api', gap: 9000, run: async signal => fromApi((await relayGet(api, { signal })).text) });
    if (page) tasks.push({ name: 'relay page', gap: 9000, run: async signal => fromPage((await relayGet(page, { signal })).text) });
  }
  tasks.push({ name: 'api', gap: page ? 1500 : 4000, run: () => viaRoutes(api, r => fromApi(r.text), { reader: false, relay: false }) });
  if (page) tasks.push({ name: 'reader page', gap: 12000, run: async signal => fromPage((await readerGet(page, { as: 'html', fresh, signal })).text) });
  tasks.push({ name: 'reader api', gap: 0, run: async signal => fromApi((await readerGet(api, { as: 'text', fresh, signal })).text) });
  return hedge(tasks);
}
// The reader service may wrap JSON in other text
const jsonIn = t => { const a = t.indexOf('{'), b = t.lastIndexOf('}'); return a > 0 || b < t.length - 1 ? t.slice(Math.max(a, 0), b + 1) : t; };
function unpack(j) {
  const post = j.post || j;
  if (!post || (!post.body_html && !post.truncated_body_text && !post.title)) throw new Problem('not-substack');
  return [post, j.publication || null];
}

export const looksLikeSubstack = doc => !!doc.querySelector('script#preloads-json, link[href*="substackcdn.com"], script[src*="substackcdn.com"], img[src*="substackcdn.com"]');

// The post inside a Substack page (any domain), or null when it is another kind of page
export function pagePost(doc) {
  let data = null;
  const pre = doc.querySelector('script#preloads-json');
  try { if (pre) data = JSON.parse(pre.textContent); } catch {}
  if (!data) for (const s of doc.querySelectorAll('script:not([src])')) {
    const at = s.textContent.indexOf('JSON.parse("'); if (at < 0 || !/window\._preloads/.test(s.textContent)) continue;
    const text = s.textContent.slice(at + 11), end = text.lastIndexOf('")');
    try { data = JSON.parse(JSON.parse(text.slice(0, end + 1))); break; } catch {}
  }
  const post = data?.post || data?.feedData?.initialPost?.post || null, pub = data?.pub || data?.publication || data?.feedData?.initialPost?.publication || null;
  if (post?.body_html) return { post, pub };
  const body = doc.querySelector('.available-content .body.markup, div.body.markup, .available-content');
  if (!body || squash(body.textContent).length < 100) return post?.title ? { post, pub } : null;
  const meta = (...names) => { for (const n of names) { const v = doc.querySelector(`meta[property="${n}"],meta[name="${n}"]`)?.getAttribute('content'); if (v) return tidy(v); } return ''; };
  return {
    pub: pub || { name: meta('og:site_name') || '' },
    post: {
      title: squash(doc.querySelector('h1.post-title')?.textContent) || meta('og:title', 'twitter:title'), subtitle: squash(doc.querySelector('h3.subtitle,.subtitle')?.textContent) || meta('og:description'),
      canonical_url: doc.querySelector('link[rel=canonical]')?.getAttribute('href') || '', cover_image: meta('og:image'),
      post_date: doc.querySelector('time[datetime]')?.getAttribute('datetime') || meta('article:published_time') || isoDate((squash(doc.querySelector('.post-header,[class*="byline-wrapper"]')?.textContent).match(/[A-Z][a-z]{2} \d{1,2}, \d{4}/) || [])[0]),
      byline: meta('author') || squash(doc.querySelector('.post-header a[href*="/@"],[class*="byline-wrapper"] a[href*="/@"]')?.textContent),
      ...post, body_html: body.innerHTML, paywalled: !!doc.querySelector('.paywall,.paywall-jump,[data-testid=paywall]')
    }
  };
}

/* ================= the post as an article ================= */
export async function fromPost(post, pub, { url = '' } = {}) {
  const link = post.canonical_url || url;
  const people = (post.publishedBylines || []).map(b => tidy(b.name)).filter(Boolean);
  const users = (post.publishedBylines || []).flatMap(b => b.publicationUsers || []).map(u => u.publication).filter(Boolean);
  const site = tidy(pub?.name || users.find(p => p.id === post.publication_id)?.name || users[0]?.name || '');
  const cover = pictureUrl(post.cover_image);
  const body = post.body_html || (post.truncated_body_text ? `<p>${esc(post.truncated_body_text)}</p>` : '');
  const out = await finish(simplify(body, link), { url: link, title: post.title, cover });

  let html = out.html, words = out.words;
  // Episodes: the show notes, then the transcript when Substack made one
  const captions = [post.podcastUpload, post.videoUpload?.extractedAudio, post.videoUpload].flatMap(u => u?.transcription?.signed_captions || []).map(c => c?.url).find(Boolean);
  let spoken = false;
  if (captions && words < 1500) {
    try {
      const cues = parseCues(await fetchText(captions));
      const names = [...new Set(cues.map(c => c.speaker))].filter(Boolean);
      const t = transcriptHtml(cues.map(c => ({ ...c, speaker: /^SPEAKER_\d+$/i.test(c.speaker) ? (names.length > 1 ? 'Speaker ' + (names.indexOf(c.speaker) + 1) : '') : c.speaker })));
      if (t.words > 100) { html = [html, words > 30 ? '<h2>Transcript</h2>' : '', t.html].filter(Boolean).join('\n'); words += t.words; spoken = true; }
    } catch (e) { console.warn('Substack transcript', e); }
  }
  const locked = /paid|founding/.test(post.audience || '') || post.paywalled;
  const partial = !spoken && (!post.body_html || (locked && (!!post.truncated_body_text || post.paywalled || !post.wordcount || words < post.wordcount * 0.6)) || (post.wordcount > 200 && words < post.wordcount * 0.35));
  if (words < 25 && !out.images.length) throw new Problem(locked ? 'paywall' : 'empty');
  const subtitle = tidy(post.subtitle || '');
  if (subtitle && !squash(out.text).toLowerCase().startsWith(subtitle.toLowerCase().slice(0, 60))) html = `<p><em>${esc(subtitle)}</em></p>\n` + html;
  return {
    title: tidy(post.title) || 'Untitled', author: people.join(', ') || tidy(post.byline || ''), site, published: isoDate(post.post_date), canonical: link,
    excerpt: subtitle || tidy(post.description || '') || out.excerpt, thumb: smallPicture(body, cover) || out.images[0] || '', html, words, images: out.images,
    source: spoken && out.words < 300 ? 'podcast' : 'web', partial
  };
}
const pictureUrl = c => { const u = typeof c === 'string' ? c : c?.src || c?.url || ''; return /^https?:/.test(u) ? u : ''; };
// A small version of the cover for the list, when the post's own HTML offers one
function smallPicture(body, cover) {
  const sets = [...parseDoc(body).querySelectorAll('img')].map(i => parseSrcset(i.getAttribute('srcset') || i.closest('picture')?.querySelector('source')?.getAttribute('srcset')).sort((a, b) => a.w - b.w)[0]?.url).filter(Boolean);
  return sets[0] || cover;
}

/* ---------- Substack's own building blocks → plain HTML ---------- */
export function simplify(bodyHtml, link = '') {
  const doc = parseDoc(bodyHtml), root = doc.body;
  const attrs = n => { let v = n.getAttribute('data-attrs'); for (let i = 0; i < 2 && typeof v === 'string'; i++) { try { v = JSON.parse(v); } catch { return {}; } } return v && typeof v === 'object' ? v : {}; };
  const each = (sel, fn) => root.querySelectorAll(sel).forEach(n => { if (root.contains(n)) fn(n, attrs(n)); });
  const el = (tag, ...kids) => { const x = doc.createElement(tag); x.append(...kids); return x; };
  const anchor = (href, text) => { const a = el('a', text); a.href = href; return a; };
  const picture = (src, alt = '') => { const i = doc.createElement('img'); i.setAttribute('src', src); i.setAttribute('alt', alt); return i; };
  const go = (n, href, text) => (/^https?:/.test(href || '') ? n.replaceWith(embedLink(doc, href, text)) : n.remove());

  root.querySelectorAll(JUNK).forEach(n => n.remove());

  each('.image-gallery-embed', (n, a) => {
    const g = a.gallery || a, list = (g.images || []).map(i => pictureUrl(i)).filter(Boolean);
    if (!list.length) return n.querySelector('img') ? null : n.remove();
    n.replaceWith(el('figure', ...list.map(src => picture(src, g.alt || '')), ...(g.caption ? [el('figcaption', tidy(g.caption))] : [])));
  });
  each('[class*="ImageGallery-module"][class*="imageGallery"]', n => {
    const imgs = [...n.querySelectorAll('img')]; if (imgs.length) n.replaceWith(el('figure', ...imgs, ...(n.querySelector('figcaption') ? [n.querySelector('figcaption')] : [])));
  });
  each('.tweet,.twitter-embed', (n, a) => {
    const text = a.full_text || squash(n.querySelector('.tweet-text')?.textContent) || '';
    if (!text && !a.url) return n.remove();
    const who = a.name ? `${a.name}${a.username ? ` (@${a.username})` : ''}` : a.username ? '@' + a.username : 'Post on X';
    const quote = el('blockquote', ...text.split(/\n+/).filter(Boolean).map(t => el('p', tidy(t))), el('p', '— ', a.url ? anchor(a.url, who + ' ↗') : who));
    const photos = (a.photos || []).map(p => p.img_url || p.src).filter(Boolean);
    n.replaceWith(quote, ...(photos.length ? [el('figure', ...photos.map(src => picture(src, 'Picture in the post')))] : []));
  });
  each('.youtube-wrap', (n, a) => { const id = a.videoId || (n.id.match(/youtube2-([\w-]{11})/) || [])[1]; if (/^[\w-]{11}$/.test(id || '')) n.replaceWith(videoFigure(doc, id)); else n.remove(); });
  each('.embedded-post-wrap,.digest-post-embed,.embedded-post,.embedded-publication-wrap', (n, a) => {
    const href = a.url || a.canonical_url || a.base_url || n.querySelector('a[href]')?.href || '';
    const name = tidy(a.title || a.name || squash(n.querySelector('.embedded-post-title')?.textContent) || ''), from = tidy(a.publication_name || a.publicationName || '');
    go(n, name && href, name + (from && from !== name ? ` (${from})` : ''));
  });
  each('.datawrapper-wrap', (n, a) => {
    const src = pictureUrl(a.thumbnail_url_full || a.thumbnail_url); if (!src) return go(n, a.url, a.title || 'Interactive chart');
    const f = el('figure', a.url ? anchor(a.url, '') : '', el('figcaption', a.title || 'Interactive chart ↗'));
    (f.querySelector('a') || f).prepend(picture(src, a.title || 'Chart')); f.setAttribute('data-embed', ''); n.replaceWith(f);
  });
  each('.file-embed-wrapper', n => go(n, n.querySelector('a.file-embed-button,a[href]')?.href, squash(n.querySelector('.file-embed-details-h1')?.textContent) || 'Attached file'));
  each('.native-video-embed', n => go(n, link, 'Video in the original post'));
  each('.native-audio-embed', n => go(n, link, 'Audio in the original post'));
  each('.instagram,.instagram-embed-wrap', (n, a) => go(n, a.instagram_id ? `https://www.instagram.com/p/${a.instagram_id}/` : n.querySelector('a[href]')?.href, 'Instagram' + (a.author_name ? ': ' + a.author_name : ' post')));
  each('.tiktok-wrap', (n, a) => go(n, a.url || n.querySelector('a[href]')?.href, 'TikTok' + (a.title ? ': ' + cut(tidy(a.title), 80) : ' video')));
  each('.vimeo-wrap', (n, a) => go(n, a.videoId ? 'https://vimeo.com/' + a.videoId : '', 'Video on Vimeo'));
  each('.spotify-wrap,.apple-podcast-container,.soundcloud-wrap,.bandcamp-wrap', (n, a) => go(n, a.url || a.targetUrl || a.episodeUrl || n.getAttribute('src') || n.querySelector('a[href],iframe[src]')?.getAttribute('href'), [a.title, a.subtitle || a.author_name || a.podcastTitle].filter(Boolean).map(tidy).join(' · ') || 'Listen'));
  each('.github-gist', (n, a) => { const code = n.querySelector('table'); if (code) n.replaceWith(el('pre', [...code.rows].map(r => r.textContent.replace(/^\s*\d*\s*\n?/, '').trimEnd()).join('\n'))); else go(n, a.url, 'Code on GitHub'); });
  each('.mention-wrap', (n, a) => n.replaceWith(a.name ? tidy(a.name) : squash(n.textContent)));
  each('.latex-rendered', (n, a) => { const math = n.querySelector('math'); if (math) n.replaceWith(math); else n.replaceWith(el('p', el('code', a.persistentExpression || squash(n.textContent)))); });
  each('.pullquote,.callout-block', n => n.replaceWith(el('blockquote', ...n.childNodes)));
  each('.preformatted-block', n => { // poems: keep the line breaks, not the typewriter look
    const text = (n.querySelector('pre') || n).textContent.replace(/^\n+|\s+$/g, '');
    n.replaceWith(...text.split(/\n\s*\n/).map(v => { const p = doc.createElement('p'); v.split('\n').forEach((l, i) => p.append(...(i ? [doc.createElement('br')] : []), l)); return p; }));
  });

  // Footnotes: numbered list at the end, and the numbers in the text point at it
  const notes = [...root.querySelectorAll('.footnote')];
  if (notes.length) {
    const list = doc.createElement('ol');
    for (const n of notes) {
      const num = n.querySelector('.footnote-number'), li = doc.createElement('li');
      li.id = num?.id || n.id; num?.remove(); li.append(...(n.querySelector('.footnote-content') || n).childNodes); list.append(li);
    }
    notes[0].before(doc.createElement('hr'), list); notes.forEach(n => n.remove());
    const first = parseInt(squash(root.querySelector('a.footnote-anchor')?.textContent), 10); if (first > 1) list.setAttribute('start', first);
  }
  each('a.footnote-anchor', n => { n.setAttribute('href', '#' + (n.getAttribute('href') || '').split('#').pop()); n.removeAttribute('id'); if (!n.closest('sup')) { const sup = doc.createElement('sup'); n.before(sup); sup.append(n); } });
  return root;
}

/* ================= Substack Notes ================= */
async function fetchNote(id, url) {
  const api = 'https://substack.com/api/v1/reader/comment/' + id;
  return hedge([
    { name: 'api', gap: 3000, run: () => viaRoutes(api, r => fromNote(readJson(jsonIn(r.text)), url), { reader: false }) },
    { name: 'reader api', gap: 0, run: async signal => fromNote(readJson(jsonIn((await readerGet(api, { as: 'text', signal })).text)), url) }
  ]);
}
export async function fromNote(j, url) {
  const c = j?.item?.comment || j?.comment; if (!c || (!c.body && !(c.attachments || []).length)) throw new Problem('empty');
  const doc = parseDoc(''), box = doc.body;
  for (const t of String(c.body || '').split(/\n\s*\n|\n/)) if (t.trim()) { const p = doc.createElement('p'); p.textContent = t.trim(); box.append(p); }
  for (const a of c.attachments || []) {
    const src = pictureUrl(a.imageUrl || a.image_url);
    if (src) { const f = doc.createElement('figure'), i = doc.createElement('img'); i.setAttribute('src', src); i.setAttribute('alt', ''); f.append(i); box.append(f); }
    else if (a.type === 'post' && a.post?.canonical_url) box.append(embedLink(doc, a.post.canonical_url, tidy(a.post.title)));
    else if (a.type === 'link' && a.linkMetadata?.url) box.append(embedLink(doc, a.linkMetadata.url, tidy(a.linkMetadata.title)));
  }
  const out = await finish(box, { url, lead: false }), author = tidy(c.name || j?.item?.context?.users?.[0]?.name || '');
  if (!out.words && !out.images.length) throw new Problem('empty');
  return { title: cut(out.text.split(/(?<=[.!?…])\s/)[0] || `Note by ${author}`, 90), author, site: 'Substack Notes', published: isoDate(c.date), canonical: url, excerpt: out.excerpt, thumb: out.images[0] || '', html: out.html, words: Math.max(out.words, countWords(out.text)), images: out.images, source: 'web' };
}
