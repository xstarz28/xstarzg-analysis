import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregatePerformance } from '../functions/api/market/performance.js';

test('aggregatePerformance menghitung win rate, R, profit factor, dan drawdown secara jujur', () => {
  const rows = [
    { status: 'TP_HIT', at: 3 },
    { status: 'SL_HIT', at: 2 },
    { status: 'TP_HIT', at: 1 },
    { status: 'BE_SAVED', at: 4 },
    { status: 'STRUCTURE_INVALID', at: 5 },
    { status: 'EXPIRED', at: 6 }
  ];
  const s = aggregatePerformance(rows);
  assert.equal(s.total, 6);
  assert.equal(s.wins, 2);
  assert.equal(s.losses, 1); // hanya SL yang benar-benar terisi
  assert.equal(s.be, 1);
  assert.equal(s.invalid, 1); // struktur batal sebelum terisi = bukan loss
  assert.equal(s.decided, 3);
  assert.equal(s.winRate, 67);
  assert.equal(s.filled, 4); // W + L + BE = setup yang benar-benar terisi
  assert.equal(s.expired, 1);
  assert.equal(s.tp1HitRate, 75); // 3 dari 4 posisi terisi menyentuh TP1 (2 TP + 1 BE)
  // Urut kronologis (ladder baru): TP sniper(+1.25) -> SL(-1) -> TP sniper(+1.25) -> BE(+0.25) -> invalid(0) -> expired(0)
  assert.equal(s.totalR, 1.75);
  assert.equal(s.avgR, 0.29);
  assert.equal(s.profitFactor, 2.75); // grossWin 2.75 / grossLoss 1
  assert.deepEqual(s.curve, [
    { i: 0, r: 0 },
    { i: 1, r: 1.25 },
    { i: 2, r: 0.25 },
    { i: 3, r: 1.5 },
    { i: 4, r: 1.75 },
    { i: 5, r: 1.75 },
    { i: 6, r: 1.75 }
  ]);
  assert.equal(s.maxDD, 1); // puncak 1.25 -> 0.25
  assert.equal(s.byStatus.SL_HIT, 1);
});

test('aggregatePerformance menampilkan kerugian murni tanpa menyembunyikannya', () => {
  const s = aggregatePerformance([
    { status: 'SL_HIT', at: 1 },
    { status: 'SL_HIT', at: 2 }
  ]);
  assert.equal(s.winRate, 0);
  assert.equal(s.totalR, -2);
  assert.equal(s.profitFactor, 0);
  assert.equal(s.maxDD, 2);
  assert.equal(s.tp1HitRate, 0);
  assert.equal(s.filled, 2);
});

test('setup yang tidak pernah terisi tidak boleh menaikkan win rate maupun R', () => {
  const s = aggregatePerformance([
    { status: 'SL_HIT', at: 1 },
    { status: 'EXPIRED', at: 2 },
    { status: 'CANCELLED', at: 3 },
    { status: 'MISSED', at: 4 },
    { status: 'STRUCTURE_INVALID', at: 5 }
  ]);
  assert.equal(s.total, 5);
  assert.equal(s.decided, 1);
  assert.equal(s.filled, 1);
  assert.equal(s.expired, 1);
  assert.equal(s.cancelled, 1);
  assert.equal(s.missed, 1);
  assert.equal(s.winRate, 0);
  assert.equal(s.totalR, -1);
});

test('aggregatePerformance menangani riwayat kosong tanpa NaN', () => {
  const s = aggregatePerformance([]);
  assert.equal(s.total, 0);
  assert.equal(s.winRate, 0);
  assert.equal(s.avgR, 0);
  assert.equal(s.totalR, 0);
  assert.equal(s.tp1HitRate, 0);
  assert.equal(s.filled, 0);
  assert.deepEqual(s.curve, [{ i: 0, r: 0 }]);
});
