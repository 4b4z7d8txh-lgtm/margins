// Runs before anything else: sets the theme so the first paint is right, and offers a way out if the
// app itself doesn't start (a half-finished update, for example). Your articles are never touched here.
(function () {
  var root = document.documentElement, saved = {};
  try { saved = JSON.parse(localStorage.getItem('margins.settings') || '{}') || {}; } catch (e) { /* first start */ }
  root.dataset.theme = /^(light|sepia|dark)$/.test(saved.theme) ? saved.theme : 'auto';

  var problem = '';
  addEventListener('error', function (e) { if (!window.captureReady) problem = problem || (e.message || (e.target && e.target.src) || ''); }, true);
  addEventListener('unhandledrejection', function (e) { if (!window.captureReady) problem = problem || String((e.reason && e.reason.message) || e.reason || ''); });

  function repair() {
    var jobs = [];
    if (window.caches) jobs.push(caches.keys().then(function (names) { return Promise.all(names.filter(function (n) { return n !== 'capture-images'; }).map(function (n) { return caches.delete(n); })); }));
    if (navigator.serviceWorker) jobs.push(navigator.serviceWorker.getRegistrations().then(function (all) { return Promise.all(all.map(function (r) { return r.unregister(); })); }));
    Promise.all(jobs).catch(function () {}).then(function () { location.reload(); });
  }
  setTimeout(function () {
    if (window.captureReady) return;
    var box = document.createElement('div'); box.className = 'empty';
    box.innerHTML = '<h2>Capture didn’t start</h2><p>Your saved articles are safe. Try again first. If that doesn’t help, “Repair” downloads the app itself once more.</p><div class="row"><button class="btn pri" type="button">Try again</button><button class="btn" type="button">Repair</button></div><p class="hint"></p>';
    box.querySelector('.hint').textContent = problem;
    var b = box.querySelectorAll('button'); b[0].onclick = function () { location.reload(); }; b[1].onclick = repair;
    var view = document.getElementById('view'); view.textContent = ''; view.appendChild(box);
  }, 9000);
})();
