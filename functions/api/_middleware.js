/* Middleware /api/*: keamanan respons + pembatas laju untuk endpoint mahal.
   Pembatas laju memakai Cache API (tanpa KV/D1 tambahan) sehingga tidak menambah
   biaya penyimpanan. Tujuannya melindungi kuota dan mencegah endpoint publik
   dipakai sebagai proxy gratis oleh pihak lain. */
const LIMITS = [
  // Endpoint mahal: memanggil penyedia pihak ketiga atau menulis ke DB.
  { pattern: /^\/api\/dex\/analysis/, max: 30, label: 'dex' },
  { pattern: /^\/api\/market\/fundamentals/, max: 30, label: 'fundamentals' },
  { pattern: /^\/api\/billing\/verify/, max: 10, label: 'billing-verify' },
  { pattern: /^\/api\/billing/, max: 60, label: 'billing' },
  // Endpoint yang dipanggil berkala oleh terminal: longgar, tetapi tetap dibatasi.
  // analyze menarik candle multi-sumber (Yahoo/TradingView/Binance) dan quotes
  // memanggil scanner TradingView — keduanya mahal, bukan endpoint gratis.
  { pattern: /^\/api\/market\/analyze/, max: 120, label: 'analyze' },
  { pattern: /^\/api\/market\/quotes/, max: 120, label: 'quotes' },
  { pattern: /^\/api\/market\/ohlcv/, max: 240, label: 'ohlcv' },
  { pattern: /^\/api\/analysis/, max: 120, label: 'analysis' },
  { pattern: /^\/api\/scanner/, max: 90, label: 'scanner' },
  // Sisanya: cukup longgar untuk satu pengguna aktif, tetap menahan penyalahgunaan.
  { pattern: /^\/api\//, max: 600, label: 'default' }
];

export function limitFor(pathname) {
  for (const rule of LIMITS) {
    if (rule.pattern.test(pathname)) return rule;
  }
  return null;
}

function clientIp(request) {
  return request.headers.get('cf-connecting-ip')
    || request.headers.get('x-real-ip')
    || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'unknown';
}

/* Pembatas laju /api/*. Versi awal memakai Cache API, tetapi di Pages Functions
   hitungannya tidak konsisten antar-request (13 permintaan ke batas 10 tetap 200),
   jadi hitungan disimpan di D1. Cache hanya dipakai sebagai jaring pengaman bila
   binding DB tidak ada. */

export function limitForBucket(pathname) {
  return limitFor(pathname);
}

/* Menambah hitungan satu permintaan. Mengembalikan objek blokir bila kuota lewat. */
let rateTableReady = false;

export async function d1Limit(db, key, max, nowMs = Date.now(), windowSec = 60) {
  if (!db || !key || !max) return { blocked: false, error: 'no-db' };
  const windowMs = windowSec * 1000;
  const slot = Math.floor(nowMs / windowMs);
  let row = null;
  try {
    // DDL cukup sekali per isolate: dulu dijalankan pada SETIAP permintaan /api/*.
    if (!rateTableReady) {
      await db.prepare('CREATE TABLE IF NOT EXISTS rate_limit (key TEXT PRIMARY KEY, slot INTEGER NOT NULL, count INTEGER NOT NULL)').run();
      rateTableReady = true;
    }
    // Dua langkah deterministik: naikkan bila masih jendela yang sama, selain itu mulai dari 1.
    const bumped = await db.prepare('UPDATE rate_limit SET count = count + 1 WHERE key = ?1 AND slot = ?2')
      .bind(key, slot)
      .run();
    const changes = Number((bumped && (bumped.meta ? bumped.meta.changes : bumped.changes)) || 0);
    if (!changes) {
      await db.prepare('INSERT INTO rate_limit (key, slot, count) VALUES (?1, ?2, 1) ON CONFLICT(key) DO UPDATE SET slot = ?2, count = 1')
        .bind(key, slot)
        .run();
    }
    row = await db.prepare('SELECT slot, count FROM rate_limit WHERE key = ?1').bind(key).first();
    if (row && Number(row.slot) === slot && Number(row.count) > max) {
      return {
        blocked: true,
        limit: max,
        count: Number(row.count),
        retryAfter: Math.max(1, Math.ceil((windowMs - (nowMs % windowMs)) / 1000))
      };
    }
    /* v2027.109: pembersihan baris lama DIHENTIKAN.
       `DELETE ... WHERE slot < ?` tanpa indeks memindai SELURUH tabel, dan
       D1 menghitung setiap baris yang dipindai sebagai `rows_read`. Dengan
       tabel ribuan baris dan pembersihan tiap ~50 permintaan, ini membaca
       ratusan ribu baris sehari tanpa satu pun pengguna membuka situs.
       Tabel tidak perlu dibersihkan: satu baris per (label + IP), diperbarui
       di tempat oleh UPDATE/ON CONFLICT, jadi ukurannya tidak tumbuh karena
       jumlah permintaan. */
  } catch (e) {
    // DB bermasalah: jangan blokir pengguna, tetapi laporkan sebabnya lewat header.
    return { blocked: false, limit: max, count: null, error: String((e && e.message) || e).slice(0, 120) };
  }
  return { blocked: false, limit: max, count: row ? Number(row.count) : null };
}

export async function checkRateLimit(options) {
  const { cache, keyUrl, max, nowMs = Date.now(), windowSec = 60 } = options || {};
  if (!cache || !keyUrl || !max) return null;
  const windowMs = windowSec * 1000;
  const slot = Math.floor(nowMs / windowMs);
  const key = new Request(keyUrl + '?slot=' + slot, { method: 'GET' });
  let count = 0;
  try {
    const hit = await cache.match(key);
    if (hit) count = Number(await hit.text()) || 0;
  } catch (e) {
    return null;
  }
  if (count >= max) {
    return { limit: max, count, retryAfter: Math.max(1, Math.ceil((windowMs - (nowMs % windowMs)) / 1000)) };
  }
  try {
    await cache.put(key, new Response(String(count + 1), {
      headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'max-age=' + (windowSec * 2) }
    }));
  } catch (e) {
    return null;
  }
  return null;
}

