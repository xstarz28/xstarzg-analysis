#!/usr/bin/env node
/* ============================================================================
   XSTARZG INSTRUMENT SCREENER — snapshot TradFi + katalog statis
   ----------------------------------------------------------------------------
   Yang dihitung DI SINI hanya kelas aset yang feed-nya tidak bisa diakses
   browser (Yahoo Finance memblokir CORS): SAHAM, FOREX, METALS, COMMODITIES.
   Crypto & meme DEX TIDAK masuk snapshot — keduanya dipindai langsung di
   browser oleh /instrument/screener.js (Binance Vision + GeckoTerminal,
   keduanya mengizinkan CORS), sehingga selalu segar tanpa /api/* dan tanpa
   memakai kuota Functions Cloudflare.

   Berkas yang dihasilkan:
     public/data/catalog.json   — 65 instrumen katalog (dipakai halaman untuk universe)
     public/data/screener.json  — hasil screening TradFi (engine 28 pilar, TF H4)

   Pakai:
     node scripts/build-screener.mjs           # default: TF H4, ambang PRO (62)
     node scripts/build-screener.mjs --tf=D1 --min=70
     node scripts/build-screener.mjs --all     # ikutkan crypto (debug saja)
   ========================================================================== */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { INSTRUMENTS, fetchMarketCandles } from '../functions/lib/quant-core.js';
import { runFullAnalysis, STRICT_MIN_SCORE, PRO_MIN_SCORE } from '../public/js/shared/signal-engine.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_SCREENER = resolve(ROOT, 'public/data/screener.json');
const OUT_CATALOG = resolve(ROOT, 'public/data/catalog.json');

