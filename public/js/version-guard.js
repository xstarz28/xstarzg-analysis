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
  /* Penjaga boot dipasang PALING AWAL: logika versi di bawah boleh berhenti lebih
     awal (versi perangkat sudah cocok), dan dulu itu membuat penjaga tidak pernah aktif. */
  scheduleBootWatchdog();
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

  /* Penjaga boot: app.js menyiapkan window.state di baris pertama. Kalau setelah
     10 detik state masih tidak ada, bundle utama gagal dimuat (aset 404 karena
     HTML lama dari cache, service worker macet, atau jaringan putus). Dulu layar
     seperti ini hanya diam — terlihat seperti hang. Sekarang muncul tombol
     pemulihan yang membersihkan service worker + cache lalu memuat ulang. */
  function scheduleBootWatchdog() {
  setTimeout(function () {
    try {
      if (window.state) return;
      if (document.getElementById('xsBootRecovery')) return;
      var box = document.createElement('div');
      box.id = 'xsBootRecovery';
      box.setAttribute('role', 'alert');
      box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;background:#0b1220;border:1px solid #7dd3fc;border-radius:12px;padding:14px 16px;color:#e2e8f0;font:13px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 12px 30px rgba(0,0,0,.45);max-width:520px;margin:0 auto;';
      /* Pesan mengikuti bahasa perangkat, sama seperti halaman lain. */
      var isId = true;
      try {
        var saved = String(localStorage.getItem('xstarzg_lang') || '').toLowerCase();
        var nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
        var pick = saved || String(nav).toLowerCase();
        isId = pick.indexOf('id') === 0 || pick.indexOf('in') === 0;
      } catch (e) {}
      var title = document.createElement('b');
      title.textContent = isId ? 'Aplikasi belum selesai dimuat. ' : 'The app did not finish loading. ';
      var body = document.createElement('span');
      body.textContent = isId
        ? 'Berkas versi lama mungkin tersangkut di cache perangkat ini.'
        : 'An old build may be stuck in this device cache.';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = isId ? 'Bersihkan cache & muat ulang' : 'Clear cache & reload';
      btn.style.cssText = 'display:block;margin-top:10px;padding:8px 14px;border-radius:8px;border:0;background:#38bdf8;color:#04121f;font-weight:800;cursor:pointer;';
      btn.addEventListener('click', function () {
        btn.disabled = true;
        btn.textContent = isId ? 'Membersihkan…' : 'Cleaning…';
        var jobs = [];
        try {
          if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
            jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
              return Promise.all(regs.map(function (r) { try { return r.unregister(); } catch (e) { return null; } }));
            }).catch(function () {}));
          }
        } catch (e) {}
        try {
          if (window.caches && caches.keys) {
            jobs.push(caches.keys().then(function (keys) {
              return Promise.all(keys.map(function (k) { try { return caches.delete(k); } catch (e) { return null; } }));
            }).catch(function () {}));
          }
        } catch (e) {}
        Promise.all(jobs).then(function () { try { location.reload(); } catch (e) {} });
      });
      box.appendChild(title);
      box.appendChild(body);
      box.appendChild(btn);
      document.body.appendChild(box);
    } catch (e) {}
  }, 10000);
  }
})();
