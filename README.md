# Capture

Read later, highlight, and keep what matters as Markdown.

- **Save** a link and it is in your library at once. The article downloads in the background, with its pictures and without menus, adverts, subscribe boxes or comments.
- **YouTube videos and podcast episodes** are saved as their transcript, and nothing else.
- **Read** offline, in light, sepia or dark. Capture remembers the exact place where you stopped.
- **Highlight** a passage, add a note to it, or jot down an idea while you read.
- **Export** your summary, ideas and highlights as a tidy Markdown note: straight to Obsidian, or as `.md` files.

It is a web app for your Home Screen. There is no account, and everything you save stays on your device.

**Open it here:** https://4b4z7d8txh-lgtm.github.io/margins/

---

## Install it

- **iPhone:** open the address in **Safari**, tap **Share → Add to Home Screen**.
- **Android:** open it in **Chrome**, tap **⋮ → Install app**.
- **Computer:** open it in any browser, or install it from the address bar.

Always open Capture from its icon. On an iPhone the installed app has its own storage, separate from Safari.

## Save something

Copy a link, tap **Save** and paste it. That is all: you can paste the next one straight away. On Android, Capture is also in the share menu.

You can save articles, Substack posts, YouTube videos (any kind of link), podcast episodes from Apple Podcasts or Spotify, and most PDFs.

**Text or file** takes anything else: a passage from a book, a Markdown or text file, a saved web page, or subtitles (`.srt`, `.vtt`).

If something can't be downloaded, Capture says why. Some sites only show their articles to people who are signed in. Open the original, copy the article, then tap **Paste the text**: formatting and pictures come along.

## Set up the relay

**You need this once, for YouTube.** It also makes saving articles more reliable.

YouTube gives its transcripts to its own site and apps, but not to a web page like Capture. A relay is a very small program that asks on Capture's behalf. It runs on your own free Cloudflare account, keeps nothing, and only answers your copy of Capture. The free plan allows 100,000 requests a day, far more than reading needs.

Open **Settings → Relay** in Capture and follow the steps there:

1. **Deploy the relay.** Tap **Deploy to Cloudflare**. Sign in or make a free account, connect GitHub when it asks, and confirm.
2. **Copy its address.** It ends in `workers.dev`. Opening the address shows a page with a copy button.
3. **Paste it into Capture.** Capture checks that it works. Videos that were waiting are filled in by themselves.

<details>
<summary>Without GitHub, by copying the code</summary>

1. In **Settings → Relay**, tap **Without GitHub**, then **Copy relay code**.
2. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com). Under **Workers & Pages**, create a Worker from the “Hello World” example and deploy it.
3. Tap **Edit code**, delete what is there, paste the relay code, and tap **Deploy**.
4. Copy the Worker's address and paste it into Capture.

</details>

**If you already have the earlier YouTube relay**, Capture says **Needs an update**. Copy the new code from Settings, paste it over the old code in Cloudflare, and deploy. The address stays the same.

## Podcasts

Capture looks for the transcript that a show publishes in its feed. Many shows have one, many don't. For the others you can add your own [AssemblyAI](https://www.assemblyai.com) key under **Settings → Optional keys**. The episode is then transcribed there, with the speakers marked. AssemblyAI charges for this by the hour of audio.

Use the link of one episode, not of the whole show.

## Highlights, notes and ideas

Select a passage and choose **Highlight** or **Highlight + note**. Tap a highlight to edit its note, copy it or remove it. **Idea** keeps a thought of your own next to the article.

With a keyboard: select text, then press **H** to highlight it or **N** to add a note. **I** opens an idea.

The pencil at the top of an article opens its notes: your summary, ideas and highlights, and a preview of the file. The **Highlights** tab has everything you ever marked, with a search.

## Export

In an article's notes:

- **Obsidian** creates the note in your vault. Set the vault, folder and tags once under **Settings → Export**. Sending it again updates the same note.
- **Share .md** opens the share sheet, for example to save the file in iCloud Drive. On a computer this is **Save .md**.
- **•••** copies the Markdown or downloads the file.

The **Highlights** tab exports many at once: everything that is new since last time, or all of it, as separate `.md` files or as one.

A note looks like this:

```markdown
---
title: "Slow is a kind of fast"
author: "Mara Ellison"
site: "The Quiet Garden"
source: "https://quietgarden.substack.com/p/slow"
published: 2025-04-06
saved: 2025-04-08
exported: 2025-04-09
highlights: 1
tags:
  - reading
  - highlights
---

# Slow is a kind of fast

Mara Ellison · The Quiet Garden — [Original](https://quietgarden.substack.com/p/slow)

## Summary

Doing less, on purpose.

## Ideas

- A calendar for slow things

## Highlights

> Prune for the plant you want in five years.

**Note:** Also true for teams
```

With **Include the full text** switched on, the whole article follows, with your highlights marked in it.

## Your data

- Articles, highlights and notes are stored on your device, in the browser's own database. Make a backup now and then under **Settings → Your library**. It is one file, and it restores on any device.
- What you delete stays in **Deleted** for 30 days.
- To download an article, Capture passes its link to your relay. If you have none, or it can't get the page, the link goes to free services: Jina Reader (`r.jina.ai`), AllOrigins and CodeTabs. They only ever see the link, never your notes.
- A podcast's public audio link goes to AssemblyAI, only if you added a key.

## Updates

Capture looks for a new version each time you open it, downloads it in the background, and offers a **Restart** when it is ready. Your library is not touched by an update.

---

## Make your own copy

Capture is a folder of files without a build step. Fork this repository, then turn on **Settings → Pages** for the `main` branch. In your copy, change two addresses to your own: `APP_ORIGINS` in `relay/worker.js`, and `HOME` and `REPO` in `js/ui/settings.js`.

## Work on it

```
npm install     # only for the tests; the app itself needs nothing
npm start       # http://localhost:8080
npm test        # tests in a real browser, about 10 seconds
```

[CLAUDE.md](CLAUDE.md) explains how the code is organised and what to keep in mind.

Capture uses [Defuddle](https://github.com/kepano/defuddle), [Readability](https://github.com/mozilla/readability), [DOMPurify](https://github.com/cure53/DOMPurify) and [marked](https://github.com/markedjs/marked). They are included in `vendor/`, with their licences.
