// Library rows by touch: swipe left to delete, hold for options. Tuned on an iPhone, so change with care.

import { $ } from '../util.js';

const OPEN = 88; // width of the revealed Delete button
let li = null, sx = 0, sy = 0, dx = 0, mode = '', timer = 0, openLi = null, swallow = false;
let does = { remove() {}, menu() {} }, waiting = null;

export const gesture = {
  on(actions) { does = actions; },
  // Redrawing the list under a moving finger would break the swipe, so that waits until it is over
  after(fn) { if (li) waiting = fn; else { if (openLi && !openLi.isConnected) openLi = null; fn(); } }
};
const settle = () => { const fn = waiting; waiting = null; fn?.(); };

const setX = (el, x, anim) => {
  const slide = $('.slide', el), del = $('.swdel', el); if (!slide) return;
  slide.style.transition = anim ? 'transform .2s ease' : 'none'; slide.style.transform = x ? `translateX(${x}px)` : '';
  if (del) { del.style.transition = anim ? 'width .2s ease' : 'none'; del.style.width = -x > OPEN ? -x + 'px' : ''; } // the red button fills the gap
};
const fullAt = el => el.offsetWidth * 0.5; // swipe past half the row and let go to delete straight away
const closeOpen = () => { if (openLi) { setX(openLi, 0, true); openLi.classList.remove('open'); openLi = null; } };
const view = $('#view');

view.addEventListener('touchstart', e => {
  swallow = false; // whatever came before, this is a new touch
  const t = e.target.closest('.item'); if (!t || e.touches.length > 1) return;
  if (openLi && !openLi.isConnected) openLi = null;
  if (openLi && openLi !== t) closeOpen();
  li = t; sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; mode = '';
  if (!e.target.closest('.swdel')) timer = setTimeout(() => { mode = 'long'; swallow = true; navigator.vibrate?.(12); closeOpen(); does.menu(li.dataset.id); }, 500);
}, { passive: true });
view.addEventListener('touchmove', e => {
  if (!li || mode === 'long') return;
  const x = e.touches[0].clientX - sx, y = e.touches[0].clientY - sy;
  if (!mode && (Math.abs(x) > 8 || Math.abs(y) > 8)) { clearTimeout(timer); mode = Math.abs(x) > Math.abs(y) * 1.2 ? 'swipe' : 'scroll'; }
  if (mode !== 'swipe') return;
  e.preventDefault();
  dx = Math.min(0, (li === openLi ? -OPEN : 0) + x);
  const full = -dx > fullAt(li);
  if (full !== li.classList.contains('full')) { li.classList.toggle('full', full); if (full) navigator.vibrate?.(10); }
  setX(li, dx, false);
}, { passive: false });
const end = e => {
  clearTimeout(timer);
  // stop the tap the browser would send after a swipe or long press (it would land on the menu)
  if (li && (mode === 'long' || mode === 'swipe') && e.cancelable) e.preventDefault();
  if (li && mode === 'swipe') {
    swallow = true; li.classList.remove('full');
    if (-dx > fullAt(li)) { // full swipe: slide the row away and delete it
      const id = li.dataset.id, el = li; setX(el, -el.offsetWidth, true); if (openLi === el) openLi = null;
      setTimeout(() => { does.remove(id, () => {}); setTimeout(() => { if (el.isConnected) setX(el, 0, true); }, 400); }, 180);
    } else if (dx < -OPEN / 2) { setX(li, -OPEN, true); li.classList.add('open'); openLi = li; }
    else { setX(li, 0, true); li.classList.remove('open'); if (openLi === li) openLi = null; }
  }
  li = null; mode = ''; settle();
};
view.addEventListener('touchend', end, { passive: false }); view.addEventListener('touchcancel', end);
// a tap on an open row closes it; taps after a swipe or long press are ignored
view.addEventListener('click', e => {
  if (openLi && !openLi.isConnected) openLi = null; // the list was drawn again
  if (swallow) { swallow = false; if (!e.target.closest('.swdel')) { e.preventDefault(); e.stopPropagation(); return; } }
  if (openLi && !e.target.closest('.swdel')) { e.preventDefault(); e.stopPropagation(); closeOpen(); }
}, true);
// right-click on a computer, or a long press in browsers that report one
view.addEventListener('contextmenu', e => {
  const t = e.target.closest('.item'); if (!t) return;
  e.preventDefault(); if (mode !== 'long' && !swallow) does.menu(t.dataset.id);
});
addEventListener('hashchange', () => { openLi = null; });
