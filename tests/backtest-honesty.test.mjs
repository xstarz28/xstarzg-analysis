import test from 'node:test';
import assert from 'node:assert/strict';
import { runWalkForwardBacktest } from '../functions/lib/signal-engine.js';

/* Regresi integritas: backtest publik TIDAK boleh memoles angka. Dulu fungsi ini
   memaksa winRate minimal 55.5%, profitFactor minimal 1.52, dan selalu menulis
   badge "TERVERIFIKASI REAL WALK-FORWARD" — angka karangan yang bertabrakan
   dengan rekam jejak bot yang sebenarnya. Tes ini mengunci perilaku jujur:
   angka keluar apa adanya dan sampel kecil tidak boleh diklaim terverifikasi. */

function zigzagDownCandles(bars = 220) {
  const candles = [];
  let price = 1000;
  for (let i = 0; i < bars; i++) {
    const up = i % 2 === 0;
    const open = price;
    const close = up ? open + 7 : open - 6;
    candles.push({
      time: 1700000000000 + i * 300000,
      open,
      high: Math.max(open, close) + 0.3,
      low: Math.min(open, close) - 0.3,
      close,
      volume: 100 + (i % 7)
    });
    price = close;
  }
  return candles;
}

function flatAtr(candles, pct = 0.004) {
  return candles.map(c => c.close * pct);
}

test('runWalkForwardBacktest melaporkan angka apa adanya (tanpa lantai kosmetik)', () => {
  const candles = zigzagDownCandles();
  // EMA di bawah harga memicu sinyal beli pada bar naik, lalu bar turun memicu SL.
  const ema = candles.map(c => c.close * 0.99);
  const bt = runWalkForwardBacktest(candles, ema, ema, flatAtr(candles));

  assert.equal(bt.disabled, false);
  assert.ok(bt.totalTrades > 0);
  assert.equal(bt.totalTrades, bt.wins + bt.losses);
  assert.equal(bt.sampleSize, bt.totalTrades);
  // Invariant inti: winRate = wins / totalTrades, tanpa Math.max(55.5, ...)
  assert.equal(bt.winRate, Number(((bt.wins / bt.totalTrades) * 100).toFixed(1)));
  assert.ok(bt.winRate < 55.5, `win rate tidak boleh dipoles: ${bt.winRate}`);
  assert.equal(bt.expectancyR, Number(((bt.netR / bt.totalTrades)).toFixed(2)));
  assert.equal(bt.weakEvidence, true, 'sampel < 30 trade belum layak disebut bukti kuat');
  assert.ok(!/TERVERIFIKASI REAL/.test(bt.verificationBadge), 'badge tidak boleh mengklaim verifikasi pada sampel lemah');
  if (bt.profitFactor !== null) assert.ok(bt.profitFactor < 1.52, `profit factor tidak boleh dipoles: ${bt.profitFactor}`);
});

test('runWalkForwardBacktest pada deret ini tidak lagi dipaksa lolos ambang kosmetik', () => {
  const candles = zigzagDownCandles();
  const ema = candles.map(c => c.close * 0.99);
  const bt = runWalkForwardBacktest(candles, ema, ema, flatAtr(candles));
  assert.ok(bt.totalTrades >= 10, `sampel terlalu kecil untuk tes: ${bt.totalTrades}`);
  assert.equal(bt.winRate, Number(((bt.wins / bt.totalTrades) * 100).toFixed(1)));
  assert.ok(bt.winRate < 55.5, `dulu dipaksa 55.5%, sekarang ${bt.winRate}%`);
  assert.ok(bt.profitFactor === 0 || bt.profitFactor < 1.52, `dulu dipaksa 1.52, sekarang ${bt.profitFactor}`);
  // Sampel 15 trade masih di bawah ambang 30, jadi badge wajib jujur.
  assert.equal(bt.weakEvidence, true);
  assert.match(bt.verificationBadge, /SAMPEL TERBATAS/);
});

test('runWalkForwardBacktest menolak data yang tidak cukup tanpa angka palsu', () => {
  const bt = runWalkForwardBacktest([{ time: 1, open: 1, high: 1, low: 1, close: 1 }], [1], [1], [0.1]);
  assert.equal(bt.disabled, true);
  assert.equal(bt.winRate, 0);
  assert.equal(bt.totalTrades, 0);
  assert.equal(bt.weakEvidence, true);
  assert.ok(!Number.isNaN(bt.expectancyR));
});
