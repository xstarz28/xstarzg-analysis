/* ============================================================================
   STATUS NOTIFIKASI HP UNTUK PERANGKAT INI
   ----------------------------------------------------------------------------
   Menjawab satu pertanyaan yang sebelumnya tidak bisa dijawab siapa pun:
   "perangkat saya SUDAH terdaftar di server atau belum?"

   Dulu pengguna hanya melihat "✅ aktif" dari browser (izin + langganan push di
   perangkat), padahal baris di D1 bisa saja belum ada — misalnya langganan
   dibuat waktu belum masuk akun VIP, atau server menolak simpan. Akibatnya
   situs bilang aktif, tetapi tidak ada perangkat yang bisa dikirimi.

   Endpoint ini hanya mengembalikan hitungan, bukan email atau endpoint orang
   lain. Butuh akun (VIP/Owner seperti endpoint langganan).
   ========================================================================== */

import { authenticateRequest, isPrivilegedVip } from '../../lib/auth.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function response(data, status = 200) {
  return Response.json(data, { status, headers: CORS });
}

let _pushStatusTableReady = false;
async function ensureTable(db) {
  if (_pushStatusTableReady) return;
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
  _pushStatusTableReady = true;
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const { request, env = {} } = context || {};
  if (!env.DB) return response({ ok: false, error: 'DB_NOT_BOUND' }, 500);

  let user = null;
  try {
    user = await authenticateRequest(request, env);
  } catch (e) {}
  if (!user || typeof user.email !== 'string' || !user.email.trim()) {
    return response({ ok: false, error: 'AUTH_REQUIRED' }, 401);
  }
  if (!isPrivilegedVip(user)) {
    return response({ ok: false, error: 'VIP_REQUIRED' }, 403);
  }
  const email = user.email.trim().toLowerCase();
  const endpoint = String(new URL(request.url).searchParams.get('endpoint') || '').trim();

  await ensureTable(env.DB);
  const mine = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE owner_email = ?1')
    .bind(email).first();
  const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first();
  let thisDevice = null;
  if (endpoint) {
    const row = await env.DB.prepare('SELECT endpoint FROM push_subscriptions WHERE endpoint = ?1')
      .bind(endpoint).first();
    thisDevice = !!row;
  }

  return response({
    ok: true,
    devices: Number(mine && mine.n) || 0,
    totalDevices: Number(total && total.n) || 0,
    thisDevice
  });
}
