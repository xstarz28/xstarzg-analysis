#!/usr/bin/env node
/* Uji ulang klaim "tidak ada edge" memakai SINYAL ASLI ENGINE (runFullAnalysis),
   bukan aturan proxy EMA. Setiap bar historis dianalisis seperti bot live, lalu
   level entry/SL/TP1 dari engine disimulasikan bar-per-bar dengan aturan yang
   sama seperti produksi (limit 24 jam, SL+ di 38% jarak TP, BE setelah SL+).

   Jalankan: node scripts/research-engine.mjs
*/
import { runFullAnalysis } from '../public/js/shared/signal-engine.js';

const HOST = 'https://data-api.binance.vision';
const SYMBOLS = (process.env.RE_SYMBOLS || 'BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,LINKUSDT').split(',');
const INTERVALS = (process.env.RE_INTERVALS || '15m,1h').split(',');
const FEE_R = 0.09;
const TF_SECS = { '15m': 900, '1h': 3600, '4h': 14400 };

async function klines(symbol, interval, limit = 1000) {
  const res = await fetch(`${HOST}/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`,
    { headers: { 'User-Agent': 'XStarZG-Research/1.0' } });
  if (!res.ok) throw new Error(`${symbol} ${interval} HTTP ${res.status}`);
  const rows = await res.json();
  return rows.map(d => ({ time: Math.floor(Number(d[0]) / 1000), open: +d[1], high: +d[2], low: +d[3], close: +d[4], volume: +d[5] }));
}

function ema(values, period) {
  const k = 2 / (period + 1);
  const out = new Array(values.length);
  let prev = values[0];
  for (let i = 0; i < values.length; i++) { prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k); out[i] = prev; }
  return out;
}

function stats() { return { signals: 0, fills: 0, cancelled: 0, expired: 0, tp: 0, be: 0, sl: 0, open: 0, totalR: 0, tpRSum: 0 }; }

function tally(s, { status, r, tpR }) {
  if (status === 'CANCELLED') { s.cancelled++; return; }
  if (status === 'EXPIRED') { s.expired++; return; }
  if (status === 'OPEN') { s.open++; return; }
  s.fills++;
  s.tpRSum += tpR || 0;
  const net = r - FEE_R;
  s.totalR += net;
  if (status === 'TP') s.tp++;
  else if (status === 'BE') s.be++;
  else s.sl++;
}

function summarize(name, s) {
  const decided = s.tp + s.be + s.sl;
  const wr = decided ? (s.tp / decided) * 100 : 0;
  const beRate = decided ? ((s.tp + s.be) / decided) * 100 : 0;
  return {
    name, signals: s.signals, fills: s.fills, cancelled: s.cancelled, expired: s.expired, open: s.open,
    tp: s.tp, be: s.be, sl: s.sl,
    winRate: Number(wr.toFixed(1)),
    tp1Rate: Number(beRate.toFixed(1)),
    expectancyR: s.fills ? Number((s.totalR / s.fills).toFixed(3)) : 0,
    totalR: Number(s.totalR.toFixed(1)),
    avgTpR: s.fills ? Number((s.tpRSum / s.fills).toFixed(2)) : 0
  };
}

/* Simulasi produksi: entry limit, SL+ di 38% jarak TP (lalu BE), TP di level
   yang diberikan. tfSec dipakai untuk masa berlaku order 24 jam. */
