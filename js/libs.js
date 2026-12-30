// The libraries in vendor/ are only needed when something is being saved, so they load on first use.
const LIBS = {
  purify: ['purify.js', () => window.DOMPurify],
  marked: ['marked.js', () => window.marked],
  readability: ['readability.js', () => window.Readability],
  defuddle: ['defuddle.js', () => window.Defuddle?.default || window.Defuddle]
};
const loading = {};

export function lib(name) {
  return loading[name] ??= new Promise((resolve, reject) => {
    const [file, get] = LIBS[name];
    if (get()) return resolve(get());
    const s = document.createElement('script');
    s.src = new URL('../vendor/' + file, import.meta.url).href;
    s.onload = () => (get() ? resolve(get()) : reject(new Error(file + ' did not start')));
    s.onerror = () => { s.remove(); delete loading[name]; reject(new Error('Could not load ' + file)); };
    document.head.append(s);
  });
}
