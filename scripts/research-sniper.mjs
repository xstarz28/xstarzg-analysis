#!/usr/bin/env node
/* Riset mekanika entry: mengukur VARIAN aturan sniper pada candle Binance nyata.
   Tujuannya bukan mencari angka bagus, melainkan menjawab satu pertanyaan:
   mengapa setup "entry limit di zona mitigasi + SL di balik struktur" kalah,
   dan aturan mana yang punya expectancy positif setelah biaya.

   Jalankan: node scripts/research-sniper.mjs
   Output: ringkasan per varian + per simbol (R bersih setelah fee taker 0.09R). */

const HOST = 'https://data-api.binance.vision';
const SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'LINKUSDT', 'AVAXUSDT', 'SUIUSDT'];
const INTERVALS = ['15m', '1h'];
const FEE_R = 0.09;
const HORIZON = 10;

async function klines(symbol, interval, limit = 1000) {
  const url = `${HOST}/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'XStarZG-Research/1.0' } });
  if (!res.ok) throw new Error(`${symbol} ${interval} HTTP ${res.status}`);
  const rows = await res.json();
  return rows.map(d => ({
    time: Number(d[0]), open: +d[1], high: +d[2], low: +d[3], close: +d[4], volume: +d[5]
  }));
}

function ema(values, period) {
  const k = 2 / (period + 1);
  const out = new Array(values.length);
  let prev = values[0];
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function atrSeries(candles, period = 14) {
  const out = new Array(candles.length).fill(0);
  let sum = 0;
  for (let i = 1; i < candles.length; i++) {
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
    sum = i <= period ? sum + tr : sum - sum / period + tr;
    out[i] = i < period ? sum / i : sum / period;
  }
  return out;
}

function newStats() {
  return { trades: 0, wins: 0, losses: 0, invalid: 0, unfilled: 0, grossWin: 0, grossLoss: 0, totalR: 0 };
}

function record(stats, r) {
  const net = r - FEE_R;
  stats.trades++;
  stats.totalR += net;
  if (net > 0) { stats.wins++; stats.grossWin += net; } else { stats.losses++; stats.grossLoss += Math.abs(net); }
}

function summary(stats) {
  const wr = stats.trades ? (stats.wins / stats.trades) * 100 : 0;
  const pf = stats.grossLoss > 0 ? stats.grossWin / stats.grossLoss : (stats.grossWin > 0 ? Infinity : 0);
  return {
    trades: stats.trades,
    winRate: Number(wr.toFixed(1)),
    expectancyR: stats.trades ? Number((stats.totalR / stats.trades).toFixed(3)) : 0,
    totalR: Number(stats.totalR.toFixed(1)),
    profitFactor: pf === Infinity ? 'inf' : Number(pf.toFixed(2))
  };
}

/* Varian 1 — SNIPER SEKARANG: entry limit 0.20 ATR ke arah pullback, SL di balik
   struktur (proxy: low/high 10 bar terakhir ± 0.15 ATR, minimal 1.2 ATR), TP 1.1R. */
function simulateCurrent(candles, atr, ema20, ema50, { trendFilter = false, tpR = 1.1, poolTp = false, poolBars = 20 } = {}) {
  const stats = newStats();
  let tpDistSum = 0;
  let i = 60;
  while (i < candles.length - HORIZON - 1) {
    const c = candles[i], prev = candles[i - 1];
    const a = atr[i] || (c.high - c.low) || c.close * 0.005;
    const bull = c.close > ema20[i] && ema20[i] >= ema50[i] * 0.998 && c.close > prev.open;
    const bear = c.close < ema20[i] && ema20[i] <= ema50[i] * 1.002 && c.close < prev.open;
    if (!bull && !bear) { i++; continue; }
    const isLong = bull;
    const entry = isLong ? c.close - 0.20 * a : c.close + 0.20 * a;
    const swing = isLong
      ? Math.min(...candles.slice(i - 9, i + 1).map(x => x.low))
      : Math.max(...candles.slice(i - 9, i + 1).map(x => x.high));
    let sl = isLong ? swing - 0.15 * a : swing + 0.15 * a;
    const minRisk = 1.2 * a;
    if (Math.abs(entry - sl) < minRisk) sl = isLong ? entry - minRisk : entry + minRisk;
    const r = Math.abs(entry - sl);
    /* poolTp meniru engine sekarang: TP1 = kolam likuiditas terdekat yang
       minimal 1.0R (high/low N bar), bukan kelipatan R tetap. */
    let tp1R = tpR;
    if (poolTp) {
      const window = candles.slice(Math.max(0, i - poolBars), i + 1);
      const pool = isLong
        ? Math.max(...window.map(x => x.high))
        : Math.min(...window.map(x => x.low));
      const poolDistR = Math.abs(pool - entry) / r;
      tp1R = Math.max(1.0, Math.min(poolDistR, 6));
    }
    tpDistSum += tp1R;
    const tp = isLong ? entry + tp1R * r : entry - tp1R * r;

    let filled = false, outcome = null, fillIdx = -1;
    for (let j = i + 1; j <= Math.min(candles.length - 1, i + HORIZON); j++) {
      const bar = candles[j];
      const touched = isLong ? bar.low <= entry : bar.high >= entry;
      const invalidated = isLong ? bar.low <= sl : bar.high >= sl;
      if (!filled) {
        if (invalidated && !touched) { outcome = 'INVALID'; break; }
        if (touched) { filled = true; fillIdx = j; }
        else continue;
      }
      if (isLong) {
        if (bar.low <= sl) { outcome = -1; break; }
        if (bar.high >= tp) { outcome = tp1R; break; }
      } else {
        if (bar.high >= sl) { outcome = -1; break; }
        if (bar.low <= tp) { outcome = tp1R; break; }
      }
    }
    if (!filled) { stats.unfilled++; i++; continue; }
    if (outcome === 'INVALID') { stats.invalid++; i++; continue; }
    if (outcome === null) {
      const exit = candles[Math.min(candles.length - 1, i + HORIZON)].close;
      const raw = isLong ? (exit - entry) / r : (entry - exit) / r;
      outcome = Math.max(-1, Math.min(tp1R, raw));
    }
    record(stats, outcome);
    i = fillIdx >= 0 ? fillIdx + 1 : i + 1;
  }
  stats.avgTpR = stats.trades ? Number((tpDistSum / Math.max(1, stats.trades + stats.unfilled)).toFixed(2)) : 0;
  return stats;
}

/* Varian 2 — KONFIRMASI: entry di close sinyal (tanpa menunggu pullback),
   SL ATR tetap (1.2 ATR), TP kelipatan R yang diuji. */
function simulateConfirm(candles, atr, ema20, ema50, { tpR = 1.5, slAtr = 1.2 } = {}) {
  const stats = newStats();
  let i = 60;
  while (i < candles.length - HORIZON - 1) {
    const c = candles[i], prev = candles[i - 1];
    const a = atr[i] || (c.high - c.low) || c.close * 0.005;
    const bull = c.close > ema20[i] && ema20[i] >= ema50[i] * 0.998 && c.close > prev.open;
    const bear = c.close < ema20[i] && ema20[i] <= ema50[i] * 1.002 && c.close < prev.open;
    if (!bull && !bear) { i++; continue; }
    const isLong = bull;
    const entry = c.close;
    const risk = slAtr * a;
    const sl = isLong ? entry - risk : entry + risk;
    const tp = isLong ? entry + tpR * risk : entry - tpR * risk;
    let outcome = null, exitIdx = -1;
    for (let j = i + 1; j <= Math.min(candles.length - 1, i + HORIZON); j++) {
      const bar = candles[j];
      if (isLong) {
        if (bar.low <= sl) { outcome = -1; exitIdx = j; break; }
        if (bar.high >= tp) { outcome = tpR; exitIdx = j; break; }
      } else {
        if (bar.high >= sl) { outcome = -1; exitIdx = j; break; }
        if (bar.low <= tp) { outcome = tpR; exitIdx = j; break; }
      }
    }
    if (outcome === null) {
      const exit = candles[Math.min(candles.length - 1, i + HORIZON)].close;
      const raw = isLong ? (exit - entry) / risk : (entry - exit) / risk;
      outcome = Math.max(-1, Math.min(tpR, raw));
      exitIdx = i + HORIZON;
    }
    record(stats, outcome);
    i = exitIdx + 1;
  }
  return stats;
}

async function main() {
  const results = new Map();
  const perSymbol = [];
  const variants = {
    sniper_sekarang_tp11: (c, a, e20, e50) => simulateCurrent(c, a, e20, e50, { tpR: 1.1 }),
    sniper_pool_tp_engine: (c, a, e20, e50) => simulateCurrent(c, a, e20, e50, { poolTp: true }),
    sniper_tp085: (c, a, e20, e50) => simulateCurrent(c, a, e20, e50, { tpR: 0.85 }),
    konfirmasi_tp1: (c, a, e20, e50) => simulateConfirm(c, a, e20, e50, { tpR: 1.0 }),
    konfirmasi_tp15: (c, a, e20, e50) => simulateConfirm(c, a, e20, e50, { tpR: 1.5 }),
    konfirmasi_tp20_sl15: (c, a, e20, e50) => simulateConfirm(c, a, e20, e50, { tpR: 2.0, slAtr: 1.5 })
  };
  for (const [name] of Object.entries(variants)) results.set(name, newStats());

  for (const symbol of SYMBOLS) {
    for (const interval of INTERVALS) {
      let candles;
      try { candles = await klines(symbol, interval); } catch (e) { console.log('skip', symbol, interval, e.message); continue; }
      if (candles.length < 200) continue;
      const closes = candles.map(c => c.close);
      const e20 = ema(closes, 20), e50 = ema(closes, 50);
      const a = atrSeries(candles, 14);
      for (const [name, fn] of Object.entries(variants)) {
        const stats = fn(candles, a, e20, e50);
        const agg = results.get(name);
        for (const k of Object.keys(agg)) agg[k] += stats[k] || 0;
        perSymbol.push({ symbol, interval, name, ...summary(stats) });
      }
    }
  }

  console.log('\n=== RINGKASAN SEMUA SIMBOL (fee 0.09R sudah dipotong) ===');
  for (const [name, stats] of results) {
    const s = summary(stats);
    const tpInfo = stats.avgTpR ? `  avgTP=${stats.avgTpR}R` : '';
    console.log(`${name.padEnd(22)} trades=${String(s.trades).padStart(4)}  WR=${String(s.winRate).padStart(5)}%  exp=${String(s.expectancyR).padStart(7)}R  total=${String(s.totalR).padStart(7)}R  PF=${s.profitFactor}${tpInfo}`);
  }
  console.log('\n=== RINCIAN PER SIMBOL (yang paling relevan) ===');
  const focus = perSymbol.filter(x => x.name === 'sniper_sekarang_tp11' || x.name === 'konfirmasi_tp15');
  for (const row of focus) {
    console.log(`${row.name.padEnd(20)} ${row.symbol.padEnd(8)} ${row.interval.padEnd(3)} trades=${String(row.trades).padStart(3)} WR=${String(row.winRate).padStart(5)}% exp=${String(row.expectancyR).padStart(7)}R`);
  }
  return results;
}

main().catch(err => { console.error(err); process.exit(1); });
