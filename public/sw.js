// XStarZG Mobile App Service Worker (PWA Offline / Standalone Cache)
// v2027.87 — kalender dua sumber (Forex Factory + TradingView), jam FF dikoreksi ke UTC.
// v2026.92 — PERBAIKAN KRITIS: cache lama tidak pernah dilepas.
// Penyebab web "di-deploy tapi masih hang": handler fetch lama mencocokkan aset
// dengan { ignoreSearch: true }, sehingga entri lama '/app.js' (tanpa query)
// SELALU menang atas '/app.js?v=...' yang baru. Akibatnya perangkat yang sudah
// pernah membuka situs terus menjalankan bundle lama (mesin rekomendasi radar
// yang berat) walaupun Cloudflare sudah men-deploy versi baru.
// Sekarang: aset dicocokkan PERSIS (termasuk ?v=), HTML selalu diambil dari
// jaringan lebih dulu (cache hanya fallback offline), dan versi cache dinaikkan
// agar seluruh perangkat lama dibersihkan sekali pada aktivasi berikutnya.
const CACHE_NAME = 'xstarzg-pwa-v2027.128';
// JANGAN precache JS/CSS tanpa query versi. Entri seperti '/app.js' dulu tersimpan
// dan (pada SW lama dengan ignoreSearch) bisa menang atas '/app.js?v=baru',
// sehingga perangkat terus menjalankan bundle lama setelah deploy.
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/assets/favicon.svg',
  '/assets/logo.svg',
  '/assets/icon-192.png',
  '/assets/badge-96.png',
  '/manifest.webmanifest'
];

/* 4000 ms menahan aplikasi di layar kosong setiap kali jaringan lambat.
   1200 ms cukup untuk jaringan normal; lewat itu shell dari cache dipakai. */
const NAV_TIMEOUT_MS = 1200;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        STATIC_ASSETS.map((asset) =>
          fetch(new Request(asset, { cache: 'reload' }))
            .then((res) => { if (res.ok) return cache.put(asset, res); })
            .catch(() => {})
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/* ==================== WEB PUSH ====================
   Notifikasi masuk lewat layanan push browser (FCM/APNs), bukan koneksi ke
   server kita. Jadi HP tetap bisa berdering walau aplikasi tidak dibuka.
   Kalau HP mati, pesan ditahan layanan push dan dikirim saat HP hidup lagi. */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = String(data.title || 'XStarZG').slice(0, 80);
  const body = String(data.body || '').slice(0, 400);
  /* Android/Chrome tidak selalu merender ikon SVG pada notifikasi — hasilnya
     kotak putih kosong di task bar. Pakai PNG 192px yang sudah ada di manifest
     supaya logo benar-benar muncul. */
  const options = {
    body: body,
    icon: '/assets/icon-192.png',
    /* Android mewarnai badge jadi putih. Ikon berwarna = kotak putih kosong.
       badge-96.png adalah glif putih di atas latar transparan. */
    badge: '/assets/badge-96.png',
    tag: String(data.tag || 'xstarzg-signal'),
    data: { url: data.url || '/' },
    renotify: true,
    /* Getaran + waktu kirim: tanpa ini sebagian Android menampilkan notifikasi
       diam-diam (tanpa bunyi/getar) sehingga terasa "tidak masuk". */
    vibrate: [200, 100, 200],
    timestamp: Date.now(),
    silent: false
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

/* Chrome/Android kadang MEMUTAR endpoint push perangkat sendiri. Kalau alamat
   baru tidak dilaporkan, alamat lama mati (404/410) dan HP berhenti menerima
   notifikasi sampai situs dibuka lagi — gejala "notif baru muncul setelah
   Chrome dibuka". Di sini service worker langsung mendaftarkan alamat baru,
   tanpa menunggu aplikasi dibuka. */
function swBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const oldEndpoint = (event.oldSubscription && event.oldSubscription.endpoint) || '';
      let sub = event.newSubscription || null;
      if (!sub) {
        const keyRes = await fetch('/api/push/public-key', { cache: 'no-store' });
        if (!keyRes.ok) return;
        const keyData = await keyRes.json();
        if (!keyData || !keyData.key) return;
        sub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: swBase64ToUint8Array(String(keyData.key))
        });
      }
      if (!sub || !oldEndpoint) return;
      await fetch('/api/push/resubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: oldEndpoint, subscription: sub.toJSON() })
      });
    } catch (e) {}
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if (client.url.indexOf(location.origin) === 0 && 'focus' in client) {
        try { await client.navigate(target); } catch (e) {}
        return client.focus();
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(target);
  })());
});

