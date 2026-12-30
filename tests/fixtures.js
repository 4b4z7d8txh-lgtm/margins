// Made-up pages with the real sites' markup, so tests never touch the internet. All text is invented.

const cdn = (id, size, how) => `https://substackcdn.com/image/fetch/$s_!aB3x!,${how},f_auto,q_auto:good,fl_progressive:steep/${encodeURIComponent(`https://substack-post-media.s3.amazonaws.com/public/images/${id}_${size}.jpeg`)}`;
const photoId = n => `0000000${n}-aaaa-bbbb-cccc-1234567890ab`;

// How Substack writes one picture: link → div → picture → webp source + img, an "expand" button, a caption
function substackImage(n, caption = '', size = '1600x900') {
  const set = [424, 848, 1272, 1456].map(w => `${cdn(photoId(n), size, `w_${w},c_limit`)} ${w}w`).join(', ');
  return `<div class="captioned-image-container"><figure><a class="image-link image2 is-viewable-img" target="_blank" href="${cdn(photoId(n), size, 'f_auto')}" data-component-name="Image2ToDOM"><div class="image2-inset"><picture><source type="image/webp" srcset="${set}" sizes="100vw"><img src="${cdn(photoId(n), size, 'w_1456,c_limit')}" width="1456" height="819" data-attrs="{&quot;src&quot;:&quot;https://substack-post-media.s3.amazonaws.com/public/images/${photoId(n)}_${size}.jpeg&quot;}" class="sizing-normal" alt="${caption ? 'Photo ' + n : ''}" srcset="${set}" sizes="100vw" fetchpriority="high"></picture><div class="image-link-expand"><div class="pencraft"><button tabindex="0" type="button"><svg width="20" height="20"><path d="M0 0"></path></svg></button></div></div></div></a>${caption ? `<figcaption class="image-caption">${caption}</figcaption>` : ''}</figure></div>`;
}
const attrs = o => JSON.stringify(o).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const subscribe = `<div class="subscription-widget-wrap-editor" data-attrs="${attrs({ url: 'https://quietgarden.substack.com/subscribe?', text: 'Subscribe' })}" data-component-name="SubscribeWidgetToDOM"><div class="subscription-widget show-subscribe"><div class="preamble"><p class="cta-caption">Thanks for reading The Quiet Garden! Subscribe for free to receive new posts.</p></div><form class="subscription-widget-subscribe"><input type="email" class="email-input" placeholder="Type your email…"><input type="submit" class="button primary" value="Subscribe"></form></div></div>`;

const para = (topic, n = 3) => Array.from({ length: n }, (_, i) => `A patient gardener learns more from ${topic} in one slow season than from a shelf of manuals, because the ground answers only what is asked of it${i ? ` for the ${i + 1}th time` : ''}.`).join(' ');

