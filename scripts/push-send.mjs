#!/usr/bin/env node
/* ============================================================================
   PENGIRIM WEB PUSH (dijalankan sentinel di GitHub Actions, bukan Functions)
   ----------------------------------------------------------------------------
   Alur: baca daftar perangkat dari /api/push/subscriptions (header
   X-Sentinel-Key) -> kirim satu notifikasi per perangkat lewat paket web-push
   -> hapus endpoint yang sudah mati (404/410).

   Secret yang dibutuhkan (JANGAN ditulis di repo):
     VAPID_PUBLIC_KEY   kunci publik, sama dengan yang dipasang di Cloudflare
     VAPID_PRIVATE_KEY  kunci privat, HANYA di GitHub Secrets
     VAPID_SUBJECT      mailto:alamat-anda (kontak VAPID)
     SENTINEL_SECRET    sudah dipakai bot Telegram
   Paket web-push diinstal oleh workflow (npm install --no-save web-push).

   Tanpa secret, fungsi ini tidak melakukan apa pun dan mengatakannya dengan
   jelas — tidak ada notifikasi palsu yang diklaim terkirim.
   ========================================================================== */

const DEFAULT_HOST = process.env.XSTARZG_API_HOST || 'https://xstarzganalysis.pages.dev';

/* Tanpa urgency 'high', Android menaruh notifikasi di antrean prioritas rendah
   dan baru menampilkannya saat Chrome/HP bangun — persis gejala "notif baru
   muncul setelah Chrome dibuka". TTL sehari membuat pesan yang tertahan karena
   HP mati tetap dikirim saat HP hidup lagi, bukan dibuang layanan push. */
export const PUSH_OPTIONS = { TTL: 24 * 60 * 60, urgency: 'high' };

