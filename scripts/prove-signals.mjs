#!/usr/bin/env node
/* ============================================================================
   UJI SINYAL NYATA — walk-forward, tanpa jurnal.

   Skrip ini membuktikan dua hal dengan data mentah, bukan dengan catatan jurnal:
     1. Mesin (public/js/shared/signal-engine.js) benar-benar MENERBITKAN sinyal
        pada data harga nyata, dan pada bar ke berapa sinyal itu keluar.
     2. Setelah sinyal keluar, harga di masa depan (candle yang belum dipakai
        mesin) menyentuh TP1 / TP2 / TP3 atau SL lebih dulu.

   Cara kerja: satu per satu candle ditambahkan (walk-forward). Mesin hanya
   melihat candle 0..i, persis seperti kondisi nyata saat itu. Hasil sinyal
   diukur pada candle i+1..i+horizon yang TIDAK dilihat mesin -> tanpa lookahead.

   Jalankan:
     node scripts/prove-signals.mjs
     node scripts/prove-signals.mjs --symbols=BTCUSDT,ETHUSDT --tf=M15 --bars=800
     node scripts/prove-signals.mjs --tf=H1 --step=2
   ========================================================================== */

import { runFullAnalysis } from '../public/js/shared/signal-engine.js';

const HOST = 'https://data-api.binance.vision';
const args = process.argv.slice(2);
const pick = (name, fallback) => {
  const hit = args.find(a => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : fallback;
};
const TF = String(pick('tf', 'M15')).toUpperCase();
const STEP = Math.max(1, Number(pick('step', 1)));
const BARS = Math.max(300, Number(pick('bars', 900)));
const HORIZON = Math.max(12, Number(pick('horizon', 96)));
const WARMUP = 220;
const INTERVAL = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1d' };
const TF_SEC = { M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400 }[TF] || 900;
const SYMBOLS = String(pick('symbols', 'BTCUSDT,ETHUSDT,SOLUSDT,XRPUSDT,DOGEUSDT,LINKUSDT'))
  .split(',').map(s => s.trim().toUpperCase()).filter(Boolean);

const iso = t => new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) + 'Z';

