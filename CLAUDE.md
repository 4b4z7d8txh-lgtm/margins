# Notes for working on Capture

A read-later app for one person's iPhone: save links, read, highlight, export to Obsidian. It is a static web app on GitHub Pages, published from `main`. There is no build step and no server, apart from the small relay each user runs on their own Cloudflare account. `README.md` explains it from the user's side.

## Commands

- `npm start` serves the app on http://localhost:8080. The service worker answers from its cache first, so a change shows on the second load.
- `npm test` runs everything in Chromium with a pretend internet (`tests/harness.js`, `tests/fixtures.js`). No test reaches a real website.

## Where things are

| | |
|---|---|
| `js/main.js` | starts the app and picks the screen for the address (`#/read/<id>`, `#/notes/<id>`, `#/highlights`, `#/settings`) |
| `js/ui/` | one file per screen. `shell.js` has the bars, sheet, messages and icons; `act.js` runs `data-act` buttons; `gestures.js` the swipe and long press |
| `js/store.js` | the library in IndexedDB (`capture`: articles, bodies, meta). Articles are all in memory, bodies are read when opened |
| `js/queue.js` | downloads in the background, new tries, better copies of older articles |
| `js/net.js` | the ways to reach a page (relay, direct, reader service, free proxies), and trying several of them |
| `js/extract/` | a link in, an article out: `substack.js`, `youtube.js`, `podcast.js`, `page.js` for the rest, `paste.js` for text and files; `clean.js` removes clutter and is the safety gate; `edges.js` decides where an article begins and ends, takes out what sites put in between, and puts back what one of the two extractors lost |
| `js/highlights.js` | highlights as positions in the text, found again when the text changes |
| `js/export.js` | Markdown notes, Obsidian, share sheet, zip |
| `js/problems.js` | every way saving can fail, in plain words, with the buttons to offer |
| `relay/worker.js` | the Cloudflare Worker |
| `sw.js`, `js/boot.js` | offline use and updates; first paint, and repair when the app doesn't start |

## Rules that keep it reliable

- **An article is only the article.** Pictures in; comments, subscribe boxes, menus and recommendations out. A video is its transcript, never its description or comments. If that can't be had, say why instead of saving something else.
- **A new file** goes into the list in `sw.js`, and a module also gets a `modulepreload` line in `index.html`. A test fails when either is forgotten.
- **Clutter is told by what it is, not only by its name.** A chapter can be called “Comments” or “Related work”, so look for evidence: many short pieces, links back to the same site, a form. Losing a paragraph is worse than keeping a menu. `tests/extract.test.js` has the cases for both sides; add to both when a rule changes.
- **When saving gets better**, raise `ENGINE` in `js/extract/index.js`. Older articles then get a fresh copy while they are read, or from Settings, and keep their highlights.
- **Never lose anything the user made.** Replacing a text must keep every highlight (`replace` in `queue.js`). Text typed into a sheet is kept however the sheet is closed.
- **Everything from the web goes through `sanitize`** (`js/extract/clean.js`) before it is stored, and through `esc` when it is put into a template. The page's security policy forbids inline scripts.
- **The relay stays simple.** The user updates it by hand, so put new logic in the app. When its code must change, raise `VERSION`, keep the old calls working, and let Settings ask for the update.
- **Names from the first version stay**: the settings are under `margins.settings` in localStorage, and the old database `margins` is copied once and kept for a month.
- YouTube refuses its older player calls from servers. Transcripts come from `get_panel`, the call behind “Show transcript”.

## What the user has asked for

- The name is Capture, with the framed “C.”, warm paper colours and highlighter yellow. The handwritten font is for labels and headings only. Lists, articles, notes and settings use the reading fonts.
- Save opens at once and never reads the clipboard by itself. Pasting a link saves it straight away.
- Swipe left to delete, all the way to delete without a second tap. Long press for options.
- Text settings live in Settings, not in the reader's bar.
- The app starts below the iPhone's status bar, with a solid top bar.
- Notes go to the Obsidian folder `9. Inbox` unless Settings says otherwise.
- Texts in the app are short and plain, without jargon.
