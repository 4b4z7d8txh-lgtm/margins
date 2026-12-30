// The library: moving the first version's articles over, backups, background saving, better copies, export.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { blank, stop } = require('./harness.js');
const fx = require('./fixtures.js');
after(stop);

const DAY = 864e5, now = Date.now();
const OLD = [ // as the first version stored them
  { id: 'a1', url: 'https://meander.example/rivers', title: 'How rivers choose their path', author: 'Tobi Okafor', site: 'Meander Weekly', excerpt: 'A patient gardener', published: '2025-02-03T08:00:00+01:00', source: 'web', savedAt: now - 5 * DAY, archived: false, starred: true, progress: 0.4, note: 'My summary', words: 80,
    html: '<p>First paragraph about water.</p>\n<h2>Depth beats force</h2>\n<p>Second paragraph, with <strong>bold</strong> words and “quotes”.</p>',
    highlights: [{ id: 'h1', start: 6, end: 21, text: 'paragraph about', quote: 'paragraph about', note: 'why?', createdAt: now - 4 * DAY }, { id: 'h2', start: 22, end: 53, text: 'water.\nDepth beats force\nSecond', quote: 'water.\n\nDepth beats force\n\nSecond', note: '', createdAt: now - 4 * DAY }] },
  { id: 'a2', url: 'https://quietgarden.substack.com/p/slow', title: 'Slow is a kind of fast', author: '', site: 'quietgarden.substack.com', excerpt: '', source: 'web', savedAt: now - 3 * DAY, archived: true, starred: false, progress: 1, note: '', words: 100, html: `<p>${fx.para('weeds')}</p><h4>Discussion about this post</h4><p>${fx.COMMENT}</p>`, highlights: [] },
  { id: 'a3', url: 'https://www.youtube.com/watch?v=Pap3rMaking', title: 'Making paper', author: '', site: 'youtube.com', excerpt: 'Great video!!', source: 'web', savedAt: now - 2 * DAY, archived: false, starred: false, progress: 0, note: '', words: 50, html: '<p>Buy my book. 312 comments. Great video!!</p>', highlights: [] },
  { id: 'a4', url: 'https://walled.example/x', title: 'walled.example', author: '', site: 'walled.example', excerpt: '', source: 'web', savedAt: now - DAY, archived: false, starred: false, progress: 0, note: '', words: 0, html: '', highlights: [] },
  { id: 'a5', url: '', title: 'My own notes', author: '', site: 'Book', excerpt: 'x', source: 'manual', savedAt: now - DAY, archived: false, starred: false, progress: 0, note: '', words: 3, html: '<p>Typed by hand.</p>', highlights: [] },
  { id: 'a6', url: 'https://gone.example/', title: 'Old bin', author: '', site: 'x', excerpt: '', source: 'web', savedAt: now - 90 * DAY, deletedAt: now - 40 * DAY, archived: false, starred: false, progress: 0, note: '', words: 1, html: '<p>x</p>', highlights: [] },
  { id: 'a7', url: 'https://podcasts.apple.com/gb/podcast/x/id1?i=2', title: 'Episode', author: '', site: 'Show', excerpt: '', source: 'podcast', pending: { aai: 'job-1' }, savedAt: now, archived: false, starred: false, progress: 0, note: '', words: 0, html: '', highlights: [] }
];
const seedOld = list => new Promise((res, rej) => {
  const r = indexedDB.open('margins', 1); r.onupgradeneeded = () => r.result.createObjectStore('articles', { keyPath: 'id' });
  r.onsuccess = () => { const t = r.result.transaction('articles', 'readwrite'); list.forEach(a => t.objectStore('articles').put(a)); t.oncomplete = () => { r.result.close(); res(); }; }; r.onerror = () => rej(r.error);
});

