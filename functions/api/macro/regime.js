/* ==================== GLOBAL MACRO REGIME MAP ====================
   Cadangan live. Sumber utama halaman adalah /data/macro.json yang dibangun
   GitHub Actions: IP Cloudflare sering ditolak Yahoo (429), sehingga menghitung
   di dalam Function membuat peta macro kosong. Endpoint ini tetap mencoba live,
   lalu memakai file statis bila Yahoo gagal.
   ========================================================================= */

import { computeMacro, classifyRegime, clampScore } from '../../lib/macro-regime.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=1800'
};
let cache = { ts: 0, data: null };
const TTL = 30 * 60 * 1000;

async function readStatic(request) {
  try {
    const res = await fetch(new URL('/data/macro.json', request.url), { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const j = await res.json();
    return j && j.ok ? j : null;
  } catch (e) {
    return null;
  }
}

export async function onRequestGet(context) {
  if (context.request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const now = Date.now();
  if (cache.data && now - cache.ts < TTL) {
    return new Response(JSON.stringify({ ...cache.data, cache: 'memory' }), { status: 200, headers: CORS });
  }
  const live = await computeMacro().catch(() => null);
  if (live) {
    cache = { ts: now, data: live };
    return new Response(JSON.stringify({ ...live, cache: 'live' }), { status: 200, headers: CORS });
  }
  const stat = await readStatic(context.request);
  if (stat) {
    cache = { ts: now, data: stat };
    return new Response(JSON.stringify({ ...stat, cache: 'static' }), { status: 200, headers: CORS });
  }
  return new Response(JSON.stringify({ ok: false, error: 'MACRO_UNAVAILABLE', ts: now }), { status: 200, headers: CORS });
}

export const __macro = { computeMacro, classifyRegime, clampScore };