function simulate({ direction, entry, sl, tp }, candles, i, tfSec, horizonBars, beAt = 0.38) {
  const isLong = direction === 'LONG';
  const risk = Math.abs(entry - sl);
  if (!(risk > 0) || !Number.isFinite(entry) || !Number.isFinite(sl) || !Number.isFinite(tp)) return null;
  const tpR = isLong ? (tp - entry) / risk : (entry - tp) / risk;
  if (!(tpR > 0)) return null;
  const limitEnd = Math.min(candles.length - 1, i + Math.round((24 * 3600) / tfSec));
  let filled = false, entryBar = -1;
  for (let j = i + 1; j <= limitEnd; j++) {
    const b = candles[j];
    const touch = isLong ? b.low <= entry : b.high >= entry;
    const breach = isLong ? b.low <= sl : b.high >= sl;
    if (touch) { filled = true; entryBar = j; break; }
    if (breach) return { status: 'CANCELLED', tpR };
  }
  if (!filled) return { status: 'EXPIRED', tpR };
  let alerted = false;
  const trigger = beAt > 0
    ? (isLong ? entry + beAt * (tp - entry) : entry - beAt * (entry - tp))
    : null;
  const endBar = Math.min(candles.length - 1, entryBar + horizonBars);
  for (let k = entryBar + 1; k <= endBar; k++) {
    const b = candles[k];
    if (!alerted && trigger !== null) {
      const reached = isLong ? b.high >= trigger : b.low <= trigger;
      if (reached) alerted = true;
    }
    const effectiveSl = alerted ? entry : sl;
    const tpHit = isLong ? b.high >= tp : b.low <= tp;
    const slHit = isLong ? b.low <= effectiveSl : b.high >= effectiveSl;
    if (tpHit) return { status: 'TP', r: tpR, tpR };
    if (slHit) return { status: alerted ? 'BE' : 'SL', r: alerted ? 0 : -1, tpR };
  }
  const exit = candles[endBar];
  const raw = isLong ? (exit.close - entry) / risk : (entry - exit.close) / risk;
  return { status: raw >= 0 ? 'BE' : 'SL', r: Math.max(-1, Math.min(tpR, raw)), tpR };
}