test('The first version\'s library moves over complete, once, and stays untouched', async () => {
  const t = await blank(); await t.page.evaluate(seedOld, OLD);
  const r = await t.page.evaluate(async () => {
    const s = await import('/js/store.js'), h = await import('/js/highlights.js'), info = await s.load();
    const a1 = s.get('a1'), html = (await s.getBody('a1')).html, anchored = h.anchor(h.textOf(html), a1.highlights);
    return { info, all: Object.fromEntries(s.articles().map(a => [a.id, a])), same: anchored.every((x, i) => x === a1.highlights[i]), html, a3: (await s.getBody('a3')).html };
  });
  assert.equal(r.info.copied, 7); assert.ok(!r.info.problem);
  assert.deepEqual(Object.keys(r.all).sort(), ['a1', 'a2', 'a3', 'a4', 'a5', 'a7'], 'the one deleted 40 days ago is gone');
  assert.equal(r.html, OLD[0].html); assert.ok(r.same, 'highlights still fit exactly'); assert.equal(r.all.a1.highlights[0].note, 'why?');
  assert.equal(r.all.a1.published, '2025-02-03'); assert.equal(r.all.a1.note, 'My summary'); assert.equal(r.all.a1.progress, 0.4); assert.ok(r.all.a1.starred); assert.ok(!('html' in r.all.a1));
  assert.equal(r.all.a2.refresh, 1, 'Substack post with comments is fetched again'); assert.equal(r.all.a1.refresh, undefined);
  assert.equal(r.all.a3.status, 'queued', 'a video saved with its comments starts over'); assert.equal(r.a3, '');
  assert.equal(r.all.a4.status, 'queued'); assert.equal(r.all.a5.status, 'ready'); assert.equal(r.all.a7.status, 'transcribing');
  // next start: nothing twice; something saved with an old, still open window comes along
  await t.page.evaluate(seedOld, [{ ...OLD[4], id: 'late', title: 'Saved late' }]);
  await t.page.reload();
  const again = await t.page.evaluate(async () => { const s = await import('/js/store.js'); await s.remove(['a5']); const i = await s.load(); return { i, ids: s.articles().map(a => a.id).sort() }; });
  assert.equal(again.i.copied, 1); assert.deepEqual(again.ids, ['a1', 'a2', 'a3', 'a4', 'a7', 'late']);
  assert.equal(await t.page.evaluate(() => new Promise(r => { const q = indexedDB.open('margins'); q.onsuccess = () => { const g = q.result.transaction('articles').objectStore('articles').count(); g.onsuccess = () => r(g.result); }; })), 8, 'old library untouched');
  await t.close();
});
test('A new user gets an empty library and no leftover database', async () => {
  const t = await blank();
  const r = await t.page.evaluate(async () => { const s = await import('/js/store.js'); const i = await s.load(); return { i, n: s.articles().length, dbs: (await indexedDB.databases()).map(d => d.name) }; });
  assert.equal(r.i.copied, 0); assert.equal(r.n, 0); assert.deepEqual(r.dbs, ['capture']); await t.close();
});

