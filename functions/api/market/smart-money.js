/* ============================================================================
   /api/market/smart-money — arus wallet Smart Money on-chain (7 hari).
   ----------------------------------------------------------------------------
   Sumber: Nansen API `POST /api/v1/smart-money/netflow` (label Smart Money
   milik Nansen, bukan tebakan kita). Ini SATU-SATUNYA penyedia yang punya
   endpoint netflow siap pakai DAN plan gratis: 10 kredit/hari, endpoint ini
   5 kredit → maksimal 2 panggilan/hari. Karena itu hasilnya di-cache 11 jam
   di D1 + edge, dan endpoint tidak pernah memanggil Nansen tanpa kunci.

   Tanpa `NANSEN_API_KEY` endpoint menjawab `{ ok:false, reason:'not_connected' }`
   dan UI tidak menampilkan panel — tidak ada angka karangan.
   ========================================================================== */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

const CACHE_ID = 'smart_money_netflow_v1';
const TTL_MS = 11 * 60 * 60 * 1000;
const UPSTREAM = 'https://api.nansen.ai/api/v1/smart-money/netflow';
const PER_PAGE = 1000;
const TOP_N = 5;

let memory = { at: 0, data: null };

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function sectorOf(row) {
  const s = Array.isArray(row && row.token_sectors) ? row.token_sectors.filter(Boolean) : [];
  return s.length ? String(s[0]) : '';
}

/* Satu respons (1000 baris, urut netflow 7d DESC) dipakai untuk dua daftar:
   yang paling diborong dan yang paling dilepas. Tidak ada angka tambahan yang
   dikarang — hanya token & nilai yang benar-benar dikembalikan Nansen. */
export function summarizeNetflow(payload) {
  const rows = Array.isArray(payload && payload.data) ? payload.data : [];
  const clean = rows
    .filter(r => r && r.token_symbol && Number.isFinite(Number(r.net_flow_7d_usd)))
    .map(r => ({
      symbol: String(r.token_symbol),
      chain: String(r.chain || ''),
      sector: sectorOf(r),
      netflow7d: Math.round(num(r.net_flow_7d_usd)),
      traders: Math.round(num(r.trader_count)),
      marketCap: Math.round(num(r.market_cap_usd))
    }));

  const inflow = clean.filter(r => r.netflow7d > 0)
    .sort((a, b) => b.netflow7d - a.netflow7d).slice(0, TOP_N);
  const outflow = clean.filter(r => r.netflow7d < 0)
    .sort((a, b) => a.netflow7d - b.netflow7d).slice(0, TOP_N);

  return {
    ok: inflow.length > 0 || outflow.length > 0,
    inflow,
    outflow,
    scanned: clean.length,
    source: 'NANSEN',
    endpoint: 'smart-money/netflow',
    window: '7d'
  };
}

async function d1Read(env) {
  if (!env || !env.DB) return null;
  try {
    const row = await env.DB.prepare('SELECT payload, updated_at FROM smart_money_cache WHERE id = ?').bind(CACHE_ID).first();
    if (!row || !row.payload) return null;
    return { data: JSON.parse(row.payload), updatedAt: Number(row.updated_at || 0) };
  } catch (e) {
    return null;
  }
}

async function d1Write(env, data) {
  if (!env || !env.DB) return;
  try {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS smart_money_cache (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL)').run();
    await env.DB.prepare('INSERT INTO smart_money_cache (id, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at')
      .bind(CACHE_ID, JSON.stringify(data), Number(data.updatedAt) || Date.now()).run();
  } catch (e) {
    /* Cache opsional: data segar tetap dikembalikan. */
  }
}

async function fetchNansen(env) {
  const res = await fetch(UPSTREAM, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: env.NANSEN_API_KEY },
    body: JSON.stringify({
      chains: ['all'],
      order_by: [{ field: 'net_flow_7d_usd', direction: 'DESC' }],
      pagination: { page: 1, per_page: PER_PAGE }
    })
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error('Nansen HTTP ' + res.status + (detail ? ': ' + detail.slice(0, 160) : ''));
    err.status = res.status;
    throw err;
  }
  const payload = await res.json();
  const summary = summarizeNetflow(payload);
  return {
    ...summary,
    updatedAt: Date.now(),
    creditsCost: res.headers.get('X-Nansen-Credits-Cost') || null,
    creditsRemaining: res.headers.get('X-Nansen-Credits-Remaining') || null
  };
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const env = context.env || {};
  if (!env.NANSEN_API_KEY) {
    return Response.json({ ok: false, reason: 'not_connected', message: 'NANSEN_API_KEY belum diset di environment Cloudflare Pages.' }, {
      headers: { ...CORS, 'Cache-Control': 'public, max-age=600' }
    });
  }

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request('https://market.internal/smart-money/v1', { method: 'GET' });

  if (memory.data && Date.now() - memory.at < TTL_MS) {
    return Response.json({ ...memory.data, cache: 'memory' }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' } });
  }
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const cached = await hit.json();
      if (cached && cached.updatedAt && Date.now() - cached.updatedAt < TTL_MS) {
        memory = { at: cached.updatedAt, data: cached };
        return Response.json({ ...cached, cache: 'edge' }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' } });
      }
    }
  }
  const stored = await d1Read(env);
  if (stored && stored.data && Date.now() - stored.updatedAt < TTL_MS) {
    memory = { at: stored.updatedAt, data: stored.data };
    return Response.json({ ...stored.data, cache: 'd1' }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' } });
  }

  try {
    const fresh = await fetchNansen(env);
    memory = { at: Date.now(), data: fresh };
    await d1Write(env, fresh);
    if (cache) {
      context.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(fresh), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=21600' }
      })));
    }
    return Response.json({ ...fresh, cache: 'fresh' }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' } });
  } catch (error) {
    if (stored && stored.data) {
      return Response.json({ ...stored.data, ok: false, stale: true, cache: 'd1-stale', error: String(error.message || error).slice(0, 200) }, {
        headers: { ...CORS, 'Cache-Control': 'no-store' }
      });
    }
    return Response.json({ ok: false, reason: 'upstream_error', error: String(error.message || error).slice(0, 200) }, {
      status: 502, headers: { ...CORS, 'Cache-Control': 'no-store' }
    });
  }
}

export const __testHooks = { summarizeNetflow, d1Read, d1Write, fetchNansen };
