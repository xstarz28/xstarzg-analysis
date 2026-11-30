import { test } from 'node:test';
import assert from 'node:assert/strict';
import { replayFilledLockOutcome } from '../scripts/market-sentinel.mjs';

/* Regresi bias rekam jejak: sentinel hanya berjalan tiap beberapa jam (cron
   GitHub tertunda), dan dulu ia hanya memeriksa candle TERAKHIR. Akibatnya TP
   yang tersentuh lebih dulu lalu harga berbalik tetap dicatat sebagai SL, dan
   win rate tampak jauh lebih buruk daripada kenyataan. Replay wajib melaporkan
   kejadian kronologis pertama. */

function bars(rows, start = 1_700_000_000) {
  return rows.map((r, i) => ({
    time: start + i * 300,
    open: r.open ?? r.close,
    high: r.high,
    low: r.low,
    close: r.close,
    volume: 100
  }));
}

const longLock = {
  symbol: 'BTC/USDT',
  tf: 'M5',
  direction: 'LONG',
  entry: 100,
  sl: 98,
  tp1: 102,
  filled: true,
  fillBarTime: 1_700_000_000
};

test('replay mencatat TP lebih dulu walau harga sekarang sudah di bawah SL', () => {
  const candles = bars([
    { high: 100.5, low: 99.8, close: 100.2 },
    { high: 102.4, low: 100.9, close: 102.2 },  // TP1 tersentuh di sini
    { high: 99.0, low: 95.0, close: 96.0 }      // lalu jatuh jauh melewati SL
  ]);
  const out = replayFilledLockOutcome(longLock, candles);
  assert.equal(out.status, 'TP_HIT');
  assert.equal(out.barTime, candles[1].time);
});

test('replay mencatat SL bila SL benar-benar tersentuh lebih dulu', () => {
  const candles = bars([
    { high: 100.4, low: 99.9, close: 100.1 },
    { high: 100.2, low: 97.4, close: 97.8 },  // SL duluan
    { high: 103.0, low: 97.9, close: 102.9 }  // TP baru setelahnya
  ]);
  const out = replayFilledLockOutcome(longLock, candles);
  assert.equal(out.status, 'SL_HIT');
  assert.equal(out.barTime, candles[1].time);
});

test('replay menghormati SL+ sehingga hasilnya BE_SAVED, bukan SL_HIT', () => {
  const lock = { ...longLock, notifiedSlPlus: true, slPlus: 100.6 };
  const candles = bars([
    { high: 101.2, low: 100.4, close: 101.0 },
    { high: 101.0, low: 99.0, close: 99.5 }
  ]);
  const out = replayFilledLockOutcome(lock, candles);
  assert.equal(out.status, 'BE_SAVED');
  assert.equal(out.price, 100.6);
});

test('replay short memakai arah terbalik', () => {
  const lock = { symbol: 'ETH/USDT', tf: 'M5', direction: 'SHORT', entry: 100, sl: 102, tp1: 98, filled: true, fillBarTime: 1_700_000_000 };
  const candles = bars([
    { high: 100.3, low: 99.5, close: 99.8 },
    { high: 99.9, low: 97.6, close: 97.9 }   // TP1 short tersentuh
  ]);
  const out = replayFilledLockOutcome(lock, candles);
  assert.equal(out.status, 'TP_HIT');
  assert.equal(out.barTime, candles[1].time);
});

test('replay tidak menutup posisi yang masih terbuka', () => {
  const candles = bars([
    { high: 100.5, low: 99.5, close: 100.2 },
    { high: 101.0, low: 99.2, close: 100.8 }
  ]);
  assert.equal(replayFilledLockOutcome(longLock, candles), null);
});

test('replay mengabaikan lock yang belum terisi (bukan tugasnya)', () => {
  const candles = bars([{ high: 105, low: 95, close: 100 }]);
  assert.equal(replayFilledLockOutcome({ ...longLock, filled: false }, candles), null);
});
