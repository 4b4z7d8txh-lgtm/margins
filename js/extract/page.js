// Any ordinary web page → the article on it.

import { lib } from '../libs.js';
import { Problem } from '../net.js';
import { parseDoc, squash, tidy, plain, esc, host, isoDate, countWords } from '../util.js';
import { prepare, finish, describe, baseOf, anchorsOf } from './clean.js';
import { fillGaps } from './edges.js';
import { poorCover, sameImage } from './images.js';

/* ================= what the page says about itself ================= */
const ARTICLE = /Article|BlogPosting|Report|NewsArticle|Review|Recipe|TechArticle|ScholarlyArticle|SocialMediaPosting|Essay|LiveBlogPosting/;
function structured(doc) {
  const found = [];
  const walk = (x, depth = 0) => {
    if (!x || typeof x !== 'object' || depth > 6) return;
    if (Array.isArray(x)) return x.forEach(y => walk(y, depth + 1));
    if (ARTICLE.test([].concat(x['@type'] || '').join(' ')) && (x.headline || x.name || x.articleBody)) found.push(x);
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) walk(x[k], depth + 1);
  };
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try { walk(JSON.parse(s.textContent.replace(/[\u0000-\u001F]+/g, ' ').replace(/^\s*(<!--|\/\/\s*<!\[CDATA\[)|(-->|\/\/\s*\]\]>)\s*$/g, ''))); } catch {}
  }
  return found.sort((a, b) => String(b.articleBody || '').length - String(a.articleBody || '').length)[0] || {};
}
const nameOf = x => (typeof x === 'string' ? x : Array.isArray(x) ? [...new Set(x.map(nameOf).filter(Boolean))].slice(0, 4).join(', ') : x?.name ? nameOf(x.name) : '');
const urlOf = x => (typeof x === 'string' ? x : Array.isArray(x) ? urlOf(x[0]) : x?.url ? urlOf(x.url) : x?.contentUrl || '');

export function metaOf(doc, url) {
  const meta = (...names) => {
    for (const n of names) for (const m of doc.querySelectorAll(`meta[property="${n}" i],meta[name="${n}" i],meta[itemprop="${n}" i]`)) { const v = tidy(m.getAttribute('content')); if (v) return v; }
    return '';
  };
  const ld = structured(doc);
  const site = meta('og:site_name', 'application-name', 'al:ios:app_name', 'twitter:app:name:iphone') || tidy(nameOf(ld.publisher)) || '';
  const short = t => plain(t).replace(/ /g, ''); // "The Guardian" is theguardian.com
  const names = [site, host(url), ...host(url).split('.').slice(0, -1)].map(short).filter(t => t.length > 1);
  // "Title | Site", "Site: Title" → "Title"
  const bare = t => {
    let s = t;
    for (let i = 0; i < 2; i++) {
      const m = s.match(/^(.*\S)(?:\s+[|\-–—·•»:/]+\s+|\s*[｜：]\s*)(\S.*)$/); if (!m) break;
      if (names.includes(short(m[2])) || (/[|»•]/.test(s) && m[2].length < 30 && m[1].length > 15)) s = m[1]; else break;
    }
    const front = s.match(/^([^|»:]{2,40})\s*[|»:]\s+(\S.*)$/);
    return front && names.includes(short(front[1])) ? front[2] : s;
  };
  const h1s = [...doc.querySelectorAll('h1')].map(h => squash(h.textContent)).filter(t => t.length > 3);
  const tab = squash(doc.querySelector('head > title, title')?.textContent || '');
  let title = bare(tidy(ld.headline || '') || meta('og:title', 'twitter:title', 'title', 'dc.title', 'parsely-title') || tab);
  const h1 = h1s.find(t => plain(tab).includes(plain(t)) || plain(title).includes(plain(t)));
  if (!title || names.includes(short(title))) title = h1 || h1s[0] || bare(tab);
  else if (h1 && title.length > h1.length + 3 && (h1.length > 15 || /[\u3040-\u9FFF\uAC00-\uD7AF]{8}/.test(h1))) title = h1; // titles for search engines carry extras
  let author = tidy(nameOf(ld.author)) || meta('author', 'article:author', 'parsely-author', 'sailthru.author', 'dc.creator', 'citation_author', 'twitter:creator')
    || squash(doc.querySelector('[rel~=author],[itemprop=author] [itemprop=name],[itemprop=author],.byline .author,.author-name,.p-author')?.textContent || '');
  author = author.replace(/^(by|von|par|por|di)\s+/i, '').replace(/^@/, '');
  if (/^https?:|\/|^\d+$/.test(author) || author.length > 120 || names.includes(short(author)) || /^(admin|editor|staff|webmaster)$/i.test(author)) author = '';
  const time = doc.querySelector('article time[datetime],time[datetime][pubdate],[itemprop=datePublished],time.entry-date,time.published,time[datetime]');
  return {
    title: title || h1 || '', author, site: site.length < 60 ? site : '',
    published: isoDate(ld.datePublished) || isoDate(meta('article:published_time', 'datePublished', 'og:published_time', 'date', 'dc.date', 'dc.date.issued', 'parsely-pub-date', 'sailthru.date', 'citation_publication_date', 'pubdate', 'publish-date')) || isoDate(time?.getAttribute('datetime') || time?.getAttribute('content')),
    excerpt: meta('og:description', 'description', 'twitter:description') || tidy(ld.description || ''),
    cover: absolute(meta('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src') || urlOf(ld.image), baseOf(doc, url)),
    canonical: absolute(doc.querySelector('link[rel=canonical]')?.getAttribute('href') || meta('og:url'), url),
    lang: (doc.documentElement.getAttribute('lang') || meta('og:locale', 'content-language') || '').replace('_', '-').slice(0, 10),
    dir: (doc.documentElement.getAttribute('dir') || doc.body?.getAttribute('dir') || '').toLowerCase() === 'rtl' ? 'rtl' : '',
    body: typeof ld.articleBody === 'string' ? ld.articleBody : '',
    subscribersOnly: [ld.isAccessibleForFree].flat().some(v => String(v).toLowerCase() === 'false') || /^(metered|locked|premium|subscriber|subscribers|paid)$/i.test(meta('article:content_tier'))
  };
}
const absolute = (u, base) => { try { return u ? new URL(u, base).href.replace(/^http:/, 'https:') : ''; } catch { return ''; } };

