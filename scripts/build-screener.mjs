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
import { fileURLToPath, pathToFileURL } from 'node:url';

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

/* v2027.104: jangan pernah menilai pasar yang sedang tutup. Dulu snapshot TradFi
   tetap memuat forex/saham di akhir pekan; candle terakhir Jumat lalu dianggap
   "harga bergerak" dan skornya tampil seolah bisa ditradingkan hari ini. */
export function marketOpenAt(inst, now = new Date()) {
  const cls = String((inst && inst.assetClass) || '').toUpperCase();
  if (cls === 'CRYPTO') return true;
  const day = now.getUTCDay();
  const hour = now.getUTCHours() + now.getUTCMinutes() / 60;
  if (cls === 'STOCKS') {
    const sym = String((inst && inst.symbol) || '').toUpperCase();
    const isIdx = sym.endsWith('.JK') || sym === 'IHSG';
    if (day < 1 || day > 5) return false;
    return isIdx ? (hour >= 2 && hour < 9) : (hour >= 14.5 && hour < 21);
  }
  // Forex, logam & komoditas: tutup Sabtu, buka Minggu 21:00 UTC, tutup Jumat 22:00 UTC.
  if (day === 6) return false;
  if (day === 0 && hour < 21) return false;
  if (day === 5 && hour >= 22) return false;
  return true;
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
  return { row: snapshotRow(inst, analysis, { source, lastBarAt: candles[candles.length - 1].time }), candles };
}

/* Trigger entry SELALU di M5, juga untuk TradFi. Tanpa langkah ini kolom rencana
   hanya bisa menampilkan bias H4, sehingga pembaca melihat "skor 57 SELL" tanpa
   tahu apakah boleh memasang order — sementara terminal di M5 bisa NETRAL.
   Analisis memakai engine & feed yang sama, dengan candle H4 sebagai tangga TF
   di atasnya, jadi hasilnya sejalan dengan terminal (bukan angka karangan). */