async function main() {
  const variants = {
    engine_base: stats(),
    engine_tp1R: stats(),
    engine_regime: stats(),
    engine_score85: stats(),
    engine_sl_asli: stats(),
    engine_score85_sl_asli: stats(),
    engine_score90_sl_asli: stats()
  };
  const rows = [];
  const seriesCandidate = [];
  const started = Date.now();

  for (const symbol of SYMBOLS) {
    for (const interval of INTERVALS) {
      const tfSec = TF_SECS[interval];
      let candles;
      try { candles = await klines(symbol, interval); } catch (e) { console.log('skip', symbol, interval, e.message); continue; }
      if (candles.length < 320) continue;
      const closes = candles.map(c => c.close);
      const ema200 = ema(closes, 200);

      for (let i = 260; i < candles.length - 2; i++) {
        let a;
        try { a = runFullAnalysis({ symbol, timeframe: interval, candles: candles.slice(0, i + 1), mode: 'trader' }); } catch (e) { continue; }
        if (!a || a.error || a.signalEligible !== true) continue;
        const dir = a.direction;
        if (dir !== 'LONG' && dir !== 'SHORT') continue;
        const L = a.levels || {};
        if (!L.entry || !L.sl || !L.tp1) continue;
        const score = Number(a.confluenceScore || 0);
        const horizonBars = tfSec === 900 ? 32 : tfSec === 3600 ? 12 : 6;

        const base = simulate({ direction: dir, entry: L.entry, sl: L.sl, tp: L.tp1 }, candles, i, tfSec, horizonBars);
        if (!base) continue;
        variants.engine_base.signals++;
        tally(variants.engine_base, base);

        const risk = Math.abs(L.entry - L.sl);
        const tp1R = dir === 'LONG' ? L.entry + risk : L.entry - risk;
        const fixed = simulate({ direction: dir, entry: L.entry, sl: L.sl, tp: tp1R }, candles, i, tfSec, horizonBars);
        if (fixed) tally(variants.engine_tp1R, fixed);

        const trendUp = closes[i] > ema200[i] && ema200[i] >= ema200[Math.max(0, i - 10)];
        const trendDown = closes[i] < ema200[i] && ema200[i] <= ema200[Math.max(0, i - 10)];
        if ((dir === 'LONG' && trendUp) || (dir === 'SHORT' && trendDown)) {
          variants.engine_regime.signals++;
          tally(variants.engine_regime, base);
        }
        if (score >= 85) {
          variants.engine_score85.signals++;
          tally(variants.engine_score85, base);
        }
        // Tanpa pemindahan SL ke BE: biarkan SL asli bekerja sampai TP/SL.
        const noBe = simulate({ direction: dir, entry: L.entry, sl: L.sl, tp: L.tp1 }, candles, i, tfSec, horizonBars, 0);
        if (noBe) { variants.engine_sl_asli.signals++; tally(variants.engine_sl_asli, noBe); }
        if (score >= 85 && noBe) { variants.engine_score85_sl_asli.signals++; tally(variants.engine_score85_sl_asli, noBe); }
        if (score >= 90 && noBe) { variants.engine_score90_sl_asli.signals++; tally(variants.engine_score90_sl_asli, noBe); }
        if (score >= 85 && noBe) {
          const mid = Math.floor((260 + candles.length) / 2);
          const half = i < mid ? 'first' : 'second';
          seriesCandidate.push({ symbol, interval, half, r: noBe.status === 'CANCELLED' || noBe.status === 'EXPIRED' || noBe.status === 'OPEN' ? null : noBe.r - FEE_R });
        }
      }
      const partial = summarize(`${symbol} ${interval}`, variants.engine_base);
      console.log(`  · ${symbol} ${interval}: sinyal=${partial.signals} terisi=${partial.fills} TP=${partial.tp} BE=${partial.be} SL=${partial.sl}`);
    }
  }

  console.log(`\n=== SINYAL ASLI ENGINE (${((Date.now() - started) / 1000).toFixed(1)}s) ===`);
  for (const [name, s] of Object.entries(variants)) {
    const r = summarize(name, s);
    console.log(`${name.padEnd(14)} sinyal=${String(r.signals).padStart(4)} isi=${String(r.fills).padStart(4)} TP=${String(r.tp).padStart(3)} BE=${String(r.be).padStart(3)} SL=${String(r.sl).padStart(3)} WR=${String(r.winRate).padStart(5)}% TP1=${String(r.tp1Rate).padStart(5)}% exp=${String(r.expectancyR).padStart(7)}R total=${String(r.totalR).padStart(7)}R avgTP=${r.avgTpR}R`);
    rows.push(r);
  }
  // Validasi kandidat: skor >= 85 TANPA pemindahan BE dini, dipecah per paruh data.
  const agg = (list) => {
    const filled = list.filter(x => x.r !== null);
    const total = filled.reduce((a, b) => a + b.r, 0);
    return { n: filled.length, exp: filled.length ? total / filled.length : 0, total };
  };
  console.log('\n=== VALIDASI KANDIDAT (skor>=85, SL asli tanpa BE dini) ===');
  const halves = ['first', 'second'];
  for (const half of halves) {
    const a = agg(seriesCandidate.filter(x => x.half === half));
    console.log(`paruh ${half.padEnd(7)} trades=${String(a.n).padStart(4)} exp=${a.exp.toFixed(3)}R total=${a.total.toFixed(1)}R`);
  }
  const seriesKeys = [...new Set(seriesCandidate.map(x => `${x.symbol} ${x.interval}`))];
  let positiveSeries = 0;
  for (const key of seriesKeys) {
    const [symbol, interval] = key.split(' ');
    const a = agg(seriesCandidate.filter(x => x.symbol === symbol && x.interval === interval));
    if (a.n >= 10 && a.exp > 0) positiveSeries++;
  }
  console.log(`seri dengan expectancy positif (min 10 trade): ${positiveSeries}/${seriesKeys.length}`);
  return rows;
}

main().catch(err => { console.error(err); process.exit(1); });
