// Capture relay: a small Cloudflare Worker that you run on your own free account.
//
// A web page may not read other websites, and Capture is a web page. So it asks this relay to fetch
// two things on its behalf: YouTube transcripts and article pages. The relay keeps nothing and only
// answers your own copy of Capture. Everything clever happens in the app, so this file should rarely
// have to change.
//
//   GET  /                   status: a short page for people, JSON for the app
//   GET  /?url=<address>     the text of a web page, exactly as the site sends it
//   POST /?yt=<method>       YouTube's own web API (get_panel is its "Show transcript" panel)
//   GET  /?v=<video id>      } what the first version of this relay offered,
//   GET  /?caption=<address> } kept so an older copy of Capture carries on working

const VERSION = 2;

// The copies of Capture that may use this relay. To allow another address, add it here or put it in
// an APP_ORIGINS variable in the Worker's settings (separate several with commas).
const APP_ORIGINS = ['https://4b4z7d8txh-lgtm.github.io'];

const YOUTUBE_METHODS = ['get_panel', 'next', 'player'];
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const ANDROID_APP = 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip';
const TEXT_TYPES = /^(text\/|application\/(json|ld\+json|xml|xhtml\+xml|rss\+xml|atom\+xml|x-subrip|srt|octet-stream)\b)/i;

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowed = isAllowed(origin, env);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : 'null',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Expose-Headers': 'X-Final-Url, X-Original-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    };
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const q = url.searchParams;
    const asks = ['url', 'yt', 'v', 'caption'].some(k => q.has(k));
    if (!asks) {
      const status = { ok: true, name: 'capture-relay', version: VERSION, can: ['page', 'youtube'], allowed: origin ? allowed : undefined };
      const person = !origin && /text\/html/.test(request.headers.get('Accept') || '');
      return person ? statusPage(url.origin) : json(status);
    }
    if (!allowed) return json({ error: 'This relay only answers its owner’s copy of Capture.', code: 'origin' }, 403);

    try {
      if (q.has('yt')) return await youtube(request, q.get('yt'), cors, json);
      if (request.method !== 'GET') return json({ error: 'GET only' }, 405);
      if (q.has('url')) return await page(q.get('url'), url.hostname, request, cors, json);
      if (q.has('v')) return await videoV1(q.get('v'), json);
      return await captionV1(q.get('caption'), cors, json);
    } catch (e) {
      const slow = e && e.name === 'TimeoutError';
      return json({ error: slow ? 'The site took too long to answer.' : 'Could not reach the site.', code: slow ? 'timeout' : 'unreachable' }, 502);
    }
  }
};

function isAllowed(origin, env) {
  if (!origin) return false;
  const list = APP_ORIGINS.concat(String(env.APP_ORIGINS || '').split(',')).map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
  return list.includes('*') || list.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

// One page's text. Only public web addresses, only text (no video, audio or downloads).
async function page(address, ownHost, request, cors, json) {
  let target;
  try { target = new URL(address); } catch { return json({ error: 'That is not a web address.', code: 'address' }, 400); }
  const host = target.hostname;
  const isPublic = /^https?:$/.test(target.protocol) && !target.port && !target.username && host.includes('.') &&
    !/^[\d.]+$/.test(host) && !host.startsWith('[') && !/\.(local|localhost|internal|test|invalid)$/.test(host) && host !== ownHost;
  if (!isPublic) return json({ error: 'Only public web pages.', code: 'address' }, 400);

  const res = await fetch(target.href, {
    headers: {
      'User-Agent': BROWSER,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
      'Accept-Language': request.headers.get('Accept-Language') || 'en-US,en;q=0.9'
    },
    signal: AbortSignal.timeout(20000)
  });
  const type = res.headers.get('Content-Type') || 'text/html';
  if (!TEXT_TYPES.test(type)) return json({ error: 'Not a text page.', code: 'type', type }, 415);
  // Sent on as plain text, so nothing fetched through the relay can ever run as a page on its address.
  return new Response(res.body, {
    status: res.status,
    headers: { ...cors, 'Content-Type': 'text/plain', 'X-Original-Type': type, 'X-Final-Url': res.url || target.href, 'Content-Security-Policy': "sandbox; default-src 'none'" }
  });
}

// YouTube refuses these calls when they come straight from another web page, so they go through here.
async function youtube(request, method, cors, json) {
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!YOUTUBE_METHODS.includes(method)) return json({ error: 'Unknown YouTube method.', code: 'method' }, 400);
  const body = await request.text();
  if (body.length > 20000) return json({ error: 'Too long.' }, 413);
  const fields = new URL(request.url).searchParams.get('fields');
  const res = await fetch('https://www.youtube.com/youtubei/v1/' + method + '?prettyPrint=false' + (fields ? '&fields=' + encodeURIComponent(fields) : ''), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER, 'Accept-Language': 'en-US,en;q=0.9' },
    body,
    signal: AbortSignal.timeout(20000)
  });
  return new Response(res.body, { status: res.status, headers: { ...cors, 'Content-Type': res.headers.get('Content-Type') || 'application/json' } });
}

/* ---------- the first version's two calls ---------- */

async function videoV1(id, json) {
  if (!/^[\w-]{11}$/.test(id)) return json({ error: 'not a YouTube video id' }, 400);
  const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': ANDROID_APP },
    body: JSON.stringify({ context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 30, hl: 'en' } }, videoId: id }),
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) return json({ error: 'YouTube answered HTTP ' + res.status }, 502);
  const j = await res.json();
  return json({ playabilityStatus: j.playabilityStatus, videoDetails: j.videoDetails, microformat: j.microformat, captions: j.captions });
}

async function captionV1(address, cors, json) {
  let target;
  try { target = new URL(address); } catch { return json({ error: 'bad caption link' }, 400); }
  if (target.protocol !== 'https:' || target.hostname !== 'www.youtube.com' || target.pathname !== '/api/timedtext')
    return json({ error: 'only YouTube caption links' }, 400);
  const res = await fetch(target.href, { headers: { 'User-Agent': ANDROID_APP }, signal: AbortSignal.timeout(20000) });
  return new Response(res.body, { status: res.status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
}

/* ---------- what you see when you open the relay's address yourself ---------- */

function statusPage(address) {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Capture relay</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f1e7;color:#111;font:17px/1.5 system-ui,-apple-system,sans-serif}
main{max-width:26rem;padding:2rem}h1{font-size:1.5rem;margin:0 0 .5rem}p{margin:.5rem 0 1rem}
code{display:block;padding:.9rem 1rem;background:#fffdf8;border:1px solid #e4dccb;border-radius:12px;overflow-wrap:anywhere;font-size:1rem;user-select:all;-webkit-user-select:all}
button{margin-top:1rem;width:100%;min-height:48px;border:0;border-radius:12px;background:#111;color:#fbf8f2;font:600 1rem system-ui,-apple-system,sans-serif}</style>
<main><h1>Your relay is running</h1><p>Copy this address, go back to Capture and paste it under <b>Settings → Relay</b>.</p>
<code id="a">${address}</code><button id="b">Copy address</button></main>
<script>b.onclick=async()=>{try{await navigator.clipboard.writeText(a.textContent);b.textContent='Copied. Now go back to Capture.'}catch{getSelection().selectAllChildren(a);b.textContent='Selected. Copy it from here.'}}</script></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } });
}
