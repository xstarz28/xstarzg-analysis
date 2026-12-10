import test from 'node:test';
import assert from 'node:assert/strict';
import { PILLARS, ASSET_WEIGHTS, BRAIN_TILT, profileFor, brainOf } from '../public/js/shared/pillar-profile.js';

test('daftar pilar lengkap 18 dan bernomor 1..18', () => {
  assert.equal(PILLARS.length, 18);
  PILLARS.forEach((p, i) => assert.equal(p.no, i + 1));
});

test('bobot dasar tiap kelompok berjumlah 1', () => {
  Object.keys(ASSET_WEIGHTS).forEach(k => {
    const sum = Object.values(ASSET_WEIGHTS[k]).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, k + ' total ' + sum);
  });
});

test('scalping dan sniper memakai pilar berbeda', () => {
  const scalp = profileFor('crypto', 'M5');
  const sniper = profileFor('crypto', 'H1');
  assert.equal(scalp.brain, 'SCALP');
  assert.equal(sniper.brain, 'SNIPER');
  assert.ok(sniper.pillars.includes('ma200'));
  assert.ok(!scalp.pillars.includes('ma200'), 'MA-200 makro tidak dipakai M5');
  assert.notDeepEqual(scalp.weights, sniper.weights);
});

test('scalping menaikkan bobot momentum & quant, sniper tetap sama dengan bobot instrumen', () => {
  const scalp = profileFor('crypto', 'M5');
  const sniper = profileFor('crypto', 'H1');
  assert.ok(scalp.weights.momentum > sniper.weights.momentum);
  assert.ok(scalp.weights.quant > sniper.weights.quant);
  assert.ok(scalp.weights.structure < sniper.weights.structure);
  Object.keys(ASSET_WEIGHTS.crypto).forEach(k => {
    assert.ok(Math.abs(sniper.weights[k] - ASSET_WEIGHTS.crypto[k]) < 1e-9, k);
  });
});

test('ORB tidak dipakai crypto 24 jam, tetapi dipakai saham', () => {
  assert.ok(!profileFor('crypto', 'H1').pillars.includes('orb'));
  assert.ok(profileFor('stocks', 'H1').pillars.includes('orb'));
});

test('nomor pilar aktif cocok dengan daftar id', () => {
  const p = profileFor('forex', 'M15');
  p.pillars.forEach(id => {
    const found = PILLARS.find(x => x.id === id);
    assert.ok(found, id);
    assert.ok(p.pillarNos.includes(found.no));
  });
  assert.equal(p.pillarNos.length, p.pillars.length);
  assert.equal(brainOf('M1'), 'SCALP');
  assert.equal(brainOf('H4'), 'SNIPER');
});
