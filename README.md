# Margins: your own read-later app

Margins replaces the parts of Instapaper you use:

- **Save** web articles (or pasted text, .md, .txt and .html files) to read later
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

Always open Margins from the home-screen icon. On iPhone, the installed app keeps its own storage, separate from Safari.

## 3. Saving articles

- **Android:** in Chrome (or any app), tap **Share → Margins**. The article downloads automatically.
- **iPhone:** copy the link (Share → Copy), open Margins, tap **Save**, then tap the small **Paste** bubble iOS shows. It fetches and saves straight away. Swipe an article fully to the left to delete it.
- **Anything else** (a book passage, PDF text, notes): tap **Save → Text or file**.

If a site is paywalled or blocks readers, you can choose **Save link anyway** and paste the text in later.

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
- **How articles are fetched:** the link you save goes to the free Jina Reader service (`r.jina.ai`), which returns the clean article text. If that fails, the app tries public proxies and runs Firefox's Reader View engine (Mozilla Readability) on the page. Only the link is sent; your highlights never leave the phone. If you save a lot and hit the free limit, add a free Jina API key under Settings → Advanced.
- **Updating the app:** replace the files on GitHub or Netlify. The installed app picks up the new version the next time it opens online.
