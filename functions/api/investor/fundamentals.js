/* ============================================================================
   /api/investor/fundamentals?symbol=KO
   ----------------------------------------------------------------------------
   Valuasi untuk emiten pelapor SEC (P/E, P/B, dividend yield, ROE, net margin).
   Dipisah dari /api/investor/snapshot karena SEC butuh beberapa subrequest per
   emiten: menyatukannya ke snapshot membuat batas subrequest Cloudflare (50)
   terlampaui dan sebagian instrumen gagal. Halaman investor memanggil endpoint
   ini hanya untuk emiten yang memang punya laporan (3 dari 35).

   Cache edge 6 jam; hasil "tidak tersedia" juga dikembalikan apa adanya agar
   ETF/indeks tidak diisi angka karangan.
   ========================================================================== */

import { fetchFundamentals } from '../../lib/fundamentals.js';
import { INVESTOR_UNIVERSE } from '../../lib/investor-universe.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const symbol = String(url.searchParams.get('symbol') || '').trim().toUpperCase();
  const entry = INVESTOR_UNIVERSE.find((i) => i.symbol === symbol);
  if (!entry) {
    return Response.json({ ok: false, error: 'Simbol tidak ada di katalog investor.' }, { status: 404, headers: CORS });
  }
  if (!entry.fundamental) {
    return Response.json({
      ok: true,
      symbol,
      available: false,
      reason: 'ETF/indeks tidak melaporkan laporan keuangan perusahaan, jadi valuasi tidak dihitung.',
      metrics: null
    }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' } });
  }

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`https://investor.internal/fundamentals/${encodeURIComponent(symbol)}`, { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const cached = await hit.json();
      return Response.json({ ...cached, cached: true }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' } });
    }
  }

  try {
    const f = await fetchFundamentals(symbol);
    const body = {
      ok: true,
      symbol,
      available: !!(f && f.available),
      reason: (f && f.reason) || null,
      metrics: (f && f.available) ? {
        per: f.metrics.per,
        pb: f.metrics.priceToBook,
        divYield: f.metrics.dividendYieldPct,
        roe: f.metrics.roePct,
        netMargin: f.metrics.netMarginPct,
        asOf: f.metrics.newestPeriodEnd,
        source: 'SEC EDGAR'
      } : null
    };
    if (cache && body.available) {
      context.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=21600' }
      })));
    }
    return Response.json(body, { headers: { ...CORS, 'Cache-Control': 'public, max-age=600' } });
  } catch (e) {
    return Response.json({ ok: false, symbol, error: String((e && e.message) || e).slice(0, 160) }, { status: 502, headers: CORS });
  }
}