/* ================= pages that aren't the page ================= */
const WALL = /^(just a moment|attention required|access denied|access to this page has been denied|are you a (robot|human)|robot or human|verify(ing)? (that )?you are (a )?human|human verification|security check|pardon our interruption|please wait|one more step|ddos-guard|checking your browser|request (blocked|rejected)|bot verification|vercel security checkpoint|403 forbidden|unusual traffic)/i;
const WALL_TEXT = /(enable javascript and cookies to continue|please enable js and disable any ad blocker|checking if the site connection is secure|verify(ing)? you are (a )?human|press & hold to confirm|our systems have detected unusual traffic|complete the security check to access|performing security verification|why have i been blocked|request unsuccessful\. incapsula)/i;
export function wallProblem(doc) {
  const title = squash(doc.querySelector('title')?.textContent || ''), body = doc.body?.textContent || '';
  const text = squash(body.slice(0, 20000));
  if (WALL.test(title) && text.length < 6000) return new Problem('blocked', title);
  if (text.length < 3000 && WALL_TEXT.test(text)) return new Problem('blocked', 'robot check');
  if (/^(404|page not found|not found|error 404|page unavailable)\b/i.test(title) && text.length < 4000) return new Problem('gone', title);
  return null;
}

/* ================= the article itself ================= */
export async function extractPage(html, url, { selector = '' } = {}) {
  const doc = parseDoc(html);
  const wall = wallProblem(doc); if (wall) throw wall;
  if (html.length < 200) throw new Problem('empty', 'not a web page');
  const meta = metaOf(doc, url);
  const anchors = anchorsOf(doc);
  prepare(doc, url);

  const picks = [];
  for (const engine of [withDefuddle, withReadability]) {
    try { const p = await engine(doc.cloneNode(true), url, selector); if (p?.html) picks.push({ ...p, ...measure(p.html) }); }
    catch (e) { console.warn(engine.name, e); }
  }
  const best = choose(picks), other = picks.find(p => p !== best);
  const second = other && other.all > 400 ? { text: parseDoc(other.html).body.textContent, images: [...parseDoc(other.html).querySelectorAll('img')].map(i => i.getAttribute('src') || '') } : null;
  const cover = poorCover(meta.cover) ? '' : meta.cover, above = cover && [...doc.querySelectorAll('img')].find(i => sameImage(i.getAttribute('src'), cover) && !i.closest('nav,aside,footer'));
  const opts = { url, title: meta.title || best?.title || '', cover, shown: above ? { caption: squash(above.closest('figure')?.querySelector('figcaption')?.textContent || '') } : null };
  let out = best ? await finish(best.html, { ...opts, second, anchors }) : null;
  if (out && best.by === 'defuddle' && other) out = describe(fillGaps(out.html, (await finish(other.html, { ...opts, lead: false, anchors })).html, { author: meta.author }));
  // Some sites only hand search engines the whole text, as plain text in the page's data
  if (meta.body && countWords(meta.body) > 150 && (!out || countWords(meta.body) > out.words * 1.6)) out = await finish(plainText(meta.body), opts);
  if (!out || out.words < 40 || out.text.length < 220) throw new Problem('empty', `${out?.words || 0} words`);
  return {
    title: meta.title || best?.title || '', author: meta.author || notSite(tidy(best?.author || ''), meta.site), site: meta.site, published: meta.published || dated(isoDate(best?.published), out.html),
    excerpt: meta.excerpt || out.excerpt, thumb: opts.cover || out.images[0] || '', lang: meta.lang, dir: meta.dir, canonical: meta.canonical,
    html: out.html, words: out.words, images: out.images, source: 'web', partial: meta.subscribersOnly && out.words < 400
  };
}
export const plainText = text => text.replace(/\r/g, '').split(/\n\s*\n|\n(?=\S)/).map(p => squash(p)).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('\n');

