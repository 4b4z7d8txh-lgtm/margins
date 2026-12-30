// The relay (relay/worker.js), run here with a pretend internet: who may use it, what it fetches, and what it refuses.
const { test, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');

const HOME = 'https://4b4z7d8txh-lgtm.github.io', ME = 'https://capture-relay.me.workers.dev/', real = globalThis.fetch;
let relay, asked = [];
before(async () => { relay = (await import('../relay/worker.js')).default; });
afterEach(() => { globalThis.fetch = real; });
const internet = answer => { asked = []; globalThis.fetch = async (url, init = {}) => { asked.push({ url: String(url), ...init }); return typeof answer === 'function' ? answer(url, init) : answer; }; };
const ask = (query = '', { origin = HOME, method = 'GET', body, env, headers = {} } = {}) =>
  relay.fetch(new Request(ME + query, { method, body, headers: { ...(origin ? { Origin: origin } : {}), ...headers } }), env);
const web = (body, type = 'text/html; charset=utf-8', status = 200) => new Response(body, { status, headers: { 'Content-Type': type, 'Set-Cookie': 'a=b' } });

test('Says that it is there: data for the app, a page for people', async () => {
  const r = await ask(); assert.deepEqual(await r.json(), { ok: true, name: 'capture-relay', version: 2, can: ['page', 'youtube'], allowed: true }); assert.equal(r.headers.get('access-control-allow-origin'), HOME);
  assert.equal((await (await ask('', { origin: 'https://else.example' })).json()).allowed, false);
  const page = await ask('', { origin: null, headers: { Accept: 'text/html' } }); assert.match(page.headers.get('content-type'), /html/); assert.match(await page.text(), /Your relay is running[\s\S]*https:\/\/capture-relay\.me\.workers\.dev/);
});

test('Only answers its own copy of Capture', async () => {
  internet(web('x'));
  for (const origin of [null, 'https://else.example', 'https://4b4z7d8txh-lgtm.github.io.evil.example', 'null']) { const r = await ask('?url=https://a.example/', { origin }); assert.equal(r.status, 403); assert.equal((await r.json()).code, 'origin'); assert.equal(r.headers.get('access-control-allow-origin'), 'null'); }
  assert.equal(asked.length, 0);
  assert.equal((await ask('?url=https://a.example/', { origin: 'https://mine.example', env: { APP_ORIGINS: 'https://x.example, https://mine.example/' } })).status, 200);
  assert.equal((await ask('?url=https://a.example/', { origin: 'http://localhost:8080' })).status, 200);
  const before = await ask('?yt=get_panel', { method: 'OPTIONS' }); assert.equal(before.status, 204); assert.match(before.headers.get('access-control-allow-headers'), /Content-Type/);
  // Settings puts the address of this copy of the app into the code it hands out
  assert.equal(fs.readFileSync(path.join(__dirname, '../relay/worker.js'), 'utf8').match(/const APP_ORIGINS = \[[^\]]*\];/g).length, 1);
});

test('Fetches a page as plain text, and says what it was and where it ended up', async () => {
  internet(web('<p>Grüße</p>')); const r = await ask('?url=' + encodeURIComponent('https://a.example/x?y=1&z=2'));
  assert.equal(asked[0].url, 'https://a.example/x?y=1&z=2'); assert.match(asked[0].headers['User-Agent'], /Safari/); assert.equal(await r.text(), '<p>Grüße</p>');
  assert.equal(r.headers.get('content-type'), 'text/plain'); assert.equal(r.headers.get('x-original-type'), 'text/html; charset=utf-8'); assert.equal(r.headers.get('x-final-url'), 'https://a.example/x?y=1&z=2'); assert.match(r.headers.get('content-security-policy'), /sandbox/); assert.equal(r.headers.get('set-cookie'), null);
  internet(web('nope', 'text/html', 404)); assert.equal((await ask('?url=https://a.example/')).status, 404);
  internet(web('x', 'video/mp4')); const v = await ask('?url=https://a.example/v.mp4'); assert.equal(v.status, 415); assert.equal((await v.json()).code, 'type');
  internet(() => { throw new DOMException('too slow', 'TimeoutError'); }); assert.equal((await (await ask('?url=https://a.example/')).json()).code, 'timeout');
  internet(() => { throw new TypeError('no'); }); assert.equal((await (await ask('?url=https://a.example/')).json()).code, 'unreachable');
});

test('Refuses everything that is not a public web page', async () => {
  internet(web('secret'));
  for (const bad of ['nonsense', 'ftp://a.example/', 'file:///etc/passwd', 'http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://192.168.1.1/admin', 'http://[::1]/', 'https://a.example:8443/', 'https://user:pw@a.example/', 'http://router.local/', 'http://intranet/', ME])
    assert.equal((await ask('?url=' + encodeURIComponent(bad))).status, 400, bad);
  assert.equal(asked.length, 0);
});

test('YouTube: only the calls Capture needs', async () => {
  internet(web('{"ok":1}', 'application/json')); const body = JSON.stringify({ videoId: 'x' }), r = await ask('?yt=get_panel&fields=a,b', { method: 'POST', body });
  assert.equal(asked[0].url, 'https://www.youtube.com/youtubei/v1/get_panel?prettyPrint=false&fields=a%2Cb'); assert.equal(asked[0].body, body); assert.deepEqual(await r.json(), { ok: 1 });
  assert.equal((await ask('?yt=get_panel')).status, 405); assert.equal((await ask('?yt=account/delete', { method: 'POST', body })).status, 400); assert.equal((await ask('?yt=next', { method: 'POST', body: 'x'.repeat(20001) })).status, 413); assert.equal(asked.length, 1);
});

test('What the first version offered still works', async () => {
  internet(web(JSON.stringify({ videoDetails: { title: 't' }, playabilityStatus: { status: 'OK' }, more: 1 }), 'application/json'));
  assert.deepEqual(await (await ask('?v=Pap3rMaking')).json(), { playabilityStatus: { status: 'OK' }, videoDetails: { title: 't' } }); assert.equal((await ask('?v=short')).status, 400);
  internet(web('{"events":[]}')); assert.equal((await ask('?caption=' + encodeURIComponent('https://www.youtube.com/api/timedtext?v=1'))).status, 200);
  for (const bad of ['https://www.youtube.com/watch?v=1', 'https://a.example/api/timedtext', 'x']) assert.equal((await ask('?caption=' + encodeURIComponent(bad))).status, 400);
});