// Strategi cache:
// 1) /api/ + origin lain  -> network-only (kuotasi realtime & auth)
// 2) Navigasi (HTML)      -> network-first (maks 1200ms) + fallback cache offline
//    Deploy baru langsung terpakai; splash logo Android tetap tidak menggantung.
// 3) Aset statis          -> cache-first PERSIS (termasuk query ?v=) + revalidate
//    karena setiap rilis menaikkan ?v=, kunci cache ikut berubah -> tidak pernah
//    menyajikan bundle lama.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Hanya tangani same-origin request! Request ke origin lain (Binance, DexScreener, dll.) langsung ke jaringan
  if (url.origin !== location.origin) {
    return;
  }
  if (event.request.method !== 'GET') {
    return;
  }

  // Biarkan panggilan API market / auth selalu lewat jaringan (realtime)
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Berkas versi harus SELALU dari jaringan. Kalau ikut ter-cache, perangkat
  // tidak pernah tahu ada build baru dan terus menjalankan bundle lama.
  if (url.pathname === '/version.json') {
    return;
  }

  // Halaman & data terproteksi (khusus VIP/Owner) TIDAK pernah masuk cache:
  // setelah logout atau lisensi kedaluwarsa, cache bisa menyajikan isi terkunci.
  if (url.pathname.startsWith('/instrument') || url.pathname.startsWith('/audit') || url.pathname === '/data/screener.json' || url.pathname === '/data/catalog.json') {
    return;
  }

  const isNavigation = event.request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html';

  if (isNavigation) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME).catch(() => null);
        const cached =
          (await caches.match('/', { ignoreSearch: true }).catch(() => null)) ||
          (await caches.match('/index.html', { ignoreSearch: true }).catch(() => null));

        // Hanya dokumen akar yang boleh menimpa cache shell aplikasi.
        // Navigasi ke halaman lain (mis. /instrument/) disimpan pada URL-nya sendiri,
        // supaya offline root tidak pernah menyajikan halaman yang salah.
        const isRootDoc = url.pathname === '/' || url.pathname === '/index.html';
        const networkFetch = fetch(event.request).then((res) => {
          if (res && res.status === 200 && cache) {
            if (isRootDoc) {
              cache.put('/', res.clone()).catch(() => {});
              cache.put('/index.html', res.clone()).catch(() => {});
            } else {
              cache.put(event.request, res.clone()).catch(() => {});
            }
          }
          return res;
        });

        // Jaringan lebih dulu: HTML versi deploy terbaru selalu dipakai.
        try {
          const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NAV_TIMEOUT_MS));
          const networkResponse = await Promise.race([networkFetch, timeoutPromise]);
          if (networkResponse && networkResponse.status === 200) return networkResponse;
        } catch (e) {
          // Jaringan lambat/offline -> sajikan cache agar splash tidak menggantung.
        }

        if (cached) return cached;

        try {
          const fallbackNet = await networkFetch;
          if (fallbackNet && fallbackNet.status === 200) return fallbackNet;
        } catch (e) {}
        return new Response('Network unavailable and no cached version found.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      })()
    );
    return;
  }

  /* Kode aplikasi (JS/CSS): cache-first pada URL PERSIS (termasuk ?v=).
     Setiap rilis menaikkan ?v=, jadi entri cache hanya bisa berisi versi yang
     sedang diminta — tidak ada risiko bundle lama. Dulu kode selalu
     network-first, sehingga pembukaan aplikasi di HP harus menunggu app.js
     (636 KB) dan berkas bahasa selesai diunduh; itulah sebab aplikasi terasa
     lambat dibuka. Sekarang buka kedua dan seterusnya langsung dari cache,
     dan versi baru diambil di latar belakang untuk pemakaian berikutnya. */
  const isCode = /\.(js|css)$/i.test(url.pathname);
  if (isCode) {
    event.respondWith(
      caches.match(event.request, { ignoreSearch: false }).then((cached) => {
        const networkFetch = fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
          }
          return networkResponse;
        });
        if (cached) {
          networkFetch.catch(() => {});
          return cached;
        }
        return networkFetch.catch(() =>
          caches.match(event.request, { ignoreSearch: true }).then((old) =>
            old || new Response('/* asset offline */', { status: 503 })
          )
        );
      })
    );
    return;
  }

  // Aset statis lain (gambar/ikon): cocok PERSIS (tanpa ignoreSearch) lalu revalidate.
  event.respondWith(
    caches.match(event.request, { ignoreSearch: false }).then((cached) => {
      const fetchPromise = fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return networkResponse;
      });

      if (cached) {
        // Aset versi ini sudah tersimpan: sajikan instan, perbarui di latar belakang.
        fetchPromise.catch(() => {});
        return cached;
      }
      // Belum ada di cache (URL/versi baru): ambil dari jaringan.
      return fetchPromise.catch(() => new Response('/* asset offline */', { status: 503 }));
    })
  );
});
