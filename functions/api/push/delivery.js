/* ============================================================================
   CATATAN PENGIRIMAN PUSH TERAKHIR
   ----------------------------------------------------------------------------
   Menjawab "notifikasi terakhir benar-benar berangkat atau tidak, dan kalau
   tidak, kenapa". Dulu jawabannya hanya ada di log GitHub Actions (butuh hak
   admin). Sekarang setiap percobaan kirim dicatat satu baris di D1, dan panel
   notifikasi di aplikasi menampilkannya.

   POST  : dipakai scripts/push-send.mjs (header X-Sentinel-Key).
   GET   : dipakai aplikasi (butuh sesi Owner/VIP).
   Satu baris per jenis (news / signal), jadi rows_read tetap kecil.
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
    CREATE TABLE IF NOT EXISTS push_delivery (
      kind    TEXT PRIMARY KEY,
      at      INTEGER NOT NULL,
      sent    INTEGER NOT NULL,
      total   INTEGER NOT NULL,
      skipped TEXT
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

export async function onRequestPost(context) {
  const { request, env = {} } = context || {};
  if (!sentinelAuthorized(request, env)) return response({ ok: false, error: 'UNAUTHORIZED' }, 401);
  if (!env.DB) return response({ ok: false, error: 'DB_NOT_BOUND' }, 500);

  let body = null;
  try { body = await request.json(); } catch (e) { return response({ ok: false, error: 'BAD_JSON' }, 400); }
  /* news_ping = denyut job news tanpa event; dipakai untuk membuktikan pengirim
     berjalan dan kuncinya diterima, tanpa menimpa catatan kiriman news asli. */
  const requested = String((body && body.kind) || 'signal').toLowerCase();
  /* 'test' = uji notifikasi yang diminta pengguna dari panel; dicatat terpisah
     supaya uji tidak pernah menimpa catatan kiriman news yang sebenarnya. */
  const kind = requested === 'news' ? 'news'
    : requested === 'news_ping' ? 'news_ping'
    : requested === 'test' ? 'test'
    : 'signal';
  const sent = Math.max(0, Number(body && body.sent) || 0);
  const total = Math.max(0, Number(body && body.total) || 0);
  const skipped = String((body && body.skipped) || '').slice(0, 60) || (sent > 0 ? '' : 'UNKNOWN');

  await ensureTable(env.DB);
  await env.DB.prepare(`
    INSERT INTO push_delivery (kind, at, sent, total, skipped)
    VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT(kind) DO UPDATE SET
      at = excluded.at,
      sent = excluded.sent,
      total = excluded.total,
      skipped = excluded.skipped
  `).bind(kind, Date.now(), sent, total, skipped).run();

  return response({ ok: true });
}

export async function onRequestGet(context) {
  const { request, env = {} } = context || {};
  if (!env.DB) return response({ ok: false, error: 'DB_NOT_BOUND' }, 500);

  let user = null;
  try { user = await authenticateRequest(request, env); } catch (e) {}
  if (!user || !user.email) return response({ ok: false, error: 'AUTH_REQUIRED' }, 401);
  if (!isPrivilegedVip(user)) return response({ ok: false, error: 'VIP_REQUIRED' }, 403);

  await ensureTable(env.DB);
  const res = await env.DB.prepare('SELECT kind, at, sent, total, skipped FROM push_delivery').all();
  const rows = (res && res.results) || [];
  const out = {};
  rows.forEach((r) => {
    out[r.kind] = { at: Number(r.at) || 0, sent: Number(r.sent) || 0, total: Number(r.total) || 0, skipped: r.skipped || '' };
  });
  return response({ ok: true, delivery: out });
}
