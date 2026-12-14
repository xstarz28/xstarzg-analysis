#!/usr/bin/env node
/* ============================================================================
   PENALA SINYAL — ukur win rate & harapan hasil (expectancy) yang JUJUR.

   Metode: jalankan mesin asli walk-forward (hanya candle 0..i yang dilihat),
   catat sinyal, lalu simulasikan eksekusi pada candle sesudahnya:
     - sinyal LIMIT baru jadi posisi kalau harga menyentuh entry (24 candle);
     - setelah TP1 kena, 50% ditutup di TP1 dan SL pindah ke entry (SL+);
     - sisanya jalan sampai TP2/TP3 atau SL+.
   Data dibelah menurut waktu: 70% awal latih, 30% akhir uji. Aturan baru hanya
   dipakai kalau menaikkan hasil di KEDUA belah.

   Jalankan:
     node scripts/tune-signals.mjs
     node scripts/tune-signals.mjs --tf=M15 --bars=1000 --symbols=BTCUSDT,ETHUSDT
   ========================================================================== */

import { runFullAnalysis } from '../public/js/shared/signal-engine.js';

const HOST = 'https://data-api.binance.vision';
const args = process.argv.slice(2);
const pick = (n, d) => { const h = args.find(a => a.startsWith(`--${n}=`)); return h ? h.split('=').slice(1).join('=') : d; };
const TF = String(pick('tf', 'M15')).toUpperCase();
const BARS = Math.max(400, Number(pick('bars', 1000)));
const WARMUP = 220;
const HORIZON = 120;
const FILL_WINDOW = 24;
const INTERVAL = { M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h' };
const SYMBOLS = String(pick('symbols', 'BTCUSDT,ETHUSDT,SOLUSDT,XRPUSDT,DOGEUSDT,LINKUSDT,SUIUSDT,AVAXUSDT,ADAUSDT,BNBUSDT,LTCUSDT,DOTUSDT'))
  .split(',').map(s => s.trim()).filter(Boolean);

/* Ambil histori PANJANG: Binance membatasi 1000 candle per permintaan, jadi
   permintaan diulang mundur dengan endTime. Tanpa ini, uji hanya mencakup
   beberapa hari dan hasilnya tidak bisa dipercaya. */
async function klines(sym) {
  const sec = { '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400 }[INTERVAL[TF]];
  const now = Math.floor(Date.now() / 1000);
  const out = [];
  let endTime = Date.now();
  while (out.length < BARS) {
    const limit = Math.min(1000, BARS - out.length);
    const url = `${HOST}/api/v3/klines?symbol=${sym}&interval=${INTERVAL[TF]}&limit=${limit}&endTime=${endTime}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'XStarZG-Tune/1.0' } });
    if (!r.ok) throw new Error(`${sym} HTTP ${r.status}`);
    const rows = await r.json();
    if (!Array.isArray(rows) || !rows.length) break;
    const mapped = rows.map(d => ({ time: Math.floor(+d[0] / 1000), open: +d[1], high: +d[2], low: +d[3], close: +d[4], volume: +d[5] }));
    out.unshift(...mapped);
    endTime = Number(rows[0][0]) - 1;
    if (rows.length < limit) break;
  }
  return out.filter(c => c.time + sec <= now).sort((a, b) => a.time - b.time);
}

/* Simulasi eksekusi. tp1Mult = jarak TP1 dalam R (1 R = entry ke SL). */
function simulate(sig, future, tp1Mult = 1.0, partial = 0.5, tp2Mult = 2, tp3Mult = 3) {
  const long = sig.direction === 'LONG';
  const risk = Math.abs(sig.entry - sig.sl);
  if (!(risk > 0)) return { status: 'BAD', r: 0, tp1Hit: false };
  const tp1 = long ? sig.entry + tp1Mult * risk : sig.entry - tp1Mult * risk;
  const tp2 = long ? sig.entry + tp2Mult * risk : sig.entry - tp2Mult * risk;
  const tp3 = long ? sig.entry + tp3Mult * risk : sig.entry - tp3Mult * risk;
  let stop = sig.sl, filled = false, tp1Done = false, bars = 0, r = 0;
  for (const c of future) {
    bars++;
    if (!filled) {
      const touched = long ? c.low <= sig.entry : c.high >= sig.entry;
      if (!touched) {
        if (bars > FILL_WINDOW) return { status: 'NO_FILL', r: 0, tp1Hit: false };
        continue;
      }
      filled = true;
    }
    const hitStop = long ? c.low <= stop : c.high >= stop;
    const hitTp1 = !tp1Done && (long ? c.high >= tp1 : c.low <= tp1);
    if (hitStop && hitTp1) return { status: tp1Done ? 'BE' : 'SL', r: tp1Done ? r : -1, tp1Hit: tp1Done };
    if (hitStop) return { status: tp1Done ? 'BE' : 'SL', r: tp1Done ? r : -1, tp1Hit: tp1Done };
    if (hitTp1) {
      tp1Done = true;
      r += partial * tp1Mult;
      stop = sig.entry;
      continue;
    }
    if (tp1Done) {
      if (long ? c.high >= tp3 : c.low <= tp3) return { status: 'TP3', r: r + (1 - partial) * tp3Mult, tp1Hit: true };
      if (long ? c.high >= tp2 : c.low <= tp2) return { status: 'TP2', r: r + (1 - partial) * tp2Mult, tp1Hit: true };
    }
  }
  return { status: tp1Done ? 'TP1_BE' : 'OPEN', r, tp1Hit: tp1Done };
}

const rows = [];
for (const raw of SYMBOLS) {
  const symbol = raw.replace('USDT', '/USDT');
  let candles;
  try { candles = await klines(raw); } catch (e) { console.log(`${raw}: ${e.message}`); continue; }
  let lastDir = null, lastBar = -999;
  for (let i = WARMUP; i < candles.length - 1; i++) {
    const a = runFullAnalysis({ symbol, timeframe: TF, mode: 'trader', horizon: 'all', spotOnly: false, candles: candles.slice(0, i + 1) });
    if (!a || a.error || a.signalEligible !== true) continue;
    const dup = lastDir === a.direction && i - lastBar <= 8;
    lastBar = i; lastDir = a.direction;
    if (dup) continue;
    const sig = {
      direction: a.direction,
      entry: +a.levels.entry, sl: +a.levels.sl, tp1: +a.levels.tp1, tp2: +a.levels.tp2, tp3: +a.levels.tp3
    };
    if (![sig.entry, sig.sl, sig.tp1, sig.tp2, sig.tp3].every(Number.isFinite)) continue;
    const future = candles.slice(i + 1, i + 1 + HORIZON);
    /* Dasar = tangga TP produksi (TP1 0,5R, TP2 1,5R, TP3 2R), supaya kolom
       "peluang TP3" di bawah berbicara tentang level yang benar-benar dikirim. */
    const base = simulate(sig, future, 0.5, 0.5, 1.5, 2.0);
    const atr = a.indicators && a.indicators.atr;
    const px = candles[i].close;
    const market = simulate({ ...sig, entry: px }, future, 1.0);
    const variants = {};
    for (const k of [0.5, 0.75, 1.0, 1.25]) variants['t' + k] = simulate(sig, future, k);
    /* Tangga TP: apakah TP3 bisa dicapai kalau jaraknya lebih dekat? TP1 tetap
       0,5R. Setiap tangga diukur dengan aturan eksekusi yang sama. */
    const ladders = {};
    for (const [key, t2, t3] of [['l10_15', 1.0, 1.5], ['l15_20', 1.5, 2.0], ['l15_25', 1.5, 2.5], ['l20_30', 2.0, 3.0]]) {
      ladders[key] = simulate(sig, future, 0.5, 0.5, t2, t3);
    }
    // Level ATR seragam: entry pasar, SL 1 ATR, TP1 k*R
    let atrSim = null;
    if (atr > 0) {
      const mk = (k) => simulate({
        direction: a.direction, entry: px,
        sl: a.direction === 'LONG' ? px - atr : px + atr,
        tp1: 0, tp2: 0, tp3: 0
      }, future, k);
      atrSim = { t05: mk(0.5), t1: mk(1.0) };
    }
    rows.push({
      time: candles[i].time, symbol, direction: a.direction,
      entry: sig.entry, sl: sig.sl, price: px,
      distAtr: atr > 0 ? Math.abs(sig.entry - px) / atr : null,
      score: a.confluenceScore, tier: a.signalTier, entryType: a.entryType,
      aligned: !!(a.topDown && a.topDown.isAligned),
      htfBias: a.gating && a.gating.htfBias,
      thetaRegime: a.indicators && a.indicators.thetaPanel && a.indicators.thetaPanel.regime,
      rsi: a.indicators && a.indicators.rsi,
      atrPct: a.indicators && a.indicators.atrPct,
      er: a.indicators && a.indicators.erValue,
      status: base.status, r: base.r, tp1Hit: base.tp1Hit,
      mStatus: market.status, mR: market.r, mTp1Hit: market.tp1Hit,
      variants, ladders, atrSim
    });
  }
}

const iso = t => new Date(t * 1000).toISOString().slice(0, 10);
rows.sort((a, b) => a.time - b.time);
const filledRows = rows.filter(r => r.status !== 'NO_FILL');
const cut = Math.floor(filledRows.length * 0.7);
const train = filledRows.slice(0, cut), test = filledRows.slice(cut);

const thing = (list, key) => {
  const n = list.length;
  const wins = list.filter(r => r[key + 'tp1Hit'] ?? r[key + 'Tp1Hit']).length;
  const rSum = list.reduce((s, x) => s + (x[key + 'r'] ?? x[key + 'R'] ?? 0), 0);
  return { n, wr: n ? wins / n * 100 : 0, r: rSum, per: n ? rSum / n : 0 };
};
const stat = (list) => {
  const n = list.length;
  const wins = list.filter(r => r.tp1Hit).length;
  const rSum = list.reduce((s, x) => s + x.r, 0);
  return { n, wr: n ? wins / n * 100 : 0, r: rSum, per: n ? rSum / n : 0 };
};
const fmt = (s) => `${String(s.n).padStart(4)} ${s.wr.toFixed(0).padStart(4)}% ${s.per.toFixed(2).padStart(6)}R`;

const sameDir = (r, bias) => (r.direction === 'LONG' ? bias > 0 : bias < 0);
const thetaDir = r => (r.direction === 'LONG' ? r.thetaRegime === 'BULLISH' : r.thetaRegime === 'BEARISH');
const rules = {
  'SEMUA sinyal (dasar)': () => true,
  'skor >= 80': r => r.score >= 80,
  'skor >= 85': r => r.score >= 85,
  'top-down searah': r => r.aligned === true,
  'HTF bias searah': r => sameDir(r, r.htfBias),
  'Theta searah': r => thetaDir(r),
  'HTF + Theta searah': r => sameDir(r, r.htfBias) && thetaDir(r),
  'skor >= 80 + HTF': r => r.score >= 80 && sameDir(r, r.htfBias),
  'entry dekat (<=0,5 ATR)': r => r.distAtr != null && r.distAtr <= 0.5,
  'entry jauh (>1 ATR)': r => r.distAtr != null && r.distAtr > 1,
  'RSI tidak ekstrem': r => (r.direction === 'LONG' ? r.rsi < 72 : r.rsi > 28),
  'ATR >= 0,35%': r => r.atrPct >= 0.35,
  'ER >= 0,35 (trend bersih)': r => r.er >= 0.35,
  'skor>=80+HTF+ATR>=0,35': r => r.score >= 80 && sameDir(r, r.htfBias) && r.atrPct >= 0.35,
  'entry dekat + HTF': r => r.distAtr != null && r.distAtr <= 0.5 && sameDir(r, r.htfBias),
  'entry dekat + HTF + ATR': r => r.distAtr != null && r.distAtr <= 0.5 && sameDir(r, r.htfBias) && r.atrPct >= 0.35,
  'HTF+Theta+ATR>=0,35': r => sameDir(r, r.htfBias) && thetaDir(r) && r.atrPct >= 0.35,
  'skor>=85 + HTF': r => r.score >= 85 && sameDir(r, r.htfBias),
  'LONG saja': r => r.direction === 'LONG',
  'SHORT saja': r => r.direction === 'SHORT'
};

console.log(`\nTF ${TF} • ${SYMBOLS.length} simbol • ${rows.length} sinyal, ${rows.length - filledRows.length} tidak terisi (entry tak tersentuh)`);
console.log(`Latih ${train.length} trade • Uji ${test.length} trade • ${iso(filledRows[0].time)} .. ${iso(filledRows[filledRows.length - 1].time)}`);
console.log(`(kolom: jumlah trade, win rate = TP1 kena, rata-rata R per trade)\n`);
console.log('ATURAN                        LATIH                 UJI');
for (const [name, fn] of Object.entries(rules)) {
  const tr = stat(train.filter(fn)), te = stat(test.filter(fn));
  console.log(`${name.padEnd(28)} ${fmt(tr)}   ${fmt(te)}`);
}

console.log(`\nPENGARUH JARAK TP1 (semua sinyal, level lain tetap):`);
for (const k of [0.5, 0.75, 1.0, 1.25]) {
  const key = 't' + k;
  const tr = train.map(r => r.variants[key]).filter(Boolean);
  const te = test.map(r => r.variants[key]).filter(Boolean);
  const s = (list) => {
    const n = list.length, w = list.filter(x => x.tp1Hit).length, r = list.reduce((a, x) => a + x.r, 0);
    return `${String(n).padStart(4)} ${(n ? w / n * 100 : 0).toFixed(0).padStart(3)}% ${(n ? r / n : 0).toFixed(2).padStart(6)}R`;
  };
  console.log(`  TP1 = ${k.toFixed(2)} R  latih ${s(tr)}   uji ${s(te)}`);
}

/* Tangga TP: TP1 tetap 0,5R. Yang diuji hanya jarak TP2 dan TP3. */
console.log(`\nTANGGA TP (TP1 = 0,50 R; yang berubah TP2/TP3):`);
for (const [key, t2, t3] of [['l10_15', '1,0', '1,5'], ['l15_20', '1,5', '2,0'], ['l15_25', '1,5', '2,5'], ['l20_30', '2,0', '3,0']]) {
  const s = (list) => {
    const v = list.map(r => r.ladders && r.ladders[key]).filter(Boolean);
    const n = v.length;
    const tp3 = v.filter(x => x.status === 'TP3').length;
    const rSum = v.reduce((a, x) => a + x.r, 0);
    return `${String(n).padStart(4)} TP3 ${(n ? tp3 / n * 100 : 0).toFixed(0).padStart(3)}% ${(n ? rSum / n : 0).toFixed(2).padStart(6)}R`;
  };
  console.log(`  TP2 = ${t2} R, TP3 = ${t3} R  latih ${s(train)}   uji ${s(test)}`);
}

console.log(`\nLEVEL ATR SERAGAM (entry pasar, SL 1 ATR):`);
for (const k of ['t05', 't1']) {
  const s = (list) => {
    const v = list.map(r => r.atrSim && r.atrSim[k]).filter(Boolean);
    const n = v.length, w = v.filter(x => x.tp1Hit).length, r = v.reduce((a, x) => a + x.r, 0);
    return `${String(n).padStart(4)} ${(n ? w / n * 100 : 0).toFixed(0).padStart(3)}% ${(n ? r / n : 0).toFixed(2).padStart(6)}R`;
  };
  console.log(`  TP1 = ${k === 't05' ? '0,50' : '1,00'} R  latih ${s(train)}   uji ${s(test)}`);
}

/* ==================== PELUANG MENCAPAI TP3 ====================
   Win rate TP1 tinggi tidak berarti TP3 tercapai: TP3 berjarak 3R, jadi hanya
   gerakan besar yang sampai. Angka di bawah menjawab "aturan mana yang benar-
   benar membawa posisi sampai TP3", bukan hanya TP1. */
const stat3 = (list) => {
  const n = list.length;
  const tp3 = list.filter(r => r.status === 'TP3').length;
  const tp2 = list.filter(r => r.status === 'TP2').length;
  const rSum = list.reduce((s, x) => s + x.r, 0);
  return { n, tp3: n ? tp3 / n * 100 : 0, tp2plus: n ? (tp3 + tp2) / n * 100 : 0, per: n ? rSum / n : 0 };
};
const fmt3 = (s) => `${String(s.n).padStart(4)} ${s.tp3.toFixed(0).padStart(3)}% ${s.per.toFixed(2).padStart(6)}R`;
console.log(`\nPELUANG MENCAPAI TP3 (kolom: trade, % TP3 kena, rata-rata R):`);
console.log('ATURAN                        LATIH                 UJI');
for (const [name, fn] of Object.entries(rules)) {
  console.log(`${name.padEnd(28)} ${fmt3(stat3(train.filter(fn)))}   ${fmt3(stat3(test.filter(fn)))}`);
}

const base3 = { tr: stat3(train), te: stat3(test) };
const goodTp3 = Object.entries(rules)
  .filter(([n]) => n !== 'SEMUA sinyal (dasar)')
  .map(([n, fn]) => ({ n, tr: stat3(train.filter(fn)), te: stat3(test.filter(fn)) }))
  .filter(x => x.te.n >= 15 && x.tr.tp3 > base3.tr.tp3 && x.te.tp3 > base3.te.tp3 && x.te.per > base3.te.per);
console.log(`\nATURAN YANG MENAIKKAN TP3 DI LATIH DAN UJI:`);
if (!goodTp3.length) console.log('  (tidak ada)');
goodTp3.sort((a, b) => b.te.tp3 - a.te.tp3).forEach(x =>
  console.log(`  ${x.n}: uji TP3 ${x.te.tp3.toFixed(0)}%, TP2+ ${x.te.tp2plus.toFixed(0)}%, ${x.te.per.toFixed(2)} R/trade (${x.te.n} trade)`));

const cand = Object.entries(rules).filter(([n]) => n !== 'SEMUA sinyal (dasar)');
const base = { tr: stat(train), te: stat(test) };
const good = cand.map(([n, fn]) => ({ n, tr: stat(train.filter(fn)), te: stat(test.filter(fn)) }))
  .filter(x => x.te.n >= 15 && x.tr.per > base.tr.per && x.te.per > base.te.per);
console.log(`\nATURAN YANG MENINGKATKAN HARAPAN HASIL DI LATIH DAN UJI:`);
if (!good.length) console.log('  (tidak ada)');
good.sort((a, b) => b.te.per - a.te.per).forEach(x => console.log(`  ${x.n}: uji ${x.te.wr.toFixed(0)}% TP1, ${x.te.per.toFixed(2)} R/trade (${x.te.n} trade)`));

console.log(`\n10 trade terakhir (uji):`);
for (const r of test.slice(-10)) {
  console.log(`  ${iso(r.time)} ${r.symbol.padEnd(10)} ${r.direction.padEnd(5)} skor ${String(r.score).padStart(3)} -> ${r.status} ${r.r >= 0 ? '+' : ''}${r.r.toFixed(1)}R`);
}
console.log('');
