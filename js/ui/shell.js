// The frame around every screen: top bar, tabs, messages, the bottom sheet and questions.

import { $, $$, esc } from '../util.js';

const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d.split('|').map(p => (p[0] === '<' ? p : `<path d="${p}"/>`)).join('')}</svg>`;
export const icons = {
  back: svg('M15 5l-7 7 7 7'),
  plus: svg('M12 5v14M5 12h14'),
  close: svg('M6 6l12 12M18 6L6 18'),
  star: svg('M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z'),
  archive: svg('M3 5h18v4H3zM5 9v10h14V9M10 13h4'),
  unarchive: svg('M3 5h18v4H3zM5 9v10h14V9M12 18v-6M9.5 14.5L12 12l2.5 2.5'),
  notes: svg('M4 20h7M14.5 4.5l5 5L10 19H5v-5z'),
  restore: svg('M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5'),
  more: svg('<circle cx="5" cy="12" r="1.4"/>|<circle cx="12" cy="12" r="1.4"/>|<circle cx="19" cy="12" r="1.4"/>'),
  sort: svg('M7 5v14M4 16l3 3 3-3M13 6h8M13 11h6M13 16h4'),
  search: svg('<circle cx="11" cy="11" r="6.5"/>|M16 16l4.5 4.5'),
  share: svg('M12 15V4M8 7.5L12 3.5l4 4M6 11H5v9h14v-9h-1'),
  idea: svg('M9 18h6M10 21h4M8.5 15c-1.6-1.2-2.7-3-2.7-5.2a6.2 6.2 0 0 1 12.4 0c0 2.2-1.1 4-2.7 5.2z'),
  warn: svg('M12 4l9 16H3zM12 10v4.5M12 17.3v.2'),
  play: svg('M8 5.5v13l10.5-6.5z'),
  mic: svg('M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3'),
  check: svg('M5 12.5l4.5 4.5L19 7.5'),
  open: svg('M13 5h6v6M19 5l-8.5 8.5M17 14v5H5V7h5'),
  trash: svg('M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5'),
  edit: svg('M14.5 5.5l4 4L8 20H4v-4z'),
  copy: svg('M9 9h11v11H9zM5 15H4V4h11v1'),
  download: svg('M12 4v11M8 11.5l4 4 4-4M5 20h14'),
  refresh: svg('M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5')
};
// The app icon's framed "C.", drawn in the text colour so it follows the theme
export const BRAND = '<svg class="brandmark" viewBox="108 108 296 296" role="img" aria-label="Capture"><path fill="none" stroke="currentColor" stroke-width="24" stroke-linecap="round" stroke-linejoin="round" d="M126 178Q123 146 130 129Q156 123 178 127M334 128Q361 122 384 129Q389 156 386 178M386 334Q389 361 383 384Q356 389 334 386M178 385Q151 389 128 383Q123 356 127 334"/><text x="157" y="336" font-size="250" fill="currentColor">C.</text></svg>';
export const spinner = '<span class="spin" aria-hidden="true"></span>';

/* ================= top bar and tabs ================= */
// `main`: this title is the page's heading (screens that show an article have its title for that)
export function setBar({ left = '', title = '', right = '', hand = false, main = false } = {}) {
  $('#barLeft').innerHTML = left; $('#barRight').innerHTML = right;
  const t = $('#barTitle'); t.className = hand ? 'hand' : '';
  if (main) { t.setAttribute('role', 'heading'); t.setAttribute('aria-level', '1'); } else { t.removeAttribute('role'); t.removeAttribute('aria-level'); }
  if (title === BRAND) { t.className = 'brand'; t.innerHTML = BRAND; } else t.textContent = title;
}
export function setTab(name) {
  for (const a of $$('#tabs a')) {
    const on = a.dataset.tab === name; a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

/* ================= messages ================= */
let toastTimer = 0;
export function toast(text, { ms = 2600, action = null } = {}) {
  const t = $('#toast'); clearTimeout(toastTimer);
  t.replaceChildren(Object.assign(document.createElement('span'), { textContent: text }));
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { hideToast(); action.run(); }; t.append(b);
  }
  // a message must be seen while a sheet is open too, so it goes on top of everything each time
  try { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); } catch {}
  t.classList.toggle('act', !!action); t.classList.add('show');
  toastTimer = setTimeout(hideToast, action ? Math.max(ms, 6000) : ms);
}
export function hideToast() {
  const t = $('#toast'); clearTimeout(toastTimer); t.classList.remove('show');
  toastTimer = setTimeout(() => { try { t.hidePopover(); } catch {} }, 250);
}

/* ================= the bottom sheet ================= */
const sheet = $('#sheet'), panel = $('#sheetBody');
let closing = null;
// `closed` runs however the sheet is closed, so that typed text is never lost
export function openSheet(html, { closed = null, label = '' } = {}) {
  finishSheet(); hideToast();
  panel.innerHTML = html; closing = closed;
  const h = $('h2', panel);
  if (h) { h.id = 'sheetTitle'; h.tabIndex = -1; sheet.setAttribute('aria-labelledby', 'sheetTitle'); sheet.removeAttribute('aria-label'); }
  else { sheet.removeAttribute('aria-labelledby'); sheet.setAttribute('aria-label', label); }
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0; ($('[autofocus]', panel) || h)?.focus({ preventScroll: true });
  return panel;
}
export function closeSheet() { if (sheet.open) { sheet.close(); finishSheet(); } }
function finishSheet() { const fn = closing; closing = null; try { fn?.(); } catch (e) { console.error(e); } }
// the browser reports a closed sheet a moment later, when the next one may be open already
sheet.addEventListener('close', () => { if (sheet.open) return; finishSheet(); panel.replaceChildren(); });
const outside = (box, e) => { const r = box.getBoundingClientRect(); return e.target === box && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right); };
sheet.addEventListener('click', e => { if (outside(sheet, e)) closeSheet(); });

{ // pull the sheet down to close it
  let from = null, dy = 0; const grab = $('#sheetGrab');
  grab.addEventListener('pointerdown', e => { from = e.clientY; dy = 0; grab.setPointerCapture(e.pointerId); sheet.style.transition = 'none'; });
  grab.addEventListener('pointermove', e => { if (from === null) return; dy = Math.max(0, e.clientY - from); sheet.style.transform = `translateY(${dy}px)`; });
  const end = () => { if (from === null) return; from = null; sheet.style.transition = ''; sheet.style.transform = ''; if (dy > 90) closeSheet(); };
  grab.addEventListener('pointerup', end); grab.addEventListener('pointercancel', end);
  grab.addEventListener('click', () => { if (dy < 4) closeSheet(); });
}

/* ================= yes or no ================= */
export function ask({ title, text = '', yes = 'OK', no = 'Cancel', danger = false }) {
  const box = $('#ask'), y = $('#askYes'), n = $('#askNo');
  $('#askTitle').textContent = title; $('#askText').textContent = text; $('#askText').hidden = !text;
  y.textContent = yes; y.className = 'btn ' + (danger ? 'fill-danger' : 'pri'); n.textContent = no;
  return new Promise(resolve => {
    let answer = false;
    y.onclick = () => { answer = true; box.close(); };
    n.onclick = () => box.close();
    box.onclick = e => { if (outside(box, e)) box.close(); };
    box.onclose = () => resolve(answer);
    box.showModal(); n.focus();
  });
}

/* ================= one picture, full screen ================= */
export function showPicture(img, caption = '') {
  const box = $('#viewer'), big = $('#viewerImg');
  big.src = img.currentSrc || img.src; big.alt = img.alt; $('#viewerCap').textContent = caption;
  big.classList.remove('zoom'); box.showModal(); $('#viewerClose').focus();
}
{
  const box = $('#viewer'), big = $('#viewerImg'), stage = $('#viewerStage');
  $('#viewerClose').onclick = () => box.close();
  stage.onclick = e => {
    if (e.target !== big) return box.close();
    if (!big.classList.toggle('zoom')) return;
    stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) * (e.clientX / innerWidth);
    stage.scrollTop = (stage.scrollHeight - stage.clientHeight) * (e.clientY / innerHeight);
  };
  box.addEventListener('close', () => big.removeAttribute('src'));
}

/* ================= keyboard ================= */
// An iPhone's keyboard covers fixed elements. --kb is its height, and the sheet moves up by it.
if (window.visualViewport) {
  const v = window.visualViewport;
  const fit = () => {
    const kb = Math.round(document.documentElement.clientHeight - v.height * v.scale - v.offsetTop);
    document.documentElement.style.setProperty('--kb', (v.scale > 1.05 || kb < 60 ? 0 : kb) + 'px');
  };
  v.addEventListener('resize', fit); v.addEventListener('scroll', fit);
}

/* ================= small pieces ================= */
export const button = (act, label, { icon = '', cls = '', attrs = '' } = {}) =>
  `<button type="button" class="btn ${cls}" data-act="${act}" ${attrs}>${icon}<span>${esc(label)}</span></button>`;
export const iconButton = (act, label, icon, { cls = '', attrs = '' } = {}) =>
  `<button type="button" class="ib ${cls}" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}" ${attrs}>${icon}</button>`;
export function autoGrow(t) {
  const fit = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
  t.addEventListener('input', fit); t.addEventListener('grow', fit); fit();
}