async function klines(symbol, interval, limit) {
  const url = `${HOST}/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'XStarZG-ProveSignals/1.0' } });
  if (!res.ok) throw new Error(`${symbol} ${interval} HTTP ${res.status}`);
  const rows = await res.json();
  const now = Math.floor(Date.now() / 1000);
  const sec = { '1m': 60, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400 }[interval];
  return rows.map(d => ({
    time: Math.floor(Number(d[0]) / 1000),
    open: +d[1], high: +d[2], low: +d[3], close: +d[4], volume: +d[5]
  })).filter(c => c.time + sec <= now); // hanya candle yang sudah tutup
}

/* Ukur hasil satu sinyal pada candle masa depan yang belum dilihat mesin.
   Urutan KEJADIAN dihormati: kalau SL dan TP kena di candle yang sama,
   dianggap SL (konservatif). Setelah TP1 kena, SL pindah ke entry (SL+). */
function scoreOutcome(sig, future) {
  const long = sig.direction === 'LONG';
  const { entry, sl } = sig;
  if (![entry, sl, sig.tp1, sig.tp2, sig.tp3].every(Number.isFinite)) return { status: 'NO_LEVEL', bars: 0 };
  let stop = sl, tp1Done = false, bars = 0;
  for (const c of future) {
    bars++;
    const hitStop = long ? c.low <= stop : c.high >= stop;
    const hit1 = !tp1Done && (long ? c.high >= sig.tp1 : c.low <= sig.tp1);
    const hit3 = tp1Done && (long ? c.high >= sig.tp3 : c.low <= sig.tp3);
    const hit2 = tp1Done && (long ? c.high >= sig.tp2 : c.low <= sig.tp2);
    if (hitStop) return { status: tp1Done ? 'BE_SAVED' : 'SL_HIT', bars, tp1Done };
    if (hit3) return { status: 'TP3', bars, tp1Done };
    if (hit1) { tp1Done = true; stop = entry; continue; }
    if (hit2 && !hit3) return { status: 'TP2', bars, tp1Done };
  }
  return { status: tp1Done ? 'TP1_ONLY' : 'OPEN', bars };
}

const R_OF = { TP3: 3.0, TP2: 2.0, TP1_ONLY: 1.0, BE_SAVED: 0.0, SL_HIT: -1.0, OPEN: 0, NO_LEVEL: 0 };

/* ============ MODE PASAR TUTUP (saham & forex) ============ */
const YAHOO = pick('yahoo', '');

async function yahooCandles(sym, interval = '15m', range = '1mo') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=${interval}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = await res.json();
  const r = j && j.chart && j.chart.result && j.chart.result[0];
  if (!r) throw new Error('tidak ada data');
  const ts = r.timestamp || [];
  const q = (r.indicators.quote || [])[0] || {};
  const out = [];
  ts.forEach((t, i) => {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i], v = q.volume?.[i];
    if ([o, h, l, c].every(x => Number.isFinite(x))) out.push({ time: t, open: o, high: h, low: l, close: c, volume: v || 0 });
  });
  return { candles: out, tz: r.meta && (r.meta.exchangeTimezoneName || ''), marketTime: r.meta && r.meta.regularMarketTime };
}

if (YAHOO) {
  const now = Math.floor(Date.now() / 1000);
  console.log(`\nMODE PASAR TUTUP — TF ${TF} • sekarang ${iso(now)} (${new Date(now * 1000).toUTCString()})`);
  for (const sym of YAHOO.split(',').map(s => s.trim()).filter(Boolean)) {
    let data;
    try { data = await yahooCandles(sym, INTERVAL[TF] || '15m', '1mo'); }
    catch (e) { console.log(`\n${sym}: GAGAL ambil data (${e.message})`); continue; }
    const c = data.candles;
    if (c.length < 60) { console.log(`\n${sym}: candle hanya ${c.length}, data tidak cukup`); continue; }
    const last = c[c.length - 1];
    const ageH = (now - last.time) / 3600;
    console.log(`\n${sym}  (${data.tz})`);
    console.log(`  candle: ${c.length} • pertama ${iso(c[0].time)} • terakhir ${iso(last.time)} • umur ${ageH.toFixed(1)} jam • close ${last.close}`);
    console.log(`  status: ${ageH > (TF_SEC * 3) / 3600 ? 'PASAR TUTUP (harga beku di penutupan terakhir)' : 'pasar buka / data masih jalan'}`);
    // Walk-forward pada data yang ada: apakah mesin pernah memberi sinyal di sesi lalu?
    const rows = [];
    let signals = 0, lastDir = null, lastBar = -999;
    for (let i = Math.min(WARMUP, 60); i < c.length; i++) {
      const a = runFullAnalysis({ symbol: sym, timeframe: TF, mode: 'trader', horizon: 'all', spotOnly: false, candles: c.slice(0, i + 1) });
      if (!a || a.error || a.signalEligible !== true) continue;
      signals++;
      const sig = { direction: a.direction, entry: +a.levels.entry, sl: +a.levels.sl, tp1: +a.levels.tp1, tp2: +a.levels.tp2, tp3: +a.levels.tp3, tier: a.signalTier, score: a.confluenceScore, barTime: c[i].time };
      const dup = lastDir === sig.direction && i - lastBar <= 8;
      lastBar = i; lastDir = sig.direction;
      if (dup) continue;
      rows.push({ ...sig, ...scoreOutcome(sig, c.slice(i + 1, i + 1 + HORIZON)) });
    }
    const a = runFullAnalysis({ symbol: sym, timeframe: TF, mode: 'trader', horizon: 'all', spotOnly: false, candles: c });
    console.log(`  sinyal terbit di data ini: ${signals} (${rows.length} trade unik setelah dedupe)`);
    for (const x of rows.slice(0, 5)) {
      console.log(`    ${iso(x.barTime)}  ${x.direction.padEnd(5)} ${String(x.tier).padEnd(5)} skor ${String(x.score).padStart(3)}  entry ${x.entry}  SL ${x.sl}  TP1 ${x.tp1}  -> ${x.status} (${x.bars} candle)`);
    }
    if (a && !a.error) {
      const gates = (a.gating && a.gating.active) || [];
      console.log(`  analisa candle terakhir: skor ${a.confluenceScore} • arah ${a.direction} • tier ${a.signalTier || '-'} • sinyal ${a.signalEligible ? 'ADA' : 'BELUM ADA'} • gerbang: ${gates.join(', ') || '—'}`);
    } else {
      console.log(`  analisa candle terakhir: ${a && a.error}`);
    }
  }
  console.log('');
  process.exit(0);
}

const all = [];
for (const raw of SYMBOLS) {
  const symbol = raw.replace('USDT', '/USDT');
  let candles;
  try {
    candles = await klines(raw, INTERVAL[TF], BARS);
  } catch (e) {
    console.log(`${symbol.padEnd(12)} GAGAL ambil data: ${e.message}`);
    continue;
  }
  if (candles.length < WARMUP + 40) {
    console.log(`${symbol.padEnd(12)} data kurang (${candles.length} candle)`);
    continue;
  }
  const t0 = Date.now();
  let analysed = 0, signals = 0, lastSigBar = -999, lastDir = null;
  const rows = [];
  for (let i = WARMUP; i < candles.length - 1; i += STEP) {
    const slice = candles.slice(0, i + 1); // mesin hanya melihat sampai bar i
    let a;
    try { a = runFullAnalysis({ symbol, timeframe: TF, mode: 'trader', horizon: 'all', spotOnly: false, candles: slice }); }
    catch (e) { continue; }
    analysed++;
    if (!a || a.error || a.signalEligible !== true) continue;
    const sig = {
      direction: a.direction,
      entry: Number(a.levels && a.levels.entry),
      sl: Number(a.levels && a.levels.sl),
      tp1: Number(a.levels && a.levels.tp1),
      tp2: Number(a.levels && a.levels.tp2),
      tp3: Number(a.levels && a.levels.tp3),
      tier: a.signalTier, score: a.confluenceScore,
      barTime: candles[i].time, price: candles[i].close
    };
    signals++;
    // Satu setup tidak dihitung dua kali: arah sama dalam 8 candle dianggap satu.
    const dup = lastDir === sig.direction && (i - lastSigBar) <= 8;
    lastSigBar = i; lastDir = sig.direction;
    if (dup) continue;
    const out = scoreOutcome(sig, candles.slice(i + 1, i + 1 + HORIZON));
    rows.push({ ...sig, ...out });
  }
  const ms = Date.now() - t0;
  const counted = rows.length;
  const by = k => rows.filter(r => r.status === k).length;
  const rSum = rows.reduce((s, r) => s + (R_OF[r.status] || 0), 0);
  const wins = rows.filter(r => ['TP1_ONLY', 'TP2', 'TP3'].includes(r.status)).length;
  all.push({ symbol, analysed, signals, counted, by, rSum, wins, ms, rows, candles });
}

console.log(`\nWalk-forward TF ${TF} • bar diuji per simbol: ${BARS} (step ${STEP}) • horizon ${HORIZON} candle`);
console.log(`Data: Binance public klines, hanya candle yang sudah tutup. Mesin hanya melihat candle 0..i.\n`);
console.log('SIMBOL       BAR-UJI  SINYAL  TRADE  TP1+  TP2  TP3   SL   BE  OPEN  WR%   SUM R   ms/bar');
for (const r of all) {
  const wr = r.counted ? (r.wins / r.counted * 100) : 0;
  console.log(
    `${r.symbol.padEnd(12)} ${String(r.analysed).padStart(7)} ${String(r.signals).padStart(7)} ${String(r.counted).padStart(6)} ` +
    `${String(r.by('TP1_ONLY') + r.by('TP2') + r.by('TP3')).padStart(4)} ${String(r.by('TP2')).padStart(4)} ${String(r.by('TP3')).padStart(4)} ` +
    `${String(r.by('SL_HIT')).padStart(4)} ${String(r.by('BE_SAVED')).padStart(3)} ${String(r.by('OPEN')).padStart(5)} ` +
    `${wr.toFixed(0).padStart(4)} ${r.rSum.toFixed(1).padStart(7)} ${(r.ms / Math.max(1, r.analysed)).toFixed(1).padStart(7)}`
  );
}

const withSig = all.filter(r => r.counted > 0);
console.log(`\nRincian sinyal nyata (tanggal candle tempat sinyal keluar, harga, dan hasil candle sesudahnya):`);
for (const r of withSig) {
  for (const x of r.rows.slice(0, 6)) {
    console.log(`  ${r.symbol.padEnd(11)} ${iso(x.barTime)}  ${x.direction.padEnd(5)} ${x.tier.padEnd(5)} skor ${String(x.score).padStart(3)}  ` +
      `entry ${x.entry}  SL ${x.sl}  TP1 ${x.tp1}  TP3 ${x.tp3}  -> ${x.status} (${x.bars} candle)`);
  }
}
const totalCounted = withSig.reduce((s, r) => s + r.counted, 0);
const totalR = withSig.reduce((s, r) => s + r.rSum, 0);
const totalWins = withSig.reduce((s, r) => s + r.wins, 0);
console.log(`\nTOTAL: ${totalCounted} trade terukur, ${totalWins} mencapai TP1 (${totalCounted ? (totalWins / totalCounted * 100).toFixed(0) : 0}%), ` +
  `total ${totalR.toFixed(1)} R (1 R = jarak entry ke SL).`);
const lastCandle = all[0] && all[0].candles[all[0].candles.length - 1];
if (lastCandle) console.log(`Candle terakhir yang dipakai: ${iso(lastCandle.time)} (close ${lastCandle.close}).`);
console.log('');
