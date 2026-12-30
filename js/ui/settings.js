// Settings: the relay, how notes are exported, how reading looks, and your data.

import { $, esc, plural, localDate, longDate } from '../util.js';
import { S, DEFAULTS, accept, saveSettings } from '../settings.js';
import * as store from '../store.js';
import { hasRelay, testRelay, asProblem, wakeRoutes } from '../net.js';
import { relayConnected, refreshOlder, refreshing, outdated, checkTranscriptions } from '../queue.js';
import { clearPictures, countPictures } from '../pictures.js';
import { copyText, deliver } from '../export.js';
import { explain } from '../problems.js';
import { icons, spinner, setBar, setTab, toast, ask, button } from './shell.js';
import { act } from './act.js';

const HOME = 'https://4b4z7d8txh-lgtm.github.io'; // where the relay in the repository expects the app to be
const REPO = 'https://github.com/4b4z7d8txh-lgtm/margins';
const DEPLOY = `https://deploy.workers.cloudflare.com/?url=${REPO}/tree/main/relay`;
let open = false, relay = { state: '' }, byHand = false;

/* ================= the screen ================= */
export function show([section] = []) {
  open = true; setTab('settings'); setBar({ title: 'Settings', hand: true, main: true });
  $('#view').innerHTML = `<div class="wrap">
    <h2 class="sec" id="s-relay">Relay</h2><div class="card" id="relay"></div>

    <h2 class="sec">Export</h2><div class="card">
      ${text('vault', 'Obsidian vault', 'Exactly as it is called in Obsidian', 'Leave empty to use the vault you opened last.')}
      ${text('folder', 'Folder in the vault', 'e.g. 9. Inbox')}
      ${text('tags', 'Tags on every note', 'reading, highlights', 'Separate them with commas.')}
      ${toggle('overwrite', 'Update the note when you send it again', 'Off: Obsidian keeps the old one and makes a second')}
      ${toggle('fullText', 'Include the full text', 'The whole article goes below your notes')}</div>

    <h2 class="sec">Reading</h2><div class="card">
      ${choice('theme', 'Theme', [['auto', 'Auto'], ['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark']])}
      ${choice('font', 'Font', [['serif', '<span style="font-family:var(--serif)">Serif</span>'], ['sans', 'Sans']])}
      <p class="f" id="szl">Text size <small id="szv">${S.size}</small></p>
      <div class="opts" role="group" aria-labelledby="szl"><button type="button" data-act="size" data-v="-1">A−<span class="vh"> smaller</span></button><button type="button" data-act="size" data-v="1" style="font-size:20px">A+<span class="vh"> larger</span></button></div>
      <p id="sample" style="font:${S.size}px/1.6 var(--rfont);margin:14px 0 6px">This is how an article looks.</p>
      ${toggle('images', 'Show pictures', 'And keep them for reading offline')}
      ${toggle('stamps', 'Show times in transcripts', 'Tap a time to open the video there')}</div>

    <h2 class="sec">Your library</h2><div class="card" id="data"></div>

    <h2 class="sec" id="s-keys">Optional keys</h2><div class="card">
      ${text('aaiKey', 'AssemblyAI, for podcasts', 'Paste your API key', 'Many podcasts publish no transcript. With your own key from assemblyai.com, Capture has those episodes transcribed there, with the speakers marked. AssemblyAI charges for it by the hour of audio.', true)}
      ${text('jinaKey', 'Jina Reader', 'jina_…', 'Only needed if you have no relay and often see “service is busy”. Free keys come from jina.ai.', true)}</div>

    <p class="hint" style="margin:28px 0 20px">Your articles and notes stay on this device. To download an article, Capture passes its link to your relay, or to free services (Jina Reader, AllOrigins, CodeTabs) when you have none. <a href="${REPO}#readme" target="_blank" rel="noopener noreferrer">How it works</a> · <a href="#" data-act="reload">Reload the app</a></p></div>`;
  drawRelay(); drawData();
  if (relay.state !== 'ok') checkRelay();
  if (section) $('#s-' + section)?.scrollIntoView();
}
export function leave() { open = false; }
export function changed() { if (open) drawData(); }

