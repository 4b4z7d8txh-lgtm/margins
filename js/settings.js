// Everything the user can set, kept in localStorage. The storage key keeps the app's first name, so
// settings survive every rename.

const KEY = 'margins.settings';
export const DEFAULTS = {
  theme: 'auto', font: 'serif', size: 19, images: true, stamps: true,
  vault: '', folder: '9. Inbox', tags: 'reading, highlights', overwrite: true, fullText: false,
  sort: 'new',
  ytRelay: '',   // address of the user's own relay (relay/worker.js); the key dates from when it only did YouTube
  jinaKey: '', aaiKey: '',
  lastBackup: 0
};

const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
export const S = { ...DEFAULTS, ...accept(read()) };

// Only known settings of the right type, so an old or edited backup can't break anything
export function accept(saved) {
  const out = {};
  for (const k of Object.keys(DEFAULTS)) if (saved && typeof saved[k] === typeof DEFAULTS[k]) out[k] = saved[k];
  return out;
}

export function saveSettings(changes = {}) {
  Object.assign(S, changes);
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {}
  applyLook();
}

const PAPER = { light: '#f6f1e7', sepia: '#f4ecd8', dark: '#161514' };
export function applyLook() {
  const root = document.documentElement;
  root.dataset.theme = S.theme;
  root.dataset.stamps = S.stamps ? 'on' : 'off';
  root.dataset.images = S.images ? 'on' : 'off';
  root.style.setProperty('--rsize', S.size + 'px');
  root.style.setProperty('--rfont', S.font === 'sans' ? 'var(--sans)' : 'var(--serif)');
  // keep the iPhone's status bar in step with the chosen theme ("auto" keeps the page's two light/dark tags)
  const fixed = PAPER[S.theme];
  document.querySelectorAll('meta[name=theme-color]').forEach(m => {
    m.dataset.media ??= m.getAttribute('media') || '';
    m.dataset.color ??= m.content;
    m.content = fixed || m.dataset.color;
    if (fixed) m.removeAttribute('media'); else if (m.dataset.media) m.setAttribute('media', m.dataset.media);
  });
}