const args = process.argv.slice(2);
const pick = (name, fallback) => {
  const hit = args.find(a => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : fallback;
};

const TIMEFRAME = String(pick('tf', 'H4')).toUpperCase();
const MIN_SCORE = Number(pick('min', PRO_MIN_SCORE));
const SCAN_CRYPTO_TOO = args.includes('--all');
const CONCURRENCY = Math.max(1, Number(pick('concurrency', 5)));
const CANDLE_LIMIT = 400;
const TRADFI_CLASSES = new Set(['STOCKS', 'FOREX', 'METALS', 'COMMODITIES']);
// Candle hasil susun-ulang (bukan pasar nyata) tidak boleh lolos screening.
const TRUSTED_FEEDS = new Set(['REALTIME_EXCHANGE', 'REALTIME_MARKET_FEED', 'REALTIME_FX_FEED']);

function round(value, digits = 6) {
  if (!Number.isFinite(value)) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function tierOf(score, engineTier) {
  if (engineTier) return engineTier;
  if (score >= STRICT_MIN_SCORE) return 'ELITE';
  if (score >= PRO_MIN_SCORE) return 'PRO';
  return 'WATCH';
}

function snapshotRow(inst, analysis, feed) {
  const gating = analysis.gating || {};
  const levels = analysis.levels || {};
  const ind = analysis.indicators || {};
  const bt = analysis.backtest || {};
  const vetoForDirection = analysis.direction === 'SHORT'
    ? gating.vetoShort
    : (analysis.direction === 'LONG' ? gating.vetoLong : []);
  const vetoes = Array.isArray(vetoForDirection) ? vetoForDirection : [];
  const reasons = Array.isArray(analysis.reasons) ? analysis.reasons : [];

  return {
    symbol: analysis.symbol || inst.symbol,
    name: analysis.name || inst.name,
    assetClass: String(analysis.assetClass || inst.assetClass || '').toUpperCase(),
    region: analysis.region || null,
    timeframe: analysis.timeframe,
    score: analysis.confluenceScore,
    tier: tierOf(analysis.confluenceScore, analysis.signalTier),
    eligible: analysis.signalEligible === true,
    direction: analysis.direction,
    action: analysis.action,
    agreementPct: analysis.topDown ? analysis.topDown.agreementPct : null,
    price: round(analysis.lastPrice),
    changePct: Number.isFinite(analysis.changePct) ? round(analysis.changePct, 2) : null,
    winRate: Number.isFinite(gating.winRate) ? gating.winRate : (Number.isFinite(bt.winRate) ? bt.winRate : null),
    expectancyR: Number.isFinite(bt.expectancyR) ? bt.expectancyR : null,
    sampleSize: Number.isFinite(bt.sampleSize) ? bt.sampleSize : null,
    vetoes,
    levels: {
      entry: round(levels.entry),
      stopLoss: round(levels.sl),
      tp1: round(levels.tp1),
      tp2: round(levels.tp2),
      tp3: round(levels.tp3),
      rrRatio: Number.isFinite(levels.rrRatio) ? round(levels.rrRatio, 2) : null
    },
    indicators: {
      rsi: Number.isFinite(ind.rsi) ? round(ind.rsi, 1) : null,
      atrPct: Number.isFinite(ind.atrPct) ? round(ind.atrPct, 2) : null,
      structure: analysis.structureTag || ind.smcStatus || null
    },
    regime: analysis.regime || null,
    topReason: reasons[0] || null,
    feed: feed.source,
    lastBarAt: feed.lastBarAt,
    staleFeed: TRUSTED_FEEDS.has(feed.source) === false
  };
}

async function screenOne(inst) {
  const { candles, source } = await fetchMarketCandles(inst.symbol, TIMEFRAME, CANDLE_LIMIT);
  if (!Array.isArray(candles) || candles.length < 200) {
    throw new Error(`candle kurang (${candles ? candles.length : 0}/200)`);
  }
  const analysis = runFullAnalysis({ symbol: inst.symbol, timeframe: TIMEFRAME, mode: 'trader', candles });
  if (!analysis || !Number.isFinite(analysis.confluenceScore)) {
    throw new Error(analysis && analysis.error ? analysis.error : 'engine tidak mengembalikan confluenceScore');
  }
  return snapshotRow(inst, analysis, { source, lastBarAt: candles[candles.length - 1].time });
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try {
        results[index] = { ok: true, value: await fn(items[index]) };
      } catch (error) {
        results[index] = { ok: false, symbol: items[index].symbol, error: error.message };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

async function main() {
  const startedAt = Date.now();

  // 1. Katalog statis: universe yang sama dengan /api/market/instruments,
  //    tapi berupa file — halaman tidak perlu memanggil Functions untuk daftarnya.
  await mkdir(dirname(OUT_CATALOG), { recursive: true });
  await writeFile(OUT_CATALOG, `${JSON.stringify({
    ok: true,
    source: 'functions/lib/quant-core.js#INSTRUMENTS',
    count: INSTRUMENTS.length,
    instruments: INSTRUMENTS.map(i => ({
      symbol: i.symbol,
      name: i.name,
      assetClass: i.assetClass,
      subGroup: i.subGroup,
      binanceSymbol: i.binanceSymbol || null,
      yahooSymbol: i.yahooSymbol || null,
      decimals: i.decimals,
      investorCategory: i.investorCategory || null
    }))
  }, null, 2)}\n`, 'utf8');

  // 2. Screening TradFi (saham/forex/logam/komoditas) — satu-satunya bagian
  //    yang butuh proses di luar browser karena Yahoo menolak CORS.
  const universe = SCAN_CRYPTO_TOO ? INSTRUMENTS : INSTRUMENTS.filter(i => TRADFI_CLASSES.has(i.assetClass));
  console.log(`[screener] TradFi ${universe.length}/${INSTRUMENTS.length} instrumen • TF ${TIMEFRAME} • ambang ${MIN_SCORE}`);

  const settled = await mapLimit(universe, CONCURRENCY, screenOne);
  const rows = settled.filter(r => r.ok).map(r => r.value);
  const failures = settled.filter(r => !r.ok).map(r => ({ symbol: r.symbol, error: r.error }));
  const synthetic = rows.filter(r => r.staleFeed);

  const qualified = rows
    .filter(r => !r.staleFeed)
    .filter(r => r.eligible && r.vetoes.length === 0 && r.score >= MIN_SCORE)
    .sort((a, b) => (b.score - a.score) || ((b.winRate || 0) - (a.winRate || 0)) || a.symbol.localeCompare(b.symbol));

  const snapshot = {
    ok: true,
    product: 'XSTARZG Instrument Screener — TradFi snapshot',
    scope: 'Saham, forex, logam & komoditas (feed Yahoo tidak bisa diakses browser).',
    generatedAt: new Date().toISOString(),
    timeframe: TIMEFRAME,
    thresholds: { elite: STRICT_MIN_SCORE, pro: PRO_MIN_SCORE, applied: MIN_SCORE },
    universeSize: universe.length,
    catalogSize: INSTRUMENTS.length,
    scanned: rows.length,
    passed: qualified.length,
    failed: failures.length,
    failures: failures.slice(0, 10),
    skippedSyntheticFeed: synthetic.map(r => ({ symbol: r.symbol, feed: r.feed })),
    countsByClass: qualified.reduce((acc, r) => { acc[r.assetClass] = (acc[r.assetClass] || 0) + 1; return acc; }, {}),
    countsByTier: qualified.reduce((acc, r) => { acc[r.tier] = (acc[r.tier] || 0) + 1; return acc; }, {}),
    engines: {
      analysis: 'public/js/shared/signal-engine.js#runFullAnalysis',
      catalog: 'functions/lib/quant-core.js#INSTRUMENTS',
      feed: 'functions/lib/quant-core.js#fetchMarketCandles'
    },
    buildMs: Date.now() - startedAt,
    instruments: qualified.map((r, i) => ({ rank: i + 1, ...r }))
  };

  await writeFile(OUT_SCREENER, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

  console.log(`[screener] ${qualified.length} lolos (dari ${rows.length} terpindai, ${failures.length} gagal, ${synthetic.length} candle sintetis dilewati)`);
  if (qualified.length) {
    console.log('[screener] ' + qualified.slice(0, 8).map(r => `${r.symbol} ${r.score}/${r.tier} ${r.direction}`).join(' | '));
  }
  if (failures.length) console.log('[screener] gagal: ' + failures.slice(0, 6).map(f => `${f.symbol} (${f.error})`).join(', '));
  console.log('[screener] katalog instrumen → public/data/catalog.json');
}

main().catch(error => {
  console.error('[screener] GAGAL:', error.stack || error.message);
  process.exit(1);
});