const text = (key, label, hint, help = '', secret = false) => `<label class="f" for="i-${key}">${label}</label>
  <input class="in" id="i-${key}" data-set="${key}" value="${esc(S[key])}" placeholder="${esc(hint)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"${secret ? ' type="password"' : ''}${help ? ` aria-describedby="h-${key}"` : ''}>${help ? `<p class="hint" id="h-${key}">${help}</p>` : ''}`;
const toggle = (key, label, help = '') => `<label class="switch"><span>${label}${help ? `<small>${help}</small>` : ''}</span><input type="checkbox" role="switch" data-set="${key}"${S[key] ? ' checked' : ''}></label>`;
const choice = (key, label, list) => `<p class="f" id="l-${key}">${label}</p><div class="opts" role="group" aria-labelledby="l-${key}">${list.map(([v, name]) => `<button type="button" data-act="choose" data-k="${key}" data-v="${v}" aria-pressed="${S[key] === v}">${name}</button>`).join('')}</div>`;

$('#view').addEventListener('change', e => {
  const el = e.target, key = el.dataset.set; if (!key || !open) return;
  saveSettings({ [key]: el.type === 'checkbox' ? el.checked : el.value.trim() });
  if (el.type !== 'checkbox') toast('Saved', { ms: 1400 });
  if (key === 'aaiKey') checkTranscriptions();
  if (key === 'jinaKey') wakeRoutes();
});

/* ================= the relay ================= */
async function checkRelay() {
  if (!hasRelay()) { relay = { state: '' }; return drawRelay(); }
  relay = { state: 'checking' }; drawRelay();
  try { const r = await testRelay(S.ytRelay); relay = { state: r.version >= 2 ? 'ok' : 'old' }; }
  catch (e) { relay = { state: 'bad', code: asProblem(e).code }; }
  drawRelay();
}
function drawRelay() {
  const box = $('#relay'); if (!open || !box || box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  const badge = { checking: `<span class="badge2">${spinner}Checking…</span>`, ok: `<span class="badge2 ok">${icons.check}Connected</span>`, old: `<span class="badge2 bad">${icons.warn}Needs an update</span>`, bad: `<span class="badge2 bad">${icons.warn}Not working</span>` }[relay.state];
  const waiting = store.articles().filter(a => a.status === 'waiting' && !a.deletedAt).length;
  if (!hasRelay()) {
    box.innerHTML = `<p class="lead"><b>Set this up once for YouTube</b>YouTube gives transcripts to apps, not to websites, and Capture is a website. A small relay of your own solves that. It runs on a free Cloudflare account, only answers you, and makes saving articles more reliable too.${waiting ? ` ${plural(waiting, 'video')} in your library will be filled in as soon as it is connected.` : ''}</p>${steps()}`;
    return;
  }
  const trouble = relay.state === 'bad' ? `<p class="err" role="alert">${esc(why(relay.code))}</p>` : '';
  box.innerHTML = `<p style="margin:0 0 8px">${badge || ''}</p><p class="lead" style="overflow-wrap:anywhere">${esc(S.ytRelay.replace(/^https?:\/\//, ''))}</p>${trouble}
    ${relay.state === 'ok' ? '<p class="hint">Transcripts and articles come through your own relay.</p>' : ''}
    ${relay.state === 'old' ? `<p class="hint">It works for some videos, but YouTube changed how it gives out transcripts. In Cloudflare, open your Worker, tap <b>Edit code</b>, replace everything with the new code, and deploy.</p><div class="row" style="margin-top:12px">${button('copyRelay', 'Copy the new code', { cls: 'pri', icon: icons.copy })}${button('testRelay', 'I did, check again')}</div>` : ''}
    <div class="qa" style="margin:8px 0 -8px -10px">${relay.state === 'ok' || relay.state === 'bad' ? '<button type="button" data-act="testRelay">Check again</button>' : ''}<button type="button" data-act="changeRelay">Change</button><button type="button" data-act="copyRelay">Copy relay code</button></div>`;
}
function steps(value = '') {
  const oneTap = location.origin === HOME && !byHand;
  const deploy = oneTap ? `<li><b>Deploy the relay.</b> Cloudflare asks you to sign in (or make a free account) and to connect GitHub, then does the rest.<br><a class="btn pri" href="${DEPLOY}" target="_blank" rel="noopener noreferrer">${icons.open}<span>Deploy to Cloudflare</span></a>
      <button type="button" class="btn" data-act="byHand">Without GitHub</button></li>`
    : `<li><b>Copy the relay's code.</b><br>${button('copyRelay', 'Copy relay code', { cls: 'pri', icon: icons.copy })}</li>
      <li><b>Make a Worker.</b> Sign in to Cloudflare or make a free account. Under <b>Workers &amp; Pages</b>, create a Worker from the “Hello World” example and deploy it.<br><a class="btn" href="https://dash.cloudflare.com/?to=/:account/workers-and-pages" target="_blank" rel="noopener noreferrer">${icons.open}<span>Open Cloudflare</span></a></li>
      <li><b>Put the code in.</b> Tap <b>Edit code</b>, delete what is there, paste, and tap <b>Deploy</b>.</li>`;
  return `<ol class="numbered">${deploy}<li><b>Paste its address.</b> Cloudflare shows it after deploying. It ends in workers.dev.
      <label class="f" for="ra" style="margin-top:10px">Relay address</label><input class="in" id="ra" value="${esc(value)}" inputmode="url" placeholder="https://….workers.dev" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go">
      <p class="err" id="re" role="alert"></p>${button('connectRelay', 'Connect', { cls: 'pri', attrs: 'id="rc"' })}</li></ol>`;
}
const why = code => (code === 'relay-down' ? 'Nothing answers there. Check the address for typos, or try again in a moment.' : explain(code).text);
async function connect() {
  const input = $('#ra'), b = $('#rc'), address = input.value.trim(), say = t => { const e = $('#re'); if (e) e.textContent = t; }; if (!address) { say("Paste your relay's address first."); return input.focus(); }
  say(''); b.disabled = true; b.innerHTML = `${spinner}<span>Checking…</span>`;
  try {
    const r = await testRelay(/^https?:/i.test(address) ? address : 'https://' + address);
    input.blur(); saveSettings({ ytRelay: r.address }); relay = { state: r.version >= 2 ? 'ok' : 'old' };
    const n = await relayConnected(); drawRelay(); toast(n ? `Connected. Downloading ${plural(n, 'article')} now.` : 'Your relay is connected', { ms: 4000 });
  } catch (e) { say(why(asProblem(e).code)); b.disabled = false; b.innerHTML = '<span>Connect</span>'; }
}
$('#view').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'ra') { e.preventDefault(); connect(); } });
$('#view').addEventListener('paste', e => { if (e.target.id === 'ra') setTimeout(() => { if (/^https:\/\/\S+\.\S+$/.test(e.target.value.trim())) connect(); }); });

