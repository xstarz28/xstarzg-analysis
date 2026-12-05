import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { classifyRegime, clampScore, PROXIES } from '../functions/lib/macro-regime.js';

test('klasifikasi regime memakai batas growth/inflasi yang eksplisit', () => {
  assert.equal(classifyRegime(60, 40), 'GOLDILOCKS');
  assert.equal(classifyRegime(60, 60), 'REFLASI');
  assert.equal(classifyRegime(40, 60), 'STAGFLASI');
  assert.equal(classifyRegime(40, 40), 'DESINFLASI_DEFENSIF');
  assert.equal(classifyRegime(50, 50), 'CAMPURAN');
  assert.equal(clampScore(-5), 0);
  assert.equal(clampScore(150), 100);
});

test('proxy emas memakai ticker Yahoo yang masih hidup (GC=F)', () => {
  const gold = PROXIES.find(p => p.id === 'XAU');
  assert.ok(gold, 'proxy emas ada');
  assert.equal(gold.ticker, 'GC=F');
  assert.ok(!PROXIES.some(p => p.ticker === 'XAUUSD=X'), 'XAUUSD=X sudah 404 dan tidak boleh dipakai');
});

test('snapshot macro statis ada dan berisi angka nyata', () => {
  const raw = fs.readFileSync('public/data/macro.json', 'utf-8');
  const j = JSON.parse(raw);
  assert.equal(j.ok, true);
  assert.ok(j.regime);
  assert.ok(Number.isFinite(j.growth) && Number.isFinite(j.inflation));
  assert.ok(Array.isArray(j.flow) && j.flow.length >= 5);
  assert.ok(Array.isArray(j.dcaWeights) && j.dcaWeights.length === 3);
  assert.ok(j.generatedAt);
});

test('halaman memakai snapshot statis lebih dulu, endpoint hanya cadangan', () => {
  const app = fs.readFileSync('public/app.js', 'utf-8');
  assert.ok(app.includes("fetch('/data/macro.json'"));
  assert.ok(app.includes("fetch('/api/macro/regime')"));
});