// "On January 6, 2021, a crowd gathered": that is the story's date, not the article's
const DATE = /\p{L}{3,}\.? \d{1,2},? \d{4}|\d{1,2}\.? \p{L}{3,}\.?,? \d{4}|\d{4}-\d\d-\d\d|\d{1,2}[./]\d{1,2}[./]\d{4}/gu;
const dated = (date, html) => (date && [...parseDoc(html).querySelectorAll('p,li')].slice(0, 8).map(n => squash(n.textContent)).some(t => t.length > 60 && (t.match(DATE) || []).some(d => isoDate(d) === date)) ? '' : date);
const notSite = (author, site) => (author.length < 120 && plain(author) !== plain(site) ? author : '');

async function withDefuddle(doc, url, contentSelector) {
  const Defuddle = await lib('defuddle');
  const r = new Defuddle(doc, { url, useAsync: false, includeReplies: false, ...(contentSelector ? { contentSelector } : {}) }).parse();
  return { by: 'defuddle', html: r.content, title: r.title, author: r.author, site: r.site, published: r.published };
}
async function withReadability(doc, url) {
  const Readability = await lib('readability');
  const r = new Readability(doc, { charThreshold: 250, keepClasses: true }).parse();
  return r && { by: 'readability', html: r.content, title: r.title, author: r.byline, site: r.siteName, published: r.publishedTime };
}

// How much real prose, how much of the text is links, and which long paragraphs there are
function measure(html) {
  const b = parseDoc(html).body; b.querySelectorAll('script,style').forEach(n => n.remove());
  const size = n => squash(n.textContent).length;
  const prose = [...b.querySelectorAll('p,li,blockquote,pre,dd,h2,h3')].filter(n => !n.querySelector('p,li,blockquote')).reduce((s, n) => s + size(n), 0);
  const links = [...b.querySelectorAll('a')].reduce((s, n) => s + size(n), 0);
  const all = size(b);
  return { all, linked: links / (all || 1), prose: Math.max(prose, all * 0.5) - links * 0.8, long: [...b.querySelectorAll('p')].map(p => plain(p.textContent)).filter(t => t.length > 80) };
}
// Defuddle keeps more of an article's own structure, so it wins unless it clearly lost text, or swept up much more
function choose(picks) {
  const d = picks.find(p => p.by === 'defuddle'), r = picks.find(p => p.by === 'readability');
  if (!d || !r) return d || r;
  if (d.prose < r.prose * 0.7 || (d.linked > 0.45 && r.linked < 0.3 && r.all > 200)) return r;
  if (r.prose > 1500 && d.prose > r.prose * 2.2 && d.long.slice(0, 3).includes(r.long[0])) return r;
  return d;
}
