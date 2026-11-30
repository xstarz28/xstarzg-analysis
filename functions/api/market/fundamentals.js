import { fetchFundamentals } from '../../lib/fundamentals.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

/* Cache edge 6 jam: laporan SEC tidak berubah tiap menit, dan ini menjaga
   pemakaian kuota Functions tetap kecil untuk halaman fundamental. */
export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const symbol = String(url.searchParams.get('symbol') || '').trim().toUpperCase();
  if (!symbol) {
    return Response.json({ ok: false, error: 'Parameter symbol wajib diisi.' }, { status: 400, headers: CORS });
  }

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`https://fundamentals.internal/${encodeURIComponent(symbol)}`, { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const cached = await hit.json();
      return Response.json({ ...cached, cached: true }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=600' } });
    }
  }

  try {
    const data = await fetchFundamentals(symbol);
    const body = { ok: true, ...data };
    if (cache && data.available) {
      await cache.put(cacheKey, new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=21600' }
      }));
    }
    return Response.json(body, { headers: { ...CORS, 'Cache-Control': 'public, max-age=600' } });
  } catch (error) {
    const message = String(error && error.message || error);
    const status = message === 'INVALID_SYMBOL' ? 400 : 502;
    return Response.json({ ok: false, error: message }, { status, headers: CORS });
  }
}
