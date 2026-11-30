/* Middleware /api/*: keamanan respons + pembatas laju untuk endpoint mahal.
   Pembatas laju memakai Cache API (tanpa KV/D1 tambahan) sehingga tidak menambah
   biaya penyimpanan. Tujuannya melindungi kuota dan mencegah endpoint publik
   dipakai sebagai proxy gratis oleh pihak lain. */
const LIMITS = [
  { pattern: /^\/api\/dex\/analysis/, max: 30, label: 'dex' },
  { pattern: /^\/api\/market\/fundamentals/, max: 20, label: 'fundamentals' },
  { pattern: /^\/api\/market\/ohlcv/, max: 120, label: 'ohlcv' },
  { pattern: /^\/api\/analysis/, max: 60, label: 'analysis' },
  { pattern: /^\/api\/billing\/verify/, max: 10, label: 'billing' },
  { pattern: /^\/api\//, max: 240, label: 'default' }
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
export async function d1Limit(db, key, max, nowMs = Date.now(), windowSec = 60) {
  if (!db || !key || !max) return null;
  const windowMs = windowSec * 1000;
  const slot = Math.floor(nowMs / windowMs);
  try {
    await db.prepare('CREATE TABLE IF NOT EXISTS rate_limit (key TEXT PRIMARY KEY, slot INTEGER NOT NULL, count INTEGER NOT NULL)').run();
    await db.prepare('INSERT INTO rate_limit (key, slot, count) VALUES (?1, ?2, 1) ON CONFLICT(key) DO UPDATE SET count = CASE WHEN slot = ?2 THEN count + 1 ELSE 1 END, slot = ?2')
      .bind(key, slot)
      .run();
    const row = await db.prepare('SELECT slot, count FROM rate_limit WHERE key = ?1').bind(key).first();
    if (row && Number(row.slot) === slot && Number(row.count) > max) {
      return {
        limit: max,
        count: Number(row.count),
        retryAfter: Math.max(1, Math.ceil((windowMs - (nowMs % windowMs)) / 1000))
      };
    }
    // Bersihkan baris lama sesekali agar tabel tidak tumbuh tanpa batas.
    if (Math.random() < 0.02) {
      try { await db.prepare('DELETE FROM rate_limit WHERE slot < ?1').bind(slot - 5).run(); } catch (e) { /* opsional */ }
    }
  } catch (e) {
    return null; // DB bermasalah: jangan blokir pengguna
  }
  return null;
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

async function exceeded(context, url) {
  const rule = limitFor(url.pathname);
  if (!rule) return null;
  const key = rule.label + ':' + clientIp(context.request);
  const env = context.env || {};
  if (env.DB) {
    const blocked = await d1Limit(env.DB, key, rule.max);
    if (blocked) return blocked;
    return null;
  }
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
    if (limited) {
      return Response.json(
        { ok: false, error: 'Terlalu banyak permintaan dari jaringan ini. Coba lagi sebentar.', retryAfter: limited.retryAfter },
        {
          status: 429,
          headers: {
            'Cache-Control': 'no-store',
            'Retry-After': String(limited.retryAfter),
            'X-RateLimit-Limit': String(limited.limit),
            'X-Content-Type-Options': 'nosniff'
          }
        }
      );
    }

    const res = await context.next();
    const headers = new Headers(res.headers);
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
