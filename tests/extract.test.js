// What gets saved from a link: the article with its pictures, the transcript, never the comments.
const { test, after, before } = require('node:test');
const assert = require('node:assert/strict');
const { blank, stop } = require('./harness.js');
const fx = require('./fixtures.js');

const RELAY = 'https://capture-relay.me.workers.dev';
const viaRelay = pages => (url, req) => { // behaves like relay/worker.js
  const q = url.searchParams, want = q.get('url'), yt = q.get('yt');
  if (yt) return pages['yt:' + yt] ?? { status: 502, body: { error: 'x' } };
  if (!want) return { ok: true, name: 'capture-relay', version: 2 };
  const a = pages[want]; if (a === undefined) return { status: 404, body: 'nope', headers: { 'x-final-url': want, 'x-original-type': 'text/html' } };
  return { body: typeof a === 'string' ? a : JSON.stringify(a), headers: { 'content-type': 'text/plain', 'x-final-url': want, 'x-original-type': typeof a === 'string' ? 'text/html; charset=utf-8' : 'application/json' } };
};
async function save(url, net = {}, settings = {}) {
  const t = await blank({ net, settings });
  const r = await t.page.evaluate(async url => {
    const { fetchArticle } = await import('/js/extract/index.js');
    try { return { ok: await fetchArticle(url) }; } catch (e) { return { code: e.code || e.name, message: e.message, known: e.known, all: e.all, stack: e.code ? '' : e.stack }; }
  }, url);
  r.log = t.log; await t.close();
  return r;
}
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const images = h => [...h.matchAll(/<img[^>]*src="([^"]+)"/g)].map(m => m[1].replace(/&amp;/g, '&'));
after(stop);

function checkPost(a, { gallery = true } = {}) {
  assert.equal(a.title, 'Slow is a kind of fast');
  assert.equal(a.author, 'Mara Ellison');
  assert.equal(a.published, '2025-04-06');
  const t = text(a.html);
  assert.match(t, /learns more from weeds/); assert.match(t, /learns more from winter/);
  for (const junk of [fx.COMMENT, 'respectfully disagree', 'Discussion about', 'Subscribe', 'Thanks for reading', 'Share', 'Type your email', 'teaser must not', 'Ready for more', '12 likes', 'Text within this block'])
    assert.ok(!t.includes(junk), `"${junk}" should not be in the article`);
  const pics = images(a.html);
  assert.ok(pics.some(p => p.includes(fx.photoId(1))), 'first picture'); assert.ok(pics.some(p => p.includes(fx.photoId(2))), 'second picture');
  assert.equal(pics.filter(p => p.includes(fx.photoId(1))).length, 1, 'the cover is not repeated');
  if (gallery) { assert.ok(pics.some(p => p.includes('gallery-one')) && pics.some(p => p.includes('gallery-two')), 'gallery'); assert.match(a.html, /<figcaption>Two views of the pond<\/figcaption>/); }
  assert.match(a.html, /<figcaption>The north bed in <em>early<\/em> spring<\/figcaption>/);
  assert.match(a.html, /<p><em>Notes from a year of doing less<\/em><\/p>/);
}

