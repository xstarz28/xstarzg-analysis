import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const page = read('public/funding/index.html');
const script = read('public/funding/funding.js');
const headers = read('public/_headers');
const home = read('public/index.html');
const sitemap = read('public/sitemap.xml');

test('halaman funding memuat skrip eksternal (CSP tanpa inline script)', () => {
  assert.match(page, /<script src="\/funding\/funding\.js(?:\?v=[0-9.]+)?"><\/script>/);
  const inline = [...page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g)];
  assert.equal(inline.length, 0, 'tidak boleh ada script inline');
});

test('monitor funding tidak memakai satu pun endpoint Functions (hemat kuota)', () => {
  // Tidak boleh memanggil endpoint milik kita sendiri (yang memakan kuota Functions).
  assert.doesNotMatch(script, /['"`]\/api\//);
  assert.doesNotMatch(page, /['"`]\/api\//);
  assert.match(script, /https:\/\/www\.okx\.com\/api\/v5\/public\/funding-rate/);
  assert.match(script, /funding-rate-history/);
});

test('CSP mengizinkan bursa funding dan cache halaman diatur', () => {
  assert.match(headers, /connect-src[^;]*https:\/\/www\.okx\.com/);
  assert.match(headers, /\/funding\/funding\.js\s*\n\s*Cache-Control: no-cache, must-revalidate/);
});

test('navigasi utama menautkan halaman funding di topbar dan navbar', () => {
  assert.match(home, /id="btnTopFundingCarry"[^>]*href="\/funding\/"|href="\/funding\/"[^>]*id="btnTopFundingCarry"/);
  assert.match(home, /id="btnNavFundingCarry"/);
  assert.match(sitemap, /https:\/\/xstarzganalysis\.pages\.dev\/funding\//);
});

test('kalkulator carry memakai rumus dua sisi dan biaya masuk-keluar', () => {
  assert.match(script, /var gross = capital \* 2 \* \(apr \/ 100\) \* \(days \/ DAYS_PER_YEAR\)/);
  assert.match(script, /var fees = capital \* 2 \* \(feePct \/ 100\)/);
  assert.match(script, /var net = gross - fees/);
});

test('APR dihitung dari 3 pembayaran per hari selama 365 hari', () => {
  assert.match(script, /FUNDING_PER_DAY = 3/);
  assert.match(script, /DAYS_PER_YEAR = 365/);
  assert.match(script, /return rate \* FUNDING_PER_DAY \* DAYS_PER_YEAR \* 100/);
});

test('halaman menyatakan risiko, bukan janji imbal hasil', () => {
  assert.match(page, /Risiko likuidasi/i);
  assert.match(page, /Funding berbalik negatif/i);
  assert.match(page, /Bukan nasihat keuangan/i);
  assert.doesNotMatch(page, /dijamin|guaranteed|pasti untung/i);
});
