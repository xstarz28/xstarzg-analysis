import test from 'node:test';
import assert from 'node:assert/strict';
import * as SE from '../public/js/shared/signal-engine.js';

/* Materi glosarium ICT: IRL/ERL (internal vs external range liquidity).
   Atlas ICT sebelumnya sudah punya PDH/PDL/PWH/PWL, IFVG, dan AMD; yang
   belum ada hanya pembagian likuiditas dalam range kerja. Tes ini menjaga
   klasifikasi itu tetap dihitung dan tidak crash pada data pendek. */

function candles(prices) {
  return prices.map((p, i) => ({
    time: 1760000000 + i * 300, open: p, high: p, low: p, close: p, volume: 100
  }));
}

function atlas(list) {
  const last = list[list.length - 1].close;
  return SE.detectIctAtlas(list, [], Math.max(0.01, last * 0.01), 'M5', {});
}

test('harga di tepi atas range kerja = EXTERNAL_HIGH (likuiditas atas sudah diambil)', () => {
  const list = [];
  for (let i = 0; i < 60; i++) list.push(100 + (i % 2 ? 0.2 : -0.2));
  for (let i = 0; i < 40; i++) list.push(100 + i * 0.1); // naik ke tepi atas
  const a = atlas(candles(list));
  assert.ok(a.range && a.range.externalHigh != null, 'range terhitung');
  assert.equal(a.range.zone, 'EXTERNAL_HIGH');
  assert.equal(a.range.bias, -1, 'rawan balik turun');
});

test('harga di tengah range kerja = INTERNAL (bahan retracement)', () => {
  const list = [];
  for (let i = 0; i < 100; i++) list.push(i % 10 < 5 ? 100 : 110);
  list.push(105);
  const a = atlas(candles(list));
  assert.equal(a.range.zone, 'INTERNAL');
  assert.equal(a.range.bias, 0);
  assert.ok(a.range.pos > 0.2 && a.range.pos < 0.8, 'posisi di tengah');
});

test('data terlalu pendek tidak membuat crash dan tidak mengarang zona', () => {
  const a = atlas(candles([100, 101, 102, 101, 100]));
  assert.equal(a.range.zone, null);
  assert.equal(a.range.bias, 0);
});

test('atlas tetap memuat level sesi, IFVG, dan AMD untuk materi glosarium', () => {
  const list = [];
  for (let i = 0; i < 120; i++) list.push(100 + Math.sin(i / 6) * 2);
  const a = atlas(candles(list));
  assert.ok('session' in a && 'pdh' in a.session && 'pwh' in a.session, 'PDH/PDL/PWH/PWL tersedia');
  assert.ok('fvg' in a && 'ifvgBull' in a.fvg && 'ifvgBear' in a.fvg, 'IFVG tersedia');
  assert.ok('amd' in a && 'phase' in a.amd, 'model AMD tersedia');
});
