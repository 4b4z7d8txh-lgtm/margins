// Every way saving can go wrong, in plain words: `short` for the list, the rest for the article's page.
// `actions` are the buttons offered: retry, paste, open (the original), relay (set it up), key (settings).

const own = "Your own relay gets past this more often than the free services do.";
const TEXT = {
  offline: ['Waiting for internet', "You're offline", 'It downloads by itself as soon as you are back online.', ['retry']],
  timeout: ['Took too long', 'The page took too long', 'The website answered too slowly. It is worth trying again.', ['retry', 'paste', 'open']],
  unreachable: ["Couldn't download", "Couldn't get this page", "The website didn't let Capture read it, or the free download services are down right now.", ['retry', 'paste', 'open'], own],
  busy: ['Service is busy', 'The free download service is busy', 'Too many people are using it at the moment. Capture tries again by itself.', ['retry', 'paste', 'open'], own],
  gone: ['Page not found', 'This page is gone', 'The website says there is nothing at this address. Check the link, or open the original.', ['open', 'retry']],
  blocked: ['Blocked by the site', 'This site turns apps away', 'It wants to see a person in a browser. Open the original, copy the article, then paste it here.', ['open', 'paste', 'retry'], own],
  empty: ['No article found', 'No article on this page', "The page has little text of its own, or shows it only to signed-in readers. If you can see it, copy it and paste it here.", ['open', 'paste', 'retry']],
  paywall: ['For subscribers only', 'This post is for paying subscribers', 'Open the original where you are signed in, copy the text, then paste it here.', ['open', 'paste']],
  preview: ['Only a preview', 'Only a preview is public', 'The rest is for subscribers.', ['open', 'paste']],
  type: ['Not a web page', 'This is a file, not a page', 'Capture can read web pages and most PDFs, but not this kind of file.', ['open', 'paste']],
  full: ['Device is full', 'This device is out of space', 'There was no room to keep this article. Make room, or delete articles you no longer need, then try again.', ['retry']],
  'reader-key': ['Jina key not accepted', "Your Jina key doesn't work", 'It may be used up or mistyped. Change it or clear it in Settings, then try again.', ['key', 'retry']],

  'relay-needed': ['Needs your relay', 'One step left for YouTube', "YouTube only hands transcripts to its own site and apps. A small relay of your own, free and set up once, fetches them for you. This video is filled in by itself as soon as the relay is connected.", ['relay', 'retry', 'paste']],
  'relay-down': ["Relay didn't answer", "Your relay didn't answer", 'Check its address in Settings, or try again in a moment.', ['retry', 'relay']],
  'relay-refused': ['Relay refused', 'Your relay only serves another address', 'It was made for a copy of Capture at a different web address. Copy the relay code again from Settings and deploy it again.', ['relay']],
  'relay-old': ['Relay needs an update', 'Your relay is an older version', 'Update it once from Settings: copy the new code, paste it over the old, deploy.', ['relay', 'retry', 'paste']],

  'no-transcript': ['No transcript', 'This video has no transcript', 'YouTube has no captions for it, so there is nothing to save. New videos often get them within a few hours.', ['retry', 'open']],
  'video-gone': ['Video not found', 'This video is gone', 'YouTube says it does not exist any more. Check the link.', ['open']],
  'youtube-other': ['Not a video', 'This is not a single video', 'Channels, playlists and searches have no transcript. Open one video and save its link.', ['open']],
  'podcast-show': ['Not an episode', 'This link is for a whole show', "In Apple Podcasts, open the episode, tap ••• and copy the episode's link.", ['open']],
  'podcast-feed': ['No public feed', "This show's feed can't be read", 'Some shows are only available inside one app, so there is no transcript to fetch.', ['open', 'retry', 'paste']],
  'podcast-episode': ['Episode not found', "This episode isn't in the show's feed", 'Older episodes are sometimes taken out of the feed.', ['open', 'retry', 'paste']],
  'podcast-transcript': ['No transcript', 'This show publishes no transcript', 'Capture can have episodes transcribed by AssemblyAI if you add your own key in Settings.', ['key', 'open', 'paste']],
  spotify: ['Episode not found', "Spotify didn't say which episode this is", 'Try the link from Apple Podcasts instead.', ['open', 'retry']],
  aai: ['Transcription failed', "The episode couldn't be transcribed", 'AssemblyAI could not process its audio.', ['retry', 'open', 'paste']],
  'aai-key': ['AssemblyAI key not accepted', "Your AssemblyAI key doesn't work", 'Check it in Settings, then try again.', ['key', 'retry']],

  // while connecting a relay
  'relay-address': ['', '', 'Enter the whole address. It starts with https:// and ends in workers.dev, unless you gave it a domain of its own.'],
  'relay-dashboard': ['', '', "That is the address of Cloudflare's own page. The relay's address is shown at the top of the Worker's page after deploying, and ends in workers.dev."],
  'relay-not': ['', '', "Something answers there, but it isn't Capture's relay. Check that the relay code was pasted and deployed."]
};
export function explain(code, { relay = true } = {}) {
  const [short, title, text, actions = ['retry'], extra = ''] = TEXT[code] || TEXT.unreachable;
  return { code, short, title, text: extra && !relay ? `${text} ${extra}` : text, actions: extra && !relay && !actions.includes('relay') ? [...actions, 'relay'] : actions };
}
