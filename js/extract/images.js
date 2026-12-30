// Finding the real picture behind an <img>: lazy loading, srcset, <picture> and placeholder tricks.

const IMAGE_FILE = /\.(jpe?g|png|webp|gif|avif)(?=$|[?#&])/i;
const TRACKER = /doubleclick|scorecardresearch|\/pixel(\.gif|\?|$)|pixel\.wp\.com|stats\.wp\.com|facebook\.com\/tr|google-analytics|googletagmanager|\/open\.aspx|quantserve|\/beacon(\?|$)|chartbeat|imrworldwide|feedburner\.com\/~r|amazon-adsystem|taboola|outbrain/i;
const LAZY = ['data-src', 'data-lazy-src', 'data-original', 'data-orig-file', 'data-large-file', 'data-hi-res-src', 'data-full-src', 'data-src-large', 'data-lazy', 'data-image', 'data-img-src', 'data-url', 'data-image-src', 'data-actualsrc', 'data-runner-src', 'data-delayed-url'];
const LAZY_SETS = ['data-srcset', 'data-lazy-srcset', 'data-original-set', 'data-src-set'];

// "a.jpg 424w, b.jpg 848w" → [{ url, w }]. Follows the HTML standard: a URL ends at white space, so commas
// inside it are safe (Substack's image addresses are full of them).
export function parseSrcset(value) {
  const out = []; let s = String(value || '');
  while ((s = s.replace(/^[\s,]+/, ''))) {
    let url = s.match(/^\S+/)[0], rest = s.slice(url.length), size = '';
    if (/,+$/.test(url)) url = url.replace(/,+$/, '');
    else { size = rest.match(/^[^,]*/)[0]; rest = rest.slice(size.length); }
    const m = size.trim().match(/([\d.]+)([wx])/);
    if (url) out.push({ url, w: m ? (m[2] === 'x' ? m[1] * 1000 : +m[1]) : 0 });
    s = rest;
  }
  return out;
}

const WIDE = 1200, SMALL = 200;
// Big enough for a sharp phone or laptop screen, no bigger
function pickWide(set) {
  const list = [...set].sort((a, b) => a.w - b.w);
  return (list.find(c => c.w >= WIDE) || list[list.length - 1])?.url || '';
}
function pickSmall(set) {
  const list = set.filter(c => c.w >= SMALL).sort((a, b) => a.w - b.w);
  return list[0]?.w <= 900 ? list[0].url : '';
}

const absolute = (u, base) => { try { return new URL(u, base).href.replace(/^http:/, 'https:'); } catch { return ''; } };
function looksReal(u) {
  if (!u || /^(data|about|blob|javascript):/i.test(u)) return false;
  const name = u.split(/[?#]/)[0].split('/').pop().toLowerCase();
  return !/^(placeholder|blank|spacer|transparent|lazy(load)?|load(ing|er)|spinner|pixel|1x1|gr[ea]y|empty|clear|trans)([-_.](\d\w*|image|img|bg|small|large))?(\.\w+)?$/.test(name)
    && !/(placeholder|spacer|1x1)[^/]*\.(gif|svg)$/.test(name);
}

// Decide on one address for this image and write it to src. Returns false when there is no real picture.
export function settleImage(img, base) {
  if (img.hasAttribute('data-settled')) return true;
  const set = [];
  for (const a of ['srcset', ...LAZY_SETS]) set.push(...parseSrcset(img.getAttribute(a)));
  const picture = img.closest('picture');
  if (picture) for (const s of picture.querySelectorAll('source')) {
    if (/avif|jxl|heic/.test(s.type || '')) continue; // not every device can show these
    for (const a of ['srcset', ...LAZY_SETS]) set.push(...parseSrcset(s.getAttribute(a)));
  }
  const usable = set.filter(c => looksReal(c.url));
  const plain = [img.getAttribute('src'), ...LAZY.map(a => img.getAttribute(a)),
    ...[...img.attributes].filter(a => /^data-/.test(a.name) && IMAGE_FILE.test(a.value) && !/[\s{<]/.test(a.value.trim())).map(a => a.value)]
    .map(v => (v || '').trim()).filter(looksReal);
  const sized = usable.filter(c => c.w);
  let src = pickWide(sized) || plain[0] || usable[0]?.url || '';
  if (!src) { // small inline pictures (data: addresses) are real when they aren't tiny placeholders
    const inline = img.getAttribute('src') || '';
    if (/^data:image\/(png|jpe?g|gif|webp)/.test(inline) && inline.length > 4000 && inline.length < 4e6) src = inline;
  }
  src = /^data:/.test(src) ? src : absolute(src, base);
  if (!src || TRACKER.test(src) || /\.html?([?#]|$)/i.test(src) || src.split('#')[0] === base.split('#')[0].replace(/^http:/, 'https:')) return false;
  const small = pickSmall(sized);
  const size = n => { const v = parseInt(img.getAttribute(n), 10); return v > 0 && v < 20000 && !/%/.test(img.getAttribute(n)) ? v : 0; };
  const w = size('width'), h = size('height'), alt = img.getAttribute('alt') || '';
  for (const a of [...img.attributes]) if (!['class', 'title'].includes(a.name)) img.removeAttribute(a.name);
  img.setAttribute('src', src); img.setAttribute('alt', alt); img.setAttribute('data-settled', '');
  if (small) img.setAttribute('data-small', absolute(small, base));
  if (w && h) { img.setAttribute('width', w); img.setAttribute('height', h); }
  if (picture) picture.replaceWith(img);
  return true;
}

// The same photo often appears twice with different sizes in its address: compare what stays the same
export function imageKey(src) {
  let s = src;
  const nested = s.match(/\/(https?%3A%2F%2F[^?]+)/i) || s.match(/[?&](?:url|src|image)=(https?%3A%2F%2F[^&]+)/i);
  if (nested) { try { s = decodeURIComponent(nested[1]); } catch {} }
  s = s.split(/[?#]/)[0];
  return decodeURIComponentSafe(s.split('/').pop() || s).toLowerCase()
    .replace(/[-_](\d{2,5}x\d{2,5}|scaled|large|medium|small|thumb(nail)?|\d{2,4}w)(?=\.|$)/g, '').replace(/\.(jpe?g|png|webp|gif|avif)$/, '');
}
const decodeURIComponentSafe = s => { try { return decodeURIComponent(s); } catch { return s; } };
export const sameImage = (a, b) => !!a && !!b && (a === b || (imageKey(a) === imageKey(b) && imageKey(a).length > 5));

// Site logos and "no image" stand-ins make poor covers
export const poorCover = src => !src || /(^|[\/_.-])(logos?|icons?|favicon|avatar|default|placeholder|sprite|badge|share|social|og[-_]?default|fallback|site[-_]?image)([\/_.\-]|\d|$)/i.test(src.split('?')[0].split('/').slice(3).join('/')) || /\.(svg|ico)(\?|$)/i.test(src);
