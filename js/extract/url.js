// Everything Capture knows from a link alone: which kind of page it is, and its clean, canonical form.

const parse = url => { try { return new URL(url); } catch { return null; } };

// Links in newsletter e-mails are often wrapped; where the real address is inside, use it
export function unwrapUrl(url) {
  const u = parse(url); if (!u) return url;
  try {
    const token = u.hostname === 'substack.com' && u.pathname.match(/^\/redirect\/2\/([\w-]+)/);
    if (token) { const to = JSON.parse(atob(token[1].replace(/-/g, '+').replace(/_/g, '/'))).e; if (/^https?:/.test(to)) return to; }
  } catch {}
  const h = u.hostname.replace(/^www\./, '');
  if (/^google\.[a-z.]+$/.test(h) && u.pathname === '/url') return u.searchParams.get('q') || u.searchParams.get('url') || url;
  if (/^(l|lm)\.(facebook|instagram)\.com$/.test(h)) return u.searchParams.get('u') || url;
  if (h === 'youtube.com' && u.pathname === '/redirect') return u.searchParams.get('q') || url;
  return url;
}

/* ---------- finding links in whatever was pasted or shared ---------- */
export function findUrls(text) {
  const s = String(text ?? '').trim();
  const found = (s.match(/https?:\/\/[^\s<>"'“”]+/gi) || []).map(trimUrl);
  if (found.length) return [...new Set(found)];
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s) && !/\.(md|txt|html?|pdf|docx?)$/i.test(s)) return ['https://' + s];
  return [];
}
export const findUrl = text => findUrls(text)[0] || '';

// Drop the punctuation that follows a link in a sentence, but keep brackets that belong to it
function trimUrl(u) {
  u = u.replace(/[.,;:!?]+$/, '');
  while (/[)\]]$/.test(u) && (u.match(/[([]/g) || []).length < (u.match(/[)\]]/g) || []).length) u = u.slice(0, -1).replace(/[.,;:!?]+$/, '');
  return u;
}

/* ---------- YouTube ---------- */
export function youtubeId(url) {
  const u = parse(url); if (!u) return '';
  const h = u.hostname.replace(/^(www|m|music)\./, '');
  let id = '';
  if (h === 'youtu.be') id = u.pathname.split('/')[1];
  else if (h === 'youtube.com' || h === 'youtube-nocookie.com')
    id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/) || [])[1];
  return /^[\w-]{11}$/.test(id || '') ? id : '';
}
export const youtubeUrl = id => 'https://www.youtube.com/watch?v=' + id;

/* ---------- podcasts ---------- */
export function applePodcast(url) {
  const u = parse(url); if (!u || !/^(podcasts|itunes)\.apple\.com$/.test(u.hostname)) return null;
  const show = (u.pathname.match(/\/id(\d+)/) || [])[1];
  return show ? { show, ep: u.searchParams.get('i') || '' } : null;
}
export function spotifyEpisode(url) {
  const u = parse(url);
  return u?.hostname === 'open.spotify.com' ? (u.pathname.match(/\/episode\/([A-Za-z0-9]+)/) || [])[1] || null : null;
}
export const isPodcast = url => !!(applePodcast(url) || spotifyEpisode(url));

/* ---------- Substack ---------- */
// Posts come as name.substack.com/p/slug, own-domain.com/p/slug, open.substack.com/pub/name/p/slug (share
// links) and substack.com/home/post/p-123 or /@name/p-123 (links from the Substack app).
export function substackPost(url) {
  const u = parse(url); if (!u) return null;
  const onSubstack = /(^|\.)substack\.com$/.test(u.hostname);
  let m;
  if (onSubstack && (m = u.pathname.match(/\/p-(\d+)(?:\/|$)/) || u.pathname.match(/^\/(?:inbox|app-link)\/post\/(\d+)/) || (/^\/app-link\/post/.test(u.pathname) && u.search.match(/[?&]post_id=(\d+)/))))
    return { id: m[1], sure: true };
  if (u.hostname === 'open.substack.com' && (m = u.pathname.match(/^\/pub\/([^/]+)\/p\/([^/]+)/)))
    return { origin: `https://${m[1]}.substack.com`, slug: m[2], sure: true };
  if ((m = u.pathname.match(/^\/p\/([^/]+)/)) && !/(^|\.)(medium\.com|youtube\.com|instagram\.com|reddit\.com)$/.test(u.hostname))
    return { origin: 'https://' + u.host, slug: m[1], sure: onSubstack };
  return null;
}
export function substackNote(url) {
  const u = parse(url);
  return u?.hostname === 'substack.com' ? (u.pathname.match(/\/note\/c-(\d+)/) || [])[1] || null : null;
}

/* ---------- one address per article, however it was shared ---------- */
const TRACKING = /^(utm_|mc_|hsa_|pk_|mtm_|matomo_|_hs|oly_|vero_|at_|wt_|trk)|^(fbclid|gclid|gclsrc|dclid|gbraid|wbraid|msclkid|twclid|ttclid|yclid|igshid|igsh|mkt_tok|ref_src|ref_url|cmpid|ncid|sr_share|smid|smtyp|soc_src|soc_trk|guccounter|guce_referrer|guce_referrer_sig|spm|s_cid|xtor|triedRedirect|publication_id|post_id|isFreemail|showWelcomeOnShare|si|feature|cmp)$/i;
export function canonicalUrl(address) {
  const url = unwrapUrl(address);
  const yt = youtubeId(url); if (yt) return youtubeUrl(yt);
  const sp = spotifyEpisode(url); if (sp) return 'https://open.spotify.com/episode/' + sp;
  const u = parse(url); if (!u) return url;
  if (applePodcast(url)) return u.origin + u.pathname + (u.searchParams.get('i') ? '?i=' + u.searchParams.get('i') : '');
  const sub = substackPost(url);
  if (sub?.slug) return `${sub.origin}/p/${sub.slug}`;
  if (sub?.id) return 'https://substack.com/home/post/p-' + sub.id;
  for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
  if (/substack\.com$/.test(u.hostname)) u.searchParams.delete('r');
  if (/^#?(:~:text=.*|google_vignette|comments?|respond|disqus_thread|xtor=.*)$/i.test(u.hash.slice(1))) u.hash = '';
  return u.href.replace(/\?$/, '');
}
// The same page may have been saved with or without "www.", a closing slash or http/https
export const sameKey = url => canonicalUrl(url).replace(/^https?:\/\/(www\.|m\.|amp\.)?/, '').replace(/\/(?=$|\?)/, '').replace(/#(?!\/|!).*$/, '');

// Something readable to show in the list until the real title arrives
export function titleFromUrl(url) {
  const u = parse(url); if (!u) return url;
  const parts = decodeSafe(u.pathname).split('/').filter(Boolean);
  const slug = parts.reverse().find(p => /[a-z]{3,}[-_][a-z0-9]/i.test(p));
  const site = u.hostname.replace(/^www\./, '');
  if (!slug) return site + (parts.length ? decodeSafe(u.pathname).replace(/\/$/, '') : '');
  const words = slug.replace(/\.\w{2,5}$/, '').replace(/[-_]+/g, ' ').replace(/\b[0-9a-f]{8,}\b/g, '').trim();
  return words ? words[0].toUpperCase() + words.slice(1) : site;
}
const decodeSafe = s => { try { return decodeURIComponent(s); } catch { return s; } };
