#!/usr/bin/env node
/* Sweep aturan trend-following sederhana pada basket yang sama dengan uji engine.
   Pertanyaan: adakah konfigurasi yang expectancy-nya positif setelah fee, dan
   konsisten lintas simbol (bukan hanya satu simbol lucky)?

   Jalankan: node scripts/research-trend.mjs
*/
const HOST = 'https://data-api.binance.vision';
const SYMBOLS = (process.env.RE_SYMBOLS || 'BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,LINKUSDT').split(',');
const INTERVALS = ['15m', '1h'];
const FEE_R = 0.09;

async function klines(symbol, interval, limit = 1000) {
  const res = await fetch(`${HOST}/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`,
    { headers: { 'User-Agent': 'XStarZG-Research/1.0' } });
  if (!res.ok) throw new Error(`${symbol} ${interval} HTTP ${res.status}`);
  const rows = await res.json();
  return rows.map(d => ({ time: Math.floor(Number(d[0]) / 1000), open: +d[1], high: +d[2], low: +d[3], close: +d[4] }));
}

function ema(values, period) {
  const k = 2 / (period + 1); const out = new Array(values.length);
  let prev = values[0];
  for (let i = 0; i < values.length; i++) { prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k); out[i] = prev; }
  return out;
}
function atrOf(candles, period = 14) {
  const out = new Array(candles.length).fill(0); let sum = 0;
  for (let i = 1; i < candles.length; i++) {
    const tr = Math.max(candles[i].high - candles[i].low, Math.abs(candles[i].high - candles[i - 1].close), Math.abs(candles[i].low - candles[i - 1].close));
    sum = i <= period ? sum + tr : sum - sum / period + tr;
    out[i] = i < period ? sum / i : sum / period;
  }
  return out;
}

/* Breakout N-bar searah EMA200; SL awal k*ATR; keluar dengan trailing Chandelier
   m*ATR atau TP fixed R; horizon maksimum H bar. */
function run(candles, { lookback = 20, emaPeriod = 200, slAtr = 2, trailAtr = 3, tpR = 0, horizon = 48, allowShort = true }) {
  const closes = candles.map(c => c.close);
  const trend = ema(closes, emaPeriod);
  const atr = atrOf(candles, 14);
  const out = { trades: 0, wins: 0, losses: 0, totalR: 0 };
  let i = Math.max(lookback + 2, emaPeriod + 2);
  while (i < candles.length - 2) {
    const c = candles[i];
    const hi = Math.max(...candles.slice(i - lookback, i).map(x => x.high));
    const lo = Math.min(...candles.slice(i - lookback, i).map(x => x.low));
    const a = atr[i] || c.close * 0.005;
    if (!(a > 0)) { i++; continue; }
    let dir = 0;
    if (c.close > hi && c.close > trend[i]) dir = 1;
    else if (allowShort && c.close < lo && c.close < trend[i]) dir = -1;
    if (!dir) { i++; continue; }
    const entry = c.close;
    const risk = slAtr * a;
    let sl = dir === 1 ? entry - risk : entry + risk;
    const tp = tpR > 0 ? (dir === 1 ? entry + tpR * risk : entry - tpR * risk) : null;
    let peak = entry, trough = entry, exitR = null, exitIdx = i;
    for (let j = i + 1; j <= Math.min(candles.length - 1, i + horizon); j++) {
      const b = candles[j];
      if (dir === 1) {
        peak = Math.max(peak, b.high);
        const trail = peak - trailAtr * a;
        sl = Math.max(sl, trail);
        if (b.low <= sl) { exitR = (sl - entry) / risk; exitIdx = j; break; }
        if (tp !== null && b.high >= tp) { exitR = (tp - entry) / risk; exitIdx = j; break; }
      } else {
        trough = Math.min(trough, b.low);
        const trail = trough + trailAtr * a;
        sl = Math.min(sl, trail);
        if (b.high >= sl) { exitR = (entry - sl) / risk; exitIdx = j; break; }
        if (tp !== null && b.low <= tp) { exitR = (entry - tp) / risk; exitIdx = j; break; }
      }
    }
    if (exitR === null) { exitIdx = Math.min(candles.length - 1, i + horizon); exitR = dir === 1 ? (candles[exitIdx].close - entry) / risk : (entry - candles[exitIdx].close) / risk; }
    const net = exitR - FEE_R;
    out.trades++; out.totalR += net;
    if (net > 0) out.wins++; else out.losses++;
    i = exitIdx + 1;
  }
  return out;
}

async function main() {
  const grid = [];
  for (const lookback of [20, 50]) {
    for (const slAtr of [2, 3]) {
      for (const trailAtr of [2, 3]) {
        for (const tpR of [0, 2, 3]) grid.push({ lookback, slAtr, trailAtr, tpR, horizon: 96 });
      }
    }
  }
  const data = [];
  for (const symbol of SYMBOLS) for (const interval of INTERVALS) {
    try { data.push({ symbol, interval, candles: await klines(symbol, interval) }); } catch (e) { console.log('skip', symbol, interval, e.message); }
  }
  console.log(`dataset: ${data.length} seri (${SYMBOLS.length} simbol × ${INTERVALS.length} TF)\n`);

  const rows = [];
  for (const cfg of grid) {
    let trades = 0, wins = 0, totalR = 0;
    const perSymbol = [];
    for (const { symbol, interval, candles } of data) {
      const r = run(candles, cfg);
      trades += r.trades; wins += r.wins; totalR += r.totalR;
      perSymbol.push({ symbol, interval, exp: r.trades ? r.totalR / r.trades : 0, trades: r.trades });
    }
    const positive = perSymbol.filter(p => p.trades >= 5 && p.exp > 0).length;
    rows.push({
      cfg: `lb${cfg.lookback} sl${cfg.slAtr} trail${cfg.trailAtr} tp${cfg.tpR || 'trail'}`,
      trades, winRate: trades ? (wins / trades) * 100 : 0,
      exp: trades ? totalR / trades : 0, totalR, positive, series: perSymbol.length
    });
  }
  rows.sort((a, b) => b.exp - a.exp);
  console.log('=== 10 KONFIGURASI TERBAIK (exp R per trade, fee dipotong) ===');
  for (const r of rows.slice(0, 10)) {
    console.log(`${r.cfg.padEnd(26)} trades=${String(r.trades).padStart(4)} WR=${r.winRate.toFixed(1).padStart(5)}% exp=${r.exp.toFixed(3).padStart(7)}R total=${r.totalR.toFixed(0).padStart(6)}R positif di ${r.positive}/${r.series} seri`);
  }
  console.log('\n=== 3 TERBURUK ===');
  for (const r of rows.slice(-3)) {
    console.log(`${r.cfg.padEnd(26)} trades=${String(r.trades).padStart(4)} WR=${r.winRate.toFixed(1).padStart(5)}% exp=${r.exp.toFixed(3).padStart(7)}R total=${r.totalR.toFixed(0).padStart(6)}R positif di ${r.positive}/${r.series} seri`);
  }
  return rows;
}

main().catch(e => { console.error(e); process.exit(1); });
