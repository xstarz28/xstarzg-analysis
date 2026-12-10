/* Penjaga versi aset (CSP-safe, berkas eksternal).
   Masalah nyata di ponsel: setelah deploy, perangkat yang sudah pernah membuka
   situs (apalagi PWA terpasang) masih menjalankan bundle lama dari cache /
   service worker, sehingga perbaikan tidak pernah terlihat — chart tetap kosong
   dan header tetap berperilaku seperti versi lama.
   Guard ini membandingkan token versi di <meta name="asset-version"> dengan yang
   tersimpan di perangkat. Saat berbeda: lepas service worker lama, hapus cache,
   lalu muat ulang SEKALI (dijaga penanda di URL + sessionStorage agar tidak berulang). */
(function () {
  'use strict';
  /* Penjaga boot dipasang PALING AWAL: logika versi di bawah boleh berhenti lebih
     awal (versi perangkat sudah cocok), dan dulu itu membuat penjaga tidak pernah aktif. */
  scheduleBootWatchdog();
  /* v2027.52: penanda versi di URL. Ini pengaman anti-loop saat localStorage DAN
     sessionStorage diblokir (mode privat/kebijakan cookie ketat): dulu setiap muat
     ulang menganggap versi belum cocok, membersihkan cache, lalu memuat ulang lagi —
     tab berputar tanpa henti, jendela jadi berat, dan dashboard tidak pernah tampil. */
  var RELOAD_PARAM = 'xsver';
  function urlMarker() {
    try {
      var v = new URLSearchParams(window.location.search).get(RELOAD_PARAM);
      return v ? String(v) : '';
    } catch (e) { return ''; }
  }
  /* Setelah versi cocok, penanda di URL dihapus dari address bar. Dulu penanda
     ini tertinggal selamanya (?xsver=...), sehingga tampilan alamat jadi kotor
     dan pengguna mengira harus menghapus riwayat. */
  function stripMarker() {
    try {
      var u = new URL(window.location.href);
      if (!u.searchParams.has(RELOAD_PARAM)) return;
      u.searchParams.delete(RELOAD_PARAM);
      window.history.replaceState(null, '', u.toString());
    } catch (e) {}
  }
  function reloadOnce(want) {
    try {
      var u = new URL(window.location.href);
      u.searchParams.set(RELOAD_PARAM, want);
      window.location.replace(u.toString());
      return;
    } catch (e) {}
    try { window.location.reload(); } catch (e) {}
  }
  try {
    var meta = document.querySelector('meta[name="asset-version"]');
    var want = meta && String(meta.getAttribute('content') || '').trim();
    if (!want || want === 'dev') return;
    /* Muat sebelumnya sudah mencoba versi ini -> berhenti, jangan muat ulang lagi. */
    if (urlMarker() === want) { stripMarker(); return; }
    var KEY = 'xstarzg_asset_version';
    var have = null;
    try { have = localStorage.getItem(KEY); } catch (e) { have = null; }
    if (have === want) { stripMarker(); return; }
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
      reloadOnce(want);
    }, function () {
      reloadOnce(want);
    });
  } catch (e) {}

  /* Penjaga boot: app.js menyiapkan window.state di baris pertama. Kalau setelah
     12 detik state masih tidak ada, bundle utama gagal dimuat (aset 404 karena
     HTML lama dari cache, service worker macet, atau jaringan putus).
     v2027.52: state yang ADA juga belum tentu berarti layar tergambar. Bila tidak
     ada satu pun layar nyata yang terlihat (muka, gerbang login, atau workspace),
     pengguna hanya melihat halaman gelap tanpa keterangan. Sekarang kondisi itu
     ikut dilaporkan dengan tombol pemulihan yang sama. */
  function screenVisible(id) {
    try {
      var el = document.getElementById(id);
      if (!el) return false;
      if (el.classList.contains('hidden')) return false;
      return el.offsetHeight > 0 || el.getClientRects().length > 0;
    } catch (e) { return false; }
  }
  function scheduleBootWatchdog() {
    setTimeout(function () {
      try {
        if (document.getElementById('xsBootRecovery')) return;
        var hasState = !!window.state;
        if (hasState && (screenVisible('frontLandingScreen') || screenVisible('loginGateScreen') || screenVisible('appWorkspaceWrapper'))) return;
        showBootRecovery(!hasState);
      } catch (e) {}
    }, 12000);
  }
  function showBootRecovery(bundleFailed) {
    /* Pesan mengikuti bahasa perangkat, sama seperti halaman lain. */
    var isId = true;
    try {
      var saved = String(localStorage.getItem('xstarzg_lang') || '').toLowerCase();
      var nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
      var pick = saved || String(nav).toLowerCase();
      isId = pick.indexOf('id') === 0 || pick.indexOf('in') === 0;
    } catch (e) {}
    var box = document.createElement('div');
    box.id = 'xsBootRecovery';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;background:#0b1220;border:1px solid #7dd3fc;border-radius:12px;padding:14px 16px;color:#e2e8f0;font:13px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 12px 30px rgba(0,0,0,.45);max-width:520px;margin:0 auto;';
    var title = document.createElement('b');
    title.textContent = isId ? 'Aplikasi belum selesai dimuat. ' : 'The app did not finish loading. ';
    var body = document.createElement('span');
    if (bundleFailed) {
      body.textContent = isId
        ? 'Berkas versi lama mungkin tersangkut di cache perangkat ini.'
        : 'An old build may be stuck in this device cache.';
    } else {
      body.textContent = isId
        ? 'Tampilan terminal belum tergambar (koneksi lambat atau cache lama).'
        : 'The terminal view did not render (slow connection or stale cache).';
    }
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
      Promise.all(jobs).then(function () {
        try {
          var u = new URL(window.location.href);
          u.searchParams.delete(RELOAD_PARAM);
          u.searchParams.set('xsreset', String(Date.now()));
          window.location.replace(u.toString());
        } catch (e) { try { window.location.reload(); } catch (e2) {} }
      });
    });
    box.appendChild(title);
    box.appendChild(body);
    box.appendChild(btn);
    try { document.body.appendChild(box); } catch (e) {}
  }
})();