/* ================= your data ================= */
async function drawData() {
  const box = $('#data'), list = store.articles(), live = list.filter(a => !a.deletedAt), old = live.filter(a => outdated(a) && !a.refresh).length, left = refreshing();
  const [{ persisted, usage }, pictures] = await Promise.all([store.storageInfo(), countPictures()]); if (!open || !box.isConnected) return;
  const days = S.lastBackup ? Math.floor((Date.now() - S.lastBackup) / 864e5) : 0;
  const html = `<p class="lead"><b>${plural(live.length, 'article')}</b>${usage > 1e6 ? `${Math.round(usage / 1e6).toLocaleString()} MB on this device${persisted ? ', protected from being cleaned up' : ''}.` : 'Kept on this device only.'}</p>
    <p class="hint">${S.lastBackup ? `Last backup: ${days < 1 ? 'today' : days === 1 ? 'yesterday' : longDate(localDate(S.lastBackup))}.` : 'You have no backup yet. If this device is lost, so are your notes.'}</p>
    <div class="row" style="margin-top:12px">${button('backup', 'Back up', { cls: list.length && (!S.lastBackup || days > 30) ? 'pri' : '', icon: icons.download })}${button('restoreFile', 'Restore', { icon: icons.restore })}</div>
    ${left ? `<p class="hint" style="margin-top:16px">${spinner} Getting better copies of older articles. ${plural(left, 'article')} to go.</p>`
      : old ? `<p class="hint" style="margin-top:16px">${plural(old, 'article')} from an earlier version of Capture may lack pictures or include comments. Your highlights stay when you download them again.</p><div class="row" style="margin-top:8px">${button('refreshAll', 'Download them again', { icon: icons.refresh })}</div>` : ''}
    ${pictures ? `<div class="qa" style="margin:10px 0 -8px -10px"><button type="button" data-act="clearPictures">Clear ${plural(pictures, 'saved picture')}</button></div>` : ''}
    <input id="rf" type="file" accept=".json,application/json" hidden>`;
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
}
async function restore(file) {
  try {
    const r = await store.restoreBackup(await file.text());
    // settings only fill in what isn't set here
    const saved = accept(r.settings || {}), mine = {}; for (const k in saved) if (S[k] === DEFAULTS[k]) mine[k] = saved[k];
    delete mine.lastBackup; saveSettings(mine);
    show(); toast([r.added && `${plural(r.added, 'article')} restored`, r.merged && `${plural(r.merged, 'article')} completed`].filter(Boolean).join(', ') || 'Everything in this backup is already here', { ms: 5000 });
  } catch (e) { console.warn(e); toast(/not a Capture backup/.test(e.message) ? e.message : "Couldn't restore this backup.", { ms: 5000 }); }
}
$('#view').addEventListener('change', e => { if (e.target.id === 'rf' && e.target.files[0]) { const f = e.target.files[0]; e.target.value = ''; restore(f); } });

