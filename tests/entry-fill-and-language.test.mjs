import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildInstitutionalLevels } from '../public/js/shared/signal-engine.js';

const root = path.resolve(import.meta.dirname, '..');

/* Susunan ctx yang menaruh zona entry SANGAT jauh dari harga: kasus FF/USDT
   (limit menunggu pullback, TP1 kena lebih dulu, status MISSED). Setelah
   perbaikan, jarak entry dibatasi sehingga order benar-benar bisa terjemput. */
function ctxWithFarZone(dir) {
  const price = 100;
  const atr = 1;
  return {
    price,
    atr,
    brain: 'SCALP',
    impulseHigh: 110,
    impulseLow: 90,
    bullOb: { top: 92, bottom: 90 },
    bearOb: { top: 110, bottom: 108 },
    bullFvg: { mid: 91 },
    bearFvg: { mid: 109 },
    poc: dir === 'LONG' ? 88 : 112
  };
}

test('entry LONG dan SHORT tidak lebih jauh dari 0,75 ATR dari harga', () => {
  for (const dir of ['LONG', 'SHORT']) {
    const ctx = ctxWithFarZone(dir);
    const lv = buildInstitutionalLevels(dir, ctx);
    const gap = Math.abs(lv.entry - ctx.price);
    assert.ok(gap <= 0.75 * ctx.atr + 1e-9, dir + ' entry terlalu jauh: ' + gap + ' ATR');
  }
});

test('level tetap urut setelah entry digeser (SL di luar, TP searah trade)', () => {
  const long = buildInstitutionalLevels('LONG', ctxWithFarZone('LONG'));
  assert.ok(long.sl < long.entry, 'SL LONG harus di bawah entry');
  assert.ok(long.tp1 > long.entry && long.tp2 > long.tp1 && long.tp3 > long.tp2, 'TP LONG harus naik');

  const short = buildInstitutionalLevels('SHORT', ctxWithFarZone('SHORT'));
  assert.ok(short.sl > short.entry, 'SL SHORT harus di atas entry');
  assert.ok(short.tp1 < short.entry && short.tp2 < short.tp1 && short.tp3 < short.tp2, 'TP SHORT harus turun');
});

/* Alasan hasil (reason) ditulis dalam Bahasa Indonesia di engine dan
   diterjemahkan saat dirender. Dulu satu kalimat lolos ke layar Inggris
   ("Target tercapai sebelum limit order terisi"). Uji ini memastikan
   SEMUA kalimat alasan yang ada di app.js dan engine punya padanan Inggris. */
test('setiap alasan hasil punya padanan Inggris (tidak ada kalimat Indonesia di UI EN)', () => {
  const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
  const engine = fs.readFileSync(path.join(root, 'public/js/shared/signal-engine.js'), 'utf8');

  const start = app.indexOf('function localizeJournalReason(');
  assert.ok(start > -1, 'localizeJournalReason tidak ditemukan');
  let depth = 0, end = start;
  for (let i = app.indexOf('{', start); i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  const src = app.slice(start, end);
  const window = { XSI18N: { getLanguage: () => 'en' } };
  const fn = new Function('window', src + '\nreturn localizeJournalReason;')(window);

  const reasons = new Set();
  for (const text of [app, engine]) {
    for (const m of text.matchAll(/reason:\s*'([^']{6,})'/g)) reasons.add(m[1]);
    for (const m of text.matchAll(/reason:\s*"([^"]{6,})"/g)) reasons.add(m[1]);
  }
  assert.ok(reasons.size >= 8, 'daftar alasan terlalu sedikit: ' + reasons.size);

  const indo = /\b(tercapai|tersentuh|terjemput|terisi|berakhir|terbalik|tidak konsisten|batal|habis|menembus|melaju|menyimpang|diterima|risiko|waktu tunggu|arah posisi|kontaminasi|cocok|skala harga)\b/i;
  const leaks = [];
  for (const reason of reasons) {
    if (/^[A-Z0-9_]+$/.test(reason)) continue; // kode seperti INSUFFICIENT_MACRO_BARS
    // Literal yang dibangun bertahap (berakhir dengan '(') diuji lewat bagian utuhnya.
    if (reason.trim().endsWith('(')) continue;
    const out = fn(reason);
    if (indo.test(out)) leaks.push(reason + '  ->  ' + out);
  }
  assert.deepEqual(leaks, [], 'alasan masih berbahasa Indonesia di UI EN:\n' + leaks.join('\n'));
});
