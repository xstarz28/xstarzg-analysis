/* ============================================================================
   DAFTAR LANGGANAN PUSH UNTUK SENTINEL
   ----------------------------------------------------------------------------
   Hanya bisa dibaca/diubah dengan header X-Sentinel-Key (SENTINEL_SECRET).
   Dipakai scripts/push-send.mjs di GitHub Actions: ambil daftar perangkat,
   kirim notifikasi, lalu hapus endpoint yang sudah mati (404/410).

   Kunci hanya membuka endpoint dan kunci publik perangkat (p256dh/auth) yang
   memang dipakai untuk mengirim ke perangkat itu — bukan email atau riwayat.
   ========================================================================== */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Sentinel-Key',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function response(data, status = 200) {
  return Response.json(data, { status, headers: CORS });
}

let _pushSubscriptionsTableReady = false;
async function ensureTable(db) {
  if (_pushSubscriptionsTableReady) return;
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint     TEXT PRIMARY KEY,
      owner_email  TEXT NOT NULL,
      p256dh       TEXT NOT NULL,
      auth         TEXT NOT NULL,
      lang         TEXT DEFAULT 'en',
      created_at   INTEGER NOT NULL,
      user_agent   TEXT
    )
  `).run();
  _pushSubscriptionsTableReady = true;
}

function sentinelAuthorized(request, env) {
  const key = request.headers.get('X-Sentinel-Key') || '';
  return !!(key && env.SENTINEL_SECRET && key === env.SENTINEL_SECRET);
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const { request, env = {} } = context || {};
  if (!sentinelAuthorized(request, env)) return response({ ok: false, error: 'UNAUTHORIZED' }, 401);
  if (!env.DB) return response({ ok: false, error: 'DB_NOT_BOUND' }, 500);

  await ensureTable(env.DB);
  const res = await env.DB.prepare(
    'SELECT endpoint, p256dh, auth, lang, created_at FROM push_subscriptions ORDER BY created_at DESC LIMIT 500'
  ).all();
  const rows = (res && res.results) || [];
  return response({
    ok: true,
    count: rows.length,
    subscriptions: rows.map((r) => ({
      endpoint: r.endpoint,
      keys: { p256dh: r.p256dh, auth: r.auth },
      lang: String(r.lang || 'en').toLowerCase().startsWith('id') ? 'id' : 'en',
      createdAt: r.created_at
    }))
  });
}

export async function onRequestDelete(context) {
  const { request, env = {} } = context || {};
  if (!sentinelAuthorized(request, env)) return response({ ok: false, error: 'UNAUTHORIZED' }, 401);
  if (!env.DB) return response({ ok: false, error: 'DB_NOT_BOUND' }, 500);

  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    body = null;
  }
  const list = Array.isArray(body && body.endpoints) ? body.endpoints : [];
  const clean = list.filter((e) => typeof e === 'string' && e.length > 8).slice(0, 200);
  if (!clean.length) return response({ ok: false, error: 'ENDPOINTS_REQUIRED' }, 400);

  await ensureTable(env.DB);
  let removed = 0;
  for (const endpoint of clean) {
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).run();
    removed++;
  }
  return response({ ok: true, removed });
}
