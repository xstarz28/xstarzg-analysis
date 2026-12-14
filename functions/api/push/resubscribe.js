/* ============================================================================
   GANTI ALAMAT PUSH SAAT BROWSER MEMUTAR LANGGANAN
   ----------------------------------------------------------------------------
   Chrome/Android kadang mengganti endpoint push perangkat dengan sendirinya
   (mis. setelah pembaruan Chrome, pembersihan data layanan push, atau lama
   tidak dibuka). Alamat lama langsung mati, jadi setiap kiriman berikutnya
   gagal 404/410 dan dibuang dari D1. Dulu perangkat baru terdaftar lagi
   SETELAH pengguna membuka situs — itulah gejala "notifikasi baru muncul
   kalau Chrome dibuka".

   Service worker sekarang mendengar event pushsubscriptionchange dan melapor
   ke endpoint ini. Bukti kepemilikan adalah alamat LAMA: hanya pemegang
   langganan lama yang bisa menggantinya dengan alamat baru. Tidak ada kunci
   VAPID dan tidak ada email di sini.
   ========================================================================== */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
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
  _tableReady = true;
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

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestPost(context) {
  const { request, env = {} } = context || {};
  if (!env.DB) return response({ ok: false, error: 'DB_NOT_BOUND' }, 500);

  let body = null;
  try {
    body = await request.json();
  } catch (e) {
    return response({ ok: false, error: 'BAD_JSON' }, 400);
  }

  const oldEndpoint = String((body && (body.endpoint || body.oldEndpoint)) || '').trim();
  const sub = validSubscription(body && body.subscription);
  if (!/^https:\/\//i.test(oldEndpoint) || oldEndpoint.length > 900) {
    return response({ ok: false, error: 'OLD_ENDPOINT_REQUIRED' }, 400);
  }
  if (!sub) return response({ ok: false, error: 'INVALID_SUBSCRIPTION' }, 400);

  await ensureTable(env.DB);
  const row = await env.DB.prepare(
    'SELECT owner_email, lang, user_agent FROM push_subscriptions WHERE endpoint = ?1'
  ).bind(oldEndpoint).first();
  /* Alamat lama tidak dikenal: perangkat ini memang belum terdaftar, atau
     pengirim sudah membuangnya. Jangan menebak pemiliknya. */
  if (!row) return response({ ok: false, error: 'UNKNOWN_DEVICE' }, 404);

  if (sub.endpoint !== oldEndpoint) {
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1')
      .bind(oldEndpoint).run();
  }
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
    String(row.owner_email || ''),
    sub.p256dh,
    sub.auth,
    String(row.lang || 'en'),
    Date.now(),
    String(row.user_agent || '')
  ).run();

  return response({ ok: true, rotated: sub.endpoint !== oldEndpoint });
}