test('Backups: everything comes back, nothing newer is overwritten, nothing dangerous gets in', async () => {
  const t = await blank(); await t.page.evaluate(seedOld, OLD);
  const r = await t.page.evaluate(async old => {
    const s = await import('/js/store.js'); await s.load();
    const file = await s.makeBackup({ theme: 'dark' }), before = JSON.stringify(s.articles().map(a => a.id).sort());
    await s.update('a1', { highlights: [s.get('a1').highlights[0]], note: 'A newer summary' }); // one highlight lost, summary changed since
    await s.remove(['a2', 'a5']); await s.update('a4', { deletedAt: Date.now() });
    const res = await s.restoreBackup(file);
    const same = JSON.stringify(s.articles().map(a => a.id).sort()) === before;
    const v1 = await s.restoreBackup(JSON.stringify(old.slice(0, 2))); // the first version's bare list
    const evil = await s.restoreBackup(JSON.stringify({ articles: [{ id: '"><img src=x onerror=alert(1)>', url: 'javascript:alert(1)', title: { toString: 1 }, thumb: 'data:text/html,x', html: '<p onclick="alert(1)">Hi<img src=x onerror=alert(1)></p><script>alert(1)</script><a href="javascript:alert(1)">x</a>', highlights: 'no', ideas: [{ text: 'ok' }, null] }] }));
    const bad = s.articles().find(a => a.id.includes('onerror'));
    let refused = ''; try { await s.restoreBackup('{"foo":1}'); } catch (e) { refused = e.message; }
    return { res, same, a1: s.get('a1'), a4: s.get('a4'), a2: (await s.getBody('a2')).html, v1, evil, bad, badHtml: (await s.getBody(bad.id)).html, refused };
  }, OLD);
  assert.deepEqual([r.res.added, r.res.merged, r.res.settings], [2, 2, { theme: 'dark' }]); assert.ok(r.same);
  assert.equal(r.a1.note, 'A newer summary'); assert.deepEqual(r.a1.highlights.map(h => h.id).sort(), ['h1', 'h2']); assert.ok(!r.a4.deletedAt); assert.match(r.a2, /weeds/);
  assert.deepEqual([r.v1.added, r.v1.merged], [0, 0]);
  assert.equal(r.bad.url, ''); assert.equal(r.bad.thumb, ''); assert.equal(r.bad.ideas.length, 1); assert.deepEqual(r.bad.highlights, []);
  assert.ok(!/onclick|onerror|script|javascript/.test(r.badHtml), r.badHtml); assert.match(r.refused, /not a Capture backup/);
  await t.close();
});

const RELAY = 'https://capture-relay.me.workers.dev';
const load = async t => t.page.evaluate(async () => {
  window.s = await import('/js/store.js'); window.q = await import('/js/queue.js'); window.S = await import('/js/settings.js');
  window.log = []; q.onDone((a, outcome, p) => log.push([a.id, outcome, p?.code || '']));
  await s.load(); q.startQueue();
});
const until = (t, fn, arg) => t.page.waitForFunction(fn, arg, { timeout: 6000 });

