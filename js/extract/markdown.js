// The reader service's Markdown version of a page, for when its HTML can't be used (and for PDFs).
// It covers the whole page, so everything from the comments or "related posts" on is cut off.

import { lib } from '../libs.js';
import { Problem } from '../net.js';
import { plain, squash, parseDoc } from '../util.js';
import { prepare, finish } from './clean.js';

const THE_END = /^(discussion about this (post|podcast|video|episode).*|(\d+ |all )?comments?( \(\d+\))?|join the (discussion|conversation).*|leave a (comment|reply)|post a comment|write a comment.*|responses?( \(\d+\))?|\d+ (responses|replies|likes)|related (posts|articles|stories|reading|content|topics).*|more from .*|more (stories|posts|articles)|recommended( reading| for you| stories| articles)?|you (might|may) also (like|enjoy).*|read next|up next|what to read next|keep reading|ready for more\??|top posts|latest (posts|stories|articles)|most (popular|read)|recent posts|share this (post|article|story)|sign up for .*newsletter.*|about the author|footer|navigation)$/i;
const NOISE = /^(subscribe|sign in|log in|share|share this post|copy link|facebook|email|notes|more|listen|play|play video|top|latest|discussions|no posts|previous|next|privacy|terms|restack|start writing|get the app|upgrade to paid|skip to .*|open in app|cancel|advertisement|\d+|[∙·•|\-–—\s]*)$/i;
const bare = line => squash(line.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[#>*+\s-]+|[*_`~]+/g, ''));

export function trimMarkdown(md, title = '') {
  let lines = String(md).replace(/\r/g, '').split('\n');
  // begin at the title when the page repeats it
  const want = plain(title), at = lines.findIndex((l, i) => i < lines.length * 0.4 && want && /^#{1,2}\s/.test(l) && (plain(bare(l)) === want || (want.length > 15 && plain(bare(l)).startsWith(want))));
  if (at >= 0) lines = lines.slice(at + 1);
  else { const under = lines.findIndex((l, i) => i > 0 && i < lines.length * 0.4 && /^={3,}\s*$/.test(l) && plain(bare(lines[i - 1])) === want); if (under > 0) lines = lines.slice(under + 1); }
  const words = n => lines.slice(0, n).join(' ').split(/\s+/).length;
  const end = lines.findIndex((l, i) => THE_END.test(bare(l)) && (/^#{1,6}\s/.test(l) || /^[-=]{3,}\s*$/.test(lines[i + 1] || '') || /^(\*\*|__)/.test(l.trim()) || /^discussion about|^ready for more/i.test(bare(l))) && words(i) > 120);
  if (end > 0) lines = lines.slice(0, end);
  return lines.filter(l => !l.trim() || l.includes('![') || !NOISE.test(bare(l)) || /^([-*_]\s*){3,}$/.test(l.trim())).join('\n').trim();
}

export async function fromMarkdown({ text, title, url, excerpt, published }) {
  const marked = await lib('marked'), doc = prepare(parseDoc(marked.parse(trimMarkdown(text, title), { gfm: true })), url);
  const out = await finish(doc.body.innerHTML, { url, title });
  if (out.words < 60) throw new Problem('empty', `${out.words} words`);
  return { title: title || '', author: '', site: '', published: published || '', excerpt: excerpt || out.excerpt, thumb: out.images[0] || '', html: out.html, words: out.words, images: out.images, source: 'web', canonical: url };
}