function substackBody() {
  return [
    `<p>${para('weeds')}<a class="footnote-anchor" data-component-name="FootnoteAnchorToDOM" id="footnote-anchor-1-9001" href="#footnote-1-9001" target="_self">1</a></p>`,
    substackImage(1, 'The north bed in <em>early</em> spring'),
    `<h2 class="header-anchor-post">What the soil remembers<div class="pencraft header-anchor-parent"><div class="pencraft"><div id="§what-the-soil" class="header-anchor offset-top"></div><button tabindex="0" type="button" aria-label="Link"><svg></svg></button></div></div></h2>`,
    `<p>${para('old roots')}</p>`, subscribe,
    `<blockquote><p>Nothing here is finished, and that is the point.</p></blockquote>`,
    `<div class="pullquote"><p>Prune for the plant you want in five years.</p></div>`,
    substackImage(2),
    `<div class="image-gallery-embed" data-attrs="${attrs({ gallery: { images: [{ type: 'image/jpeg', src: 'https://substack-post-media.s3.amazonaws.com/public/images/gallery-one_900x900.jpeg' }, { type: 'image/jpeg', src: 'https://substack-post-media.s3.amazonaws.com/public/images/gallery-two_900x900.jpeg' }], caption: 'Two views of the pond', alt: '' }, isEditorNode: true })}"></div>`,
    `<p>${para('the pond')}</p>`,
    `<p class="button-wrapper" data-attrs="${attrs({ url: 'https://quietgarden.substack.com/p/slow?action=share', text: 'Share' })}" data-component-name="ButtonCreateButton"><a class="button primary" href="https://quietgarden.substack.com/p/slow?action=share"><span>Share</span></a></p>`,
    `<div class="tweet" data-attrs="${attrs({ url: 'https://twitter.com/fern_notes/status/1', full_text: 'Moss is just patience you can see.\n\nThat is the whole tweet.', username: 'fern_notes', name: 'Fern', date: '2025-03-02', photos: [{ img_url: 'https://pbs.substack.com/media/moss.jpg' }] })}" data-component-name="Twitter2ToDOM"></div>`,
    `<div id="youtube2-Abcdefghij1" class="youtube-wrap" data-attrs="${attrs({ videoId: 'Abcdefghij1', startTime: null })}" data-component-name="Youtube2ToDOM"><div class="youtube-inner"><iframe src="https://www.youtube-nocookie.com/embed/Abcdefghij1?rel=0"></iframe></div></div>`,
    `<div class="embedded-post-wrap" data-attrs="${attrs({ id: 5, url: 'https://quietgarden.substack.com/p/compost', publication_name: 'The Quiet Garden', title: 'On compost', truncated_body_text: 'This teaser must not appear.' })}"><a class="embedded-post" href="https://quietgarden.substack.com/p/compost"><div class="embedded-post-title">On compost</div><div class="embedded-post-body">This teaser must not appear.</div><div class="embedded-post-meta">a year ago · 12 likes · 4 comments</div></a></div>`,
    `<ul><li><p>Water in the morning</p></li><li><p>Talk to the <strong>worms</strong></p></li></ul>`,
    `<div class="preformatted-block" data-component-name="PreformattedTextBlockToDOM"><label class="hide-text">Text within this block will maintain its original spacing when published</label><pre class="text">Rain, then sun\nthen rain again\n\nthe snail keeps its appointment</pre></div>`,
    `<p>${para('winter')}</p>`,
    `<div class="footnote" data-component-name="FootnoteToDOM"><a id="footnote-1-9001" href="#footnote-anchor-1-9001" class="footnote-number" contenteditable="false" target="_self">1</a><div class="footnote-content"><p>My grandmother called them volunteers.</p></div></div>`
  ].join('');
}

const COMMENT = 'First comment here, what a lovely read, my own tomatoes disagree though';
function substackPost(more = {}) {
  return {
    id: 151000001, publication_id: 77, title: 'Slow is a kind of fast', subtitle: 'Notes from a year of doing less', slug: 'slow', type: 'newsletter', audience: 'everyone', post_date: '2025-04-06T10:15:00.000Z',
    canonical_url: 'https://quietgarden.substack.com/p/slow', cover_image: `https://substack-post-media.s3.amazonaws.com/public/images/${photoId(1)}_1600x900.jpeg`, wordcount: 380, body_html: substackBody(), truncated_body_text: null,
    publishedBylines: [{ id: 9, name: 'Mara Ellison', publicationUsers: [{ publication: { id: 12, name: 'Another Letter' } }, { publication: { id: 77, name: 'The Quiet Garden' } }] }],
    comment_count: 2, reactions: { '❤': 40 }, ...more
  };
}
// A whole Substack page: menus, the post, the discussion and "more posts". `how`: which script data it carries
function substackPage({ how = 'json', post = {}, body } = {}) {
  const p = substackPost(post), data = { post: p, pub: { id: 77, name: 'The Quiet Garden' }, comments: [{ body: COMMENT }] };
  const script = how === 'json' ? `<script id="preloads-json" type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`
    : how === 'window' ? `<script>window._preloads        = JSON.parse(${JSON.stringify(JSON.stringify(data)).replace(/</g, '\\u003c')})</script>` : '';
  return `<!DOCTYPE html><html lang="en"><head><title>Slow is a kind of fast - by Mara Ellison</title><link rel="canonical" href="https://quietgarden.substack.com/p/slow"><link rel="preload" href="https://substackcdn.com/bundle/theme.css" as="style">
<meta property="og:title" content="Slow is a kind of fast"><meta property="og:description" content="Notes from a year of doing less"><meta property="og:image" content="${cdn(photoId(1), '1600x900', 'w_1200,h_600,c_fill')}"><meta name="author" content="Mara Ellison"></head><body>
<div id="entry"><div class="main-menu"><a href="/">The Quiet Garden</a><button>Subscribe</button><button>Sign in</button></div><div class="single-post-container"><article class="typography newsletter-post post"><div class="post-header"><h1 class="post-title published">Slow is a kind of fast</h1><h3 class="subtitle">Notes from a year of doing less</h3><div class="byline-wrapper"><a href="https://substack.com/@mara">Mara Ellison</a><div>Apr 06, 2025</div></div><div class="post-ufi">40 likes 2 comments Share</div></div>
<div class="available-content"><div dir="auto" class="body markup">${body ?? p.body_html}</div></div><div class="post-footer">Thanks for being here</div></article>
<div id="discussion" class="single-post-section comments-section"><h4>Discussion about this post</h4><div class="comments-page"><div class="comment-list"><div class="comment"><a href="https://substack.com/@reader">Rita Reader</a><div class="comment-body"><p>${COMMENT}</p></div><button>Reply</button></div><div class="comment"><a>Bo</a><div class="comment-body"><p>Second comment, I respectfully disagree with every single word of this.</p></div></div></div></div></div>
<div class="single-post-section"><h4>Ready for more?</h4>${subscribe}</div></div></div>${script}</body></html>`;
}