test('Substack through the relay: whole post with pictures, no comments', async () => {
  const r = await save('https://quietgarden.substack.com/p/slow?utm_source=share', { 'capture-relay.me.workers.dev': viaRelay({ 'https://quietgarden.substack.com/api/v1/posts/slow': fx.substackPost() }) }, { ytRelay: RELAY });
  assert.ok(r.ok, JSON.stringify(r)); checkPost(r.ok);
  assert.equal(r.ok.site, 'The Quiet Garden'); assert.equal(r.ok.partial, false);
  assert.match(r.ok.html, /— <a href="https:\/\/twitter.com\/fern_notes\/status\/1"[^>]*>Fern \(@fern_notes\) ↗<\/a>/);
  assert.match(r.ok.html, /i\.ytimg\.com\/vi\/Abcdefghij1/);
  assert.match(r.ok.html, /<a href="https:\/\/quietgarden\.substack\.com\/p\/compost"[^>]*>On compost \(The Quiet Garden\) ↗<\/a>/);
  assert.match(r.ok.html, /Rain, then sun<br>then rain again/);
  // footnotes: the number points at the note
  const to = r.ok.html.match(/<a data-to="([^"]+)">1<\/a>/); assert.ok(to, 'footnote number');
  assert.ok(r.ok.html.includes(`<li data-key="${to[1]}">My grandmother called them volunteers.</li>`), 'footnote text');
  assert.ok(r.ok.thumb.includes('w_424'), 'small picture for the list');
});
test('Substack without a relay: the page through the reader service', async () => {
  for (const how of ['json', 'window', 'none']) {
    const r = await save('https://open.substack.com/pub/quietgarden/p/slow?r=abc', { 'r.jina.ai': url => (url.pathname.endsWith('/p/slow') ? { code: 200, data: { html: fx.substackPage({ how }), url: 'https://quietgarden.substack.com/p/slow' } } : { status: 422, body: {} }) });
    assert.ok(r.ok, how + JSON.stringify(r)); checkPost(r.ok);
  }
});
test('Substack app links (by number) and custom domains', async () => {
  const byId = await save('https://substack.com/home/post/p-151000001', { 'substack.com': url => (url.pathname === '/api/v1/posts/by-id/151000001' ? { post: fx.substackPost(), publication: { name: 'The Quiet Garden' } } : { status: 404, body: '' }) });
  assert.ok(byId.ok, JSON.stringify(byId)); checkPost(byId.ok); assert.equal(byId.ok.canonical, 'https://quietgarden.substack.com/p/slow');
  const own = await save('https://www.quietgarden.example/p/slow', { 'r.jina.ai': { code: 200, data: { html: fx.substackPage() } } });
  assert.ok(own.ok, JSON.stringify(own)); checkPost(own.ok);
});
test('Substack when only the Markdown reading works: still no comments', async () => {
  const r = await save('https://quietgarden.substack.com/p/slow', { 'r.jina.ai': (url, req) => (req.headers()['x-respond-with'] ? { status: 500, body: {} } : { code: 200, data: { title: 'Slow is a kind of fast', url: 'https://quietgarden.substack.com/p/slow', content: fx.substackMarkdown() } }) });
  assert.ok(r.ok, JSON.stringify(r)); const t = text(r.ok.html);
  assert.ok(!t.includes(fx.COMMENT) && !/Discussion about|Rita Reader|Subscribe/.test(t), t); assert.match(t, /learns more from winter/); assert.equal(images(r.ok.html).length, 1);
});
test('A paid Substack post is saved as a preview and says so', async () => {
  const body = `<p>${fx.para('hedges', 2)}</p>`;
  const r = await save('https://quietgarden.substack.com/p/slow', { 'quietgarden.substack.com': fx.substackPost({ audience: 'only_paid', body_html: body, truncated_body_text: 'A patient gardener', wordcount: 2400 }) });
  assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.ok.partial, true); assert.ok(images(r.ok.html).length === 1, 'cover on top');
});

