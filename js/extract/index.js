// A link in, an article out. Each kind of page has its own module; this file only picks the right one.

import { Problem, viaRoutes, readerGet, asProblem } from '../net.js';
import { host, parseDoc } from '../util.js';
import { youtubeId, isPodcast, substackPost, substackNote } from './url.js';
import { fetchYouTube, videoInfo } from './youtube.js';
import { fetchPodcast } from './podcast.js';
import { fetchSubstack, fromPost, pagePost } from './substack.js';
import { extractPage } from './page.js';
import { sanitize } from './clean.js';
import { fromMarkdown } from './markdown.js';

// Raised whenever saving gets better, so older saves can be offered (or given) a fresh copy
export const ENGINE = 3;

// → { title, author, site, published, excerpt, thumb, html, words, images, source, canonical, partial?, pending? }
export async function fetchArticle(url, options = {}) {
  const a = await pick(url, options);
  return { ...a, html: await sanitize(a.html) }; // one gate for every kind of page
}
async function pick(url, { fresh = false } = {}) {
  const yt = youtubeId(url);
  if (yt) return fetchYouTube(yt);
  if (/(^|\.)youtube\.com$|^youtu\.be$/.test(host(url))) throw new Problem('youtube-other');
  if (isPodcast(url)) return fetchPodcast(url);
  if (substackNote(url)) return fetchSubstack(url, { fresh });
  const post = substackPost(url);
  if (post?.sure) {
    try { return await fetchSubstack(url, { fresh }); }
    catch (e) { if (e.code === 'offline' || e.code === 'paywall' || post.id) throw e; console.warn('Substack', e.all || e); }
  }
  return fetchPage(url, { fresh });
}

async function fetchPage(url, { fresh }) {
  try { return await viaRoutes(url, page => fromHtml(page.text, page.url || url), { fresh }); }
  catch (e) {
    if (['offline', 'gone', 'cancelled'].includes(e.code)) throw e;
    // the page's text as Markdown is the last resort, and the only way to read a PDF
    try { return await fromMarkdown(await readerGet(url, { as: 'markdown', fresh })); }
    catch (e2) { console.warn('Markdown', e2); throw ['blocked', 'busy', 'reader-key'].includes(asProblem(e2).code) && e.code === 'unreachable' ? e2 : e; }
  }
}

// A page's HTML → the article on it. Also used for pages pasted in by hand.
export async function fromHtml(html, url) {
  if (html.includes('substack')) {
    const found = pagePost(parseDoc(html));
    if (found) return fromPost(found.post, found.pub, { url });
  }
  return extractPage(html, url);
}

// What can be shown before (or without) the article itself
export async function peek(url) {
  const yt = youtubeId(url);
  return yt ? videoInfo(yt) : null;
}
export const isTranscript = url => !!youtubeId(url) || isPodcast(url);
