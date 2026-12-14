import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/* Keluhan nyata: papan scalping menulis "13 closed · TP hit 0 (0%) · SL 13 ·
   -13.0 R". Penyebabnya SL dinilai sebelum ENTRY tersentuh, jadi setup SELL yang
   harganya justru naik melewati SL dicatat sebagai kerugian padahal posisinya
   tidak pernah dibuka. Tes ini menjalankan fungsi asli dari screener.js. */

const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
const src = fs.readFileSync(path.join(root, 'public/instrument/screener.js'), 'utf8');

function extract(name) {
  const start = src.indexOf('function ' + name);
  assert.ok(start > -1, 'fungsi ' + name + ' ada di screener.js');
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  throw new Error('kurung kurawal ' + name + ' tidak seimbang');
}

const scalpStatusOf = new Function(
  extract('scalpLadder') + '\n' + extract('scalpStatusOf') + '\nreturn scalpStatusOf;'
)();

const shortLv = { entry: 1.291, sl: 1.292, tp1: 1.2895, tp2: 1.2875, tp3: 1.285 };
const longLv = { entry: 100, sl: 99, tp1: 100.5, tp2: 101.5, tp3: 102 };

test('SELL yang belum tersentuh entry tidak boleh dicatat SL', () => {
  const st = scalpStatusOf('SHORT', shortLv, 1.293, false);
  assert.equal(st.state, 'WAITING');
  assert.equal(st.entered, false);
});

test('SELL yang sudah tersentuh entry tetap dinilai SL saat harga naik', () => {
  const st = scalpStatusOf('SHORT', shortLv, 1.293, true);
  assert.equal(st.state, 'SL');
  assert.equal(st.entered, true);
});

test('SELL yang bergerak ke TP tidak boleh dicap SL', () => {
  /* SL SELL di atas entry: harga turun = profit, bukan kerugian. */
  assert.equal(scalpStatusOf('SHORT', shortLv, 1.2895, false).state, 'TP1');
});

test('entry tersentuh = RUNNING, TP1 0,5R tercatat setelahnya', () => {
  assert.equal(scalpStatusOf('SHORT', shortLv, 1.291, false).state, 'RUNNING');
  assert.equal(scalpStatusOf('LONG', longLv, 100.6, false).state, 'TP1');
  assert.equal(scalpStatusOf('LONG', longLv, 100.6, false).entered, true);
});

test('harga belum ada = WAIT_PRICE, bukan SL', () => {
  assert.equal(scalpStatusOf('SHORT', shortLv, null, false).state, 'WAIT_PRICE');
});