test('An ordinary article: pictures, table and code in; comments, menus and banners out', async () => {
  const r = await save('https://meander.example/rivers?utm_medium=mail', { 'capture-relay.me.workers.dev': viaRelay({ 'https://meander.example/rivers?utm_medium=mail': fx.blogPage() }) }, { ytRelay: RELAY });
  assert.ok(r.ok, JSON.stringify(r)); const a = r.ok, t = text(a.html);
  assert.equal(a.title, 'How rivers choose their path'); assert.equal(a.author, 'Tobi Okafor'); assert.equal(a.site, 'Meander Weekly'); assert.equal(a.published, '2025-02-03');
  for (const junk of [fx.COMMENT, 'canals and locks', 'Leave a Reply', 'thoughts on', 'We use cookies', 'Join 10,000', 'Related posts', 'Ten bridges', 'Tweet', 'All rights reserved', 'Home']) assert.ok(!t.includes(junk), junk);
  assert.deepEqual(images(a.html).slice(0, 1), ['https://meander.example/media/bend-2048x1365.jpg']);
  assert.match(a.html, /<figcaption>The bend below the mill<\/figcaption>/); assert.match(a.html, /<h2 data-key="depth">Depth beats force<\/h2>/); assert.match(a.html, /<a data-to="depth">section on depth<\/a>/);
  assert.match(a.html, /<td>Loire<\/td>/); assert.match(a.html, /<pre><code>flow = depth \* width\nslow = true<\/code><\/pre>/); assert.match(a.html, /i\.ytimg\.com\/vi\/Zyxwvutsrq9/);
  assert.match(a.html, /learns more from banks/); assert.ok(!a.html.includes('pixel.gif'));
  assert.equal(a.thumb, 'https://meander.example/media/river-cover.jpg');
});
test('Robot checks and empty pages are never saved as articles', async () => {
  const wall = '<html><head><title>Just a moment...</title></head><body><p>Enable JavaScript and cookies to continue</p></body></html>';
  const r = await save('https://walled.example/story', { '*': url => (url.hostname === 'r.jina.ai' ? { code: 200, data: { html: wall, content: 'Just a moment...' } } : { body: wall }) });
  assert.equal(r.code, 'blocked');
  const gone = await save('https://meander.example/nothing', { '*': { status: 404, body: 'x' } });
  assert.equal(gone.code, 'gone');
});
test('One slow or broken route does not hold up the others', async () => {
  const began = Date.now();
  const r = await save('https://meander.example/rivers', { 'r.jina.ai': { status: 429, body: {} }, 'api.allorigins.win': () => new Promise(() => {}), 'api.codetabs.com': fx.blogPage() });
  assert.ok(r.ok, JSON.stringify(r)); assert.ok(Date.now() - began < 9000);
});

const YT = 'https://www.youtube.com/watch?v=Pap3rMaking';
function checkTranscript(a) {
  assert.equal(a.title, 'Making paper by hand'); assert.equal(a.author, 'Slow Workshop'); assert.equal(a.source, 'youtube');
  assert.match(a.html, /^<h2>The pulp<\/h2>\n<p><a data-ts="" href="https:\/\/www\.youtube\.com\/watch\?v=Pap3rMaking&amp;t=0s"[^>]*>0:00<\/a> Welcome back\./);
  assert.match(a.html, /<h2>The sheet<\/h2>/); assert.ok(!/Music|applause|&gt;&gt;/.test(a.html)); assert.match(a.html, /And how do you know when it is ready\?<\/p>/);
}
test('YouTube through the relay: only the transcript', async () => {
  const r = await save('https://youtu.be/Pap3rMaking?si=xyz', { 'capture-relay.me.workers.dev': viaRelay({ 'yt:get_panel': fx.panel(), 'yt:next': fx.videoDate }), 'www.youtube.com': fx.oembed }, { ytRelay: RELAY });
  assert.ok(r.ok, JSON.stringify(r)); checkTranscript({ ...r.ok }); assert.equal(r.ok.published, '2023-11-22');
  const asked = JSON.parse(r.log.find(l => l.url.includes('yt=get_panel')).body);
  assert.equal(Buffer.from(asked.params, 'base64').toString('latin1'), '\xaa\x09\x0f\x0a\x0bPap3rMaking\x18\x01');
});
test('YouTube without a relay: the script the reader service runs really works', async () => {
  // stands in for the reader service: opens the page it is given, in a real browser tab on youtube.com
  let ran = null;
  const helper = await blank({ net: { 'www.youtube.com': (url, req) => (url.pathname.startsWith('/embed/') ? '<!doctype html><title>x</title><body>player</body>' : url.pathname === '/youtubei/v1/get_panel' && req.method() === 'POST' ? fx.panel() : null) } });
  const r = await save(YT, { 'www.youtube.com': fx.oembed, 'r.jina.ai': async (url, req) => {
    const ask = JSON.parse(req.postData()); await helper.page.goto(ask.url);
    for (const s of ask.injectPageScript) await helper.page.evaluate(s);
    ran = await helper.page.textContent(ask.waitForSelector); return { code: 200, data: { text: ran.replace(/(.{76})/g, '$1\n') } };
  } });
  await helper.close();
  assert.ok(r.ok, JSON.stringify(r)); checkTranscript(r.ok); assert.match(ran, /^CAPTUREBEGIN/);
});
test('YouTube when no route works: nothing else is saved, but the title is known', async () => {
  const r = await save(YT, { 'www.youtube.com': fx.oembed, 'r.jina.ai': { code: 200, data: { text: 'Making paper by hand 1,204 views … 312 Comments … @someone great video!!' } } });
  assert.equal(r.code, 'relay-needed'); assert.equal(r.known.title, 'Making paper by hand'); assert.match(r.known.thumb, /Pap3rMaking\/mqdefault/);
});
test('YouTube: no transcript, deleted video, and the first version of the relay', async () => {
  const relay = pages => ({ 'capture-relay.me.workers.dev': viaRelay(pages) });
  assert.equal((await save(YT, { ...relay({ 'yt:get_panel': fx.noPanel }), 'www.youtube.com': fx.oembed }, { ytRelay: RELAY })).code, 'no-transcript');
  assert.equal((await save(YT, { ...relay({ 'yt:get_panel': fx.noPanel }), 'www.youtube.com': { status: 400, body: 'Bad Request' } }, { ytRelay: RELAY })).code, 'video-gone');
  const old = await save(YT, {
    'capture-relay.me.workers.dev': (url, req) => (req.method() !== 'GET' ? { status: 405, body: { error: 'GET only' } } : url.searchParams.get('v') ? { videoDetails: { shortDescription: '0:00 The pulp\n0:44 The sheet\n9:00 End' }, captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl: 'https://www.youtube.com/api/timedtext?v=x&fmt=srv3', languageCode: 'en' }] } } } : { ok: true, about: 'Capture YouTube relay' }),
    'www.youtube.com': url => (url.pathname === '/api/timedtext' ? (assert.equal(url.searchParams.get('fmt'), 'json3'), { events: fx.LINES.map(([t, utf8]) => ({ tStartMs: t * 1000, segs: [{ utf8 }] })) }) : fx.oembed)
  }, { ytRelay: RELAY });
  assert.ok(old.ok, JSON.stringify(old)); checkTranscript(old.ok);
  assert.equal((await save('https://www.youtube.com/@slowworkshop')).code, 'youtube-other');
});

