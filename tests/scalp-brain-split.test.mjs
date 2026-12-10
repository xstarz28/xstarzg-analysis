import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sniperScalpSplit, horizonOfTf } from '../functions/api/market/performance.js';

const engine = readFileSync(new URL('../public/js/shared/signal-engine.js', import.meta.url), 'utf8');
const sentinel = readFileSync(new URL('../scripts/market-sentinel.mjs', import.meta.url), 'utf8');
const screener = readFileSync(new URL('../public/instrument/screener.js', import.meta.url), 'utf8');

test('mesin punya kelayakan scalping sendiri dan mengirimkannya ke UI', () => {
  assert.match(engine, /const scalpEligible = brain === 'SCALP'/);
  assert.match(engine, /if \(scalpEligible && !signalTier\) signalTier = 'SCALP'/);
  assert.match(engine, /scalpEligible,\n/);
});

test('sentinel menerima sinyal scalping (M1-M15) tanpa menunggu gerbang sniper', () => {
  assert.match(sentinel, /const engineOk = a\.signalEligible === true \|\| \(scalpTf && a\.scalpEligible === true\)/);
  assert.match(sentinel, /\(scalpTf \|\| isTopDownAligned\)/);
});

test('papan scalping mengisi trigger dari kandidat skor tinggi, bukan hanya baris lolos H1', () => {
  assert.match(screener, /m5\.signalEligible === true \|\| m5\.scalpEligible === true/);
  assert.match(screener, /scalpPool = rows\.filter\(r => !r\.pass/);
});

test('tf M1-M15 masuk kelompok scalping, sisanya sniper', () => {
  assert.equal(horizonOfTf('M5'), 'scalping');
  assert.equal(horizonOfTf('M15'), 'scalping');
  assert.equal(horizonOfTf('H1'), 'intraday');
  assert.equal(horizonOfTf('D1'), 'swing');
});

test('win rate dipisah sniper dan scalping', () => {
  const rows = [
    { tf: 'M5', status: 'TP_HIT', at: 3 },
    { tf: 'M15', status: 'SL_HIT', at: 2 },
    { tf: 'M5', status: 'EXPIRED', at: 1 },
    { tf: 'H1', status: 'TP_HIT', at: 4 },
    { tf: 'H4', status: 'SL_HIT', at: 5 }
  ];
  const split = sniperScalpSplit(rows);
  assert.equal(split.scalping.trades, 3);
  assert.equal(split.scalping.filled, 2);
  assert.equal(split.scalping.winRate, 50);
  assert.equal(split.sniper.trades, 2);
  assert.equal(split.sniper.winRate, 50);
});
