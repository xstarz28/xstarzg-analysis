import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const quant = read('functions/lib/quant-core.js');
const ohlcv = read('functions/api/market/ohlcv.js');
const dex = read('functions/api/dex/analysis.js');
const app = read('public/app.js');
const home = read('public/index.html');
const riskPage = read('public/risk/index.html');
const audit = read('scripts/audit-parity.mjs');

test('histori Yahoo diperlebar agar tidak menambal bar sintetis', () => {
  assert.match(quant, /'H1':\s*\{ interval: '60m', range: '730d' \}/);
  assert.match(quant, /'D1':\s*\{ interval: '1d',\s*range: '5y' \}/);
  assert.match(quant, /'M15': \{ interval: '15m', range: '60d' \}/);
});

test('setiap jalur feed melaporkan jumlah bar sintetis', () => {
  assert.match(ohlcv, /syntheticBars: Number\(data\.syntheticBars\) \|\| 0/);
  const paths = quant.match(/syntheticBars:/g) || [];
  assert.ok(paths.length >= 5, 'semua jalur (kripto, FX, Yahoo, fallback) harus melaporkan syntheticBars');
  assert.match(quant, /syntheticBars: 0/);
});

test('klien memperingatkan bila histori ditambal bar estimasi', () => {
  assert.match(app, /state\.syntheticBars = Number\(data\.syntheticBars\) \|\| 0/);
  assert.match(app, /bar histori estimasi/);
});

test('DEX meme punya M15 dan histori 300 bar seperti kelas lain', () => {
  assert.match(dex, /M15: \{ timeframe: 'minute', aggregate: 15, seconds: 900 \}/);
  assert.match(dex, /limit=300/);
  assert.doesNotMatch(dex, /limit=120/);
});

test('kalkulator per-trade di terminal menautkan buku risiko portofolio', () => {
  assert.match(home, /href="\/risk\/"[\s\S]{0,400}?Buku Risiko Portofolio/);
  assert.match(riskPage, /data-i18n="complement"/);
  assert.match(riskPage, /data-i18n="openTerminal"/);
});

test('skrip audit paritas tetap ada dan memakai jalur feed produksi', () => {
  assert.match(audit, /from '\.\.\/functions\/lib\/quant-core\.js'/);
  assert.match(audit, /fetchMarketCandles/);
  assert.match(audit, /MIN_BARS/);
});