Object.assign(act, {
  choose(el) { saveSettings({ [el.dataset.k]: el.dataset.v }); el.parentNode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el)); },
  size(el) { saveSettings({ size: Math.min(28, Math.max(14, S.size + +el.dataset.v)) }); $('#szv').textContent = S.size; $('#sample').style.fontSize = S.size + 'px'; },
  byHand: () => { byHand = true; drawRelay(); },
  connectRelay: () => connect(), testRelay: () => checkRelay(),
  changeRelay: () => { $('#relay').innerHTML = `<p class="lead"><b>Use another relay</b></p>${steps(S.ytRelay)}<div class="qa" style="margin:6px 0 -8px -10px"><button type="button" data-act="keepRelay">Keep the current one</button><button type="button" data-act="dropRelay">Disconnect</button></div>`; },
  keepRelay: () => drawRelay(),
  dropRelay: async () => { if (await ask({ title: 'Disconnect the relay?', text: 'New YouTube videos will wait until you connect one again.', yes: 'Disconnect' })) { saveSettings({ ytRelay: '' }); relay = { state: '' }; drawRelay(); } },
  // this copy of the app may live at another address, and the relay only answers the ones it knows
  copyRelay: async () => {
    const code = fetch('relay/worker.js').then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }).then(t => (location.hostname === 'localhost' ? t : t.replace(/const APP_ORIGINS = \[[^\]]*\];/, `const APP_ORIGINS = ['${location.origin}'];`)));
    let ok = false;
    // iPhones only allow copying right after a tap, so the promise itself goes on the clipboard
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': code.then(t => new Blob([t], { type: 'text/plain' })) })]); ok = true; }
    catch { ok = await code.then(copyText).catch(() => false); }
    toast(ok ? 'Relay code copied' : "Couldn't copy the code. Check that you are online and try again.", { ms: 3500 });
  },
  backup: async el => {
    el.disabled = true;
    try {
      const how = await deliver([{ name: `capture-backup-${localDate()}.json`, text: await store.makeBackup({ ...S }) }], { type: 'application/json' });
      if (how !== 'cancelled') { saveSettings({ lastBackup: Date.now() }); toast(how === 'shared' ? 'Backup made' : 'Backup saved to your downloads', { ms: 4000 }); }
    } catch (e) { console.error(e); toast("Couldn't make a backup.", { ms: 4000 }); }
    el.disabled = false; if (open) drawData();
  },
  restoreFile: () => $('#rf').click(),
  refreshAll: async () => { const n = await refreshOlder(); drawData(); toast(`Downloading ${plural(n, 'article')} again, a few at a time`, { ms: 4000 }); },
  clearPictures: async () => { if (await ask({ title: 'Clear saved pictures?', text: 'They download again when you open an article online.', yes: 'Clear' })) { await clearPictures(); drawData(); toast('Pictures cleared'); } },
  reload: () => location.reload()
});
