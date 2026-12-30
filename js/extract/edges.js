// Where the article begins and ends, what does not belong in between, and whether something got lost. Two
// extractors read every page. Where they disagree, this file decides, and it is careful in both directions:
// a menu that stays is ugly, a paragraph that goes missing is worse.

import { parseDoc, squash, plain, host } from '../util.js';
import { sameImage } from './images.js';

/* ---------- what a piece of text looks like ---------- */
const PIECE = 'p,li,pre,dt,dd,td,th,h2,h3,h4,figure,blockquote';
const pieces = n => { const all = [...n.querySelectorAll(PIECE)].filter(x => !x.querySelector(PIECE)); return all.length ? all : [n]; };
const isHeading = n => /^H\d$/.test(n.tagName);
const text = n => squash(n.textContent);
const key = s => plain(s).replace(/ /g, ''); // letters and digits only, so markup and spacing don't matter
export const linked = n => [...n.querySelectorAll('a')].reduce((sum, a) => sum + text(a).length, 0) / (text(n).length || 1);
const sentence = t => /[.!?…。！？؟۔।][”"'’»)\]]*$/.test(t);

// Words that are only ever found around an article…
const MENU = new RegExp('^(' + ['actions', 'print', 'e-?mail', 'tweet', 'facebook', 'twitter', 'whatsapp', 'linkedin', 'menu', 'home', 'search', 'updated', 'posted', 'published', 'tags?', 'topics?',
  'related( (stories|articles|posts|content|links|topics|reading))?', 'recommended( (for you|reading|stories|articles))?', '(you )?(may|might) also (like|enjoy)', 'most (read|popular)', 'trending( now)?', 'editor.?s.? picks?', 'latest( news)?', 'up next', 'more stories',
  'about (us|the author)', 'follow us', 'newsletters?', 'contact us', 'advertise with us', 'terms( of (use|service))?', 'privacy( policy)?', 'cookies?( policy)?',
  'share (this|the) (article|story|post|page|video|news)', '(share|teilen|partager|compartir|condividi|compartilhar|delen|dela|udostępnij|поделиться|paylaş|分享|공유)( (on|via|sur|en|auf|su|op|diesen|cet|este|esta|questo)\\b.{0,24}|到.{0,6}|하기)?', '.{0,12}シェア(する)?'].join('|') + ')\\W*$', 'iu');
// …and openings that are, unless a real sentence follows
const PITCH = /^(skip to|more (from|on|in)|recommended|you (may|might) also|read (more|next|also)|most (read|popular)|trending|editor.?s.? picks?|follow us|sign up|subscribe|advertise|©|copyright|all rights reserved|terms|privacy|cookies?)(?![\p{L}])/iu;
const SELLING = /newsletter|inbox|\b(our|us|updates?|free|now|today|here|account|app|channel|podcast|e-?mails?)\b|©|rights reserved/i;
const BIO = /\b(is|was) (a|an|the|editor|founder|co-?founder|author|professor|writer|journalist)\b|\b(writes|works) (for|about|at|in)\b/i;
const THREAD = /^((\d[\d.,]*|no) )?(comments?|responses?|replies|reactions|discussion)( yet| so far)?( ?\(\d+\))?$|^(leave|post|add|write) a (comment|reply)|^join the (discussion|conversation)|^comments (are )?(closed|off|disabled|turned off)|^(show|view|read|see) (all )?(\d+ )?comments|^be the first to/i;
const BYLINE = /^(by|von|par|por|di|door|af|av)\s+(\p{Lu}[\p{L}.'’-]*[\s,&]*(and|und|et|y|e|en|og|och)?\s*){1,6}$/u;
const CONTACT = /[\w.+-]+@[\w-]+\.\w|https?:\/\/(www\.)?(fb\.me|facebook\.com|twitter\.com|x\.com|instagram\.com|t\.me|linkedin\.com)\b/i; // where to write to or follow somebody
export const furniture = (t, atEnd = false) => t.length < 90 && (MENU.test(t) || (atEnd && THREAD.test(t)) || (PITCH.test(t) && (!sentence(t) || SELLING.test(t))));

// Code and tables of figures belong to an article; tables with "previous" and "next" don't
const pager = n => text(n).length < 400 && [...n.querySelectorAll('a')].some(a => /^(prev(ious)?|next|up|home)$/i.test(text(a)));
const solid = n => (n.matches('pre,table') || !!n.querySelector('pre,table')) && linked(n) < 0.4 && !pager(n);

/* ---------- in between ---------- */
// "Read also", sign-up boxes and adverts for the app stand between the paragraphs on most news sites. Every
// site names them differently, so they are told by their words, and by links that lead back to the site
// itself. A link to somebody else's page is a reference and stays.
const POINTER = new RegExp('^(' + ['read (more|also|next)', 'also read', 'more (on this( (story|topic))?|stories|coverage|from .{2,40}?)', 'related( (stor(y|ies)|articles?|posts?|reading|content|links?|topics?|coverage|news))?',
  'recommended( (for you|reading|stories|articles))?', '(you )?(may|might) also (like|enjoy|be interested in)', 'don.t miss', '(watch|listen)( (now|next|more|also))?(?= ?[:|])',
  '(lesen sie|lies) (auch|mehr|dazu)( auch| mehr)?', 'auch interessant', 'mehr (zum thema|dazu)', 'das könnte (sie|dich) auch interessieren', '([àa] )?lire (aussi|[ée]galement|la suite)', 'sur le m[êe]me sujet', 'voir aussi',
  'le[ea] (también|más)', 'leer más', '(también )?te puede interesar', 'ver también', 'leggi (anche|di più)', 'potrebbe(ro)? interessarti( anche)?', 'vedi anche', 'leia (também|mais)', 'veja também', 'saiba mais',
  'lees (ook|meer|verder)', 'läs (också|mer|även)', 'l[eæ]s (også|mere?)', '(prze)?czytaj (także|też|również|więcej)', 'zobacz (także|też|również)', 'читайте (также|також)',
  '関連(記事|リンク)', 'あわせて読みたい', '(相关|相關|延伸|推荐)(阅读|閱讀|文章|新闻|报道|報導)', '관련 ?(기사|글)'].join('|') + ')(?![\\p{L}\\p{N}])\\s*(?<sep>[:|»>–—-]|：|｜)?\\s*', 'iu');
const OFFER = /^(click here to|download (our|the) app|get (our|the)( free| weekly| daily| latest)? (app|newsletter)|join (our|the) (newsletter|mailing list|list|community|channel|club)|support (us|our (work|journalism|site))|become a (member|subscriber|patron|supporter)|buy (me|us) a (coffee|beer)|jetzt (abonnieren|anmelden)|abonnez-vous|inscrivez-vous|suscr[íi]bete|iscriviti|inscreva-se)(?![\p{L}])/iu;
const SIGNUP = /newsletter|inbox|subscri|sign(ing)? ?up|\bjoin\b|e-?mail|abonn|anmeld|inscri|suscr|iscri|подпис|メルマガ|订阅|訂閱|구독/i;
const SOCIAL = /(^|\.)(facebook\.com|fb\.me|twitter\.com|x\.com|instagram\.com|whatsapp\.com|t\.me|linkedin\.com|threads\.net|bsky\.app|tiktok\.com|youtube\.com|apple\.com|play\.google\.com|news\.google\.com|patreon\.com|ko-fi\.com|buymeacoffee\.com)$/;
const SHARED = /(^|\.)(wordpress|blogspot|substack|medium|tumblr|github|gitlab|netlify|vercel|pages|ghost|squarespace|wixsite|weebly|typepad|livejournal|hatenablog|bearblog)\.\w+$/; // every name there is a site of its own
const site = h => (SHARED.test(h) ? h : h.split('.').slice(/\.(co|com|org|net|gov|ac|edu|or|ne)\.[a-z]{2}$/.test(h) ? -3 : -2).join('.'));

export function removePromos(doc, url) {
  const body = doc.body, page = url.split('#')[0], home = site(host(url)), total = text(body).length;
  const address = a => a.getAttribute('href') || '', links = n => (n.tagName === 'A' ? [n] : [...n.querySelectorAll('a[href]')]);
  const own = a => { const h = address(a); return !/^(#|mailto:)|\.(pdf|docx?|xlsx?|csv|zip|epub)$/i.test(h) && h.split('#')[0] !== page && (!/^https?:/i.test(h) || site(host(h)) === home); };
  const inHouse = n => { const l = links(n); return l.length > 0 && l.every(own); };
  const offers = n => { const l = links(n); return l.length > 0 && linked(n) > 0.3 && l.every(a => own(a) || SOCIAL.test(host(address(a)))); };
  // a small box in which nothing reads like the article
  const box = (n, max) => n !== body && !/^(MAIN|ARTICLE|HEADER|TABLE|TBODY|TR|TD|UL|OL|LI|DL|BLOCKQUOTE|FIGURE|P|H\d)$/.test(n.tagName) && !n.querySelector('h1,pre,code,table,main,[itemprop=articleBody]')
    && text(n).length < Math.min(max, total * 0.3) && ![...n.querySelectorAll('p,li,blockquote')].some(p => text(p).length > 90 && !SIGNUP.test(text(p)) && linked(p) < 0.5);

  for (const field of doc.querySelectorAll('input[type=email],input[name*=email i],input[placeholder*=mail i]')) {
    let whole = field; if (!field.isConnected) continue;
    for (let up = field.parentElement; up && box(up, 420); up = up.parentElement) if (!text(up) || SIGNUP.test(text(up))) whole = up;
    whole.remove();
  }

  for (const x of doc.querySelectorAll('p,h2,h3,h4,h5,h6,div,section,span,strong,b,em,a')) {
    if (x.textContent.length > 1500 || !x.isConnected || x.closest('pre,code,li,blockquote,figcaption,table,h1')) continue;
    const t = text(x); if (!t || t.length > 300) continue;
    const m = t.match(POINTER), label = !!m && m[0].length === t.length, heading = x.closest('h2,h3,h4,h5,h6');
    if (!m && !(t.length < 90 && (PITCH.test(t) || OFFER.test(t)))) continue;
    if (/^(SPAN|STRONG|B|EM|A)$/.test(x.tagName) && !text(x.parentElement).startsWith(t)) continue; // in the middle of a sentence
    // "Read also: another story"
    const named = links(x).reduce((sum, a) => sum + text(a).length, 0), outside = !!m && !links(x).some(a => text(a).startsWith(m[0].trim()));
    if (m && !label && inHouse(x) && named >= t.length - m[0].length - 14 && (m.groups.sep || (outside && !heading))) { x.remove(); continue; }
    // "Related", and the links come after it
    if (label) {
      let whole = null;
      for (let up = x.parentElement; up && box(up, 900) && text(up).startsWith(t); up = up.parentElement) { const all = text(up).length; if (all > t.length && inHouse(up) && linked(up) * all > (all - t.length) * 0.6) whole = up; }
      let line = x; while (line.parentElement !== body && text(line.parentElement) === t) line = line.parentElement;
      const next = line.nextElementSibling;
      if (whole) whole.remove();
      else if (next && /^(UL|OL|DIV)$/.test(next.tagName) && text(next).length < 1200 && linked(next) > 0.85 && inHouse(next)) { next.remove(); line.remove(); }
      continue;
    }
    // "Sign up to our newsletter", "Download our app"
    if (t.length > 90 || (sentence(t) && !SELLING.test(t))) continue;
    let whole = !heading && offers(x) ? x : null;
    for (let up = x.parentElement; up && box(up, 320) && text(up).startsWith(t); up = up.parentElement) {
      const rest = text(up).slice(t.length), words = new Set((rest.match(new RegExp(SELLING, 'gi')) || []).map(w => w.toLowerCase()));
      if (offers(up) || words.size > 1 || /newsletter|inbox|\b(our|us)\b/i.test(rest) || (OFFER.test(t) && words.size)) whole = up;
    }
    whole?.remove();
  }
}

/* ---------- the edges ---------- */
// Menus, share rows, "more stories" and legal lines gather before the first and after the last real
// paragraph. `second` is what the other extractor found: a short or link-heavy block at the edge that it
// left out is not part of the article.
const EDGE_IMAGE = /logo|share|icon|sprite|avatar|button|qr-?code|banner|badge|ewm/i;
export function trimEdges(root, second) {
  const ref = second ? key(second.text) : null, refImages = second?.images || [], total = text(root).length;
  const junk = (n, atEnd) => {
    const t = text(n), imgs = [...n.querySelectorAll('img')];
    if (n.hasAttribute('data-embed') || solid(n)) return false;
    if (!t && imgs.length) {
      const known = imgs.some(i => refImages.some(r => sameImage(r, i.getAttribute('src'))));
      return imgs.every(i => EDGE_IMAGE.test(i.getAttribute('src').split('/').pop())) || (atEnd && ref !== null && !known);
    }
    if (n.tagName === 'HR') return atEnd;
    if (n.querySelector('[data-key]') && !isHeading(n)) return false; // footnotes
    if (furniture(t, atEnd) || (atEnd && isHeading(n))) return true; // nothing comes after a heading at the end
    if (atEnd && ref !== null && n.tagName === 'P' && t.length < 200 && CONTACT.test(t)) return true;
    const links = linked(n), known = ref !== null && ref.includes(key(t));
    if (links > 0.7 && (t.length < 300 || /^(UL|OL)$/.test(n.tagName)) && (atEnd || !known)) return true;
    if (ref === null || known) return false;
    if (atEnd) return t.length < 160 || links > 0.4;
    return links > 0.5 || (t.length < 40 && !isHeading(n) && (!sentence(t) || BYLINE.test(t)));
  };
  if (ref?.length > 600) trimRuns(root, ref);
  for (const atEnd of [true, false]) {
    let gone = 0; const drop = [];
    for (const n of atEnd ? [...root.children].reverse() : [...root.children]) {
      if (!junk(n, atEnd)) break;
      gone += text(n).length; if (gone > total * 0.4) break;
      drop.push(n);
    }
    if (drop.length < root.children.length) drop.forEach(n => n.remove());
  }
}

// What lies outside the stretch both extractors agree on
function trimRuns(root, ref) {
  const blocks = [...root.children], keys = blocks.map(n => key(n.textContent));
  const known = n => { const k = pieces(n).map(p => key(p.textContent)).filter(t => t.length > 24); return k.length > 0 && k.filter(t => ref.includes(t)).length >= k.length / 2; };
  let first = blocks.findIndex(known), last = blocks.findLastIndex(known);
  if (last < 0) return;
  // short lines count as known when the other one has them in the same place
  const together = i => keys[i] && keys[i + 1] && ref.includes(keys[i].slice(-40) + keys[i + 1].slice(0, 40));
  const line = n => isHeading(n) || sentence(text(n)) || (/(\S+\s+){2}\S/.test(text(n)) && !/\d/.test(text(n))); // not "CNN —" or "Today, 17:40"
  while (first > 0 && together(first - 1) && line(blocks[first - 1])) first--;
  while (last < blocks.length - 1 && together(last)) last++;

  const words = blocks.slice(first, last + 1).reduce((sum, n) => sum + text(n).length, 0);
  const stats = run => {
    const parts = run.flatMap(pieces).filter(n => !isHeading(n) && !/^(FIGURE|HR|DT)$/.test(n.tagName)).map(text), all = parts.join('').length;
    const links = run.reduce((sum, n) => sum + linked(n) * text(n).length, 0);
    return { all, short: parts.filter(t => t.length < 60 && !sentence(t)).length / (parts.length || 1), linked: links / (all || 1) };
  };
  // After it: a missed part of the article reads like prose, while comment threads and lists of other
  // stories are made of many short pieces
  const tail = blocks.slice(last + 1), t = stats(tail);
  if (tail.length > 1 && words > 700 && (t.short >= 0.55 || t.linked > 0.4) && !tail.some(n => solid(n) || n.matches('[data-key]') || n.querySelector('[data-key]'))) tail.forEach(n => n.remove());
  // Before it: dates, breadcrumbs and share buttons, but not a heading or a sentence
  const head = blocks.slice(0, first), h = stats(head);
  if (!head.length || h.all >= 700 || (h.short <= 0.6 && h.linked <= 0.5)) return;
  let kept = 1, gone = 0;
  for (const n of head.reverse()) {
    const t = text(n);
    if (isHeading(n)) { if (furniture(t) || (gone && !kept)) n.remove(); kept = gone = 0; continue; }
    const drop = n.tagName === 'FIGURE' ? !t && EDGE_IMAGE.test(n.querySelector('img')?.getAttribute('src') || '') : !solid(n) && ((t.length < 60 && !sentence(t)) || BYLINE.test(t) || linked(n) > 0.5 || (n.tagName === 'TABLE' && pager(n)));
    if (drop) { n.remove(); gone++; } else kept++;
  }
}

/* ---------- the gaps ---------- */
// Now and then an extractor drops a paragraph from the middle of an article, for instance because it
// mentions a date. When the other one has it, it is put back between its neighbours. After the end there
// could be comments, so there only a closing section comes back: a heading and a few whole sentences.
export function fillGaps(html, other, { author = '' } = {}) {
  const root = parseDoc(html).body, from = parseDoc(other).body, have = key(root.textContent);
  const id = n => (n.tagName === 'FIGURE' && !text(n) ? n.querySelector('img')?.getAttribute('src') || '' : key(n.textContent).slice(0, 60));
  const places = new Map(); for (const n of pieces(root)) { const k = id(n); if (k.length > 15 && !places.has(k)) places.set(k, n); }
  const pictures = [...root.querySelectorAll('img')].map(i => i.getAttribute('src'));
  const missing = n => (n.tagName === 'FIGURE' ? !!n.querySelector('img') && ![...n.querySelectorAll('img')].some(i => pictures.some(p => sameImage(p, i.getAttribute('src')))) : text(n).length > 1 && !have.includes(key(n.textContent)));
  const prose = (n, least = 25) => /^(P|LI|DD|BLOCKQUOTE|PRE)$/.test(n.tagName) && text(n).length >= least && (sentence(text(n)) || /:$/.test(text(n)) || text(n).length > 80 || n.tagName === 'PRE') && linked(n) < 0.35 && !furniture(text(n)) && !BYLINE.test(text(n));
  let before = null, run = [], filled = 0;

  const all = pieces(from);
  for (const n of all) {
    const place = places.get(id(n));
    if (!place) { if (missing(n)) run.push(n); continue; }
    if (run.length) {
      const add = before ? (run.some(x => prose(x)) || (!isHeading(n) && run.every(x => isHeading(x) && linked(x) < 0.5 && !furniture(text(x)))) ? run.filter(x => prose(x) || isHeading(x) || x.tagName === 'FIGURE' || (linked(x) < 0.5 && !furniture(text(x)))) : []) : run.filter(x => prose(x) && x.tagName === 'P');
      if (add.length && (!before || before.place.compareDocumentPosition(place) & 4)) filled += insert(add, before, { n, place });
    }
    before = { n, place }; run = [];
  }
  if (before) { const add = closing(run); if (add.length) filled += insert(add, before, {}); }
  return filled ? root.innerHTML : html;

  // "Conclusion", "Credits" or "Update", not "Jane Doe is a writer" and not "Try our app"
  function closing(run) {
    const add = [];
    for (const n of run) {
      const t = text(n), top = [...add].reverse().find(isHeading);
      if (isHeading(n) ? furniture(t, true) || linked(n) > 0.5 || (author && plain(author).includes(plain(t))) : !prose(n, 8) || CONTACT.test(t) || (t.match(new RegExp(SELLING, 'gi')) || []).length > 1 || (top && BIO.test(t) && t.startsWith(text(top).split(' ')[0]))) break;
      add.push(n);
    }
    while (add.length && isHeading(add[add.length - 1])) add.pop();
    return add.some(isHeading) && add.length < 13 && add.reduce((sum, n) => sum + text(n).length, 0) < Math.max(400, have.length * 0.2) ? add : [];
  }

  function insert(add, before, after) {
    const doc = root.ownerDocument; let count = 0, last = before;
    for (let i = 0; i < add.length; i++) {
      const n = add[i];
      if (after.place && n.parentNode === after.n.parentNode) { after.place.before(doc.importNode(n, true), '\n'); count++; continue; }
      if (!last) { top(after.place, root).before(doc.importNode(n, true), '\n'); count++; continue; }
      // as deep in the text as its neighbour: next to it, or next to the list or quote around it
      let shared = last.n.parentNode, at = last.place; while (!shared.contains(n)) { shared = shared.parentNode; at = at.parentNode; }
      if (at === root || !root.contains(at)) continue;
      let whole = n; while (whole.parentNode !== shared) whole = whole.parentNode;
      const parts = pieces(whole), copy = doc.importNode(parts.every(x => add.includes(x)) ? whole : n, true);
      if (copy.tagName === 'LI' && !/^(UL|OL)$/.test(at.parentNode.tagName)) continue;
      at.after('\n', copy); count++; last = { n: whole, place: copy };
      while (add[i + 1] && whole.contains(add[i + 1])) i++;
    }
    return count;
  }
}
const top = (n, root) => { while (n.parentNode !== root) n = n.parentNode; return n; };
