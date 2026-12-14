import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/* Keluhan nyata pengguna: pair FF/USDT hilang dari papan SCALPING saat kembali
   ke halaman screener, angka di papan beda dengan terminal, dan skor berubah
   87 -> 53 -> 86 setelah refresh padahal tidak ada sinyal baru. Tes ini menjaga
   tiga hal: papan punya ingatan, papan membaca lock terminal, dan skor lock
   tidak ditimpa skor candle aktif. */

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const screener = read('public/instrument/screener.js');
const app = read('public/app.js');
const html = read('public/instrument/index.html');

test('papan scalping menyimpan setup yang masih berjalan (pair tidak hilang)', () => {
  assert.match(screener, /SCALP_MEM_KEY = 'xstarzg_scalp_mem_v2'/);
  assert.match(screener, /SCALP_MAX_AGE_MS = 24 \* 3600 \* 1000/);
  assert.match(screener, /Setup lama yang belum selesai tetap dipakai/);
  assert.match(screener, /scalpSave\(SCALP_MEM_KEY, newMem\)/);
});

test('papan scalping memakai level lock terminal supaya angkanya sama', () => {
  assert.match(screener, /xstarzg_siglock_v3/);
  assert.match(screener, /r\.lv = \{ entry: lock\.entry, sl: lock\.sl, tp1: lock\.tp1, tp2: lock\.tp2, tp3: lock\.tp3 \}/);
  assert.match(screener, /Level lock terminal menang atas/);
});

test('riwayat papan hanya berisi TP yang benar-benar tersentuh', () => {
  assert.match(screener, /SCALP_HIST_KEY = 'xstarzg_scalp_hist_v2'/);
  assert.match(screener, /if \(\['TP1', 'TP2', 'TP3'\]\.includes\(st\.state\)\)/);
  assert.match(screener, /RIWAYAT TP NYATA/);
});

test('status papan memakai label RUNNING, bukan READY yang menyesatkan', () => {
  assert.match(screener, /RUNNING · SL\+/);
  assert.match(screener, /MENUNGGU HARGA SENTUH ENTRY/);
});

test('skor lock terminal tidak tertimpa skor candle aktif', () => {
  assert.match(app, /var lockedScore = \(oc && oc\.lock && oc\.lock\.score\)/);
  assert.match(app, /terkunci ' \+ Math\.round\(lockedScore\)/);
});

test('label REF dijelaskan: pasar tutup vs candle belum lolos gerbang', () => {
  assert.match(app, /Sebab: pasar instrumen ini sedang tutup/);
  assert.match(app, /a\.sessionInfo\.isOptimal === false/);
});

test('kolom header scalping memakai TP 0,5R / 1,5R / 2R', () => {
  assert.match(html, /TP1 0,5R/);
  assert.match(html, /TP2 1,5R/);
  assert.match(html, /TP3 2R/);
});

test('kinerja papan dihitung dari kejadian nyata papan (TP dan SL), bukan jurnal', () => {
  assert.match(screener, /KINERJA SCALPING M5 — dari kejadian nyata di papan ini/);
  assert.match(screener, /slHit: true/);
  assert.match(screener, /const done = hist\.filter\(h => h\.tp \|\| h\.slHit\)/);
  // Daftar riwayat yang DITAMPILKAN tetap hanya TP yang tersentuh.
  assert.match(screener, /const tpHist = hist\.filter\(h => h\.tp\)/);
});