test('Saving is instant, runs in the background, and knows what is already there', async () => {
  let wait; const gate = new Promise(r => { wait = r; });
  const t = await blank({ net: { 'www.youtube.com': fx.oembed, 'r.jina.ai': async (url, req) => { if (req.method() === 'POST') return { code: 200, data: { text: 'nothing' } }; await gate; return { code: 200, data: { html: fx.blogPage() } }; } } });
  await load(t);
  const first = await t.page.evaluate(async () => { const r = await q.saveLinks('Look: https://www.meander.example/rivers/?utm_source=mail and https://youtu.be/Pap3rMaking?si=1 !'); return { n: r.added.length, list: s.articles().map(a => [a.title, a.status, a.source]) }; });
  assert.deepEqual(first, { n: 2, list: [['Rivers', 'queued', 'web'], ['Youtube.com/watch', 'queued', 'youtube']].map(x => (x[2] === 'youtube' ? [first.list[1][0], 'queued', 'youtube'] : [first.list[0][0], 'queued', 'web'])) });
  await until(t, () => s.articles().some(a => a.status === 'waiting')); wait();
  await until(t, () => s.articles().some(a => a.status === 'ready' && a.words > 100));
  const r = await t.page.evaluate(async () => {
    const again = await q.saveLinks('http://meander.example/rivers'); const video = s.articles().find(a => a.source === 'youtube'), page = s.articles().find(a => a.source === 'web');
    return { known: again.known.length, added: again.added.length, video, page, body: (await s.getBody(page.id)).images };
  });
  assert.deepEqual([r.known, r.added], [1, 0]); assert.equal(r.page.title, 'How rivers choose their path'); assert.ok(r.body.length >= 1); assert.equal(r.page.engine, 3);
  assert.equal(r.video.title, 'Making paper by hand'); assert.equal(r.video.author, 'Slow Workshop'); assert.equal(r.video.problem, 'relay-needed'); assert.equal(r.video.words, 0, 'no comments instead of a transcript');
  // connect the relay: the waiting video fills itself in
  t.net['capture-relay.me.workers.dev'] = url => (url.searchParams.get('yt') === 'get_panel' ? fx.panel() : url.searchParams.get('yt') === 'next' ? fx.videoDate : { status: 404, body: '' });
  const n = await t.page.evaluate(async a => { S.saveSettings({ ytRelay: a }); return q.relayConnected(); }, RELAY); assert.equal(n, 1);
  await until(t, () => s.articles().find(a => a.source === 'youtube').status === 'ready');
  const html = await t.page.evaluate(async () => (await s.getBody(s.articles().find(a => a.source === 'youtube').id)).html);
  assert.match(html, /^<h2>The pulp<\/h2>/); assert.deepEqual(t.errors, []); await t.close();
});
test('Hiccups are tried again, real problems are explained, being offline just waits', async () => {
  const t = await blank({ net: { 'r.jina.ai': { status: 500, body: '' }, 'api.codetabs.com': { status: 500, body: '' } } });
  await t.page.clock.install(); await load(t);
  await t.page.evaluate(() => q.saveLinks('https://meander.example/rivers')); await until(t, () => s.articles()[0].tries === 1);
  const mid = await t.page.evaluate(() => s.articles()[0]); assert.equal(mid.status, 'queued'); assert.equal(mid.problem, 'unreachable'); assert.ok(mid.retryAt > 0);
  t.net['*'] = { status: 404, body: 'gone' }; t.net['r.jina.ai'] = url => (url.href.includes('nothing') ? { code: 200, data: { html: '', warning: 'Target URL returned error 404: Not Found' } } : { code: 200, data: { html: fx.blogPage() } });
  t.net['meander.example'] = null;
  await t.page.clock.runFor(9000); await until(t, () => s.articles()[0].status === 'ready');
  await t.page.evaluate(() => q.saveLinks('https://other.example/nothing')); await until(t, () => s.articles().some(a => a.status === 'failed'));
  assert.equal(await t.page.evaluate(() => s.articles().find(a => a.status === 'failed').problem), 'gone');
  await t.context.setOffline(true); await t.page.evaluate(() => q.saveLinks('https://meander.example/later'));
  await t.page.clock.runFor(2000); assert.equal(await t.page.evaluate(() => s.findByUrl('https://meander.example/later').status), 'queued');
  await t.context.setOffline(false); await until(t, () => s.findByUrl('https://meander.example/later').status === 'ready');
  await t.close();
});
test('Older articles get their pictures without losing a highlight', async () => {
  const t = await blank({ net: { 'r.jina.ai': { code: 200, data: { html: fx.substackPage() } } } });
  const sentence = 'learns more from weeds in one slow season';
  const text = fx.para('weeds'), at = text.indexOf(sentence), base = OLD[1];
  const mk = (id, extra) => ({ ...base, id, url: `https://quietgarden.substack.com/p/${id}`, html: `<p>Menu line</p><p>${text}</p><p>${fx.COMMENT}</p>`, ...extra });
  await t.page.evaluate(seedOld, [mk('keep', { highlights: [{ id: 'x', start: 9 + at, end: 9 + at + sentence.length, text: sentence, quote: sentence, note: 'n', createdAt: 1 }] }), mk('lose', { savedAt: base.savedAt - 1, highlights: [{ id: 'y', start: 9 + text.length, end: 9 + text.length + 20, text: fx.COMMENT.slice(0, 20), quote: 'q', note: '', createdAt: 1 }] })]);
  await t.page.clock.install(); await load(t);
  await until(t, () => s.get('keep').engine === 3); await t.page.clock.runFor(8000); await until(t, () => s.get('lose').engine === 3 && !s.get('lose').refresh);
  const r = await t.page.evaluate(async () => { const h = await import('/js/highlights.js'), out = {}; for (const id of ['keep', 'lose']) { const a = s.get(id), html = (await s.getBody(id)).html; out[id] = { html, at: h.textOf(html).slice(a.highlights[0].start, a.highlights[0].end), orphan: a.highlights[0].orphan }; } return { ...out, log }; });
  assert.match(r.keep.html, /<img/); assert.ok(!r.keep.html.includes(fx.COMMENT)); assert.equal(r.keep.at, sentence);
  assert.ok(r.lose.html.includes(fx.COMMENT), 'the old text stays when a highlight would be lost'); assert.equal(r.lose.at, fx.COMMENT.slice(0, 20));
  assert.deepEqual(r.log, [['keep', 'improved', ''], ['lose', 'unchanged', '']]);
  // asked for by hand: the new copy comes in, the highlight stays in the notes
  await t.page.evaluate(() => q.redownload('lose')); await until(t, () => log.length === 3);
  const asked = await t.page.evaluate(async () => ({ h: s.get('lose').highlights[0], html: (await s.getBody('lose')).html, last: log[2] }));
  assert.equal(asked.h.orphan, true); assert.equal(asked.h.quote, 'q'); assert.match(asked.html, /<img/); assert.equal(asked.last[1], 'updated');
  await t.close();
});

