#!/usr/bin/env node
/* Uji metode timeframe HARIAN pada 5 tahun data Binance.
   Yang diuji adalah kelas strategi yang dipakai trend-follower institusional:
   breakout Donchian searah EMA200, stop ATR, trailing Chandelier, long-only
   (crypto spot), dengan pembanding buy & hold.

   Jalankan: node scripts/research-daily.mjs
*/
const HOST = 'https://data-api.binance.vision';
const SYMBOLS = (process.env.RD_SYMBOLS || 'BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,XRPUSDT,ADAUSDT,LINKUSDT,AVAXUSDT,DOGEUSDT,SUIUSDT').split(',');
const FEE_R = 0.09;      // taker dua sisi dalam satuan R
const YEARS = Number(process.env.RD_YEARS || 5);

async function daily(symbol, years) {
  const need = Math.round(years * 365);
  let endTime = Date.now();
  const out = [];
  while (out.length < need) {
    const url = `${HOST}/api/v3/klines?symbol=${symbol}&interval=1d&limit=1000&endTime=${endTime}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'XStarZG-Research/1.0' } });
    if (!res.ok) throw new Error(`${symbol} HTTP ${res.status}`);
    const rows = await res.json();
    if (!rows.length) break;
    const mapped = rows.map(d => ({ time: Math.floor(Number(d[0]) / 1000), open: +d[1], high: +d[2], low: +d[3], close: +d[4] }));
    out.unshift(...mapped);
    endTime = Number(rows[0][0]) - 1;
    if (rows.length < 1000) break;
  }
  return out.sort((a, b) => a.time - b.time);
}

function ema(v, p) {
  const k = 2 / (p + 1); const out = new Array(v.length); let prev = v[0];
  for (let i = 0; i < v.length; i++) { prev = i === 0 ? v[0] : v[i] * k + prev * (1 - k); out[i] = prev; }
  return out;
}
function atr(c, p = 14) {
  const out = new Array(c.length).fill(0); let sum = 0;
  for (let i = 1; i < c.length; i++) {
    const tr = Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
    sum = i <= p ? sum + tr : sum - sum / p + tr;
    out[i] = i < p ? sum / i : sum / p;
  }
  return out;
}

/* Long-only breakout searah EMA200. Keluar: trailing Chandelier atau stop awal. */
function backtest(candles, { lookback = 55, slAtr = 2.5, trailAtr = 3, emaPeriod = 200 } = {}) {
  const closes = candles.map(c => c.close);
  const trend = ema(closes, emaPeriod);
  const a = atr(candles, 20);
  const trades = [];
  let i = Math.max(lookback + 1, emaPeriod + 1);
  while (i < candles.length - 1) {
    const c = candles[i];
    if (!(c.close > trend[i])) { i++; continue; }
    const hi = Math.max(...candles.slice(i - lookback, i).map(x => x.high));
    if (!(c.close > hi)) { i++; continue; }
    const risk = slAtr * a[i];
    if (!(risk > 0)) { i++; continue; }
    const entry = c.close;
    let sl = entry - risk;
    let peak = entry;
    let exitR = null, exitIdx = i, exitTime = c.time;
    for (let j = i + 1; j < candles.length; j++) {
      const b = candles[j];
      peak = Math.max(peak, b.high);
      sl = Math.max(sl, peak - trailAtr * a[i]);
      if (b.low <= sl) { exitR = (sl - entry) / risk; exitIdx = j; exitTime = b.time; break; }
    }
    if (exitR === null) { exitIdx = candles.length - 1; exitR = (candles[exitIdx].close - entry) / risk; exitTime = candles[exitIdx].time; }
    trades.push({ entry: c.time, exit: exitTime, r: exitR - FEE_R });
    i = exitIdx + 1;
  }
  return trades;
}

function summarize(trades) {
  const wins = trades.filter(t => t.r > 0);
  const losses = trades.filter(t => t.r <= 0);
  const total = trades.reduce((s, t) => s + t.r, 0);
  const grossWin = wins.reduce((s, t) => s + t.r, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.r, 0));
  return {
    trades: trades.length,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    exp: trades.length ? total / trades.length : 0,
    total,
    pf: grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : 0),
    avgWin: wins.length ? grossWin / wins.length : 0,
    avgLoss: losses.length ? grossLoss / losses.length : 0
  };
}

async function main() {
  const configs = [
    { name: 'Donchian55 SL2.5 trail3', lookback: 55, slAtr: 2.5, trailAtr: 3 },
    { name: 'Donchian20 SL2.5 trail3', lookback: 20, slAtr: 2.5, trailAtr: 3 },
    { name: 'Donchian55 SL3 trail5', lookback: 55, slAtr: 3, trailAtr: 5 },
    { name: 'Donchian55 SL2.5 trail3 (tanpa EMA200)', lookback: 55, slAtr: 2.5, trailAtr: 3, emaPeriod: 0 }
  ];
  const agg = configs.map(() => []);
  const perSymbolRows = [];
  const bh = [];

  for (const symbol of SYMBOLS) {
    let candles;
    try { candles = await daily(symbol, YEARS); } catch (e) { console.log('skip', symbol, e.message); continue; }
    if (candles.length < 400) { console.log('skip (data pendek)', symbol, candles.length); continue; }
    const first = candles[0].close, last = candles[candles.length - 1].close;
    bh.push({ symbol, ret: (last / first - 1) * 100, bars: candles.length });
    configs.forEach((cfg, idx) => {
      const trades = backtest(candles, { lookback: cfg.lookback, slAtr: cfg.slAtr, trailAtr: cfg.trailAtr, emaPeriod: cfg.emaPeriod ?? 200 });
      agg[idx].push(...trades);
      const s = summarize(trades);
      perSymbolRows.push({ symbol, cfg: cfg.name, ...s });
    });
  }

  console.log(`\n=== TREND HARIAN, ${YEARS} TAHUN DATA, ${SYMBOLS.length} SIMBOL ===`);
  configs.forEach((cfg, idx) => {
    const s = summarize(agg[idx]);
    console.log(`${cfg.name.padEnd(42)} trades=${String(s.trades).padStart(4)} WR=${s.winRate.toFixed(1).padStart(5)}% exp=${s.exp.toFixed(3).padStart(7)}R total=${s.total.toFixed(1).padStart(7)}R PF=${s.pf === Infinity ? 'inf' : s.pf.toFixed(2)} avgW=${s.avgWin.toFixed(2)}R avgL=${s.avgLoss.toFixed(2)}R`);
  });

  console.log('\n=== PER SIMBOL (konfigurasi utama) ===');
  for (const row of perSymbolRows.filter(r => r.cfg.startsWith('Donchian55 SL2.5'))) {
    console.log(`${row.symbol.padEnd(9)} trades=${String(row.trades).padStart(3)} WR=${row.winRate.toFixed(1).padStart(5)}% exp=${row.exp.toFixed(3).padStart(7)}R total=${row.total.toFixed(1).padStart(7)}R`);
  }

  const main = agg[0];
  const byYear = new Map();
  for (const t of main) {
    const y = new Date(t.exit * 1000).getUTCFullYear();
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y).push(t);
  }
  console.log('\n=== PER TAHUN (Donchian55 SL2.5 trail3) ===');
  for (const [y, list] of [...byYear.entries()].sort()) {
    const s = summarize(list);
    console.log(`${y}: trades=${String(s.trades).padStart(2)} exp=${s.exp.toFixed(3).padStart(7)}R total=${s.total.toFixed(1).padStart(6)}R WR=${s.winRate.toFixed(0)}%`);
  }

  console.log('\n=== BUY & HOLD (pembanding) ===');
  for (const b of bh) console.log(`${b.symbol.padEnd(9)} ${b.ret >= 0 ? '+' : ''}${b.ret.toFixed(0)}% (${b.bars} hari)`);
}

main().catch(e => { console.error(e); process.exit(1); });
