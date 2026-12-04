/* Kunci publik VAPID untuk browser. Aman dipublikasikan: tanpa private key
   (yang hanya ada di secret GitHub) kunci ini tidak bisa dipakai mengirim.
   Kalau belum diset, halaman menampilkan "belum aktif" dan tidak berpura-pura
   bisa berlangganan. */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=300'
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  const key = String(env.VAPID_PUBLIC_KEY || '').trim();
  if (!key) {
    return Response.json({ ok: false, error: 'NOT_CONFIGURED' }, { status: 503, headers: CORS });
  }
  return Response.json({ ok: true, key }, { status: 200, headers: CORS });
}
