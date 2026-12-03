#!/usr/bin/env node
/* ============================================================================
   DIAGNOSA GERBANG SINYAL — mengapa engine jarang/ tidak pernah menerbitkan sinyal?

   Skrip ini TIDAK mengubah aturan apa pun. Ia menjalankan engine asli
   (public/js/shared/signal-engine.js) di atas candle nyata dari feed publik
   Binance, lalu menghitung di gerbang mana setiap simbol berhenti:
   skor, veto, urutan sweep→MSS, winrate/expectancy backtest, persisten, chop,
   dan lain-lain (analysis.gating.active).

   Tujuannya memisahkan dua kemungkinan yang selama ini tercampur:
     (a) pasar memang tidak memberi setup, atau
     (b) ada gerbang yang salah diterapkan / mustahil dipenuhi.

   Jalankan:
     node scripts/diagnose-signals.mjs
     node scripts/diagnose-signals.mjs --symbols=BTCUSDT,ETHUSDT --tf=M5
   ========================================================================== */

import { runFullAnalysis, STRICT_MIN_SCORE, PRO_MIN_SCORE } from '../public/js/shared/signal-engine.js';

const HOST = 'https://data-api.binance.vision';
const args = process.argv.slice(2);
const pick = (name, fallback) => {
  const hit = args.find(a => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : fallback;
};
const TF = String(pick('tf', 'M5')).toUpperCase();
const SYMBOLS = String(pick('symbols',
  'BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,XRPUSDT,DOGEUSDT,ADAUSDT,LINKUSDT,AVAXUSDT,SUIUSDT,PEPEUSDT,WIFUSDT,HYPEUSDT,TONUSDT,NEARUSDT,ARBUSDT,OPUSDT,INJUSDT,SEIUSDT,TIAUSDT'
)).split(',').map(s => s.trim().toUpperCase()).filter(Boolean);

const INTERVAL = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1d' };

async function klines(symbol, tf, limit) {
  const url = `${HOST}/api/v3/klines?symbol=${symbol}&interval=${INTERVAL[tf]}&limit=${limit}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'XStarZG-Diagnose/1.0' } });
  if (!res.ok) throw new Error(`${symbol} ${tf} HTTP ${res.status}`);
  const rows = await res.json();
  return rows.map(d => ({
    time: Math.floor(Number(d[0]) / 1000),
    open: +d[1], high: +d[2], low: +d[3], close: +d[4], volume: +d[5]
  }));
}

function symUSDT(inst) { return inst.replace('/', ''); }

const results = [];
const reasons = new Map();
for (const inst of SYMBOLS) {
  const symbol = inst.replace('USDT', '/USDT');
  try {
    const [m5, h1, h4, d1] = await Promise.all([
      klines(inst, TF, 320),
      klines(inst, 'H1', 300),
      klines(inst, 'H4', 280),
      klines(inst, 'D1', 260)
    ]);
    const a = runFullAnalysis({
      symbol, timeframe: TF, mode: 'trader', horizon: 'all', spotOnly: false,
      candles: m5, candlesMap: { H1: h1, H4: h4, D1: d1 }
    });
    if (!a || a.error) {
      results.push({ symbol, error: (a && a.error) || 'NO_ANALYSIS' });
      continue;
    }
    const active = (a.gating && a.gating.active) || [];
    active.forEach(r => reasons.set(r, (reasons.get(r) || 0) + 1));
    results.push({
      symbol,
      score: a.confluenceScore,
      dir: a.direction,
      tier: a.signalTier,
      eligible: a.signalEligible === true,
      topDown: a.topDown ? (a.topDown.isAligned === true ? 'ALIGNED' : (a.topDown.alignmentStatus || 'NOT_ALIGNED')) : 'N/A',
      active,
      wr: a.gating && a.gating.winRate,
      seqOk: a.gating ? (a.direction === 'LONG' ? a.gating.seqOkLong : a.gating.seqOkShort) : null
    });
  } catch (e) {
    results.push({ symbol, error: e.message });
  }
}

const ok = results.filter(r => !r.error);
const band = (lo, hi) => ok.filter(r => r.score >= lo && r.score < hi).length;
const aligned = ok.filter(r => r.topDown === 'ALIGNED').length;
const eligible = ok.filter(r => r.eligible).length;
const seqOk = ok.filter(r => r.seqOk).length;

console.log(`\nTF eksekusi: ${TF} • simbol dianalisis: ${ok.length}/${results.length} • gate: PRO ${PRO_MIN_SCORE} / ELITE ${STRICT_MIN_SCORE}\n`);
console.log('SIMBOL        SKOR  ARAH     TIER    ELIG  TOP-DOWN            VETO/GERBANG');
for (const r of results) {
  if (r.error) { console.log(`${r.symbol.padEnd(13)} —     ${r.error}`); continue; }
  console.log(
    `${r.symbol.padEnd(13)} ${String(r.score).padStart(4)}  ${String(r.dir || '-').padEnd(7)}  ${String(r.tier || '-').padEnd(6)}  ${r.eligible ? 'YES ' : ' no '}  ${String(r.topDown).padEnd(18)}  ${r.active.join(', ') || '—'}`
  );
}

console.log('\n--- FUNNEL ---');
console.log(`skor < 50            : ${band(0, 50)}`);
console.log(`skor 50-61           : ${band(50, 62)}`);
console.log(`skor >= 62 (PRO)     : ${band(62, 84)}`);
console.log(`skor >= 84 (ELITE)   : ${band(84, 101)}`);
console.log(`top-down ALIGNED     : ${aligned}`);
console.log(`urutan sweep→MSS ok  : ${seqOk}`);
console.log(`LOLOS SINYAL (eligible): ${eligible}`);

console.log('\n--- GERBANG YANG MENAHAN (berapa simbol) ---');
[...reasons.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, n]) => console.log(`${String(n).padStart(3)} × ${k}`));
console.log('');