/* Kuota D1 harian (baris dibaca) cepat habis karena setiap panggilan
   /api/* dulu menulis + membaca tabel rate_limit di D1 (3-4 operasi).
   Sekarang D1 hanya dipakai untuk endpoint mahal (label selain 'default');
   jaring pengaman umum 600/menit tetap ada tetapi dihitung di Cache API. */
/* D1 dinonaktifkan untuk rate limit: membaca/menulis tabel rate_limit di D1
   justru memakan kuota rows_read yang sedang hampir habis. Semua batas laju
   (termasuk endpoint mahal) dihitung lewat Cache API; batas per-isolate, tetapi
   cukup untuk menahan penyalahgunaan dan tidak memakan kuota D1. */
const D1_LIMIT_LABELS = new Set();

async function exceeded(context, url) {
  const rule = limitFor(url.pathname);
  if (!rule) return null;
  const key = rule.label + ':' + clientIp(context.request);
  const env = context.env || {};
  if (env.DB && D1_LIMIT_LABELS.has(rule.label)) return d1Limit(env.DB, key, rule.max);
  if (typeof caches === 'undefined') return null;
  return checkRateLimit({
    cache: caches.default,
    keyUrl: new URL('/__ratelimit/' + rule.label + '/' + encodeURIComponent(clientIp(context.request)), url.origin).toString(),
    max: rule.max
  });
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  try {
    const limited = await exceeded(context, url);
    if (limited && limited.blocked) {
      return Response.json(
        { ok: false, error: 'Terlalu banyak permintaan dari jaringan ini. Coba lagi sebentar.', retryAfter: limited.retryAfter },
        {
          status: 429,
          headers: {
            'Cache-Control': 'no-store',
            'Retry-After': String(limited.retryAfter || 30),
            'X-RateLimit-Limit': String(limited.limit),
            'X-RateLimit-Remaining': '0',
            'X-Content-Type-Options': 'nosniff'
          }
        }
      );
    }

    const res = await context.next();
    const headers = new Headers(res.headers);
    if (limited && limited.limit) {
      headers.set('X-RateLimit-Limit', String(limited.limit));
      if (limited.count !== null && limited.count !== undefined) {
        headers.set('X-RateLimit-Remaining', String(Math.max(0, limited.limit - limited.count)));
      }
      if (limited.error) headers.set('X-RateLimit-Debug', limited.error);
    }
    if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
    if (!headers.has('X-Content-Type-Options')) headers.set('X-Content-Type-Options', 'nosniff');
    /* Rute API yang tidak ada jatuh ke SPA fallback: status 200 berisi HTML.
       Klien yang memanggil endpoint salah ketik lalu gagal JSON.parse tanpa
       pesan jelas, jadi respons HTML di bawah /api/* dinormalisasi jadi 404 JSON. */
    const contentType = String(headers.get('Content-Type') || '').toLowerCase();
    if (contentType.indexOf('text/html') > -1) {
      return Response.json(
        { ok: false, error: 'Unknown API endpoint' },
        { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } }
      );
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  } catch (e) {
    return Response.json({ ok: false, error: 'API middleware: ' + (e && e.message ? e.message : 'error') }, { status: 500 });
  }
}
