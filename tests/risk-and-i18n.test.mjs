import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const riskPage = read('public/risk/index.html');
const riskJs = read('public/risk/risk.js');
const i18n = read('public/i18n/standalone.js');
const fundingPage = read('public/funding/index.html');
const fundingJs = read('public/funding/funding.js');
const headers = read('public/_headers');
const home = read('public/index.html');

test('halaman risiko memakai skrip eksternal (CSP tanpa inline script)', () => {
  const inline = [...riskPage.matchAll(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g)];
  assert.equal(inline.length, 0, 'tidak boleh ada script inline');
  assert.match(riskPage, /<script src="\/i18n\/standalone\.js(?:\?v=[0-9.]+)?"><\/script>/);
  assert.match(riskPage, /<script src="\/risk\/risk\.js(?:\?v=[0-9.]+)?"><\/script>/);
});

test('halaman risiko tidak memakai endpoint Functions (hemat kuota)', () => {
  assert.doesNotMatch(riskJs, /['"`]\/api\//);
  assert.doesNotMatch(riskPage, /['"`]\/api\//);
  assert.match(riskJs, /data-api\.binance\.vision\/api\/v3\/klines/);
});

test('rumus ukuran posisi memakai risiko tetap, bukan ukuran lot tetap', () => {
  assert.match(riskJs, /equity \* \(riskPct \/ 100\)/);
  assert.match(riskJs, /riskAmt \/ riskPerUnit/);
  assert.match(riskJs, /size \* entry/);
  assert.match(riskJs, /TAKE_FEE_PCT \/ 100/);
});

test('batas portofolio ditegakkan: 3 posisi dan 6R', () => {
  assert.match(riskJs, /MAX_POSITIONS = 3/);
  assert.match(riskJs, /MAX_R = 6/);
  assert.match(riskJs, /book\.length > MAX_POSITIONS \|\| totalR > MAX_R/);
});

test('buku posisi disimpan di perangkat, bukan di server', () => {
  assert.match(riskJs, /xstarzg_risk_book_v1/);
  assert.match(riskJs, /localStorage\.setItem\(SLOT_KEY/);
});

test('helper bahasa memakai kunci penyimpanan yang sama dengan terminal', () => {
  assert.match(i18n, /var KEY = 'xstarzg_lang';/);
  assert.match(i18n, /var SUPPORTED = \['id', 'en'\];/);
  assert.match(i18n, /window\.XSZI18N/);
});

test('kedua halaman statis punya pemilih bahasa dan label data-i18n', () => {
  for (const page of [fundingPage, riskPage]) {
    assert.match(page, /data-lang-select/);
    assert.match(page, /data-i18n="[a-zA-Z]+"/);
  }
  assert.match(fundingJs, /window\.XSZI18N\.load\(DICT\)/);
  assert.match(riskJs, /window\.XSZI18N\.load\(DICT\)/);
});

test('bahasa default mengikuti pengguna lalu Indonesia, bukan Inggris paksa', () => {
  assert.match(i18n, /var DEFAULT = 'id';/);
  assert.match(i18n, /resolve\(navigator\.language\) \|\| DEFAULT/);
});

test('navigasi terminal menautkan halaman risiko dan cache-nya diatur', () => {
  assert.match(home, /id="btnTopRiskBook"/);
  assert.match(home, /id="btnNavRiskBook"/);
  assert.match(headers, /\/risk\/risk\.js\s*\n\s*Cache-Control: no-cache, must-revalidate/);
});

test('gerbang validasi performa jujur: belum "verified" tanpa sampel memadai', async () => {
  const { aggregatePerformance } = await import('../functions/api/market/performance.js');
  const few = aggregatePerformance([
    { status: 'TP_HIT', at: 1 },
    { status: 'TP_HIT', at: 2 },
    { status: 'SL_HIT', at: 3 }
  ]);
  assert.equal(few.validation.status, 'under_validation');
  assert.equal(few.validation.enoughSample, false);
  assert.equal(few.validation.trades, 3);

  const many = [];
  for (let i = 0; i < 210; i++) many.push({ status: i % 2 === 0 ? 'TP_HIT' : 'SL_HIT', at: i });
  const sample = aggregatePerformance(many);
  assert.equal(sample.validation.enoughSample, true);
  assert.equal(sample.validation.positiveExpectancy, true);
  assert.equal(sample.validation.status, 'verified');
});