test('Highlights: found again after small changes, merged when they touch, clean quotes', async () => {
  const t = await blank();
  const r = await t.page.evaluate(async () => {
    const h = await import('/js/highlights.js'); const out = {};
    const a = 'One two. “Never say never,” they said — twice. One two.';
    const mark = (text, start) => ({ id: 'x', text, start, end: start + text.length });
    out.exact = h.anchor(a, [mark('One two.', 47)])[0]; out.moved = h.anchor('Intro. ' + a, [mark('they said', a.indexOf('they said'))])[0];
    out.near = h.anchor(a + ' ' + a, [mark('twice', 100)])[0].start; out.spaced = h.anchor('One  two. "Never say\nnever," they   said - twice.', [mark('“Never say never,” they said — twice', 9)])[0]; out.none = h.anchor(a, [mark('something else', 3)])[0].orphan;
    const box = document.createElement('div'); document.body.append(box);
    box.innerHTML = '<h2>Part</h2>\n<p><a data-ts href="https://y/">1:04</a> <strong>Ada:</strong> First words<sup><a data-to="n1">1</a></sup> here.</p>\n<p><a data-ts href="https://y/">1:30</a> Second line.</p>\n<ol><li data-key="n1">Note.</li></ol>';
    const pick = (from, to) => { const full = h.fullText(box); return h.rangeAt(box, full.indexOf(from), full.indexOf(to) + to.length); };
    const one = h.addHighlight(box, pick('First', 'Second'), []); out.one = one.h; one.h.note = 'n1';
    const two = h.addHighlight(box, pick('Second', 'line'), one.list); out.two = { n: two.list.length, note: two.h.note, quote: two.h.quote };
    h.paint(box, two.list); out.marks = [...box.querySelectorAll('mark')].map(m => m.textContent); out.stamps = box.querySelectorAll('[data-ts] mark').length; out.focusable = box.querySelectorAll('mark[tabindex]').length;
    out.nothing = h.addHighlight(box, pick(' ', ' '), []); h.unpaint(box); out.back = box.querySelectorAll('mark').length; return out;
  });
  assert.equal(r.exact.start, 47); assert.equal(r.moved.start, 'Intro. '.length + 'One two. “Never say never,” '.length); assert.ok(r.near > 56, 'the nearest of two equal passages'); assert.equal(r.spaced.text, '"Never say\nnever," they   said - twice'); assert.equal(r.none, true);
  assert.equal(r.one.quote, 'First words here.\n\nSecond'); assert.equal(r.one.t, 64); assert.deepEqual(r.two, { n: 1, note: 'n1', quote: 'First words here.\n\nSecond line' });
  assert.equal(r.stamps, 0); assert.equal(r.focusable, 1); assert.equal(r.marks.join(''), 'First words1 here. Second line'); assert.equal(r.nothing, null); assert.equal(r.back, 0);
  await t.close();
});

