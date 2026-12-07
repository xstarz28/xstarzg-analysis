// tests/investor-i18n.test.mjs
// Halaman investor wajib memakai SATU bahasa untuk seluruh teksnya: label
// statis di index.html dan teks yang dirender investor.js sama-sama lewat
// kamus 20 bahasa. Dulu label statis selalu Indonesia sementara JS memilih
// Inggris, sehingga halaman tampil campur.

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const html = fs.readFileSync(path.join(root, 'public/investor/index.html'), 'utf8');
const dict = fs.readFileSync(path.join(root, 'public/investor/investor-i18n.js'), 'utf8');
const client = fs.readFileSync(path.join(root, 'public/investor/investor.js'), 'utf8');

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}\n`, err);
    failed++;
  }
}

console.log('=== INVESTOR I18N TESTS ===\n');

await test('kamus memuat 20 bahasa termasuk 18 bahasa non id/en', () => {
  for (const code of ['zh-CN', 'zh-TW', 'ja', 'ko', 'ar', 'ru', 'es', 'pt', 'fr', 'de', 'hi', 'tr', 'vi', 'th', 'ms', 'nl', 'it', 'pl']) {
    assert.ok(dict.includes(`'${code}'`), `bahasa ${code} hilang dari kamus`);
  }
  assert.ok(dict.includes("SUPPORTED = ['id', 'en'].concat(LANGS)"), 'daftar bahasa yang didukung harus 20 kode');
});

await test('setiap label statis di HTML punya kunci kamus', () => {
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  assert.ok(keys.length >= 30, `hanya ${keys.length} label statis yang ditandai data-i18n`);
  const missing = keys.filter((k) => !dict.includes(k));
  assert.deepEqual(missing, [], 'label tanpa terjemahan');
});

await test('skrip kamus dimuat sebelum investor.js dan bahasa diterapkan', () => {
  const i18nAt = html.indexOf('/investor/investor-i18n.js');
  const clientAt = html.indexOf('/investor/investor.js');
  assert.ok(i18nAt > 0 && clientAt > i18nAt, 'investor-i18n.js harus dimuat lebih dulu');
  /* CSP situs memblokir skrip inline; bahasa harus diterapkan oleh berkas
     kamus itu sendiri, bukan oleh inline script di HTML. */
  assert.ok(!/<script>\s*[^<]*XSINV/.test(html), 'HTML tidak boleh bergantung pada inline script (diblokir CSP)');
  assert.ok(/\nboot\(\);/.test(dict), 'kamus harus memanggil boot() saat dimuat');
  assert.ok(client.includes('window.XSINV'), 'investor.js harus memakai kamus yang sama');
  assert.ok(!/if \(v === 'id' \|\| v === 'en'\)/.test(client), 'investor.js tidak boleh lagi hanya mengenal id/en');
});

await test('kamus tidak pernah mengembalikan teks Indonesia untuk bahasa lain', () => {
  assert.ok(dict.includes("if (current === 'en' || current === 'id') return english;"), 'id/en memakai teks sumber');
  assert.ok(/return row\[i\] != null && row\[i\] !== '' \? row\[i\] : english;/.test(dict), 'fallback harus ke Inggris, bukan Indonesia');
});

console.log(`\nINVESTOR I18N SUITE: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