test('Podcasts: a published transcript, and a clear reason when there is none', async () => {
  const feed = t => `<?xml version="1.0"?><rss xmlns:podcast="https://podcastindex.org/namespace/1.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>Field Hours</title><item><title>On moss</title><guid>g-1</guid><enclosure url="https://cdn.example/moss.mp3"/><pubDate>Wed, 05 Mar 2025 06:00:00 GMT</pubDate>${t}</item></channel></rss>`;
  const vtt = 'WEBVTT\n\n' + Array.from({ length: 12 }, (_, i) => `00:00:${String(i * 4).padStart(2, '0')}.000 --> 00:00:${String(i * 4 + 4).padStart(2, '0')}.000\n<v ${i % 4 < 2 ? 'Ada' : 'Ben'}>Line ${i} is about moss and how it holds water.`).join('\n\n');
  const net = extra => ({ 'itunes.apple.com': { results: [{ feedUrl: 'https://feed.example/rss', collectionName: 'Field Hours', artworkUrl600: 'https://art.example/600.jpg' }, { trackId: 22, episodeGuid: 'g-1', trackName: 'On moss', episodeUrl: 'https://cdn.example/moss.mp3', releaseDate: '2025-03-05T06:00:00Z', description: 'We look at moss.' }] }, 'feed.example': feed(extra), 'cdn.example': vtt });
  const url = 'https://podcasts.apple.com/gb/podcast/on-moss/id11?i=22';
  const r = await save(url, net('<podcast:transcript url="https://cdn.example/moss.vtt" type="text/vtt"/>'));
  assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.ok.site, 'Field Hours'); assert.match(r.ok.html, /<strong>Ada:<\/strong> Line 0/); assert.match(r.ok.html, /<strong>Ben:<\/strong> Line 2/); assert.equal(r.ok.published, '2025-03-05');
  const none = await save(url, net('')); assert.equal(none.code, 'podcast-transcript'); assert.equal(none.known.title, 'On moss');
  assert.equal((await save('https://podcasts.apple.com/gb/podcast/field-hours/id11', net(''))).code, 'podcast-show');
});