test('Markdown: a tidy note, the full article, safe file names, a valid .zip', async () => {
  const t = await blank({ settings: { tags: 'reading, #deep work', vault: 'My Vault', folder: '/9. Inbox/' } });
  const r = await t.page.evaluate(async () => {
    const x = await import('/js/export.js'), s = await import('/js/store.js');
    const a = s.blankArticle({ title: 'What is: a "test"? / Part #1', author: 'Ada', site: 'Field', url: 'https://www.youtube.com/watch?v=Pap3rMaking', published: '2025-04-06', savedAt: new Date(2025, 3, 7, 23, 30).getTime(), note: 'Sum.', ideas: [{ id: 'i', text: 'An idea\nin two lines', t: 65 }, { id: 'j', text: 'Another' }],
      highlights: [{ id: '2', start: 9, end: 12, text: 'later', quote: 'later' }, { id: '1', start: 1, end: 5, text: 'x', quote: 'First\n\nSecond', note: 'Why', t: 5 }] });
    const html = '<p>Hello <strong>bold </strong>and <em>it</em><sup><a data-to="k">1</a></sup> *star* <a href="https://x.example/a(b)">link</a></p>\n<h2>Part</h2>\n<ul><li>One<ul><li>Deep</li></ul></li><li>Two</li></ul>\n<figure><img src="https://i.example/a b.jpg" alt="Pic"><figcaption>A <em>caption</em></figcaption></figure>\n<blockquote><p>Q1</p><p>Q2</p></blockquote>\n<table><tr><th>A</th><th>B</th></tr><tr><td>1|2</td><td>3</td></tr></table>\n<pre><code>a = 1\nb</code></pre>\n<p>1. not a list</p>\n<hr>\n<ol><li data-key="k">The note.</li></ol>';
    const zip = x.zip([{ name: 'Ä.md', text: 'héllo' }, { name: 'b.md', text: 'two' }]);
    return { md: x.buildMd(a), full: x.toMarkdown(html, [{ id: 'h', start: 6, end: 10, text: 'bold' }]), name: x.fileName(a), names: (await x.noteFiles([{ ...a, title: 'Same' }, { ...a, title: 'same' }])).map(f => f.name), zip: [...new Uint8Array(await zip.arrayBuffer())] };
  });
  const today = new Date(), iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  assert.equal(r.md, `---\ntitle: "What is: a \\"test\\"? / Part #1"\nauthor: "Ada"\nsite: "Field"\nsource: "https://www.youtube.com/watch?v=Pap3rMaking"\npublished: 2025-04-06\nsaved: 2025-04-07\nexported: ${iso}\nhighlights: 2\ntags:\n  - reading\n  - deep-work\n---\n\n# What is: a "test"? / Part #1\n\nAda · Field — [Original](https://www.youtube.com/watch?v=Pap3rMaking)\n\n## Summary\n\nSum.\n\n## Ideas\n\n- An idea\n  in two lines ([1:05](https://www.youtube.com/watch?v=Pap3rMaking&t=65s))\n- Another\n\n## Highlights\n\n> First\n>\n> Second\n>\n> — [0:05](https://www.youtube.com/watch?v=Pap3rMaking&t=5s)\n\n**Note:** Why\n\n> later\n`);
  assert.equal(r.full, 'Hello **==bold==** and *it*[^1] \\*star\\* [link](https://x.example/a%28b%29)\n\n### Part\n\n- One\n  - Deep\n- Two\n\n![Pic](https://i.example/a%20b.jpg)\n\n*A caption*\n\n> Q1\n>\n> Q2\n\n| A | B |\n| --- | --- |\n| 1\\|2 | 3 |\n\n```\na = 1\nb\n```\n\n1\\. not a list\n\n---\n\n[^1]: The note.');
  assert.equal(r.name, 'What is a test Part 1'); assert.deepEqual(r.names, ['Same.md', 'same 2.md']);
  const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capture-')), file = path.join(dir, 'x.zip');
  fs.writeFileSync(file, Buffer.from(r.zip));
  const list = JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps([[n, z.read(n).decode()] for n in z.namelist()]))', file]).toString());
  fs.rmSync(dir, { recursive: true }); assert.deepEqual(list, [['Ä.md', 'héllo'], ['b.md', 'two']]);
  await t.close();
});
