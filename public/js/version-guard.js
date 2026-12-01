/* Penjaga versi aset (CSP-safe, berkas eksternal).
   Masalah nyata di ponsel: setelah deploy, perangkat yang sudah pernah membuka
   situs (apalagi PWA terpasang) masih menjalankan bundle lama dari cache /
   service worker, sehingga perbaikan tidak pernah terlihat — chart tetap kosong
   dan header tetap berperilaku seperti versi lama.
   Guard ini membandingkan token versi di <meta name="asset-version"> dengan yang
   tersimpan di perangkat. Saat berbeda: lepas service worker lama, hapus cache,
   lalu muat ulang SEKALI (dijaga penanda sessionStorage agar tidak berulang). */
(function () {
  'use strict';
  try {
    var meta = document.querySelector('meta[name="asset-version"]');
    var want = meta && String(meta.getAttribute('content') || '').trim();
    if (!want || want === 'dev') return;
    var KEY = 'xstarzg_asset_version';
    var have = null;
    try { have = localStorage.getItem(KEY); } catch (e) { have = null; }
    if (have === want) return;
    /* Perangkat yang belum pernah menyimpan versi juga dibersihkan sekali: bisa
       jadi ia masih memegang service worker/bundle dari build sebelum penjaga ini
       ada (persis kasus "sudah di-deploy tapi HP masih versi lama"). */
    try { localStorage.setItem(KEY, want); } catch (e) {}
    var reloadKey = 'xstarzg_reloaded_' + want;
    try {
      if (sessionStorage.getItem(reloadKey)) return;
      sessionStorage.setItem(reloadKey, '1');
    } catch (e) {}

    var swPart = Promise.resolve();
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        swPart = navigator.serviceWorker.getRegistrations().then(function (regs) {
          return Promise.all(regs.map(function (r) { try { return r.unregister(); } catch (e) { return null; } }));
        }).catch(function () {});
      }
    } catch (e) {}
    var cachePart = Promise.resolve();
    try {
      if (window.caches && caches.keys) {
        cachePart = caches.keys().then(function (keys) {
          return Promise.all(keys.map(function (k) { try { return caches.delete(k); } catch (e) { return null; } }));
        }).catch(function () {});
      }
    } catch (e) {}
    Promise.all([swPart, cachePart]).then(function () {
      try { location.reload(); } catch (e) {}
    }, function () {
      try { location.reload(); } catch (e) {}
    });
  } catch (e) {}
})();
