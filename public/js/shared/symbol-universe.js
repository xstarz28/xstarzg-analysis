/* ============================================================================
   symbol-universe.js — SATU sumber daftar instrumen untuk semua halaman.
   ----------------------------------------------------------------------------
   Terminal (app.js) dan screener (instrument/screener.js) dulu membangun daftar
   pair dengan cara masing-masing: terminal menambahkan ticker Binance sendiri,
   screener menghitung endpoint bursa saja. Hasilnya angka katalog di dua halaman
   bisa berbeda beberapa pair untuk data yang sama.

   Modul ini menggabungkan dua sumber publik:
     1. /api/market/symbols  → BingX spot+perp, MEXC, OKX (dan Binance bila
        server bisa menjangkaunya)
     2. ticker Binance Vision → dipanggil dari browser, karena sebagian IP
        worker diblokir Binance (HTTP 451) sehingga nilainya 0 di server

   Kedua halaman memakai fungsi yang sama persis, jadi jumlahnya identik selama
   kedua sumber terjangkau. Label bursa tetap dibawa agar pencarian di terminal
   bisa menulis "BINGX_SPOT · MEXC" seperti sebelumnya.
   ========================================================================== */

const BINANCE_TICKER = 'https://data-api.binance.vision/api/v3/ticker/price';
const LEVERAGED = /(3L|3S|5L|5S|UP|DOWN|BULL|BEAR)$/i;

export function baseOf(symbol) {
  return String(symbol || '').replace('/USDT', '').replace(/-USDT$/, '').replace(/USDT$/, '').toUpperCase();
}

/* Ticker Binance: [{ symbol: 'NAORISUSDT', price: '0.0306' }] */
export function filterBinanceTickers(list) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const row of list) {
    const sym = String((row && row.symbol) || '').toUpperCase();
    if (!sym.endsWith('USDT')) continue;
    if (!(Number(row.price) > 0)) continue;   // pair mati / delisted
    const base = sym.slice(0, -4);
    if (base.length < 2 || base.length > 12) continue;
    if (LEVERAGED.test(base)) continue;
    out.push(base + '/USDT');
  }
  return out;
}

/* Cache 30 menit di localStorage: daftar pair tidak berubah tiap detik, dan
   setiap halaman yang dibuka ulang tidak perlu memanggil Functions lagi. Selain
   menghemat kuota Cloudflare, kedua halaman membaca snapshot yang sama sehingga
   angkanya konsisten. */
const CACHE_KEY = 'xstarzg_symbol_universe_v1';
const CACHE_TTL_MS = 30 * 60 * 1000;

function readCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (!raw || !Array.isArray(raw.rows) || !(Date.now() - Number(raw.at || 0) < CACHE_TTL_MS)) return null;
    const map = new Map();
    raw.rows.forEach((row) => {
      if (!row || !row[0]) return;
      map.set(String(row[0]).toUpperCase(), { symbol: String(row[0]).toUpperCase(), venues: Array.isArray(row[1]) ? row[1] : [] });
    });
    return map.size ? map : null;
  } catch (e) { return null; }
}

function writeCache(map) {
  try {
    const rows = [];
    map.forEach((v) => rows.push([v.symbol, v.venues]));
    localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), rows }));
  } catch (e) {}
}

/* Gabungkan kurasi + endpoint bursa + Binance menjadi satu Map
   symbol → { symbol, venues } supaya tidak ada pair yang dihitung dua kali. */
export async function loadSymbolUniverse(curatedSymbols, options) {
  const map = new Map();
  const add = (symbol, venue) => {
    const sym = String(symbol || '').toUpperCase();
    if (!sym) return;
    const cur = map.get(sym);
    if (!cur) map.set(sym, { symbol: sym, venues: venue ? [venue] : [] });
    else if (venue && cur.venues.indexOf(venue) === -1) cur.venues.push(venue);
  };

  const force = !!(options && options.force);
  const cached = force ? null : readCache();
  if (cached) {
    cached.forEach((v, k) => map.set(k, v));
    (Array.isArray(curatedSymbols) ? curatedSymbols : []).forEach((s) => add(s, null));
    return map;
  }

  (Array.isArray(curatedSymbols) ? curatedSymbols : []).forEach((s) => add(s, null));

  const requests = [
    fetch('/api/market/symbols', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j && Array.isArray(j.symbols)) {
          j.symbols.forEach((x) => {
            if (!x || !x.s) return;
            String(x.ex || '').split(',').filter(Boolean).forEach((venue) => add(x.s, venue));
            add(x.s, null);
          });
        }
      })
      .catch(() => {}),
    fetch(BINANCE_TICKER, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((list) => { filterBinanceTickers(list).forEach((sym) => add(sym, 'BINANCE')); })
      .catch(() => {})
  ];

  await Promise.all(requests);
  if (map.size) writeCache(map);
  return map;
}
