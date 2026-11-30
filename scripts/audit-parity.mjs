#!/usr/bin/env node
/* Audit kemerataan analisis antar kelas aset.
   Untuk tiap kelas × timeframe, laporkan: sumber feed, jumlah bar nyata,
   jumlah bar sintetis (tambalan), dan apakah histori cukup untuk EMA200.

   Jalankan: node scripts/audit-parity.mjs
*/
import { fetchMarketCandles } from '../functions/lib/quant-core.js';

const SYMBOLS = [
  ['BTC/USDT', 'crypto'],
  ['XAU/USD', 'metals'],
  ['EUR/USD', 'forex'],
  ['USD/JPY', 'forex'],
  ['NVDA', 'stocks US'],
  ['BBCA.JK', 'stocks IDX'],
  ['WTI', 'commodities'],
  ['XAG/USD', 'metals']
];
const TFS = ['M15', 'H1', 'H4', 'D1'];
const MIN_BARS = 200;

function pad(s, n) { return String(s).padEnd(n); }

async function main() {
  const rows = [];
  for (const [symbol, cls] of SYMBOLS) {
    for (const tf of TFS) {
      try {
        const res = await fetchMarketCandles(symbol, tf, 400);
        const bars = res.candles.length;
        const synthetic = Number(res.syntheticBars) || 0;
        const real = Math.max(0, bars - synthetic);
        rows.push({
          symbol, cls, tf,
          source: res.source,
          bars,
          real,
          synthetic,
          syntheticPct: bars ? Math.round((synthetic / bars) * 100) : 0,
          deepEnough: real >= MIN_BARS
        });
      } catch (e) {
        rows.push({ symbol, cls, tf, source: 'ERROR: ' + e.message, bars: 0, real: 0, synthetic: 0, syntheticPct: 0, deepEnough: false });
      }
    }
  }

  console.log(`\n=== AUDIT PARITAS DATA (minimum ${MIN_BARS} bar nyata untuk analisis dalam) ===`);
  console.log(pad('INSTRUMEN', 11) + pad('KELAS', 12) + pad('TF', 5) + pad('SUMBER', 26) + pad('BAR', 6) + pad('NYATA', 7) + pad('SINTETIS', 10) + 'STATUS');
  for (const r of rows) {
    const status = r.deepEnough ? 'OK' : (r.real > 0 ? 'DANGKAL' : 'TIDAK LAYAK');
    console.log(
      pad(r.symbol, 11) + pad(r.cls, 12) + pad(r.tf, 5) + pad(r.source, 26) +
      pad(r.bars, 6) + pad(r.real, 7) + pad(`${r.synthetic} (${r.syntheticPct}%)`, 10) + status
    );
  }

  const byClass = new Map();
  for (const r of rows) {
    if (!byClass.has(r.cls)) byClass.set(r.cls, []);
    byClass.get(r.cls).push(r);
  }
  console.log('\n=== RINGKASAN PER KELAS ===');
  for (const [cls, list] of byClass) {
    const ok = list.filter(r => r.deepEnough).length;
    const synth = Math.round(list.reduce((a, r) => a + r.syntheticPct, 0) / list.length);
    console.log(`${pad(cls, 12)} lolos ${ok}/${list.length} seri · rata-rata bar sintetis ${synth}%`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
