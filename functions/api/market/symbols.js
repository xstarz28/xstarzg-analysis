/* ============================================================================
   /api/market/symbols — DAFTAR PASANGAN KRIPTO DARI SEMUA BURSA YANG DIDUKUNG
   ----------------------------------------------------------------------------
   Pencarian instrumen di klien dulu hanya memuat ticker Binance. Akibatnya pair
   yang tidak listed di Binance (contoh nyata: NAORIS/USDT, hanya ada di BingX &
   MEXC) tidak pernah muncul di pencarian, padahal mesin analisis sudah bisa
   mengambil candle-nya (Binance -> Bybit -> OKX -> MEXC -> BingX).

   Endpoint ini menggabungkan daftar simbol publik (tanpa API key) dari
   BingX spot, BingX perpetual, MEXC, dan OKX, menormalkannya ke BASE/USDT,
   membuang token leveraged (3L/3S/5L/5S/UP/DOWN/BULL/BEAR), lalu mengembalikan
   satu daftar unik beserta bursa asalnya. Hasil di-cache 15 menit.
   ========================================================================== */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const SOURCES = {
  BINGX_SPOT: 'https://open-api.bingx.com/openApi/spot/v1/common/symbols',
  BINGX_PERP: 'https://open-api.bingx.com/openApi/swap/v2/quote/contracts',
  MEXC: 'https://api.mexc.com/api/v3/ticker/price',
  OKX: 'https://www.okx.com/api/v5/public/instruments?instType=SPOT',
  /* Binance ikut di sini supaya terminal dan screener membaca SATU daftar yang
     sama. Dulu klien menambahkan ticker Binance sendiri, sehingga angka di dua
     halaman bisa berbeda beberapa pair. */
  BINANCE: 'https://data-api.binance.vision/api/v3/ticker/price'
};

const LEVERAGED = /(3L|3S|5L|5S|UP|DOWN|BULL|BEAR)$/i;

function cleanBase(base) {
  const b = String(base || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (b.length < 2 || b.length > 12) return null;
  if (LEVERAGED.test(b)) return null;
  return b;
}

/* BingX spot: { data: { symbols: [{ symbol: 'NAORIS-USDT' }] } } */
function parseBingxSpot(payload) {
  const rows = (payload && payload.data && Array.isArray(payload.data.symbols)) ? payload.data.symbols : [];
  const out = [];
  for (const r of rows) {
    const sym = String(r.symbol || '').toUpperCase();
    if (!sym.endsWith('-USDT')) continue;
    const base = cleanBase(sym.slice(0, -5));
    if (base) out.push(base);
  }
  return out;
}

/* BingX perpetual: { data: [{ symbol: 'NAORIS-USDT' }] } */
function parseBingxPerp(payload) {
  const rows = (payload && Array.isArray(payload.data)) ? payload.data : [];
  const out = [];
  for (const r of rows) {
    const sym = String(r.symbol || '').toUpperCase();
    if (!sym.endsWith('-USDT')) continue;
    const base = cleanBase(sym.slice(0, -5));
    if (base) out.push(base);
  }
  return out;
}

/* MEXC ticker price: [{ symbol: 'NAORISUSDT', price: '0.03' }] */
function parseMexc(payload) {
  const rows = Array.isArray(payload) ? payload : [];
  const out = [];
  for (const r of rows) {
    const sym = String(r.symbol || '').toUpperCase();
    if (!sym.endsWith('USDT')) continue;
    const base = cleanBase(sym.slice(0, -4));
    if (base) out.push(base);
  }
  return out;
}

/* OKX: { data: [{ instId: 'NAORIS-USDT', state: 'live' }] } */
function parseOkx(payload) {
  const rows = (payload && Array.isArray(payload.data)) ? payload.data : [];
  const out = [];
  for (const r of rows) {
    if (r.state && r.state !== 'live') continue;
    const sym = String(r.instId || '').toUpperCase();
    if (!sym.endsWith('-USDT')) continue;
    const base = cleanBase(sym.slice(0, -5));
    if (base) out.push(base);
  }
  return out;
}

/* Binance ticker price: [{ symbol: 'NAORISUSDT', price: '0.0306' }] */
function parseBinance(payload) {
  const rows = Array.isArray(payload) ? payload : [];
  const out = [];
  for (const r of rows) {
    const sym = String((r && r.symbol) || '').toUpperCase();
    if (!sym.endsWith('USDT')) continue;
    // Ticker harga 0 = pair mati/delisted; jangan masuk katalog.
    if (!(Number(r.price) > 0)) continue;
    const base = cleanBase(sym.slice(0, -4));
    if (base) out.push(base);
  }
  return out;
}

const PARSERS = {
  BINANCE: parseBinance,
  BINGX_SPOT: parseBingxSpot,
  BINGX_PERP: parseBingxPerp,
  MEXC: parseMexc,
  OKX: parseOkx
};

async function fetchJson(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, ms || 8000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

/* Gabungkan semua bursa: satu simbol hanya muncul sekali, dengan daftar bursa. */
function buildUniverse(lists) {
  const map = new Map();
  for (const [venue, bases] of Object.entries(lists || {})) {
    for (const base of bases || []) {
      const symbol = base + '/USDT';
      const cur = map.get(symbol);
      if (cur) { if (!cur.ex.includes(venue)) cur.ex.push(venue); }
      else map.set(symbol, { s: symbol, ex: [venue] });
    }
  }
  return Array.from(map.values())
    .map((x) => ({ s: x.s, ex: x.ex.join(',') }))
    .sort((a, b) => a.s.localeCompare(b.s));
}

let cache = { ts: 0, data: null };
const TTL = 15 * 60 * 1000;

export async function onRequestGet(context) {
  if (context && context.request && context.request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS });
  }
  const now = Date.now();
  if (cache.data && now - cache.ts < TTL) {
    return new Response(JSON.stringify(cache.data), { status: 200, headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });
  }
  const venues = Object.keys(SOURCES);
  const payloads = await Promise.all(venues.map((v) => fetchJson(SOURCES[v], 9000).catch(() => null)));
  const lists = {};
  const ok = {};
  venues.forEach((v, i) => {
    try {
      lists[v] = payloads[i] ? PARSERS[v](payloads[i]) : [];
      ok[v] = lists[v].length;
    } catch (e) { lists[v] = []; ok[v] = 0; }
  });
  const symbols = buildUniverse(lists);
  if (!symbols.length) {
    if (cache.data) return new Response(JSON.stringify({ ...cache.data, stale: true, now }), { status: 200, headers: { ...CORS, 'Cache-Control': 'public, max-age=60' } });
    return new Response(JSON.stringify({ ok: false, error: 'Semua bursa tidak terjangkau', sources: ok, symbols: [] }), { status: 503, headers: CORS });
  }
  const data = { ok: true, count: symbols.length, now, sources: ok, symbols };
  cache = { ts: now, data };
  return new Response(JSON.stringify(data), { status: 200, headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });
}

export const __testHooks = { parseBinance, parseBingxSpot, parseBingxPerp, parseMexc, parseOkx, buildUniverse, cleanBase };
