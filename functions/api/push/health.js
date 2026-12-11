/* ============================================================================
   DIAGNOSA PUSH (angka saja, tanpa login)
   ----------------------------------------------------------------------------
   Menjawab "kenapa notifikasi news tidak sampai ke HP" dengan FAKTA, bukan
   dugaan. Tanpa endpoint ini, jawaban itu hanya bisa dibaca setelah login
   Owner/VIP, sehingga pemilik akun tidak bisa memastikan apa pun sendiri.

   Yang dikembalikan hanya hitungan dan status:
     vapidSet    : kunci publik VAPID terpasang di Cloudflare atau tidak
     sentinelSet : kunci pengirim (SENTINEL_SECRET) terpasang atau tidak
     dbReady     : tabel langganan bisa dibaca atau tidak
     devices     : jumlah perangkat terdaftar (angka, bukan endpoint/email)
     delivery    : catatan pengiriman terakhir per jenis (news/signal)

   TIDAK ada endpoint perangkat, email, atau kunci yang keluar dari sini.
   ========================================================================== */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function response(data, status = 200) {
  return Response.json(data, { status, headers: CORS });
}

async function countDevices(db) {
  try {
    const row = await db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first();
    return { dbReady: true, devices: Number(row && row.n) || 0 };
  } catch (e) {
    return { dbReady: false, devices: null, dbError: String((e && e.message) || e).slice(0, 120) };
  }
}

async function loadDelivery(db) {
  try {
    const res = await db.prepare('SELECT kind, at, sent, total, skipped FROM push_delivery').all();
    const rows = (res && res.results) || [];
    const out = {};
    rows.forEach((r) => {
      out[r.kind] = {
        at: Number(r.at) || 0,
        sent: Number(r.sent) || 0,
        total: Number(r.total) || 0,
        skipped: String(r.skipped || '')
      };
    });
    return out;
  } catch (e) {
    return {};
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  const body = {
    ok: true,
    vapidSet: !!String(env.VAPID_PUBLIC_KEY || '').trim(),
    sentinelSet: !!String(env.SENTINEL_SECRET || '').trim(),
    dbReady: false,
    devices: null,
    delivery: {}
  };
  if (!env.DB) return response({ ...body, dbReady: false, devices: null, error: 'DB_NOT_BOUND' });

  const counted = await countDevices(env.DB);
  body.dbReady = counted.dbReady;
  body.devices = counted.devices;
  if (counted.dbError) body.dbError = counted.dbError;
  body.delivery = await loadDelivery(env.DB);
  return response(body);
}
