/* ============================================================================
   /api/investor/snapshot — SATU SUMBER DATA UNTUK WORKSPACE INVESTOR.
   ----------------------------------------------------------------------------
   Menghitung metrik harian (tren SMA, momentum 12-1, volatilitas, drawdown,
   RSI, skor) untuk katalog investor, lalu menyimpannya sebagai satu snapshot.

   Kenapa satu endpoint:
   - Halaman investor tidak memanggil data per instrumen (36 request).
   - Snapshot disimpan 12 jam di D1 dan 6 jam di cache edge, jadi pembukaan
     halaman berikutnya nyaris tanpa invocation Functions.
   - Instrumen yang datanya tidak tersedia DIBUANG dari daftar dan dilaporkan
     di `failed`, bukan diisi angka karangan.
   ========================================================================== */

import { fetchMarketCandles, fetchYahooCandles } from '../../lib/quant-core.js';
import { computeInvestorMetrics } from '../../lib/investor-metrics.js';
import { fetchFundamentals } from '../../lib/fundamentals.js';
import { INVESTOR_UNIVERSE, INVESTOR_GROUPS } from '../../lib/investor-universe.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

const SNAPSHOT_ID = 'latest';
const D1_TTL_MS = 12 * 60 * 60 * 1000;
const BARS = 400;
const CONCURRENCY = 5;

let memory = { at: 0, data: null };

async function loadCandles(entry) {
  /* Kripto: histori Yahoo (BTC-USD, ETH-USD, ...) dicoba lebih dulu karena edge
     Cloudflare sering diblokir bursa (HTTP 451) sehingga candle bursa menjadi
     sintetis. Bila Yahoo tidak tersedia, bursa tetap dicoba sebagai cadangan. */
  if (entry.crypto) {
    if (entry.yahoo) {
      const yCandles = await fetchYahooCandles(entry.yahoo, 'D1', BARS);
      if (yCandles && yCandles.length >= 60) return { candles: yCandles, reason: null };
    }
    const res = await fetchMarketCandles(entry.crypto, 'D1', BARS);
    const candles = (res && res.candles) || [];
    if (Number(res && res.syntheticBars) === 0 && candles.length >= 60) return { candles, reason: null };
    return { candles: [], reason: 'histori bursa & Yahoo tidak tersedia untuk pair ini' };
  }
  if (entry.yahoo) {
    const candles = await fetchYahooCandles(entry.yahoo, 'D1', BARS);
    return { candles: candles || [], reason: (candles && candles.length) ? null : 'Yahoo tidak mengembalikan histori' };
  }
  return { candles: [], reason: 'sumber data tidak didefinisikan' };
}

async function buildSnapshot() {
  const rows = [];
  const failed = [];
  let cursor = 0;

  async function worker() {
    while (cursor < INVESTOR_UNIVERSE.length) {
      const entry = INVESTOR_UNIVERSE[cursor++];
      try {
        const { candles, reason } = await loadCandles(entry);
        const m = computeInvestorMetrics(candles);
        if (!m) {
          failed.push({ symbol: entry.symbol, reason: reason || 'histori kurang dari 60 candle' });
          continue;
        }
        var row = {
          symbol: entry.symbol,
          name: entry.name,
          group: entry.group,
          note: entry.note || '',
          // 60 candle terakhir untuk grafik mini di tabel (tanpa request tambahan).
          spark: candles.slice(-60).map(function (c) { return Number(Number(c.close).toFixed(6)); }),
          ...m
        };
        if (entry.fundamental) {
          /* Valuasi hanya untuk emiten yang benar-benar melaporkan ke SEC.
             ETF/indeks tidak punya laporan perusahaan, jadi dibiarkan kosong. */
          try {
            var f = await fetchFundamentals(entry.symbol);
            row.fundamentals = (f && f.available) ? {
              per: f.metrics.per,
              pb: f.metrics.priceToBook,
              divYield: f.metrics.dividendYieldPct,
              roe: f.metrics.roePct,
              netMargin: f.metrics.netMarginPct,
              asOf: f.metrics.newestPeriodEnd,
              source: 'SEC EDGAR'
            } : { available: false, reason: (f && f.reason) || 'laporan SEC belum tersedia' };
          } catch (e) {
            row.fundamentals = { available: false, reason: 'gagal memuat laporan SEC' };
          }
        }
        rows.push(row);
      } catch (e) {
        failed.push({ symbol: entry.symbol, reason: String((e && e.message) || e).slice(0, 120) });
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  rows.sort((a, b) => b.score - a.score);
  return {
    ok: rows.length > 0,
    updatedAt: Date.now(),
    coverage: { total: INVESTOR_UNIVERSE.length, ok: rows.length, failed: failed.length },
    groups: INVESTOR_GROUPS,
    rows,
    failed
  };
}

async function d1Read(env) {
  if (!env || !env.DB) return null;
  try {
    const row = await env.DB.prepare('SELECT payload, updated_at FROM investor_snapshot WHERE id = ?').bind(SNAPSHOT_ID).first();
    if (!row || !row.payload) return null;
    if (Date.now() - Number(row.updated_at || 0) > D1_TTL_MS) return null;
    return JSON.parse(row.payload);
  } catch (e) {
    return null;
  }
}

async function d1Write(env, data) {
  if (!env || !env.DB) return;
  try {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS investor_snapshot (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL)').run();
    await env.DB.prepare('INSERT INTO investor_snapshot (id, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at')
      .bind(SNAPSHOT_ID, JSON.stringify(data), Number(data.updatedAt) || Date.now())
      .run();
  } catch (e) {
    /* D1 opsional: snapshot tetap dikembalikan walau penyimpanan gagal. */
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const force = url.searchParams.get('refresh') === '1';
  const env = context.env || {};
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request('https://investor.internal/snapshot/v1', { method: 'GET' });

  if (!force) {
    if (memory.data && Date.now() - memory.at < D1_TTL_MS) {
      return Response.json({ ...memory.data, cache: 'memory' }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' } });
    }
    if (cache) {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const cached = await hit.json();
        memory = { at: Date.now(), data: cached };
        return Response.json({ ...cached, cache: 'edge' }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' } });
      }
    }
    const stored = await d1Read(env);
    if (stored && stored.ok) {
      memory = { at: Date.now(), data: stored };
      if (cache) {
        context.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(stored), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=21600' }
        })));
      }
      return Response.json({ ...stored, cache: 'd1' }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' } });
    }
  }

  const data = await buildSnapshot();
  if (!data.ok) {
    return Response.json({ ...data, error: 'Tidak ada instrumen investor yang datanya tersedia saat ini.' }, { status: 503, headers: CORS });
  }
  memory = { at: Date.now(), data };
  await d1Write(env, data);
  if (cache) {
    context.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(data), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=21600' }
    })));
  }
  return Response.json({ ...data, cache: 'fresh' }, { headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' } });
}

export const __testHooks = { buildSnapshot, d1Read, d1Write, loadCandles };
