# Capture: your own read-later app

Capture replaces the parts of Instapaper you use:

- **Save** web articles (or pasted text, .md, .txt and .html files) to read later
- **Save YouTube videos and podcast episodes as their full transcript**, to read (and highlight) like an article
- **Read** them in a clean, text-only view (themes, serif/sans fonts, text size, offline reading, remembers where you stopped)
- **Highlight** passages and add a note to any highlight
- **Combine** all of an article's highlights into one note, with your own summary at the top
- **Export** that note as Markdown straight into Obsidian

It's a web app you install to your home screen. Everything is stored on your phone. There's no account and no subscription.

---

## 1. Put it online (one-off, about 5 minutes, free)

The app is just a folder of files. It needs a web address so your phone can install it.

**Option A: GitHub Pages (works from a phone or a computer)**
1. Sign in at github.com (a free account is fine) and tap **New repository**. Name it `margins`, make it **Public**, then tap **Create**.
2. Tap **uploading an existing file**. Upload *everything inside* this folder, keeping the `icons` and `vendor` folders. Then tap **Commit changes**.
3. Go to **Settings → Pages**. Under *Branch*, choose `main` and `/ (root)`, then tap **Save**.
4. After a minute or so your app is live at `https://YOUR-USERNAME.github.io/margins/`.

**Option B: Netlify Drop (quickest from a computer)**
Go to app.netlify.com/drop and drag this folder onto the page. You'll get a web address straight away. Create a free account to keep it permanently.

## 2. Install it on your phone

- **iPhone:** open the address in **Safari**, tap **Share → Add to Home Screen**.
- **Android:** open it in **Chrome**, tap **⋮ → Install app** (or *Add to Home screen*).

Always open Capture from the home-screen icon. On iPhone, the installed app keeps its own storage, separate from Safari.

## 3. Saving articles

- **Android:** in Chrome (or any app), tap **Share → Capture**. The article downloads automatically.
- **iPhone:** copy the link (Share → Copy), open Capture, tap **Save**, then paste the link into the box. It fetches and saves straight away. Swipe an article fully to the left to delete it.
- **Anything else** (a book passage, PDF text, notes): tap **Save → Text or file**.

If a site is paywalled or blocks readers, you can choose **Save link anyway** and paste the text in later.

### Videos and podcasts → transcripts

Paste a **YouTube** link (any form: youtu.be, Shorts, the app's share link) or a **podcast episode** link from **Apple Podcasts** or **Spotify**. Capture saves the whole transcript as an article: paragraphs with a timestamp at the start of each one, chapter headings when the video has chapters, and speaker names when the podcast provides them. On YouTube transcripts the timestamps link to that moment in the video.

- **YouTube:** uses the video's captions (real subtitles if there are any, otherwise YouTube's automatic ones). Videos with captions turned off can't be transcribed. This needs your own **YouTube relay**, a one-time set-up (see below).
- **Podcasts:** Capture finds the show's RSS feed and uses the transcript the show publishes there. Many shows do; many don't. Spotify doesn't share transcripts, so for a Spotify link Capture looks up the same episode in the show's public feed.
- **Podcasts with no transcript:** add an **AssemblyAI** key under *Settings → Advanced* and Capture will have the episode transcribed, with speakers marked. This costs roughly $0.15–0.40 per hour of audio (new accounts get free credit). The episode shows as *transcribing…* and fills in after a few minutes. It keeps going while Capture is closed.
- Use the link to one **episode**, not the whole show.

#### YouTube relay (one-time set-up, free)

YouTube only tells its own apps which captions a video has, not web pages like Capture. So Capture asks through a tiny relay that runs on your own free Cloudflare account. It only talks to YouTube, keeps nothing, and costs nothing at personal use (Cloudflare's free plan allows 100,000 requests a day).

1. In Capture, go to **Settings → Advanced** and tap **Copy relay code**.
2. Sign up or log in at **dash.cloudflare.com** (the free plan is enough).
3. Open **Workers & Pages** (under *Compute*) → **Create** → **Create Worker** (start from "Hello World"), name it e.g. `capture-youtube`, and tap **Deploy**.
4. Tap **Edit code**, select all the code, paste the relay code over it, and tap **Deploy** again.
5. Copy the worker's address (it looks like `https://capture-youtube.yourname.workers.dev`), and paste it into **YouTube relay** under *Settings → Advanced* in Capture.

To check it, open the address in a browser: it should answer `{"ok":true,…}`. The code is also in this repository at `relay/youtube-relay.js`.

Now and then YouTube refuses requests from servers ("Sign in to confirm you're not a bot"). Capture then says so; try again later, or use **Save link anyway**.

## 4. Highlighting

In the reader, select text. A bar appears at the bottom of the screen:
- **Highlight** marks it.
- **Highlight + note** marks it and opens a box for your thought.

Tap a highlight to edit its note, copy it or remove it. If you select across an existing highlight, the two merge.

## 5. Sending to Obsidian

Do this once in **Settings → Obsidian**: enter your **vault name** exactly as Obsidian shows it, plus a folder (default `9. Inbox`) and tags.

Then open an article, tap the ✎ icon (or **Highlights & export**), and choose one of:
- **Send to Obsidian** opens Obsidian and creates `9. Inbox/<Article title>.md`. If you send again later, the note is updated with your new highlights.
- **Share .md file** opens the share sheet. On iPhone, *Save to Files → your Obsidian vault folder* works well.
- **Copy Markdown** or **Download .md** are there as backups.

Each note has YAML front matter (title, author, source URL, dates, tags), your summary, then every highlight as a block quote, with your note under it.

## Good to know

- **Your data lives on your phone.** Use **Settings → Back up** now and then. The backup restores on any phone or browser.
- **How articles are fetched:** the link you save goes to the free Jina Reader service (`r.jina.ai`), which returns the clean article text. If that fails, the app tries public proxies and runs Firefox's Reader View engine (Mozilla Readability) on the page. Only the link is sent; your highlights never leave the phone. For YouTube, the video's ID goes to your own relay (on your Cloudflare account), which asks YouTube for the captions. If you've added an AssemblyAI key, only the episode's public audio link is sent to AssemblyAI. If you save a lot and hit the free limit, add a free Jina API key under Settings → Advanced.
- **Updating the app:** replace the files on GitHub or Netlify. The installed app picks up the new version the next time it opens online.
