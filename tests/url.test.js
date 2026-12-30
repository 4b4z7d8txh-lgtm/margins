// Links in every shape people paste them: recognised, cleaned up, and the same article is the same article.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
let u; before(async () => { u = await import('../js/extract/url.js'); });
const table = (fn, rows) => { for (const [input, want] of rows) assert.deepEqual(u[fn](input), want, `${fn}(${input})`); };

test('One clean address per article, however it was shared', () => {
  const V = 'https://www.youtube.com/watch?v=Pap3rMaking', P = 'https://quietgarden.substack.com/p/slow';
  table('canonicalUrl', [
    ['https://youtu.be/Pap3rMaking?si=abc123', V], ['https://m.youtube.com/watch?v=Pap3rMaking&t=42s&list=PL1', V], ['https://www.youtube.com/shorts/Pap3rMaking', V], ['https://youtube.com/live/Pap3rMaking?feature=share', V], ['https://music.youtube.com/watch?v=Pap3rMaking', V], ['https://www.youtube-nocookie.com/embed/Pap3rMaking', V],
    ['https://open.substack.com/pub/quietgarden/p/slow?r=1x&utm_campaign=post&utm_medium=web', P], ['https://quietgarden.substack.com/p/slow/comments', P], [P + '?publication_id=9&post_id=1&isFreemail=true&r=2b', P],
    ['https://substack.com/home/post/p-12345?source=queue', 'https://substack.com/home/post/p-12345'], ['https://substack.com/@mara/p-12345', 'https://substack.com/home/post/p-12345'], ['https://letters.example.com/p/slow?utm_source=x', 'https://letters.example.com/p/slow'],
    ['https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk?si=zz', 'https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk'], ['https://podcasts.apple.com/gb/podcast/x/id1?i=2&l=en', 'https://podcasts.apple.com/gb/podcast/x/id1?i=2'],
    ['https://a.example/post?utm_source=x&id=3&fbclid=1#comments', 'https://a.example/post?id=3'], ['https://a.example/post#:~:text=hello', 'https://a.example/post'], ['https://a.example/post#part-2', 'https://a.example/post#part-2'],
    ['https://www.google.com/url?q=https://a.example/x&sa=D', 'https://a.example/x'], ['https://medium.com/p/abc123', 'https://medium.com/p/abc123']
  ]);
  assert.equal(u.sameKey('http://www.a.example/post/'), u.sameKey('https://a.example/post')); assert.notEqual(u.sameKey('https://a.example/?p=1'), u.sameKey('https://a.example/?p=2'));
});

test('Finds the links in whatever was pasted', () => {
  table('findUrls', [
    ['Read this: https://a.example/x.', ['https://a.example/x']], ['(see https://en.wikipedia.org/wiki/Set_(mathematics))', ['https://en.wikipedia.org/wiki/Set_(mathematics)']], ['“https://a.example/x”, and https://b.example/y!', ['https://a.example/x', 'https://b.example/y']],
    ['https://a.example/x\nhttps://a.example/x', ['https://a.example/x']], ['a.example/post', ['https://a.example/post']], ['notes.md', []], ['hello there', []], ['', []], ['javascript:alert(1)', []]
  ]);
});

test('Knows what kind of page a link leads to', () => {
  table('youtubeId', [['https://youtu.be/Pap3rMaking', 'Pap3rMaking'], ['https://www.youtube.com/@channel', ''], ['https://www.youtube.com/playlist?list=PL1', ''], ['https://notyoutube.com/watch?v=Pap3rMaking', '']]);
  table('isPodcast', [['https://podcasts.apple.com/gb/podcast/x/id1?i=2', true], ['https://open.spotify.com/episode/4rOo', true], ['https://open.spotify.com/track/4rOo', false]]);
  assert.deepEqual(u.substackPost('https://quietgarden.substack.com/p/slow'), { origin: 'https://quietgarden.substack.com', slug: 'slow', sure: true }); assert.equal(u.substackPost('https://letters.example.com/p/slow').sure, false); assert.equal(u.substackPost('https://www.instagram.com/p/abc/'), null);
  table('titleFromUrl', [['https://a.example/2025/03/how-maps-learned-to-lie.html', 'How maps learned to lie'], ['https://a.example/', 'a.example']]);
});
