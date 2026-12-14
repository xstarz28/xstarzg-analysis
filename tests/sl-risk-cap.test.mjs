import test from 'node:test';
import assert from 'node:assert/strict';
import * as SE from '../public/js/shared/signal-engine.js';

/* Bukti jurnal nyata (10 Des 2026): MKR/USDT H1 SHORT keluar dengan
   entry 992,22 dan SL 1460,37 — risiko 47%, mustahil menang karena TP1 = 1R.
   Level sekarang wajib dibatasi plafon 3 ATR. */

const ATR = 2;

test('SL tidak boleh lebih jauh dari 3 ATR saat zona struktural sangat jauh', () => {
  const L = SE.buildInstitutionalLevels('LONG', {
    price: 100, atr: ATR, poc: 99,
    impulseLow: 70, impulseHigh: 104,
    recentHigh: 104, recentLow: 70,
    bullOb: { top: 96.2, bottom: 95.4, index: 10 }, bearOb: null,
    bullFvg: null, bearFvg: null
  });
  assert.ok(L.entry - L.sl <= 3 * ATR + 1e-9, `risiko LONG ${(L.entry - L.sl).toFixed(2)} > 3 ATR`);
  assert.ok(L.sl < L.entry, 'SL LONG harus di bawah entry');
});

test('SL SHORT juga dibatasi 3 ATR', () => {
  const S = SE.buildInstitutionalLevels('SHORT', {
    price: 100, atr: ATR, poc: 101,
    impulseLow: 96, impulseHigh: 130,
    recentHigh: 130, recentLow: 96,
    bullOb: null, bearOb: { top: 104.6, bottom: 103.8, index: 12 },
    bullFvg: null, bearFvg: null
  });
  assert.ok(S.sl - S.entry <= 3 * ATR + 1e-9, `risiko SHORT ${(S.sl - S.entry).toFixed(2)} > 3 ATR`);
  assert.ok(S.sl > S.entry, 'SL SHORT harus di atas entry');
});

test('TP tetap kelipatan R setelah SL dipotong', () => {
  const S = SE.buildInstitutionalLevels('SHORT', {
    price: 100, atr: ATR, poc: 101,
    impulseLow: 96, impulseHigh: 130,
    recentHigh: 130, recentLow: 96,
    bullOb: null, bearOb: { top: 104.6, bottom: 103.8, index: 12 },
    bullFvg: null, bearFvg: null
  });
  const r = S.sl - S.entry;
  assert.ok(Math.abs((S.entry - S.tp1) / r - 0.5) < 1e-9, 'TP1 harus 0,5R');
  assert.ok(Math.abs((S.entry - S.tp2) / r - 1.5) < 1e-9, 'TP2 harus 1,5R');
});
