/* ============================================================================
   /api/investor/snapshot — SATU SUMBER DATA UNTUK WORKSPACE INVESTOR.
   ----------------------------------------------------------------------------
   Menghitung metrik harian (tren SMA, momentum 12-1, volatilitas, drawdown,
   RSI, skor) untuk katalog investor, lalu menyimpannya sebagai satu snapshot.

   Kenapa satu endpoint:
   - Halaman investor tidak memanggil data per instrumen (36 request).
   - Snapshot disimpan 6 jam di D1 dan 6 jam di cache edge, jadi pembukaan
     halaman berikutnya nyaris tanpa invocation Functions, tetapi data harian
     tetap diperbarui otomatis paling lambat tiap 6 jam.
   - Instrumen yang datanya tidak tersedia DIBUANG dari daftar dan dilaporkan
     di `failed`, bukan diisi angka karangan.
   ========================================================================== */

import { fetchMarketCandles, fetchYahooCandles } from '../../lib/quant-core.js';
import { computeInvestorMetrics } from '../../lib/investor-metrics.js';
import { INVESTOR_UNIVERSE, INVESTOR_GROUPS } from '../../lib/investor-universe.js';
import { resolvePrivilegedAccess } from '../../lib/auth.js';

/* Free/Guest hanya melihat 3 baris pertama — sama seperti teaser screener
   instrumen. Daftar lengkap, rotasi sektor, dan alokasi adalah fitur VIP.
   Pemotongan dilakukan di SERVER, bukan disembunyikan di CSS: baris yang tidak
   berhak tidak pernah dikirim ke browser. */
const FREE_ROWS = 3;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

/* Skema snapshot dinaikkan setiap bentuk data berubah. Cache edge & baris D1
   dari skema lama TIDAK boleh dipakai: pernah terjadi halaman menerima snapshot
   lama tanpa `spark`/`hasFundamentals` dari kolom edge yang berbeda. */
const SCHEMA = 4;
const SNAPSHOT_ID = 'latest_v' + SCHEMA;
const D1_TTL_MS = 6 * 60 * 60 * 1000;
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
          // Apakah halaman boleh meminta valuasi SEC untuk emiten ini.
          hasFundamentals: !!entry.fundamental,
          // 60 candle terakhir untuk grafik mini di tabel (tanpa request tambahan).
          spark: candles.slice(-60).map(function (c) { return Number(Number(c.close).toFixed(6)); }),
          ...m
        };
        rows.push(row);
      } catch (e) {
        failed.push({ symbol: entry.symbol, reason: String((e && e.message) || e).slice(0, 120) });
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  rows.sort((a, b) => b.score - a.score);
  return {
    schema: SCHEMA,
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
    const parsed = JSON.parse(row.payload);
    if (!parsed || Number(parsed.schema) !== SCHEMA) return null;
    return parsed;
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

function respond(context, data, extra) {
  return resolvePrivilegedAccess(context.request, context.env || {}).then((access) => {
    if (access && access.ok) {
      return Response.json({ ...data, ...extra, access: 'full' }, {
        headers: { ...CORS, 'Cache-Control': 'public, max-age=21600' }
      });
    }
    const rows = Array.isArray(data.rows) ? data.rows : [];
    return Response.json({
      ...data,
      ...extra,
      rows: rows.slice(0, FREE_ROWS),
      access: 'preview',
      locked: rows.length > FREE_ROWS,
      freeRows: FREE_ROWS,
      totalRows: rows.length,
      lockTitle: 'Katalog investor penuh khusus Member VIP',
      lockMessage: `Menampilkan ${Math.min(FREE_ROWS, rows.length)} dari ${rows.length} instrumen. Daftar lengkap, rotasi sektor, dan simulator alokasi terbuka untuk Member VIP ($29 USDT / 30 hari).`
    }, { headers: { ...CORS, 'Cache-Control': 'private, no-store' } });
  });
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const force = url.searchParams.get('refresh') === '1';
  const env = context.env || {};
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request('https://investor.internal/snapshot/v' + SCHEMA, { method: 'GET' });

  if (!force) {
    if (memory.data && Date.now() - memory.at < D1_TTL_MS) {
      return respond(context, memory.data, { cache: 'memory' });
    }
    if (cache) {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const cached = await hit.json();
        memory = { at: Date.now(), data: cached };
        return respond(context, cached, { cache: 'edge' });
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
      return respond(context, stored, { cache: 'd1' });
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
  return respond(context, data, { cache: 'fresh' });
}

export const __testHooks = { buildSnapshot, d1Read, d1Write, loadCandles };
