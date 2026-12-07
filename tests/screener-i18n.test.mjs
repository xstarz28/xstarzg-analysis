/* Memastikan halaman screener benar-benar berbahasa sistem di 20 bahasa:
   setiap teks Inggris yang dipakai kode punya terjemahan di SEMUA kamus, dan
   tidak ada lagi kalimat yang disambung dari potongan (yang membuat bahasa lain
   tampil setengah Indonesia/Inggris). */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveScreenerLang, SCREENER_LANGUAGES } from '../public/i18n/screener-i18n.js';

const ROOT = process.cwd();
const SCREENER = fs.readFileSync(path.join(ROOT, 'public/instrument/screener.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'public/instrument/index.html'), 'utf8');
const LANGS = ['zh-CN', 'zh-TW', 'ja', 'ko', 'ar', 'ru', 'es', 'pt', 'fr', 'de', 'hi', 'tr', 'vi', 'th', 'ms', 'nl', 'it', 'pl'];

function englishKeys() {
  const keys = new Set();
  const re = /(?:tx|tf)\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g;
  let m;
  while ((m = re.exec(SCREENER))) keys.add(m[2].replace(/\\(['"\\])/g, '$1'));
  const start = SCREENER.indexOf('const EN_PHRASES');
  const end = SCREENER.indexOf('const FOOTER_EN');
  for (const line of SCREENER.slice(start, end).split('\n').slice(1)) {
    const i = line.indexOf(": '");
    if (i < 0) continue;
    const rest = line.slice(i + 3);
    let out = '';
    for (let j = 0; j < rest.length; j++) {
      const c = rest[j];
      if (c === '\\') { out += rest[++j]; continue; }
      if (c === "'") break;
      out += c;
    }
    if (out) keys.add(out);
  }
  /* Teks pendek ber-data-en (judul halaman, tautan nav) — nilai atribut sudah
     di-decode seperti getAttribute di browser. */
  const marker = /data-en="([^"]*)"/g;
  let dm;
  while ((dm = marker.exec(INDEX))) {
    const start = INDEX.lastIndexOf('<', dm.index);
    const tag = INDEX.slice(start, INDEX.indexOf('>', dm.index) + 1);
    if (tag.includes('data-i18n-block=')) continue;
    const value = dm[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    if (value) keys.add(value);
  }
  return keys;
}

test('20 bahasa screener: resolusi tag bahasa sistem', () => {
  assert.equal(SCREENER_LANGUAGES.length, 20);
  assert.equal(resolveScreenerLang('id-ID'), 'id');
  assert.equal(resolveScreenerLang('en-GB'), 'en');
  assert.equal(resolveScreenerLang('pt-BR'), 'pt');
  assert.equal(resolveScreenerLang('zh-Hans'), 'zh-CN');
  assert.equal(resolveScreenerLang('zh-HK'), 'zh-TW');
  assert.equal(resolveScreenerLang('de-AT'), 'de');
  assert.equal(resolveScreenerLang('sw-KE'), '');
});

test('setiap teks Inggris punya terjemahan di semua 18 kamus', async () => {
  const keys = englishKeys();
  assert.ok(keys.size > 100, 'jumlah teks sumber masuk akal: ' + keys.size);
  const missing = {};
  for (const lang of LANGS) {
    const file = path.join(ROOT, 'public/i18n/screener-locales', lang + '.js');
    assert.ok(fs.existsSync(file), 'kamus ' + lang + ' ada');
    const dict = (await import(pathToFileURL(file).href)).default;
    const gaps = [...keys].filter((key) => typeof dict[key] !== 'string' || !dict[key].trim());
    for (const block of ['block.footer', 'block.howtoTitle', 'block.howtoHtml', 'block.cexDesc', 'block.dexDesc', 'block.tradfiDesc']) {
      if (typeof dict[block] !== 'string' || !dict[block].trim()) gaps.push(block);
    }
    if (gaps.length) missing[lang] = gaps.slice(0, 5);
    /* Placeholder angka harus utuh: kalau hilang, kalimat kehilangan angkanya. */
    for (const key of keys) {
      if (!dict[key]) continue;
      for (const ph of key.match(/\{\w+\}/g) || []) {
        assert.ok(dict[key].includes(ph), lang + ': placeholder ' + ph + ' hilang pada "' + key + '"');
      }
    }
  }
  assert.deepEqual(missing, {}, 'kamus yang belum lengkap');
});

test('tidak ada teks dinamis yang disambung potongan', () => {
  const dynamic = SCREENER.match(/tx\('[^']*' \+/g) || [];
  assert.deepEqual(dynamic, [], 'pakai tf(..., {var}) supaya urutan kata bahasa lain benar');
});

test('blok panjang di HTML ditandai kunci terjemahan', () => {
  for (const key of ['block.howtoTitle', 'block.howtoHtml', 'block.cexDesc', 'block.dexDesc', 'block.tradfiDesc']) {
    assert.ok(INDEX.includes('data-i18n-block="' + key + '"'), key + ' ditandai di index.html');
  }
  assert.ok(SCREENER.includes("dict['block.footer']"), 'footer memakai kamus');
  assert.ok(SCREENER.includes("document.documentElement.setAttribute('dir'"), 'arah RTL diatur');
});
