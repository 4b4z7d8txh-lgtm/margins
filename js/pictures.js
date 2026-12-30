// Pictures of saved articles, kept for reading offline. The service worker (sw.js) hands them out.

import { S } from './settings.js';
import { articles, get, getBody, remove, update } from './store.js';

const CACHE = 'capture-images', MOST = 80;
const ACCEPT = { Accept: 'image/avif,image/webp,image/*;q=0.9,*/*;q=0.5' };
const works = () => typeof caches !== 'undefined' && S.images && !navigator.connection?.saveData;

async function fetchPicture(url) {
  const ask = { credentials: 'omit', referrerPolicy: 'no-referrer', headers: ACCEPT };
  try { const r = await fetch(url, { ...ask, mode: 'cors' }); if (r.ok) return r; } catch {}
  return fetch(url, { ...ask, mode: 'no-cors' }); // can be shown, but not looked into
}

const busy = new Set();
export async function keepPictures(id) {
  if (!works() || busy.has(id) || navigator.onLine === false) return;
  busy.add(id);
  try {
    const a = get(id), { images = [] } = await getBody(id), cache = await caches.open(CACHE);
    const list = [...new Set([a?.thumb, ...images].filter(u => /^https:/.test(u || '')))].slice(0, MOST);
    const work = async () => {
      for (let url; (url = list.shift());) {
        try { if (!(await cache.match(url, { ignoreVary: true }))) await cache.put(url, await fetchPicture(url)); }
        catch (e) { if (e?.name === 'QuotaExceededError') { list.length = 0; console.warn('No room for more pictures'); } }
      }
    };
    await Promise.all([work(), work(), work()]);
    await makeSmall(id, cache);
  } catch (e) { console.warn('pictures', e); }
  finally { busy.delete(id); }
}

// The list shows its own small version of the cover, so scrolling never has to handle full-size photos
const SIDE = 276;
async function makeSmall(id, cache) {
  const a = get(id); if (!a?.thumb || a.small?.of === a.thumb) return;
  const r = await cache.match(a.thumb, { ignoreVary: true }); if (!r || r.type === 'opaque') return;
  try {
    const img = await createImageBitmap(await r.blob()), side = Math.min(img.width, img.height); if (side < 40) return;
    const c = document.createElement('canvas'), pen = c.getContext('2d'); c.width = c.height = Math.min(SIDE, side);
    pen.fillStyle = '#fff'; pen.fillRect(0, 0, c.width, c.height); pen.imageSmoothingQuality = 'high';
    pen.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, c.width, c.height); img.close();
    await update(id, { small: { of: a.thumb, src: c.toDataURL('image/jpeg', 0.75) } });
  } catch { /* a format this device can't read: the cover itself is shown */ }
}

// Delete articles for good, with the pictures no other article uses
export async function deleteForGood(ids) {
  const going = new Set(ids), urls = new Set();
  for (const id of ids) { const b = await getBody(id).catch(() => null); [get(id)?.thumb, ...(b?.images || [])].forEach(u => u && urls.add(u)); }
  await remove(ids);
  if (!urls.size || typeof caches === 'undefined') return;
  for (const a of articles()) if (!going.has(a.id)) urls.delete(a.thumb);
  const cache = await caches.open(CACHE);
  await Promise.all([...urls].map(u => cache.delete(u, { ignoreVary: true })));
}
export const clearPictures = () => (typeof caches === 'undefined' ? null : caches.delete(CACHE));
export async function countPictures() { try { return (await (await caches.open(CACHE)).keys()).length; } catch { return 0; } }