// What the reader service returns when it turns that page into Markdown, comments and all
function substackMarkdown() {
  return `[The Quiet Garden](https://quietgarden.substack.com/)\n\nSubscribe Sign in\n\n# Slow is a kind of fast\n\n### Notes from a year of doing less\n\n[Mara Ellison](https://substack.com/@mara)\n\nApr 06, 2025\n\n40\n\n2\n\nShare\n\n${para('weeds')}\n\n[![Image 1: The north bed](${cdn(photoId(1), '1600x900', 'w_1456,c_limit')})](${cdn(photoId(1), '1600x900', 'f_auto')})\n\nThe north bed in _early_ spring\n\n## What the soil remembers\n\n${para('old roots')}\n\n${para('winter')}\n\n#### Discussion about this post\n\nComments Restacks\n\n[Rita Reader](https://substack.com/@reader)\n\n${COMMENT}\n\nReply\n\nSecond comment, I respectfully disagree with every single word of this.\n\n#### Ready for more?\n\nSubscribe\n`;
}

/* ---------- an ordinary blog post, with everything that usually gets in the way ---------- */
function blogPage({ comments = true } = {}) {
  const p = (t, n) => `<p>${para(t, n)}</p>`;
  return `<!DOCTYPE html><html lang="en"><head><title>How rivers choose their path | Meander Weekly</title><meta property="og:site_name" content="Meander Weekly"><meta property="og:title" content="How rivers choose their path | Meander Weekly"><meta property="og:image" content="/media/river-cover.jpg"><link rel="canonical" href="https://meander.example/rivers">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"Meander Weekly"},{"@type":"BlogPosting","headline":"How rivers choose their path","datePublished":"2025-02-03T08:00:00+01:00","author":[{"@type":"Person","name":"Tobi Okafor"}],"publisher":{"@type":"Organization","name":"Meander Weekly"}}]}</script></head>
<body class="single comments-open"><header class="site-header"><nav><ul><li><a href="/">Home</a></li><li><a href="/about">About</a></li></ul></nav></header><div class="cookie-banner">We use cookies. <button>Accept</button></div>
<main><article class="post hentry comments"><h1 class="entry-title">How rivers choose their path</h1><p class="byline">By <a rel="author" href="/tobi">Tobi Okafor</a> on <time datetime="2025-02-03">3 Feb 2025</time></p>
<div class="entry-content"><div class="share-buttons"><a href="#">Tweet</a><a href="#">Facebook</a></div>${p('water', 2)}
<figure class="wp-block-image size-large"><img class="lazyload" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="http://meander.example/media/bend-1024x683.jpg" data-srcset="/media/bend-300x200.jpg 300w, /media/bend-1024x683.jpg 1024w, /media/bend-2048x1365.jpg 2048w" width="1024" height="683" alt="A river bend"><noscript><img src="/media/bend-1024x683.jpg" alt="A river bend"></noscript><figcaption>The bend below the mill</figcaption></figure>
<h2 id="depth">Depth beats force</h2>${p('current', 3)}<p>As the <a href="#depth">section on depth</a> says, <a href="/maps?utm_source=x">the old maps</a> are wrong.</p>
<img src="/pixel.gif" width="1" height="1"><div class="newsletter-signup"><p>Join 10,000 readers!</p><form><input type="email"></form></div>
<iframe title="A flood seen from above, in ten minutes" src="https://www.youtube.com/embed/Zyxwvutsrq9"></iframe>${p('silt', 3)}
<table><thead><tr><th>River</th><th>Bends</th></tr></thead><tbody><tr><td>Oder</td><td>41</td></tr><tr><td>Loire</td><td>63</td></tr></tbody></table>
<pre><code>flow = depth * width\nslow = true</code></pre>${p('banks', 2)}</div>
<div class="related-posts"><h3>Related posts</h3><ul><li><a href="/a">Why lakes are quiet</a></li><li><a href="/b">Ten bridges</a></li></ul></div></article>
${comments ? `<section id="comments" class="comments-area"><h2>2 thoughts on “How rivers choose their path”</h2><ol class="comment-list"><li class="comment"><p>${COMMENT}</p></li><li class="comment"><p>Another reader comment that goes on for a while about canals and locks and barges.</p></li></ol><div id="respond" class="comment-respond"><h3>Leave a Reply</h3><form><textarea></textarea></form></div></section>` : ''}</main>
<footer><p>© 2025 Meander Weekly. All rights reserved.</p></footer></body></html>`;
}

