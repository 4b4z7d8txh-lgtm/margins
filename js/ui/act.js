// Buttons say what they do with data-act="name"; the screens add their functions to `act`.

export const act = {};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const fn = act[el.dataset.act]; if (!fn) return;
  e.preventDefault(); fn(el, e);
});

// Open a screen, or draw it again when it is already open
export function go(hash) {
  if (location.hash === hash || (hash === '#/' && !location.hash)) dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}
// Back to where you came from; to the library when the app was opened right here
export function goBack(fallback = '#/') {
  if ((history.state?.n || 0) > 0) history.back(); else location.replace(fallback);
}
