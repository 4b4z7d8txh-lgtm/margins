// The app as a person uses it, on a phone-sized screen: save, read, highlight, note, export, look after the library.
const { describe, test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { open, run, until, settled, swipe, hold, select, paste, stop, ROOT } = require('./harness.js');
const fx = require('./fixtures.js');
after(stop);

const POST = 'https://quietgarden.substack.com/p/slow', BLOG = 'https://meander.example/rivers', VIDEO = 'https://www.youtube.com/watch?v=Pap3rMaking', WALLED = 'https://walled.example/x';
const NET = { 'capture-relay.me.workers.dev': fx.relay({ [POST.replace('/p/', '/api/v1/posts/')]: fx.substackPost(), [BLOG]: fx.blogPage(), [WALLED]: { status: 403, body: 'no' }, 'yt:get_panel': fx.panel(), 'yt:next': fx.videoDate }), 'www.youtube.com': fx.oembed };
const SET = { ytRelay: fx.RELAY };

// The app with these links already saved and downloaded
async function library(links = [POST, BLOG, VIDEO], options = {}) {
  const t = await open({ net: NET, settings: SET, ...options }); await until(t.page, 'window.captureReady');
  if (links.length) { await run(t.page, ({ queue }, l) => queue.saveLinks(l), links.join('\n')); await settled(t.page); }
  return t;
}
const show = async (t, title) => { await t.page.tap(`.item >> text=${title}`); await t.page.waitForSelector('#content, .panel'); };
const done = async t => { assert.deepEqual(t.errors, [], 'no errors on the page'); await t.close(); };

describe('on a phone', { concurrency: 3 }, () => {
  test('Paste a link: it is in the list at once, and opens with its pictures and without comments', async () => {
    const t = await library([]), p = t.page;
    assert.match(await p.textContent('#none'), /Read later, properly/);
    await p.tap('#fab'); await paste(p, '#al', 'Look at this ' + POST + '?utm_source=share');
    await p.waitForSelector('.item'); assert.equal(await p.locator('#sheet').evaluate(d => d.open), false, 'the sheet closed by itself');
    await p.waitForSelector('.item >> text=Slow is a kind of fast'); assert.match(await p.textContent('.item'), /The Quiet Garden.*Notes from a year of doing less.*2 min/s);
    await p.waitForSelector('.item .thumb img'); await show(t, 'Slow is a kind of fast');
    const text = await p.textContent('#content'); assert.match(text, /learns more from weeds/); assert.ok(!text.includes(fx.COMMENT) && !/Subscribe|Discussion about/.test(text));
    assert.ok(await p.locator('#content figure img').count() >= 4, 'pictures'); assert.match(await p.textContent('.by'), /Mara Ellison.*April 6, 2025/);
    // the same link again, and something that is no link
    await p.tap('[data-act=back]'); await p.tap('#fab'); await p.fill('#al', 'hello'); await p.keyboard.press('Enter'); assert.match(await p.textContent('#ae'), /not a link/);
    await p.fill('#al', POST); await p.tap('[data-act=saveLink]'); await p.waitForSelector('#toast >> text=Already in your library'); assert.equal(await p.locator('.item').count(), 1);
    await done(t);
  });

  test('An article opened while it is still downloading appears by itself, and so does a better copy', async () => {
    let let_go; const gate = new Promise(r => { let_go = r; }), relay = NET['capture-relay.me.workers.dev'];
    const t = await library([], { net: { ...NET, 'capture-relay.me.workers.dev': async (u, r) => { if (u.searchParams.get('url')) await gate; return relay(u, r); } } }), p = t.page;
    await p.tap('#fab'); await paste(p, '#al', BLOG); await p.tap('.item h2'); await p.waitForSelector('.panel >> text=Downloading'); let_go();
    await p.waitForSelector('#content >> text=Depth beats force'); assert.equal(await p.locator('.panel').count(), 0); assert.match(await p.textContent('h1'), /How rivers choose their path/);
    // "Download again" keeps your highlights and your place
    await select(p, 'learns more from silt'); await p.tap('#hlDo'); await p.waitForSelector('mark.hl'); await p.tap('[data-act=more]'); await p.tap('#sheet >> text=Download again'); await p.waitForSelector('#toast >> text=Fresh copy saved'); assert.equal(await p.textContent('mark.hl'), 'learns more from silt');
    await done(t);
  });

  test('Highlight, undo, note, idea, summary: all of it is in the Markdown note', async () => {
    const t = await library([POST]), p = t.page; await show(t, 'Slow is a kind');
    await select(p, 'Nothing here is finished', 'that is the point.'); await p.tap('#hlDo'); await p.waitForSelector('mark.hl'); await p.tap('#toast >> text=Undo'); await p.waitForSelector('mark.hl', { state: 'detached' });
    await select(p, 'Nothing here is finished', 'that is the point.'); await p.tap('#hlDo'); await p.waitForSelector('.badge >> text=1');
    await select(p, 'Prune for the plant', 'in five years.'); await p.tap('#hlNote'); await p.fill('#hn', 'Also true for teams'); await p.keyboard.press('Escape'); // closing in any way keeps the note
    await p.waitForSelector('mark.hl.has-note');
    // selecting over an existing highlight makes them one, and keeps the note
    await select(p, 'plant you want', 'in five years.'); await p.tap('#hlDo'); assert.equal(await p.locator('mark.hl.has-note').count(), 1);
    await p.tap('#ideaFab'); await p.fill('#it', 'A calendar for slow things'); await p.tap('#sheet >> text=Save');
    await p.tap('#barRight a.ib'); await p.fill('#sum', 'Doing less, on purpose.'); await p.tap('#peek summary');
    await until(p, () => /Doing less/.test(document.querySelector('#peek pre').textContent)); const md = await p.textContent('#peek pre');
    assert.match(md, /^---\ntitle: "Slow is a kind of fast"\nauthor: "Mara Ellison"\nsite: "The Quiet Garden"\nsource: "https:\/\/quietgarden\.substack\.com\/p\/slow"\npublished: 2025-04-06/);
    assert.match(md, /## Summary\n\nDoing less, on purpose\.\n\n## Ideas\n\n- A calendar for slow things\n\n## Highlights\n\n> Nothing here is finished, and that is the point\.\n\n> Prune for the plant you want in five years\.\n\n\*\*Note:\*\* Also true for teams\n$/);
    // out of the app: a file, and Obsidian
    const file = p.waitForEvent('download'); await p.tap('[data-act=shareNote]'); const f = await file; assert.equal(f.suggestedFilename(), 'Slow is a kind of fast.md'); assert.equal(fs.readFileSync(await f.path(), 'utf8'), md);
    await p.evaluate(() => { window.went = []; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (/^obsidian:/.test(this.href)) window.went.push(this.href); else click.call(this); }; });
    await p.tap('[data-act=toObsidian]'); await until(p, 'went.length'); const url = new URL(await p.evaluate('went[0]'));
    assert.equal(url.searchParams.get('file'), '9. Inbox/Slow is a kind of fast'); assert.equal(url.searchParams.get('overwrite'), 'true'); assert.equal(url.searchParams.get('content'), md);
    // everything is still there after closing the app
    await p.reload(); await p.waitForSelector('#sum'); assert.equal(await p.inputValue('#sum'), 'Doing less, on purpose.'); assert.equal(await p.locator('#marks blockquote').count(), 2); assert.match(await p.textContent('#when'), /Exported/);
    await done(t);
  });

  test('The reader remembers the place, opens footnotes and pictures, and goes back to where you were', async () => {
    const t = await library([POST, BLOG]), p = t.page; await show(t, 'Slow is a kind');
    await p.tap('#content sup a'); assert.match(await p.textContent('#sheet .passage'), /My grandmother called them volunteers/); await p.tap('#sheet >> text=Back to the text');
    await p.locator('#content figure img').first().tap(); assert.equal(await p.locator('#viewer').evaluate(d => d.open), true); assert.match(await p.textContent('#viewerCap'), /The north bed in early spring/); await p.tap('#viewerClose');
    const top = () => p.evaluate(() => [...document.querySelectorAll('#content > *')].findIndex(x => x.getBoundingClientRect().bottom > 70));
    await p.evaluate(() => { dispatchEvent(new Event('touchmove')); document.querySelectorAll('#content > *')[9].scrollIntoView(); scrollBy(0, -70); }); await p.waitForTimeout(700); const at = await top(); assert.ok(at >= 8);
    // over to the notes and back: exactly there. After a restart: at the same paragraph
    const spot = () => p.evaluate(i => document.querySelectorAll('#content > *')[i].getBoundingClientRect().top, at), y = await spot();
    await p.tap('#barRight a.ib'); await p.waitForSelector('#sum'); await p.tap('[data-act=back]'); await p.waitForSelector('#content'); assert.equal(await top(), at); assert.ok(Math.abs(await spot() - y) < 3);
    await p.reload(); await p.waitForSelector('#content'); await p.waitForTimeout(100); assert.equal(await top(), at);
    await p.tap('[data-act=back]'); await p.waitForSelector('.item .prog');
    await done(t);
  });

  test('On Safari: pictures that arrive late do not push the text away', async () => {
    let arrive, late = false; const gate = new Promise(r => { arrive = r; }), big = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"/>');
    const t = await library([BLOG], { net: { ...NET, 'img.example.com': async () => { if (late) await gate; return { body: big, headers: { 'content-type': 'image/svg+xml' } }; } } }), p = t.page;
    // Safari doesn't keep the text in place by itself, and many sites don't say how large their pictures are
    await p.addInitScript(() => { const ask = CSS.supports.bind(CSS); CSS.supports = (...a) => a[0] !== 'overflow-anchor' && ask(...a); document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.overflowAnchor = 'none'; }); });
    const words = `<p>${'Words to read on the way. '.repeat(30)}</p>`; await run(p, ({ store }, html) => store.update(store.articles()[0].id, {}, { body: { html, images: [] } }), Array.from({ length: 6 }, (_, i) => `<figure><img src="https://img.example.com/${i}"></figure>${words}`).join(''));
    late = true; await p.reload(); await p.tap('.item h2'); await p.waitForSelector('#content p');
    const spot = () => p.evaluate(() => document.querySelectorAll('#content > p')[3].getBoundingClientRect().top), tall = () => p.evaluate(() => document.documentElement.scrollHeight);
    await p.evaluate(() => scrollBy(0, document.querySelectorAll('#content > p')[3].getBoundingClientRect().top - 70)); await p.waitForTimeout(150); const was = await spot(), before = await tall(); arrive();
    await until(p, () => document.querySelectorAll('#content img')[3].naturalWidth > 0); await p.waitForTimeout(200); assert.ok(await tall() - before > 600); assert.ok(Math.abs(await spot() - was) <= 2, `moved by ${await spot() - was}`);
    await done(t);
  });

  test('Swipe to delete with undo, Deleted, hold for options, archive, star, sort and search', async () => {
    const t = await library(), p = t.page, titles = () => p.locator('.item h2').allTextContents(), chip = name => p.locator('.chip', { hasText: name });
    assert.deepEqual(await titles(), ['Slow is a kind of fast', 'How rivers choose their path', 'Making paper by hand']);
    await swipe(p, '.item', 110); await p.tap('.item.open .swdel'); await until(p, () => document.querySelectorAll('.item').length === 2);
    await p.tap('#toast >> text=Undo'); await until(p, () => document.querySelectorAll('.item').length === 3);
    await swipe(p, '.item', 300); await until(p, () => document.querySelectorAll('.item').length === 2); // all the way: straight to Deleted
    await chip('Deleted').tap(); assert.deepEqual(await titles(), ['Slow is a kind of fast']); assert.match(await p.textContent('.item'), /gone in 30 days/);
    await hold(p, '.item'); await p.tap('#sheet >> text=Restore'); await p.waitForSelector('text=Nothing in Deleted'); await chip('Unread').tap(); assert.equal((await titles()).length, 3);
    await p.locator('.item [data-act=star]').nth(1).tap(); await chip('Starred').tap(); assert.deepEqual(await titles(), ['How rivers choose their path']);
    await p.locator('.item [data-act=archive]').tap(); await chip('Archive').tap(); assert.deepEqual(await titles(), ['How rivers choose their path']);
    // search looks inside the articles, in every list, whatever the accents
    await p.fill('#q', 'grandmother VOLUNTEÉRS'); await p.waitForSelector('#found >> text=1 article found'); assert.match(await p.textContent('.item .ex'), /…only what .* My grandmother called them volunteers/); assert.equal(await p.textContent('.item .ex mark'), 'grandmother'); await p.fill('#q', 'zebra'); await p.waitForSelector('text=Nothing found'); await p.fill('#q', '');
    await p.tap('[data-act=sort]'); await p.tap('#sheet >> text=Shortest first'); await chip('All').tap(); assert.equal((await titles())[0], 'Making paper by hand');
    await done(t);
  });

  test('A video without a relay says what is missing, and fills itself in once the relay is there', async () => {
    let version = 1; const relay = NET['capture-relay.me.workers.dev'];
    const net = { ...NET, 'capture-relay.me.workers.dev': (u, r) => (!u.searchParams.size && version === 1 ? { ok: true, about: 'Capture YouTube relay' } : relay(u, r)), 'r.jina.ai': { status: 401, body: {} }, 'nothing.example': { hello: 1 }, 'api.allorigins.win': null, 'api.codetabs.com': null };
    const t = await library([VIDEO], { net, settings: {} }), p = t.page;
    assert.match(await p.textContent('.item'), /Making paper by hand.*Needs your relay/s); await p.tap('.callout a.btn');
    const connect = async address => { await p.fill('#ra', address); await p.tap('#rc'); };
    await connect('nonsense'); await p.waitForSelector('#re >> text=/Nothing answers there/'); await connect('https://dash.cloudflare.com/123/workers'); await p.waitForSelector('#re >> text=/own page/'); await connect('https://nothing.example/'); await p.waitForSelector('#re >> text=/isn.t Capture/');
    await connect(fx.RELAY); await p.waitForSelector('text=Needs an update'); version = 2; await p.tap('[data-act=testRelay]'); await p.waitForSelector('.badge2.ok');
    await p.tap('#tabs >> text=Library'); await p.waitForSelector('.item >> text=/1 min/'); assert.equal(await p.locator('.callout').count(), 0); await show(t, 'Making paper');
    const text = await p.textContent('#content'); assert.match(text, /The pulp stops sliding/); assert.ok(!text.includes('[Music]')); assert.match(await p.textContent('.kicker'), /Transcript/);
    assert.equal(await p.locator('#content a[data-ts]').first().getAttribute('href'), VIDEO + '&t=0s');
    await done(t);
  });

  test('What a site refuses can be pasted in, with its formatting and pictures', async () => {
    const t = await library([WALLED]), p = t.page; await p.waitForSelector('.item >> text=Blocked by the site'); await p.tap('.item h2'); await p.waitForSelector('.panel >> text=This site turns apps away');
    const picture = await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d'); for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${i * 7},60%,50%)`; x.fillRect((i * 37) % 900, (i * 61) % 600, 90, 60); } return URL.createObjectURL(await new Promise(r => c.toBlob(r))); });
    await p.tap('[data-act=pasteText]'); await paste(p, '#tx', 'A story\nIt began in winter.', `<h2>A story</h2><p>It began in <b>winter</b>.</p><figure><img src="${picture}" width="900" height="600"></figure><p onclick="alert(1)">And ended.</p><section id="comments"><p>${fx.COMMENT}</p></section>`);
    await p.waitForSelector('#tk:not([hidden])'); await p.tap('[data-act=saveText]'); await p.waitForSelector('#content');
    const html = await p.innerHTML('#content'); assert.match(html, /in <(b|strong)>winter<\/(b|strong)>/); assert.match(html, /<img src="data:image\/jpeg/); assert.ok(!/onclick/.test(html) && !html.includes(fx.COMMENT));
    await done(t);
  });

  test('Your own text and files: Markdown, web pages, subtitles, plain words', async () => {
    const t = await library([]), p = t.page;
    const add = async (name, content) => { await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('#fab'); await p.tap('#fab'); await p.tap('[data-act=ownText]'); await p.setInputFiles('#tf', { name, mimeType: 'text/plain', buffer: Buffer.from(content) }); await until(p, () => document.querySelector('#tx').value); await p.tap('[data-act=saveText]'); await p.waitForSelector('#content'); return p.innerHTML('#content'); };
    assert.match(await add('My note.md', '---\ntitle: "Rivers"\nauthor: Tobi\nsource: https://meander.example/x\n---\n\n# Rivers\n\nSome **bold** words and a [link](https://a.example/).\n\n- one\n- two\n'), /<strong>bold<\/strong>[\s\S]*<ul>/);
    assert.match(await p.textContent('.reader'), /My note[\s\S]*Tobi/); assert.match(await add('page.html', fx.blogPage()), /<h2[^>]*>Depth beats force/);
    assert.match(await add('talk.srt', '1\n00:00:01,000 --> 00:00:04,000\nHello there.\n\n2\n00:00:05,000 --> 00:00:09,000\nThis is a talk.\n'), /data-ts[\s\S]*Hello there\. This is a talk\./);
    await p.evaluate(() => { location.hash = '#/'; }); await p.tap('#fab'); await p.tap('[data-act=ownText]'); await p.tap('[data-act=saveText]'); assert.match(await p.textContent('#te'), /no text here/);
    await p.fill('#tx', 'A thought about moss.\n\nIt grows.'); await p.keyboard.press('Escape'); await p.tap('#fab'); await p.tap('[data-act=ownText]'); assert.equal(await p.inputValue('#tx'), 'A thought about moss.\n\nIt grows.', 'nothing typed is lost');
    await p.tap('[data-act=saveText]'); await p.waitForSelector('#content'); assert.match(await p.textContent('h1'), /^A thought about moss\.$/);
    await done(t);
  });

  test('All highlights together: search, export only what is new, one file or many', async () => {
    const t = await library([POST, BLOG]), p = t.page; await show(t, 'Slow is a kind'); await select(p, 'Nothing here is finished'); await p.tap('#hlDo'); await p.tap('[data-act=back]'); await show(t, 'How rivers'); await select(p, 'learns more from silt'); await p.tap('#hlDo'); await p.waitForSelector('mark.hl');
    await p.evaluate(() => { location.hash = '#/highlights'; }); await p.waitForSelector('.group'); assert.equal(await p.locator('.group').count(), 2); assert.match(await p.textContent('.callout'), /2 articles with new notes/);
    await p.fill('#hq', 'finished'); await p.waitForSelector('#found >> text=1 passage in 1 article'); await p.fill('#hq', ''); await p.waitForSelector('.callout');
    let file = p.waitForEvent('download'); await p.tap('text=Export new (2)'); await p.tap('text=A separate .md file for each'); let f = await file; assert.match(f.suggestedFilename(), /^capture-notes-\d{4}-\d\d-\d\d\.zip$/); assert.equal(fs.readFileSync(await f.path()).toString('latin1').match(/PK\x03\x04/g).length, 2);
    await p.waitForSelector('text=Everything is exported'); await p.tap('.group a.go'); await p.waitForSelector('mark.hl.flash'); await p.tap('mark.hl'); await p.fill('#hn', 'new thought'); await p.tap('#sheet >> text=Done');
    await p.evaluate(() => { location.hash = '#/highlights'; }); await p.waitForSelector('text=Export new (1)'); file = p.waitForEvent('download'); await p.tap('text=Export all (2)'); await p.tap('text=All together in one .md file'); f = await file; const md = fs.readFileSync(await f.path(), 'utf8');
    assert.match(md, /# How rivers choose their path[\s\S]*# Slow is a kind of fast|# Slow is a kind of fast[\s\S]*# How rivers choose their path/); assert.match(md, /new thought/);
    await done(t);
  });

  test('Settings take effect; a backup brings a new phone back to where the old one was', async () => {
    const t = await library([POST]), p = t.page; await run(p, ({ store }) => store.update(store.articles()[0].id, { note: 'Mine', starred: true }));
    await p.tap('#tabs >> text=Settings'); await p.waitForSelector('.badge2.ok'); await p.tap('text=Dark'); assert.equal(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(22, 21, 20)');
    await p.fill('#i-vault', 'Second brain'); await p.locator('#i-vault').blur(); await p.locator('[data-set=images]').tap(); assert.equal(await p.evaluate(() => document.documentElement.dataset.images), 'off');
    const file = p.waitForEvent('download'); await p.tap('[data-act=backup]'); const f = await file; assert.match(f.suggestedFilename(), /^capture-backup-.*\.json$/); await p.waitForSelector('text=Last backup: today'); const saved = await f.path();
    const n = await library([], { settings: { vault: 'Already set' } }), q = n.page; await q.tap('#tabs >> text=Settings'); await q.setInputFiles('#rf', { name: 'b.json', mimeType: 'application/json', buffer: fs.readFileSync(saved) }); await q.waitForSelector('#toast >> text=1 article restored');
    const s = await run(q, ({ store, settings }) => ({ a: store.articles()[0], vault: settings.S.vault, relay: settings.S.ytRelay, theme: settings.S.theme })); assert.equal(s.a.note, 'Mine'); assert.equal(s.a.starred, true); assert.equal(s.vault, 'Already set'); assert.equal(s.relay, fx.RELAY); assert.equal(s.theme, 'dark');
    await q.setInputFiles('#rf', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') }); await q.waitForSelector('#toast >> text=not a Capture backup'); await n.close(); await done(t);
  });

  test('A hostile page stays text: nothing in it can run, load or lead astray', async () => {
    const bad = 'window.hacked = 1', url = 'https://hostile.example/post', p1 = fx.para('sediment');
    const page = `<!DOCTYPE html><html><head><title>&lt;img src=x onerror="${bad}"&gt; A hostile title</title><meta name="author" content="&lt;script&gt;${bad}&lt;/script&gt;Eve"><meta property="og:image" content="javascript:${bad}"><base href="https://elsewhere.example/"></head><body><article><h1>A hostile title</h1>
      <p>${p1}<script>${bad}</script></p><p onclick="${bad}" style="position:fixed;inset:0">${p1}</p><img src="x" onerror="${bad}"><svg onload="${bad}"><a xlink:href="javascript:${bad}"><text>tap</text></a></svg>
      <p><a href="javascript:${bad}">a link</a> <a href=" JaVaScRiPt:${bad}">another</a> <a href="data:text/html,<script>${bad}</script>">third</a> ${p1}</p><iframe srcdoc="<script>parent.${bad}</script>"></iframe><form action="https://evil.example/"><input name="password"><button>Sign in</button></form><object data="x"></object><style>body{display:none}</style><math><mtext><table><mglyph><style><img src onerror="${bad}"></style></table></mtext></math><p>${p1}</p></article></body></html>`;
    const t = await library([url], { net: { ...NET, 'capture-relay.me.workers.dev': fx.relay({ [url]: page }) } }), p = t.page; await p.tap('.item h2'); await p.waitForSelector('#content');
    const html = await p.innerHTML('.reader'); assert.ok(!/<(script|iframe|form|input|object|style|svg|base)\b/i.test(await p.innerHTML('#content')), html); assert.ok(!/ on\w+=|javascript:|data:text|position:fixed/i.test(await p.innerHTML('#content')), html);
    for (const a of await p.locator('#content a').all()) assert.match(await a.getAttribute('href') || 'https:', /^(https?|mailto):/); assert.match(await p.textContent('h1'), /A hostile title/);
    await p.locator('#content p').nth(1).tap(); await p.waitForTimeout(200); assert.equal(await p.evaluate(() => window.hacked), undefined); assert.equal(await p.locator('#view').isVisible(), true);
    assert.ok(!t.log.some(r => /evil/.test(r.url)), 'nothing was sent there');
    await done(t);
  });

  test('Links shared to the app are saved; storage trouble is explained', async () => {
    const t = await open({ net: NET, settings: SET, path: '?title=x&text=' + encodeURIComponent('Read this: ' + POST) }), p = t.page; await p.waitForSelector('.item >> text=Slow is a kind of fast'); assert.equal(await p.evaluate('location.search'), ''); await t.close();
    const broken = await open(); await broken.page.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { value: { open() { throw new Error('denied'); } } }); }); await broken.page.reload(); await broken.page.waitForSelector('text=No access to storage'); await broken.close();
  });

  test('Every file the app needs is kept for offline use and loaded early; nothing on a page can run', async () => {
    const files = (dir, ok) => fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map(f => path.posix.join(dir, String(f).split(path.sep).join('/'))).filter(f => ok.test(f));
    const js = files('js', /\.js$/), needed = ['index.html', 'styles.css', 'manifest.webmanifest', 'relay/worker.js', ...js, ...files('vendor', /\.(js|woff2)$/), ...files('icons', /\.png$/)];
    const shell = [...fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').split('const SHELL')[1].split('];')[0].matchAll(/'([^']+)'/g)].map(m => m[1]);
    assert.deepEqual(needed.filter(f => !shell.includes(f)), [], 'missing in sw.js'); assert.deepEqual(shell.filter(f => f !== './' && !fs.existsSync(path.join(ROOT, f))), [], 'gone, but still in sw.js');
    const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), early = [...page.matchAll(/modulepreload" href="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(early.sort(), js.filter(f => !/js\/(boot|main)\.js/.test(f)).sort(), 'modulepreload in index.html'); assert.ok(!/<script(?![^>]*\ssrc=)/.test(page) && !/\son\w+=/.test(page));
  });
});