async function attachM5Trigger(row, htfCandles, minScore) {
  if (!htfCandles || htfCandles.length < 60) return null;
  const { candles } = await fetchMarketCandles(row.symbol, 'M5', 300);
  if (!Array.isArray(candles) || candles.length < 60) return null;
  const m5 = runFullAnalysis({
    symbol: row.symbol, timeframe: 'M5', mode: 'trader', candles,
    candlesMap: { [TIMEFRAME]: htfCandles }
  });
  if (!m5 || !Number.isFinite(m5.confluenceScore)) return null;
  const vetoes = m5.direction === 'SHORT'
    ? (m5.gating && m5.gating.vetoShort)
    : (m5.direction === 'LONG' ? (m5.gating && m5.gating.vetoLong) : []);
  const clean = Array.isArray(vetoes) ? vetoes : [];
  const lv = m5.levels || {};
  return {
    score: m5.confluenceScore,
    direction: m5.direction,
    eligible: m5.signalEligible === true,
    ready: m5.signalEligible === true && m5.direction === row.direction &&
      (row.direction === 'LONG' || row.direction === 'SHORT') && clean.length === 0 &&
      m5.confluenceScore >= minScore,
    vetoes: clean.slice(0, 3),
    levels: {
      entry: round(lv.entry), sl: round(lv.sl), tp1: round(lv.tp1), tp2: round(lv.tp2),
      rrRatio: Number.isFinite(lv.rrRatio) ? round(lv.rrRatio, 2) : null
    }
  };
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
  const nowRef = new Date();
  const openUniverse = universe.filter(i => marketOpenAt(i, nowRef));
  const closedMarkets = universe.filter(i => !marketOpenAt(i, nowRef)).map(i => ({ symbol: i.symbol, assetClass: i.assetClass }));
  console.log(`[screener] TradFi ${openUniverse.length}/${universe.length} instrumen buka • ${closedMarkets.length} tutup dilewati • TF ${TIMEFRAME} • ambang ${MIN_SCORE}`);

  const settled = await mapLimit(openUniverse, CONCURRENCY, screenOne);
  const okResults = settled.filter(r => r.ok).map(r => r.value);
  const rows = okResults.map(r => r.row);
  const htfCandles = new Map(okResults.map(r => [r.row.symbol, r.candles]));
  const failures = settled.filter(r => !r.ok).map(r => ({ symbol: r.symbol, error: r.error }));
  const synthetic = rows.filter(r => r.staleFeed);

  const qualified = rows
    .filter(r => !r.staleFeed)
    .filter(r => r.eligible && r.vetoes.length === 0 && r.score >= MIN_SCORE)
    .sort((a, b) => (b.score - a.score) || ((b.winRate || 0) - (a.winRate || 0)) || a.symbol.localeCompare(b.symbol));

  // Trigger M5 hanya untuk baris yang tampil (hemat request Yahoo saat cron).
  const m5Results = await mapLimit(qualified, 4, row =>
    attachM5Trigger(row, htfCandles.get(row.symbol), MIN_SCORE));
  qualified.forEach((row, i) => {
    row.m5 = m5Results[i] && m5Results[i].ok ? m5Results[i].value : null;
  });
  const m5Ready = qualified.filter(r => r.m5 && r.m5.ready).length;

  /* Daftar PANTAU: instrumen yang dianalisis tapi belum lolos gate (mis. XAU/USD
     saat H4 melawan tren). Dulu instrumen seperti ini hilang sama sekali dari
     papan sehingga terlihat seolah alat ini tidak bisa menganalisis emas atau
     indeks. Barisnya sekarang ikut dikirim sebagai bias saja — tanpa level
     entry, tanpa trigger — supaya pembaca bisa membuka terminalnya. */
  const FEATURED = ['XAU/USD','XAG/USD','XPT/USD','QQQ','DIA','IWM','SPY','WTI','NATGAS'];
  const qualifiedSyms = new Set(qualified.map(r => r.symbol));
  const watchlist = rows
    .filter(r => !r.staleFeed && !qualifiedSyms.has(r.symbol))
    .filter(r => Number.isFinite(Number(r.score)))
    .sort((a, b) => {
      const fa = FEATURED.indexOf(a.symbol), fb = FEATURED.indexOf(b.symbol);
      const pa = fa === -1 ? 99 : fa, pb = fb === -1 ? 99 : fb;
      return (pa - pb) || (b.score - a.score) || a.symbol.localeCompare(b.symbol);
    })
    .slice(0, 20)
    .map(r => ({
      symbol: r.symbol, name: r.name, assetClass: r.assetClass, timeframe: r.timeframe || TIMEFRAME,
      score: r.score, tier: r.tier, direction: r.direction, biasOnly: true,
      winRate: Number.isFinite(Number(r.winRate)) ? r.winRate : null,
      vetoes: r.vetoes || [], entryPassed: false, m5: null
    }));

  const snapshot = {
    ok: true,
    product: 'XSTARZG Instrument Screener — TradFi snapshot',
    scope: 'Saham, forex, logam & komoditas (feed Yahoo tidak bisa diakses browser).',
    generatedAt: new Date().toISOString(),
    timeframe: TIMEFRAME,
    entryTimeframe: 'M5',
    m5ComputedAt: new Date().toISOString(),
    m5Ready,
    thresholds: { elite: STRICT_MIN_SCORE, pro: PRO_MIN_SCORE, applied: MIN_SCORE },
    universeSize: openUniverse.length,
    catalogSize: INSTRUMENTS.length,
    scanned: rows.length,
    passed: qualified.length,
    failed: failures.length,
    skippedMarketClosed: closedMarkets,
    marketSession: closedMarkets.length ? (openUniverse.length ? 'MIXED' : 'CLOSED') : 'OPEN',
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
    instruments: qualified.map((r, i) => ({ rank: i + 1, ...r })),
    watchlist
  };

  await writeFile(OUT_SCREENER, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');

  console.log(`[screener] ${qualified.length} lolos (dari ${rows.length} terpindai, ${failures.length} gagal, ${synthetic.length} candle sintetis dilewati) • ${m5Ready} trigger M5 ready`);
  if (qualified.length) {
    console.log('[screener] ' + qualified.slice(0, 8).map(r => `${r.symbol} ${r.score}/${r.tier} ${r.direction}`).join(' | '));
  }
  if (failures.length) console.log('[screener] gagal: ' + failures.slice(0, 6).map(f => `${f.symbol} (${f.error})`).join(', '));
  console.log('[screener] katalog instrumen → public/data/catalog.json');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('[screener] GAGAL:', error.stack || error.message);
    process.exit(1);
  });
}
