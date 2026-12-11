/* ============================================================================
   UJI NOTIFIKASI HP (satu perangkat, satu kali)
   ----------------------------------------------------------------------------
   "Aktif" hanya berarti perangkat terdaftar. Itu belum membuktikan notifikasi
   benar-benar sampai ke HP. Sebelum ini satu-satunya cara menguji adalah
   menekan Run workflow di GitHub dan menunggu event news.

   Alur: aplikasi meminta uji untuk perangkatnya sendiri (butuh sesi VIP) ->
   permintaan disimpan di D1 -> job news GitHub Actions (punya kunci VAPID
   privat) mengambil satu permintaan, mengirim, lalu mencatat hasilnya di
   /api/push/delivery sebagai kind 'test'. Aplikasi membaca catatan itu.

   Kunci privat VAPID TIDAK disimpan di Cloudflare, jadi pengiriman tetap di
   GitHub Actions. Endpoint ini hanya antrean, tanpa kunci dan tanpa email.
   ========================================================================== */

import { authenticateRequest, isPrivilegedVip } from '../../lib/auth.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sentinel-Key',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function response(data, status = 200) {
  return Response.json(data, { status, headers: CORS });
}

let _tableReady = false;
async function ensureTable(db) {
  if (_tableReady) return;
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS push_test_requests (
      endpoint     TEXT PRIMARY KEY,
      p256dh       TEXT NOT NULL,
      auth         TEXT NOT NULL,
      lang         TEXT DEFAULT 'en',
      requested_at INTEGER NOT NULL,
      sent_at      INTEGER,
      result       TEXT
    )
  `).run();
  _tableReady = true;
}

function sentinelAuthorized(request, env) {
  const key = request.headers.get('X-Sentinel-Key') || '';
  return !!(key && env.SENTINEL_SECRET && key === env.SENTINEL_SECRET);
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

/* Aplikasi: minta uji untuk perangkat ini. */
export async function onRequestPost(context) {
  const { request, env = {} } = context || {};
  if (!env.DB) return response({ ok: false, error: 'DB_NOT_BOUND' }, 500);

  let user = null;
  try { user = await authenticateRequest(request, env); } catch (e) {}
  if (!user || typeof user.email !== 'string' || !user.email.trim()) {
    return response({ ok: false, error: 'AUTH_REQUIRED' }, 401);
  }
  if (!isPrivilegedVip(user)) return response({ ok: false, error: 'VIP_REQUIRED' }, 403);
  const email = user.email.trim().toLowerCase();

  let body = null;
  try { body = await request.json(); } catch (e) { return response({ ok: false, error: 'BAD_JSON' }, 400); }
  const endpoint = String((body && body.endpoint) || '').trim();
  if (!/^https:\/\//i.test(endpoint) || endpoint.length > 900) {
    return response({ ok: false, error: 'ENDPOINT_REQUIRED' }, 400);
  }

  await ensureTable(env.DB);
  const row = await env.DB.prepare(
    'SELECT endpoint, p256dh, auth, lang FROM push_subscriptions WHERE endpoint = ?1 AND owner_email = ?2'
  ).bind(endpoint, email).first();
  /* Perangkat ini belum tersimpan untuk akun ini -> jangan uji perangkat orang
     lain dan jangan uji alamat yang tidak ada. */
  if (!row) return response({ ok: false, error: 'DEVICE_NOT_REGISTERED' }, 409);

  const now = Date.now();
  await env.DB.prepare(
    'DELETE FROM push_test_requests WHERE requested_at < ?1'
  ).bind(now - 24 * 3600 * 1000).run();
  await env.DB.prepare(`
    INSERT INTO push_test_requests (endpoint, p256dh, auth, lang, requested_at, sent_at, result)
    VALUES (?1, ?2, ?3, ?4, ?5, NULL, NULL)
    ON CONFLICT(endpoint) DO UPDATE SET
      p256dh = excluded.p256dh,
      auth = excluded.auth,
      lang = excluded.lang,
      requested_at = excluded.requested_at,
      sent_at = NULL,
      result = NULL
  `).bind(row.endpoint, row.p256dh, row.auth, String(row.lang || 'en'), now).run();

  return response({ ok: true, queued: true, at: now });
}

/* Pengirim (GitHub Actions, header X-Sentinel-Key): ambil satu permintaan uji. */
export async function onRequestGet(context) {
  const { request, env = {} } = context || {};
  if (!sentinelAuthorized(request, env)) return response({ ok: false, error: 'UNAUTHORIZED' }, 401);
  if (!env.DB) return response({ ok: false, error: 'DB_NOT_BOUND' }, 500);

  await ensureTable(env.DB);
  const row = await env.DB.prepare(
    'SELECT endpoint, p256dh, auth, lang, requested_at FROM push_test_requests WHERE sent_at IS NULL ORDER BY requested_at ASC LIMIT 1'
  ).first();
  if (!row) return response({ ok: true, request: null });

  await env.DB.prepare('UPDATE push_test_requests SET sent_at = ?1 WHERE endpoint = ?2')
    .bind(Date.now(), row.endpoint).run();

  return response({
    ok: true,
    request: {
      endpoint: row.endpoint,
      keys: { p256dh: row.p256dh, auth: row.auth },
      lang: String(row.lang || 'en').toLowerCase().startsWith('id') ? 'id' : 'en',
      at: Number(row.requested_at) || 0
    }
  });
}