/* ---------- YouTube ---------- */
const LINES = [[0.4, 'Welcome back. Today we are looking at how paper is made by hand.'], [6, 'It starts with water, and a lot of patience.'], [11, '[Music]'], [14, 'The fibres have to swell before they can hold on to each other.'],
  [21, "That is why the first hour looks like nothing is happening at all."], [28, '>> And how do you know when it is ready?'], [32, '>> You feel it. The pulp stops sliding and starts to cling.'], [40, '(applause)'], [44, 'Now we lift the frame, slowly, and let the water go.'], [52, 'A sheet of paper is mostly what you leave behind.']];
const CHAPTERS = [[0, 'Chapter 1: The pulp'], [44, 'Chapter 2: The sheet']];
const onTap = s => ({ innertubeCommand: { clickTrackingParams: 'x', watchEndpoint: { videoId: 'Pap3rMaking', startTimeSeconds: s } } });
function panel(lines = LINES, chapters = CHAPTERS) {
  const contents = [];
  for (let i = 0; i < Math.max(1, chapters.length); i++) {
    const from = chapters[i]?.[0] ?? 0, to = chapters[i + 1]?.[0] ?? Infinity;
    contents.push({ itemSectionRenderer: {
      ...(chapters[i] ? { header: { macroMarkersPanelItemViewModel: { item: { timelineChapterViewModel: { title: chapters[i][1] } }, onTap: onTap(from) } } } : {}),
      contents: lines.filter(l => l[0] >= from && l[0] < to).map(([t, text]) => ({ macroMarkersPanelItemViewModel: { item: { timelineItemViewModel: { contentItems: [{ transcriptSegmentViewModel: { simpleText: text, timestamp: `0:${String(Math.floor(t)).padStart(2, '0')}` } }] } }, onTap: onTap(Math.floor(t)) } }))
    } });
  }
  return { responseContext: {}, content: { engagementPanelSectionListRenderer: { content: { sectionListRenderer: { contents } } } } };
}
const noPanel = { responseContext: { visitorData: 'x' }, trackingParams: 'y' }; // what YouTube answers for a video without a transcript
const videoDate = { contents: { twoColumnWatchNextResults: { results: { results: { contents: [{ videoPrimaryInfoRenderer: { dateText: { simpleText: 'Premiered Nov 22, 2023' } } }] } } } } };
const oembed = { title: 'Making paper by hand', author_name: 'Slow Workshop', thumbnail_url: 'https://i.ytimg.com/vi/Pap3rMaking/hqdefault.jpg' };

// A pretend relay that behaves like relay/worker.js. `pages`: address → HTML (text) or data (object); 'yt:get_panel' and so on for YouTube
const RELAY = 'https://capture-relay.me.workers.dev';
const relay = pages => url => {
  const q = url.searchParams, want = q.get('url'), yt = q.get('yt');
  if (yt) return pages['yt:' + yt] ?? { status: 502, body: { error: 'x' } };
  if (!want) return { ok: true, name: 'capture-relay', version: 2 };
  const a = pages[want]; if (a === undefined) return { status: 404, body: 'nope', headers: { 'x-final-url': want, 'x-original-type': 'text/html' } };
  if (typeof a === 'object' && a.status) return { ...a, headers: { 'x-final-url': want, 'x-original-type': 'text/html' } };
  return { body: typeof a === 'string' ? a : JSON.stringify(a), headers: { 'content-type': 'text/plain', 'x-final-url': want, 'x-original-type': typeof a === 'string' ? 'text/html; charset=utf-8' : 'application/json' } };
};

module.exports = { RELAY, relay, substackPost, substackPage, substackMarkdown, substackBody, substackImage, blogPage, panel, noPanel, videoDate, oembed, LINES, CHAPTERS, COMMENT, para, photoId };
