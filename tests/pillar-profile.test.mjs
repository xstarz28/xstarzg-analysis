import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PILLARS, ASSET_WEIGHTS, BRAIN_TILT, profileFor, brainOf } from '../public/js/shared/pillar-profile.js';
import { DEFAULT_INSTRUMENTS } from '../public/js/shared/quant-core.js';
import en from '../public/i18n/locales/en.js';
import id from '../public/i18n/locales/id.js';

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

/* Angka di dashboard depan dulu usang (225 total, 40 saham global, 26/28 pilar).
   Tes ini membaca katalog & daftar pilar NYATA, jadi kalau katalog berubah dan
   salinan pemasaran tidak ikut, tes gagal. */
test('angka dashboard depan cocok dengan katalog & daftar pilar nyata', () => {
  const stocks = DEFAULT_INSTRUMENTS.filter(i => i.assetClass === 'stocks');
  const idx = stocks.filter(i => i.region === 'ID').length;
  const global = stocks.length - idx;
  const forex = DEFAULT_INSTRUMENTS.filter(i => i.assetClass === 'forex').length;
  const metals = DEFAULT_INSTRUMENTS.filter(i => i.assetClass === 'metals').length;
  const commodities = DEFAULT_INSTRUMENTS.filter(i => i.assetClass === 'commodities').length;
  const crypto = DEFAULT_INSTRUMENTS.filter(i => i.assetClass === 'crypto').length;
  assert.equal(forex + metals + commodities + stocks.length + crypto, DEFAULT_INSTRUMENTS.length);

  assert.ok(id.ui.heroP2.includes(`${forex} Pair Forex`), id.ui.heroP2);
  assert.ok(id.ui.heroP2.includes(`${idx} Saham IDX`), id.ui.heroP2);
  assert.ok(id.ui.heroP2.includes(`${global} Saham AS & Global`), id.ui.heroP2);
  assert.ok(id.ui.heroP2.includes(`${metals} Logam`), id.ui.heroP2);
  assert.ok(id.ui.heroP2.includes(`${commodities} Komoditas`), id.ui.heroP2);
  assert.ok(id.ui.heroP3.includes(`${PILLARS.length} Pilar Konfluensi`), id.ui.heroP3);

  assert.ok(en.ui.heroP2.includes(`${forex} Forex Pairs`), en.ui.heroP2);
  assert.ok(en.ui.heroP2.includes(`${idx} Indonesian IDX Stocks`), en.ui.heroP2);
  assert.ok(en.ui.heroP2.includes(`${global} US & Global Stocks`), en.ui.heroP2);
  assert.ok(en.ui.heroP2.includes(`${metals} World Metals`), en.ui.heroP2);
  assert.ok(en.ui.heroP2.includes(`${commodities} World Commodities`), en.ui.heroP2);
  assert.ok(en.ui.heroP3.includes(`${PILLARS.length} Confluence Pillars`), en.ui.heroP3);

  assert.ok(en.ui.feat1Title.includes(`${PILLARS.length}-Pillar`), en.ui.feat1Title);
  assert.ok(id.ui.feat1Title.includes(`${PILLARS.length}-Pillar`), id.ui.feat1Title);
  assert.equal(profileFor('stocks', 'H1').pillarCount, PILLARS.length);
  assert.equal(profileFor('crypto', 'M5').pillarCount, 13);

  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes(`${crypto}` + '</span><span data-i18n="ui.heroP3">'), 'jumlah crypto di dashboard = katalog');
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
