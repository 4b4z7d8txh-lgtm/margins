// What gets saved from a link: the article with its pictures, the transcript, never the comments.
const { test, after, before } = require('node:test');
const assert = require('node:assert/strict');
const { blank, stop } = require('./harness.js');
const fx = require('./fixtures.js');

const { RELAY, relay: viaRelay } = fx;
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
// An ordinary page around whatever is being tested
const story = (inside, { title = 'A long story about soil' } = {}) => `<!DOCTYPE html><html><head><title>${title}</title></head><body><header><nav><a href="/">Home</a><a href="/about">About</a></nav></header><main><article><h1>${title}</h1>${inside}</article></main><footer>© 2025 Soil Media. All rights reserved.</footer></body></html>`;
const paras = (...topics) => topics.map(t => `<p>${fx.para(t)}</p>`).join('');
async function extract(pages) {
  const t = await blank(), out = await t.page.evaluate(async pages => { const { fromHtml } = await import('/js/extract/index.js'); return Promise.all(pages.map(async p => (await fromHtml(p, 'https://soil.example/story')).html)); }, pages);
  await t.close(); return out;
}
const letters = h => text(h).replace(/&\w+;/g, ' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

test('An ordinary page when only the Markdown reading works: the same rules', async () => {
  const md = ['[Home](https://soil.example/)\n[About](https://soil.example/about)', '# A long story about soil', '![The field in May](https://img.example.com/field-in-may.jpg)', fx.para('weeds'), '**READ MORE: [Ten ways to dig DROPME](https://soil.example/ten-ways)**', '## Discussion', fx.para('worms'), 'See the [study itself](https://journal.example/clay).', fx.para('rain'), '[Click here to subscribe to our newsletter DROPME](https://soil.example/nl)', fx.para('roots'), '## 2 Comments', '**Ann** 2 days ago', `DROPME ${fx.COMMENT}`].join('\n\n');
  const r = await save('https://soil.example/story', { 'r.jina.ai': (url, req) => (req.headers()['x-respond-with'] ? { status: 500, body: {} } : { code: 200, data: { title: 'A long story about soil', url: 'https://soil.example/story', content: md } }) });
  assert.ok(r.ok, JSON.stringify(r)); const t = text(r.ok.html);
  assert.ok(!/DROPME|READ MORE|About|Ann/.test(t) && !t.includes(fx.COMMENT), t); for (const p of ['weeds', 'worms', 'rain', 'roots']) assert.ok(letters(t).includes(letters(fx.para(p))), p);
  assert.match(r.ok.html, />Discussion<\/h2>/); assert.match(r.ok.html, /href="https:\/\/journal\.example\/clay"/); assert.deepEqual(images(r.ok.html), ['https://img.example.com/field-in-may.jpg']);
});

test('Chapters stay, whatever they are called', async () => {
  const names = ['Next steps', 'Key takeaways', 'Error handling', 'Popular misconceptions', 'Related work', 'Discussion', 'Comments', 'Recommended settings', 'Header files', 'Share cropping', 'Dropdown menus', 'Sidebar', 'Social life', 'Metadata', 'Conclusion'], id = s => s.toLowerCase().replace(/\W+/g, '-');
  const forms = [s => `<h2 id="${id(s)}">${s}</h2>${paras(s + ' one', s + ' two')}`, s => `<section id="${id(s)}"><h2>${s}<a class="headerlink" href="#${id(s)}">¶</a></h2>${paras(s + ' one', s + ' two')}</section>`, s => `<div class="section" id="${id(s)}"><h2>${s}</h2>${paras(s + ' one', s + ' two')}</div>`, s => `<h2><span class="mw-headline" id="${s.replace(/ /g, '_')}">${s}</span></h2>${paras(s + ' one', s + ' two')}`];
  for (const html of await extract(forms.map(f => story(paras('opening') + names.map(f).join(''))))) for (const s of names) { assert.ok(html.includes(`>${s}</h2>`), `heading "${s}"`); assert.ok(letters(html).includes(letters(`from ${s} one in`)) && letters(html).includes(letters(`from ${s} two in`)), `text of "${s}"`); }
});

test('The first and the last sentence stay, also short ones and ones with a date', async () => {
  const first = ['On January 6, 2021, a crowd gathered in front of the building.', 'LONDON, March 3, 2024 — The government said on Sunday that it would act.', 'I was born on 3 May 1980 in a small town by the sea.', 'It rained.', 'By Friday, the town was empty.', 'Subscribe to a belief and it will shape you.', 'Read more books, my father told me.'];
  const last = ['<h2>Conclusion</h2><p>Dig less and wait more.</p>', '<h2>Wrapping up</h2><p>That is what I learned.</p><p>Thanks for reading.</p>', '<h2>Credits</h2><p>The drawings are by Mara Lind.</p>', '<h2>What about clay?</h2><p>Clay needs sand.</p><h2>And sand?</h2><p>Sand needs clay.</p>', '<p>So remember:</p><ul><li>Dig less.</li><li>Wait more.</li></ul>', '<p>The whole script:</p><pre><code>water(plants);</code></pre>', '<p>P.S. The dog came back.</p>', '<table><tr><th>Month</th><th>Rain</th></tr><tr><td>May</td><td>40 mm</td></tr></table>'];
  const body = paras('weeds', 'worms') + '<h2>The rain</h2>' + paras('rain', 'roots', 'frost'), out = await extract([...first.map(s => story(`<p>${s}</p>${body}`)), ...last.map(s => story(body + s))]);
  first.forEach((s, i) => assert.ok(letters(out[i]).startsWith(letters(s)), s)); last.forEach((s, i) => assert.ok(letters(out[first.length + i]).endsWith(letters(s)), s));
});

test('What follows an article does not get in', async () => {
  const after = { related: '<h2>Related articles</h2><ul><li><a href="/a">Ten ways to dig DROPME</a></li><li><a href="/b">Compost DROPME</a></li></ul>', newsletter: '<div class="cta"><h3>Get the newsletter</h3><p>Sign up for our newsletter and get DROPME every Sunday.</p><form><input type="email"><button>Join</button></form></div>',
    author: '<div class="author-box"><p>DROPME is a writer who lives by the sea. <a href="https://twitter.com/x">Twitter</a></p></div>', share: '<div class="share"><span>Share DROPME</span><a href="https://facebook.com/sharer">Facebook</a></div>', legal: '<p class="copyright">© 2025 DROPME Media. All rights reserved.</p>', stories: '<section><h2>More from the garden</h2><article><h3><a href="/c">How to water DROPME</a></h3><p>Water is heavy and slow.</p></article></section>',
    thread: `<section id="discussion"><h2>3 comments</h2><div><b>Ann</b> <span>2 days ago</span><p>DROPME ${fx.COMMENT}</p><a href="#r">Reply</a></div></section>`, loose: `<h3 id="comments">Comments</h3><div class="comment"><b>Ann</b><p>DROPME ${fx.COMMENT}</p></div><div class="comment"><b>Bob</b><p>DROPME ${fx.COMMENT}</p></div>` };
  const out = await extract(Object.values(after).map(s => story(paras('weeds', 'worms', 'rain', 'roots', 'frost') + s)));
  Object.keys(after).forEach((k, i) => { assert.ok(!/dropme/i.test(out[i]), k); assert.ok(letters(out[i]).endsWith(letters(fx.para('frost'))), `${k}: ends with the article`); });
});

test('Adverts, sign-up boxes and "read also" between the paragraphs do not get in', async () => {
  const out = ['<div class="x1"><h2>Join the list DROPME</h2><p>Get my letters every Sunday, DROPME.</p><form><input type="email"><button>Join</button></form></div>', '<gu-island name="EmailSignUp"><h2>Sign up to First Edition DROPME</h2><p>Our morning email breaks down the key stories of the day DROPME.</p></gu-island>',
    '<p><strong>READ MORE: <a href="/a">Ten ways to dig DROPME</a></strong></p>', '<p><strong>Lesen Sie auch: <a href="/a">Zehn Arten zu graben DROPME</a></strong></p>', '<h4>More on this story</h4><ul><li><a href="/a">Ten ways to dig DROPME</a></li><li><a href="/b">Compost at home DROPME</a></li></ul>',
    '<div class="x1"><span>Recommended</span><a href="/a"><img src="https://img.example.com/teaser.jpg" width="300" height="200"><h3>Ten ways to dig DROPME</h3></a></div>', '<div class="x1"><h3>Download our app DROPME</h3><p>Read the news wherever you are DROPME.</p><a href="https://apps.apple.com/app/id1">App Store</a></div>', '<p><a href="/nl"><em>Click here to subscribe to our newsletter DROPME</em></a></p>'];
  const keep = ['<p>See also: <a href="/a">The guide to digging KEEPME</a></p>', '<p>Read more: <a href="https://journal.example/clay">The study itself KEEPME</a></p>', '<p>Read more: <a href="/files/report.pdf">The full report KEEPME</a></p>', '<p>Read more books, my father told me, and KEEPME you will never be alone.</p>', '<p>I have written about this before, in <a href="/a">my long story about clay KEEPME</a>.</p>',
    '<section id="subscribe"><h2>Subscribe</h2><p>To listen to a channel, call the function KEEPME.</p><pre><code>client.subscribe("news");</code></pre></section>', '<section><h2>Related work</h2><p>Lind (2019) measured the same field and KEEPME found no change after four years.</p></section>',
    '<h3>Books I used</h3><ul><li><a href="https://books.example/1">The Living Soil KEEPME</a></li><li><a href="https://books.example/2">Roots and Rain KEEPME</a></li></ul>', '<p>“Subscribe?” KEEPME she asked.</p>', '<section><h2>Privacy KEEPME</h2><p>Nothing leaves our garden KEEPME.</p></section>', '<div><h3>Cookies KEEPME</h3><p>Bake them for ten minutes, or let us do it KEEPME.</p></div>', '<h2><a href="/clay">More on clay KEEPME</a></h2><p>Clay needs sand KEEPME.</p>', '<p>Write to <a href="mailto:soil@example.org">soil@example.org</a> to get a sample KEEPME.</p>', '<p>Thanks for reading so far KEEPME; the hard part comes now.</p>'];
  const got = await extract([...out, ...keep].map(s => story(paras('weeds', 'worms') + s + paras('rain', 'roots', 'frost'))));
  out.forEach((s, i) => assert.ok(!/DROPME|teaser|More on this|Recommended|App Store/.test(got[i]), s)); keep.forEach((s, i) => assert.equal(got[out.length + i].split('KEEPME').length, s.split('KEEPME').length, s));
  for (const html of got) for (const p of ['weeds', 'worms', 'rain', 'roots', 'frost']) assert.ok(letters(html).includes(letters(fx.para(p))), p);
});

test('The picture above the title, the title without the site\'s name, and the right date', async () => {
  const t = await blank(), cover = 'https://img.example.com/field-cover.jpg', other = 'https://img.example.com/first-inside.jpg', body = `<p>On January 6, 2021, a crowd gathered in front of the building and nobody knew what would happen next.</p><figure><img src="${other}" width="900" height="600"></figure>${paras('weeds', 'worms', 'rain')}`;
  const page = (above, head = '') => `<!DOCTYPE html><html><head><title>Soil – Wikipedia</title><meta property="og:image" content="${cover}">${head}</head><body><main><article><header><h1>Soil</h1>${above}</header><section>${body}</section></article></main></body></html>`;
  const [shown, only, dated] = await t.page.evaluate(async pages => { const { fromHtml } = await import('/js/extract/index.js'); return Promise.all(pages.map(p => fromHtml(p, 'https://en.wikipedia.org/wiki/Soil'))); },
    [page(`<figure><img src="${cover}?w=1200" width="1200" height="800"><figcaption>The field in May</figcaption></figure>`), page(''), page('<p class="date">February 3, 2025</p>')]);
  await t.close();
  assert.equal(shown.title, 'Soil'); assert.equal(shown.published, '', 'the date in the story is not the date of the article'); assert.equal(dated.published, '2025-02-03');
  assert.deepEqual(images(shown.html).map(p => p.split('?')[0]), [cover, other], 'both pictures, the cover first'); assert.match(shown.html, /<figcaption>The field in May<\/figcaption>/);
  assert.deepEqual(images(only.html), [other], 'a cover that only search engines see is not added when the text opens with a picture');
});

test('Notes, footnotes and links within a manual', async () => {
  const [html] = await extract([story(`${paras('weeds')}<p>Powers use two stars <a class="footnote-reference brackets" href="#id3" id="id1" role="doc-noteref"><span class="fn-bracket">[</span>1<span class="fn-bracket">]</span></a>. See <a href="#next-steps">what comes next</a>.</p><aside class="note"><p>You need a spade for this part of the work.</p></aside>${paras('worms', 'rain')}<section id="next-steps"><h2>Next steps</h2>${paras('roots')}</section><aside class="footnote brackets" id="id3" role="doc-footnote"><span class="label"><span class="fn-bracket">[</span><a role="doc-backlink" href="#id1">1</a><span class="fn-bracket">]</span></span><p>Except on clay.</p></aside>`)]);
  const mark = html.match(/<sup[^>]*><a data-to="([^"]+)">1<\/a><\/sup>/); assert.ok(mark, 'the number in the text'); assert.match(html, new RegExp(`<li data-key="${mark[1]}">Except on clay\\.`)); assert.match(html, /<blockquote>\s*<p>You need a spade/);
  const link = html.match(/<a data-to="([^"]+)">what comes next<\/a>/); assert.ok(link, 'the link within the page'); assert.match(html, new RegExp(`<h2 data-key="${link[1]}">Next steps`));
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
