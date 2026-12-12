/* ============================================================================
   NOTIFIKASI HP (WEB PUSH)
   ----------------------------------------------------------------------------
   Browser mendaftarkan perangkat ke layanan push (FCM di Android/Chrome,
   APNs di iOS 16.4+ yang sudah "Add to Home Screen"), lalu endpoint-nya
   disimpan di D1. Pengirimnya GitHub Actions, jadi tidak memakai kuota
   Functions Cloudflare per kiriman.

   Batas yang jujur: saat HP benar-benar mati tidak ada yang bisa masuk. Pesan
   ditahan layanan push dan dikirim begitu HP hidup dan online lagi.
   ========================================================================== */

(function () {
  'use strict';

  function lang() {
    try {
      var cur = (window.XSI18N && window.XSI18N.getLanguage && window.XSI18N.getLanguage()) || '';
      if (cur) return String(cur).toLowerCase().startsWith('id') ? 'id' : 'en';
    } catch (e) {}
    try {
      var saved = localStorage.getItem('xstarzg_lang');
      if (saved) return String(saved).toLowerCase().startsWith('id') ? 'id' : 'en';
    } catch (e) {}
    var nav = navigator.language || 'en';
    return String(nav).toLowerCase().startsWith('id') ? 'id' : 'en';
  }

  function tx(id, en) {
    return lang() === 'id' ? id : en;
  }

  /* Kalimat dengan angka: template diterjemahkan utuh supaya urutan kata
     bahasa lain tidak dirakit dari potongan. */
  function tf(id, en, vars) {
    return String(tx(id, en)).replace(/\{(\w+)\}/g, function (m, k) {
      return vars && vars[k] != null ? String(vars[k]) : m;
    });
  }

  function el(id) { return document.getElementById(id); }

  function authToken() {
    try {
      return localStorage.getItem('xstarzg_jwt') || localStorage.getItem('xstarzg_token') || '';
    } catch (e) {
      return '';
    }
  }

  function headers() {
    var h = { 'Content-Type': 'application/json' };
    var token = authToken();
    if (token) h.Authorization = 'Bearer ' + token;
    return h;
  }

  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var raw = atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function supported() {
    return !!(navigator.serviceWorker && window.PushManager && window.Notification);
  }

  function isIosNotInstalled() {
    var ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    var standalone = window.navigator.standalone === true;
    var displayMode = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    return ios && !standalone && !displayMode;
  }

  function setState(text, tone) {
    var node = el('pushNotifyState');
    if (!node) return;
    node.textContent = text;
    node.style.color = tone === 'ok' ? '#34d399' : tone === 'warn' ? '#fbbf24' : '#94a3b8';
  }

  /* Sebab kegagalan pengiriman terakhir, ditulis dalam bahasa halaman. */
  function skipLabel(code) {
    var map = {
      NO_DEVICES: tx('tidak ada perangkat terdaftar', 'no device registered'),
      NO_VAPID: tx('kunci VAPID belum dipasang', 'VAPID key missing'),
      VAPID_MISMATCH: tx('kunci VAPID GitHub beda dengan kunci situs', 'GitHub VAPID key differs from the site key'),
      NO_SENTINEL_SECRET: tx('SENTINEL_SECRET belum dipasang', 'SENTINEL_SECRET missing'),
      LIST_FAILED: tx('daftar perangkat tidak terbaca', 'device list unreadable'),
      NETWORK: tx('jaringan gagal', 'network failed'),
      NO_LIBRARY: tx('pengirim push tidak tersedia di server', 'push sender not available on the server'),
      ALL_FAILED_403: tx('semua perangkat ditolak 403 — kunci VAPID beda atau langganan kedaluwarsa', 'every device rejected with 403 — VAPID key differs or the subscription expired'),
      ALL_FAILED_404: tx('semua endpoint perangkat sudah mati (404)', 'every device endpoint is dead (404)'),
      ALL_FAILED_410: tx('semua endpoint perangkat sudah dicabut (410)', 'every device endpoint is gone (410)'),
      ALL_FAILED: tx('semua perangkat gagal menerima', 'every device failed to receive'),
      NO_EVENTS_DUE: tx('tidak ada event dalam 90 menit', 'no event within 90 minutes'),
      TEST_LIST_FAILED: tx('antrean uji tidak terbaca', 'test queue unreadable')
    };
    return map[code] || code || tx('sebab tidak diketahui', 'unknown reason');
  }

  /* Bukti pengiriman terakhir dari server. Tanpa ini, status "aktif" hanya
     berarti perangkat terdaftar — bukan berarti ada notifikasi yang berangkat. */
  function appendState(text) {
    var node = el('pushNotifyState');
    if (node) node.textContent = (node.textContent || '') + text;
  }

  function showLastDelivery() {
    if (!authToken()) return;
    fetch('/api/push/delivery', { credentials: 'same-origin', headers: headers(), cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (!data || !data.ok || !data.delivery) return;
        /* Denyut job news: membuktikan pengirim berjalan dan kuncinya diterima
           server, walaupun belum ada event yang jatuh tempo. */
        var ping = data.delivery.news_ping;
        if (ping && ping.at) {
          var pmins = Math.max(0, Math.round((Date.now() - ping.at) / 60000));
          var pago = pmins < 60 ? pmins + ' ' + tx('mnt', 'min') : Math.round(pmins / 60) + ' ' + tx('jam', 'h');
          appendState(tf(
            ' Pengirim news terakhir jalan {ago} lalu; kunci pengirim diterima server.',
            ' News sender last ran {ago} ago; the sender key was accepted by the server.',
            { ago: pago }
          ));
        }
        /* Ambil catatan TERBARU dari semua jenis (uji/news/signal). Dulu hanya
           news yang dibaca, sehingga hasil uji tidak pernah tampil. */
        var pick = null;
        ['test', 'news', 'signal'].forEach(function (k) {
          var cand = data.delivery[k];
          if (cand && cand.at && (!pick || cand.at > pick.d.at)) pick = { k: k, d: cand };
        });
        if (!pick) {
          appendState(tx(' Belum ada catatan pengiriman dari server.', ' No delivery recorded by the server yet.'));
          return;
        }
        var kind = pick.k === 'test' ? tx('uji', 'test') : pick.k;
        var d = pick.d;
        var mins = Math.max(0, Math.round((Date.now() - d.at) / 60000));
        var ago = mins < 60
          ? mins + ' ' + tx('mnt', 'min')
          : Math.round(mins / 60) + ' ' + tx('jam', 'h');
        var reason = Number(d.sent) > 0 ? '' : ' — ' + skipLabel(d.skipped);
        appendState(tf(
          ' Pengiriman {kind} terakhir: {sent}/{total} perangkat, {ago} lalu{reason}.',
          ' Last {kind} delivery: {sent}/{total} devices, {ago} ago{reason}.',
          { kind: kind, sent: d.sent, total: d.total, ago: ago, reason: reason }
        ));
      })
      .catch(function () {});
  }

  function paintLabels() {
    var hint = el('pushNotifyHint');
    var btn = el('btnPushEnable');
    if (hint) {
      hint.textContent = tx(
        'Notifikasi HP berdering walau aplikasi tidak dibuka. Pengirimnya layanan push browser, jadi tidak menambah kuota Functions. Saat HP mati total tidak ada yang bisa masuk — pesan dikirim lagi begitu HP hidup dan online. Bila notifikasi hanya muncul setelah Chrome dibuka, pasang XStarZG ke layar utama (Add to Home screen) dan izinkan Chrome berjalan di latar belakang (matikan hemat baterai untuk Chrome).',
        'Phone notifications ring even when the app is closed. Delivery goes through the browser push service, so it adds no Functions quota. Nothing can arrive while the phone is fully off — pending messages are delivered once it is back online. If notifications only appear after you open Chrome, install XStarZG on the home screen and let Chrome run in the background (turn off battery saving for Chrome).'
      );
    }
    if (btn && !btn.dataset.state) btn.textContent = tx('Aktifkan notifikasi HP', 'Enable phone notifications');
  }

  /* Perangkat yang tidak mendukung push (mis. WebView di dalam APK) diberi
     kalimat yang menyebut sebabnya, bukan "nonaktif" tanpa alasan. */
  function unsupportedReason() {
    var ua = navigator.userAgent || '';
    if (/;\swv\)/.test(ua) || /Version\/\d+\.\d+\s+Chrome/.test(ua) && /Android/.test(ua) && !/Chrome\/\d+/.test(ua)) {
      return tx('Aplikasi ini dibuka di WebView. WebView tidak punya layanan push, jadi notifikasi HP tidak bisa aktif di sini. Buka XStarZG lewat Chrome atau aplikasi yang sudah dipasang dari Chrome.',
        'This app runs inside a WebView. WebView has no push service, so phone notifications cannot work here. Open XStarZG in Chrome or in the app installed from Chrome.');
    }
    return tx('Browser ini tidak mendukung notifikasi push.', 'This browser does not support push notifications.');
  }

  async function currentSubscription() {
    if (!supported()) return null;
    try {
      var reg = await navigator.serviceWorker.ready;
      return await reg.pushManager.getSubscription();
    } catch (e) {
      return null;
    }
  }

  function refreshState() {
    if (!supported()) {
      setState(unsupportedReason(), 'warn');
      var b0 = el('btnPushEnable');
      if (b0) b0.disabled = true;
      return;
    }
    if (isIosNotInstalled()) {
      setState(tx('Di iPhone/iPad: buka menu Bagikan → "Add to Home Screen" dulu, lalu aktifkan dari aplikasi yang sudah terpasang.', 'On iPhone/iPad: use Share → "Add to Home Screen" first, then enable it from the installed app.'), 'warn');
    }
    if (Notification.permission === 'denied') {
      setState(tx('Izin notifikasi diblokir. Buka pengaturan situs di browser, izinkan notifikasi, lalu muat ulang.', 'Notification permission is blocked. Allow notifications in the browser site settings, then reload.'), 'warn');
    }
    currentSubscription().then(function (sub) {
      var btn = el('btnPushEnable');
      if (sub) {
        setState(tx('✅ Notifikasi HP aktif di perangkat ini.', '✅ Phone notifications are active on this device.'), 'ok');
        if (btn) { btn.textContent = tx('Matikan notifikasi HP', 'Disable phone notifications'); btn.dataset.state = 'on'; }
        /* Langganan di perangkat belum tentu tersimpan di server. Tanpa
           pemeriksaan ini, situs bilang aktif padahal tidak ada perangkat yang
           bisa dikirimi — persis keluhan "notif di HP tidak muncul". */
        verifyOnServer(sub);
      }
    });
  }

  /* Perangkat yang sudah punya langganan tetapi belum terdaftar di server
     (mis. langganan dibuat sebelum akun VIP aktif, atau baris D1 terhapus)
     didaftarkan ulang otomatis. Dulu pengguna diminta menekan tombol lagi,
     sehingga status notifikasi terasa "tidak permanen". */
  function reRegister(sub) {
    if (!sub || !authToken()) return Promise.resolve(false);
    return fetch('/api/push/subscribe', {
      method: 'POST',
      credentials: 'same-origin',
      headers: headers(),
      body: JSON.stringify({ subscription: sub.toJSON ? sub.toJSON() : sub, lang: lang() })
    }).then(function (res) { return !!(res && res.ok); }).catch(function () { return false; });
  }

  function verifyOnServer(sub) {
    var endpoint = sub && sub.endpoint;
    if (!endpoint || !authToken()) return;
    fetch('/api/push/status?endpoint=' + encodeURIComponent(endpoint), {
      credentials: 'same-origin',
      headers: headers(),
      cache: 'no-store'
    }).then(function (res) {
      if (!res.ok) return null;
      return res.json();
    }).then(function (data) {
      if (!data || !data.ok) return;
      if (data.thisDevice === false) {
        reRegister(sub).then(function (ok) {
          if (ok) {
            setState(tx('✅ Notifikasi HP aktif: perangkat ini baru didaftarkan ulang di server.',
              '✅ Phone notifications active: this device was just registered again on the server.'), 'ok');
          } else {
            setState(tx('⚠️ Perangkat ini belum terdaftar di server. Masuk dengan akun VIP lalu muat ulang halaman.',
              '⚠️ This device is not registered on the server yet. Sign in with a VIP account and reload the page.'), 'warn');
          }
        });
        return;
      }
      setState(tx('✅ Notifikasi HP aktif: perangkat ini terdaftar di server (' + data.devices + ' perangkat pada akun ini, ' + data.totalDevices + ' total).',
        '✅ Phone notifications active: this device is registered on the server (' + data.devices + ' on this account, ' + data.totalDevices + ' total).'), 'ok');
      var testBtn = el('btnPushTestSend');
      if (testBtn) testBtn.style.display = 'block';
      showLastDelivery();
    }).catch(function () {});
  }

  /* Uji nyata: minta server mengirim SATU notifikasi ke perangkat ini lewat job
     news (satu-satunya pemegang kunci VAPID privat). Hasilnya dibaca dari
     catatan pengiriman, jadi "sampai" atau "ditolak 403" terlihat, bukan
     diasumsikan. */
  function pollTest(requestedAt, tries) {
    if (tries > 15) {
      setState(tx('Uji belum tercatat di server setelah 5 menit. Periksa apakah job news GitHub Actions berjalan.',
        'The test is not recorded on the server after 5 minutes. Check whether the GitHub Actions news job runs.'), 'warn');
      return;
    }
    setTimeout(function () {
      fetch('/api/push/delivery', { credentials: 'same-origin', headers: headers(), cache: 'no-store' })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) {
          var d = data && data.ok && data.delivery ? data.delivery.test : null;
          if (d && d.at && d.at >= requestedAt - 5000) {
            if (Number(d.sent) > 0) {
              setState(tx('✅ Uji terkirim ' + d.sent + '/' + d.total + ' perangkat. Notifikasi harus berbunyi di HP ini.',
                '✅ Test sent to ' + d.sent + '/' + d.total + ' devices. The notification should ring on this phone.'), 'ok');
            } else {
              setState(tx('❌ Uji TIDAK sampai: ' + d.sent + '/' + d.total + ' perangkat — ' + skipLabel(d.skipped) + '.',
                '❌ Test did NOT arrive: ' + d.sent + '/' + d.total + ' devices — ' + skipLabel(d.skipped) + '.'), 'warn');
            }
            return;
          }
          pollTest(requestedAt, tries + 1);
        })
        .catch(function () { pollTest(requestedAt, tries + 1); });
    }, 20000);
  }

  function requestTest() {
    var btn = el('btnPushTestSend');
    if (btn) btn.disabled = true;
    currentSubscription().then(function (sub) {
      if (!sub || !sub.endpoint) {
        setState(tx('Aktifkan notifikasi HP dulu, lalu kirim uji.', 'Enable phone notifications first, then send a test.'), 'warn');
        if (btn) btn.disabled = false;
        return;
      }
      fetch('/api/push/test', {
        method: 'POST', credentials: 'same-origin', headers: headers(),
        body: JSON.stringify({ endpoint: sub.endpoint })
      }).then(function (res) {
        return res.json().then(function (j) { return { res: res, data: j }; });
      }).then(function (out) {
        if (btn) btn.disabled = false;
        if (!out.res.ok) {
          var code = out.data && out.data.error;
          if (code === 'DEVICE_NOT_REGISTERED') {
            setState(tx('Perangkat ini belum terdaftar di server. Muat ulang halaman lalu tekan Aktifkan notifikasi HP.',
              'This device is not registered on the server. Reload the page, then press Enable phone notifications.'), 'warn');
          } else {
            setState(tx('Uji ditolak server (' + (code || out.res.status) + ').',
              'The server rejected the test (' + (code || out.res.status) + ').'), 'warn');
          }
          return;
        }
        setState(tx('🧪 Uji masuk antrean. Hasil dikirim job news dalam ≤5 menit dan tampil di baris ini.',
          '🧪 Test queued. The news job sends it within 5 minutes and the result appears on this line.'), '');
        pollTest(Number(out.data && out.data.at) || Date.now(), 0);
      }).catch(function () {
        if (btn) btn.disabled = false;
        setState(tx('Gagal menghubungi server untuk uji notifikasi.', 'Could not reach the server for the test.'), 'warn');
      });
    });
  }

  async function enable() {
    var btn = el('btnPushEnable');
    paintLabels();
    setState(tx('Meminta izin notifikasi…', 'Requesting notification permission…'), '');
    var permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setState(tx('Izin notifikasi tidak diberikan, jadi notifikasi HP belum aktif.', 'Notification permission was not granted, so phone notifications stay off.'), 'warn');
      return;
    }
    var keyRes = await fetch('/api/push/public-key', { cache: 'no-store' });
    if (!keyRes.ok) {
      setState(tx('Notifikasi push belum aktif di server (kunci VAPID belum dipasang).', 'Push notifications are not configured on the server yet (VAPID key missing).'), 'warn');
      return;
    }
    var keyData = await keyRes.json();
    var reg = await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.key)
      });
    }
    var res = await fetch('/api/push/subscribe', {
      method: 'POST',
      credentials: 'same-origin',
      headers: headers(),
      body: JSON.stringify({ subscription: sub.toJSON(), lang: lang() })
    });
    if (!res.ok) {
      var err = {};
      try { err = await res.json(); } catch (e) {}
      if (err && err.error === 'AUTH_REQUIRED') {
        setState(tx('Masuk dulu dengan akun VIP, lalu tekan lagi.', 'Sign in with a VIP account first, then press again.'), 'warn');
      } else if (err && err.error === 'VIP_REQUIRED') {
        setState(tx('Notifikasi HP khusus Member VIP, Owner, dan Affiliate.', 'Phone notifications are for VIP members, the Owner and affiliates.'), 'warn');
      } else {
        setState(tx('Server menolak langganan ini (' + ((err && err.error) || res.status) + '). Coba muat ulang lalu ulangi.',
          'The server rejected this subscription (' + ((err && err.error) || res.status) + '). Reload and try again.'), 'warn');
      }
      if (btn) btn.disabled = false;
      return;
    }
    setState(tx('✅ Notifikasi HP aktif di perangkat ini.', '✅ Phone notifications are active on this device.'), 'ok');
    if (btn) { btn.textContent = tx('Matikan notifikasi HP', 'Disable phone notifications'); btn.dataset.state = 'on'; }
  }

  async function disable() {
    var btn = el('btnPushEnable');
    var sub = await currentSubscription();
    if (sub) {
      try {
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: headers(),
          body: JSON.stringify({ endpoint: sub.endpoint })
        });
      } catch (e) {}
      try { await sub.unsubscribe(); } catch (e) {}
    }
    setState(tx('Notifikasi HP dimatikan di perangkat ini.', 'Phone notifications are off on this device.'), '');
    if (btn) { btn.textContent = tx('Aktifkan notifikasi HP', 'Enable phone notifications'); btn.dataset.state = ''; }
  }

  function bind() {
    var btn = el('btnPushEnable');
    if (!btn) return;
    paintLabels();
    var testBtn = el('btnPushTestSend');
    if (testBtn) {
      testBtn.textContent = tx('Kirim notifikasi uji', 'Send a test notification');
      testBtn.addEventListener('click', requestTest);
    }
    btn.addEventListener('click', function () {
      btn.disabled = true;
      var action = btn.dataset.state === 'on' ? disable() : enable();
      Promise.resolve(action).catch(function () {
        setState(tx('Gagal mengubah status notifikasi. Coba lagi.', 'Could not change the notification state. Try again.'), 'warn');
      }).then(function () { btn.disabled = false; refreshState(); });
    });
    refreshState();
  }

  /* Periksa ulang saat aplikasi kembali dibuka: status yang basi (mis. langganan
     hilang setelah pembaruan browser) langsung tampil benar tanpa klik. */
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { try { refreshState(); } catch (e) {} }
  });

  window.XSPUSH = { enable: enable, disable: disable, state: refreshState, lang: lang };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})();