export function plainPushText(html, max = 200) {
  const text = String(html || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

/* VAPID_SUBJECT wajib berupa URL (mailto:... atau https://...). Kalau yang
   diisi hanya alamat email polos — kasus yang paling sering — web-push
   melempar error dan SETIAP kiriman gagal walau kunci sudah benar. Jadi
   dirapikan di sini, bukan dibiarkan menggagalkan pengiriman. */
export function normaliseVapidSubject(value) {
  const raw = String(value || '').trim();
  if (!raw) return 'mailto:admin@xstarzganalysis.pages.dev';
  if (/^(mailto:|https:\/\/)/i.test(raw)) return raw;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return 'mailto:' + raw;
  return raw;
}

function credentials() {
  return {
    publicKey: String(process.env.VAPID_PUBLIC_KEY || '').trim(),
    privateKey: String(process.env.VAPID_PRIVATE_KEY || '').trim(),
    subject: normaliseVapidSubject(process.env.VAPID_SUBJECT),
    sentinel: String(process.env.SENTINEL_SECRET || '').trim()
  };
}

/* Kunci publik dipakai DUA tempat: Cloudflare menyajikannya ke browser untuk
   membuat langganan, dan GitHub Actions memakainya untuk menandatangani
   kiriman. Kalau keduanya beda, langganan terbuat dengan kunci situs lalu
   setiap kiriman ditolak 403 (VapidPkHashMismatch) — dulu ini hanya tampil
   sebagai "gagal" biasa sehingga tidak ketahuan. */
function sameVapidKey(a, b) {
  const norm = (v) => String(v || '').trim().replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return !!a && !!b && norm(a) === norm(b);
}

async function serverPublicKey(host) {
  try {
    const res = await fetch(`${host}/api/push/public-key`, { cache: 'no-store' });
    if (!res.ok) return { key: '', status: res.status };
    const data = await res.json();
    return { key: String((data && data.key) || '').trim(), status: res.status };
  } catch (error) {
    return { key: '', status: 0, error: error && error.message };
  }
}

async function loadWebPush() {
  try {
    const mod = await import('web-push');
    return mod.default || mod;
  } catch (error) {
    console.log('[push] paket web-push belum terpasang — dilewati. Jalankan: npm install --no-save web-push@3.6.7');
    return null;
  }
}

/* Hasil kirim dicatat di server supaya "apakah notifikasi terakhir benar-benar
   berangkat" bisa dibaca dari aplikasi, bukan hanya dari log GitHub Actions.
   Kegagalan mencatat tidak boleh menggagalkan pengiriman. */
async function reportDelivery(host, sentinel, result, tag) {
  if (!sentinel) return;
  const body = {
    kind: /test/i.test(String(tag || '')) ? 'test'
      : /-news-|news/i.test(String(tag || '')) ? 'news'
      : 'signal',
    sent: Number(result && result.sent) || 0,
    total: Number(result && result.total) || 0,
    skipped: String((result && result.skipped) || '')
  };
  try {
    const res = await fetch(`${host}/api/push/delivery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sentinel-Key': sentinel },
      body: JSON.stringify(body)
    });
    /* Kalau server menolak (mis. 401 karena SENTINEL_SECRET GitHub berbeda dari
       Cloudflare), catatan pengiriman TIDAK tersimpan. Dulu ini diam saja,
       sehingga panel tampak "belum ada catatan" tanpa sebab. */
    if (!res.ok) console.log(`[push] catatan pengiriman DITOLAK server: HTTP ${res.status} — periksa SENTINEL_SECRET.`);
  } catch (e) {
    console.log('[push] catatan pengiriman gagal dikirim:', e && e.message);
  }
}

/* Uji notifikasi yang diminta pengguna dari panel. Permintaan diambil dari
   /api/push/test (butuh SENTINEL_SECRET), dikirim ke SATU perangkat peminta,
   lalu hasilnya dicatat sebagai kind 'test'. Tanpa kunci VAPID di sini tidak
   ada yang dikirim dan itu ditulis apa adanya — bukan diklaim berhasil. */
export async function processTestPushRequest(options = {}) {
  const host = options.host || DEFAULT_HOST;
  const creds = credentials();
  if (!creds.publicKey || !creds.privateKey) {
    console.log('[push-test] dilewati: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY belum diset.');
    return { ok: false, sent: 0, skipped: 'NO_VAPID' };
  }
  if (!creds.sentinel) {
    console.log('[push-test] dilewati: SENTINEL_SECRET belum diset.');
    return { ok: false, sent: 0, skipped: 'NO_SENTINEL_SECRET' };
  }

  let request = null;
  try {
    const res = await fetch(`${host}/api/push/test`, {
      headers: { 'X-Sentinel-Key': creds.sentinel },
      cache: 'no-store'
    });
    const data = await res.json();
    if (!res.ok || !data || !data.ok) {
      console.log('[push-test] antrean tidak terbaca:', (data && data.error) || res.status);
      return { ok: false, sent: 0, skipped: 'TEST_LIST_FAILED' };
    }
    request = data.request || null;
  } catch (error) {
    console.log('[push-test] jaringan gagal:', error && error.message);
    return { ok: false, sent: 0, skipped: 'NETWORK' };
  }
  if (!request) return { ok: true, sent: 0, skipped: 'NO_TEST_REQUEST' };

  const webpush = await loadWebPush();
  if (!webpush) return { ok: false, sent: 0, skipped: 'NO_LIBRARY' };
  webpush.setVapidDetails(creds.subject, creds.publicKey, creds.privateKey);

  const isId = String(request.lang || 'en').toLowerCase().startsWith('id');
  const payload = JSON.stringify({
    title: '🧪 XStarZG uji notifikasi',
    body: isId
      ? 'Uji berhasil: notifikasi HP sampai. Pengingat news dan sinyal akan memakai jalur yang sama.'
      : 'Test passed: the phone notification arrived. News and signal alerts use the same path.',
    url: '/',
    tag: 'xstarzg-test'
  });

  let sent = 0;
  let skipped = '';
  try {
    await webpush.sendNotification({ endpoint: request.endpoint, keys: request.keys }, payload, PUSH_OPTIONS);
    sent = 1;
  } catch (error) {
    const code = Number(error && error.statusCode);
    skipped = code ? 'ALL_FAILED_' + code : 'ALL_FAILED';
    console.log('[push-test] gagal (' + (code || 'net') + '):', error && error.message);
  }

  const result = { ok: sent > 0, sent, total: 1, skipped };
  await reportDelivery(host, creds.sentinel, result, 'test');
  console.log('[push-test] hasil: ' + sent + '/1' + (skipped ? ' — ' + skipped : ''));
  return result;
}

export async function sendPushToAll(options = {}) {
  const host = options.host || DEFAULT_HOST;
  const result = await dispatchPush({ ...options, host });
  await reportDelivery(host, credentials().sentinel, result, options.tag);
  return result;
}

async function dispatchPush({ title = 'XSTARZG', textId = '', textEn = '', url = '/', tag = 'xstarzg-signal', host = DEFAULT_HOST } = {}) {
  const creds = credentials();
  if (!creds.publicKey || !creds.privateKey) {
    console.log('[push] dilewati: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY belum diset.');
    return { ok: false, sent: 0, skipped: 'NO_VAPID' };
  }
  if (!creds.sentinel) {
    console.log('[push] dilewati: SENTINEL_SECRET belum diset, daftar perangkat tidak bisa dibaca.');
    return { ok: false, sent: 0, skipped: 'NO_SENTINEL_SECRET' };
  }

  const siteKey = await serverPublicKey(host);
  if (siteKey.key && !sameVapidKey(siteKey.key, creds.publicKey)) {
    console.log('[push] ⚠️ VAPID_PUBLIC_KEY di GitHub Secrets BERBEDA dari kunci yang dipakai situs (Cloudflare). Perangkat berlangganan memakai kunci situs, jadi kiriman pasti ditolak 403. Samakan kedua kunci.');
    return { ok: false, sent: 0, skipped: 'VAPID_MISMATCH' };
  }
  if (!siteKey.key) {
    console.log('[push] ⚠️ Situs belum menyajikan kunci publik VAPID (' + (siteKey.status || 'jaringan') + '). Perangkat baru tidak bisa berlangganan; kiriman ke perangkat lama tetap dicoba.');
  }

  let subscriptions = [];
  try {
    const res = await fetch(`${host}/api/push/subscriptions`, {
      headers: { 'X-Sentinel-Key': creds.sentinel },
      cache: 'no-store'
    });
    const data = await res.json();
    if (!res.ok || !data || !data.ok) {
      console.log('[push] daftar perangkat tidak bisa dibaca:', (data && data.error) || res.status);
      return { ok: false, sent: 0, skipped: 'LIST_FAILED' };
    }
    subscriptions = Array.isArray(data.subscriptions) ? data.subscriptions : [];
  } catch (error) {
    console.log('[push] jaringan gagal saat mengambil daftar perangkat:', error && error.message);
    return { ok: false, sent: 0, skipped: 'NETWORK' };
  }

  if (!subscriptions.length) {
    /* JANGAN dianggap sukses. Dulu fungsi ini menjawab ok:true walau tidak ada
       satu perangkat pun, sehingga alert news ditandai "sudah dikirim" di cache
       padahal HP tidak menerima apa pun — acara berikutnya dilewati dan pengguna
       melihat panel news tanpa satu pun notifikasi. Sekarang kegagalan ini
       terbaca sebagai belum terkirim dan dicoba ulang di putaran berikutnya. */
    console.log('[push] tidak ada perangkat terdaftar — notifikasi TIDAK terkirim. Buka situs di HP, masuk akun, lalu aktifkan notifikasi HP.');
    return { ok: false, sent: 0, total: 0, skipped: 'NO_DEVICES' };
  }

  const webpush = await loadWebPush();
  if (!webpush) return { ok: false, sent: 0, skipped: 'NO_LIBRARY' };
  webpush.setVapidDetails(creds.subject, creds.publicKey, creds.privateKey);

  let sent = 0;
  const dead = [];
  /* Sebab kegagalan per perangkat dikumpulkan supaya catatan pengiriman tidak
     hanya berbunyi "UNKNOWN" ketika tidak satu pun perangkat menerima. */
  const failures = new Map();
  const noteFailure = (code) => {
    const key = String(code || 'net');
    failures.set(key, (failures.get(key) || 0) + 1);
  };
  for (const sub of subscriptions) {
    const body = String(sub.lang || 'en').toLowerCase().startsWith('id') ? (textId || textEn) : (textEn || textId);
    const payload = JSON.stringify({ title, body: plainPushText(body, 220), url, tag });
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, PUSH_OPTIONS);
      sent++;
    } catch (error) {
      const code = Number(error && error.statusCode);
      if (code === 404 || code === 410) {
        dead.push(sub.endpoint);
      } else if (code === 403) {
        console.log('[push] ditolak 403 — kunci VAPID tidak cocok dengan langganan perangkat (atau langganan sudah kedaluwarsa):', error && error.message);
      } else {
        console.log(`[push] gagal (${code || 'net'}):`, error && error.message);
      }
      noteFailure(code);
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }

  if (dead.length) {
    try {
      await fetch(`${host}/api/push/subscriptions`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'X-Sentinel-Key': creds.sentinel },
        body: JSON.stringify({ endpoints: dead })
      });
      console.log(`[push] ${dead.length} endpoint mati dibuang.`);
    } catch (error) {
      console.log('[push] gagal membuang endpoint mati:', error && error.message);
    }
  }

  console.log(`[push] terkirim ${sent}/${subscriptions.length} perangkat.`);

  /* Ringkasan sebab untuk panel notifikasi. Hanya dipakai kalau tidak ada satu
     perangkat pun yang menerima; kalau ada yang sampai, sebabnya tidak perlu. */
  let skipped = '';
  if (!sent && failures.size) {
    const codes = [...failures.keys()];
    skipped = codes.length === 1 ? 'ALL_FAILED_' + codes[0] : 'ALL_FAILED';
    console.log('[push] tidak ada perangkat yang menerima — sebab:', skipped);
  }
  return { ok: sent > 0, sent, total: subscriptions.length, dead: dead.length, skipped };
}
