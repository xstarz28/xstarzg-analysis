/* ============================================================================
   LANGGANAN WEB PUSH (notifikasi HP tanpa membuka aplikasi)
   ----------------------------------------------------------------------------
   Satu baris per perangkat (endpoint unik). Disimpan di D1 supaya pengirim
   push (GitHub Actions) bisa membaca daftar perangkat tanpa kuota Functions
   untuk tiap pengiriman.

   Kenapa perangkat, bukan chat: endpoint push adalah alamat perangkat dari
   browser (FCM/APNs). Kalau pengguna memasang aplikasi di dua HP, keduanya
   punya baris sendiri dan bisa dicabut sendiri-sendiri.
   ========================================================================== */

import { authenticateRequest, isPrivilegedVip } from '../../lib/auth.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function response(data, status = 200) {
  return Response.json(data, { status, headers: CORS });
}

let _pushSubscribeTableReady = false;
async function ensureTable(db) {
  if (_pushSubscribeTableReady) return;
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
  _pushSubscribeTableReady = true;
}

function normaliseLanguage(value) {
  const v = String(value || '').toLowerCase();
  if (!v) return 'en';
  return v.startsWith('id') ? 'id' : 'en';
}

function validSubscription(sub) {
  if (!sub || typeof sub !== 'object') return null;
  const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint.trim() : '';
  const keys = sub.keys || {};
  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : '';
  if (!/^https:\/\//i.test(endpoint) || endpoint.length > 900) return null;
  if (!p256dh || !auth || p256dh.length > 200 || auth.length > 100) return null;
  return { endpoint, p256dh, auth };
}

async function requireVipUser(request, env) {
  let user = null;
  try {
    user = await authenticateRequest(request, env);
  } catch (e) {}
  if (!user || typeof user.email !== 'string' || !user.email.trim()) {
    return { error: response({ ok: false, error: 'AUTH_REQUIRED' }, 401) };
  }
  if (!isPrivilegedVip(user)) {
    return { error: response({ ok: false, error: 'VIP_REQUIRED' }, 403) };
  }
  return { user, email: user.email.trim().toLowerCase() };
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestPost(context) {
  const { request, env = {} } = context || {};
  if (!env.DB) return response({ ok: false, error: 'DB_NOT_BOUND' }, 500);

  const gate = await requireVipUser(request, env);
  if (gate.error) return gate.error;

  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    return response({ ok: false, error: 'BAD_JSON' }, 400);
  }

  const sub = validSubscription(body && body.subscription);
  if (!sub) return response({ ok: false, error: 'INVALID_SUBSCRIPTION' }, 400);
  const lang = normaliseLanguage(body && body.lang);

  await ensureTable(env.DB);
  await env.DB.prepare(`
    INSERT INTO push_subscriptions (endpoint, owner_email, p256dh, auth, lang, created_at, user_agent)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    ON CONFLICT(endpoint) DO UPDATE SET
      owner_email = excluded.owner_email,
      p256dh = excluded.p256dh,
      auth = excluded.auth,
      lang = excluded.lang,
      user_agent = excluded.user_agent
  `).bind(
    sub.endpoint,
    gate.email,
    sub.p256dh,
    sub.auth,
    lang,
    Date.now(),
    String(request.headers.get('User-Agent') || '').slice(0, 200)
  ).run();

  return response({ ok: true, subscribed: true, lang });
}

export async function onRequestDelete(context) {
  const { request, env = {} } = context || {};
  if (!env.DB) return response({ ok: false, error: 'DB_NOT_BOUND' }, 500);

  const gate = await requireVipUser(request, env);
  if (gate.error) return gate.error;

  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    body = null;
  }
  const endpoint = String((body && (body.endpoint || (body.subscription && body.subscription.endpoint))) || '').trim();
  if (!endpoint) return response({ ok: false, error: 'ENDPOINT_REQUIRED' }, 400);

  await ensureTable(env.DB);
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1 AND owner_email = ?2')
    .bind(endpoint, gate.email).run();

  return response({ ok: true, removed: true });
}
