// Capture YouTube relay: a Cloudflare Worker you deploy once, for free, to your own account.
//
// Why: YouTube only tells apps (not web pages) which captions a video has, so Capture, a web app,
// asks this relay to ask for it. It does nothing else: it only talks to YouTube, never anywhere else,
// and keeps nothing.
//
//   GET /?v=<video id>         the video's title, author and caption list (as YouTube's Android app sees them)
//   GET /?caption=<url>        one caption file, if your phone can't download it from YouTube directly
//
// Set-up steps are in Capture's README, under "YouTube relay".

const CLIENT = { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 30, hl: 'en' };
const UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };

const reply = (body, status = 200, type = 'application/json; charset=utf-8') =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body),
    { status, headers: { ...CORS, 'Content-Type': type, 'Cache-Control': 'no-store' } });

export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (req.method !== 'GET') return reply({ error: 'GET only' }, 405);
    const q = new URL(req.url).searchParams;

    const v = q.get('v');
    if (v) {
      if (!/^[\w-]{11}$/.test(v)) return reply({ error: 'not a YouTube video id' }, 400);
      const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
        body: JSON.stringify({ context: { client: CLIENT }, videoId: v })
      });
      if (!r.ok) return reply({ error: 'YouTube answered HTTP ' + r.status }, 502);
      const j = await r.json();
      return reply({ playabilityStatus: j.playabilityStatus, videoDetails: j.videoDetails, microformat: j.microformat, captions: j.captions });
    }

    const cap = q.get('caption');
    if (cap) {
      let u; try { u = new URL(cap); } catch { return reply({ error: 'bad caption link' }, 400); }
      if (u.protocol !== 'https:' || u.hostname !== 'www.youtube.com' || u.pathname !== '/api/timedtext')
        return reply({ error: 'only YouTube caption links' }, 400);
      const r = await fetch(u, { headers: { 'User-Agent': UA } });
      return reply(await r.text(), r.status, r.headers.get('Content-Type') || 'text/plain; charset=utf-8');
    }

    return reply({ ok: true, about: 'Capture YouTube relay. Use ?v=<video id>.' });
  }
};
