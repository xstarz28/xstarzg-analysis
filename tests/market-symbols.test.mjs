// tests/market-symbols.test.mjs
// Pencarian instrumen harus memuat pair dari bursa yang didukung mesin, bukan
// hanya Binance. Kasus nyata: NAORIS/USDT hanya listed di BingX/MEXC sehingga
// dulu tidak bisa dicari di aplikasi.

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { __testHooks } from '../functions/api/market/symbols.js';

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✅ PASS: ${name}`); passed++; }
  catch (err) { console.error(`  ❌ FAIL: ${name}\n`, err.message); failed++; }
}

const { parseBingxSpot, parseBingxPerp, parseMexc, parseOkx, buildUniverse, cleanBase } = __testHooks;

console.log('=== MARKET SYMBOLS (MULTI-EXCHANGE) TESTS ===\n');

test('BingX spot: hanya pair USDT, nama dinormalkan', () => {
  const out = parseBingxSpot({ data: { symbols: [
    { symbol: 'NAORIS-USDT' }, { symbol: 'BTC-USDT' }, { symbol: 'ETH-USDC' }, { symbol: 'BTC3L-USDT' }
  ] } });
  assert.deepStrictEqual(out, ['NAORIS', 'BTC']);
});

test('BingX perpetual: simbol NAORIS terbaca', () => {
  const out = parseBingxPerp({ data: [{ symbol: 'NAORIS-USDT' }, { symbol: 'SOL-USDT' }, { symbol: 'XRP-USDC' }] });
  assert.deepStrictEqual(out, ['NAORIS', 'SOL']);
});

test('MEXC ticker: format tanpa pemisah tetap dikenali', () => {
  const out = parseMexc([{ symbol: 'NAORISUSDT' }, { symbol: 'BTCUSDT' }, { symbol: 'ETHBTC' }, { symbol: 'DOGE3SUSDT' }]);
  assert.deepStrictEqual(out, ['NAORIS', 'BTC']);
});

test('OKX: instrumen non-live dibuang', () => {
  const out = parseOkx({ data: [
    { instId: 'NAORIS-USDT', state: 'live' }, { instId: 'OLD-USDT', state: 'suspend' }, { instId: 'BTC-USDT', state: 'live' }
  ] });
  assert.deepStrictEqual(out, ['NAORIS', 'BTC']);
});

test('token leveraged dan base tidak wajar tidak masuk', () => {
  assert.strictEqual(cleanBase('BTC3L'), null);
  assert.strictEqual(cleanBase('ETH5S'), null);
  assert.strictEqual(cleanBase('XRPUP'), null);
  assert.strictEqual(cleanBase('A'), null);
  assert.strictEqual(cleanBase('NAORIS'), 'NAORIS');
});

test('gabungan bursa unik, terurut, dan mencatat asal bursa', () => {
  const merged = buildUniverse({ BINGX_SPOT: ['NAORIS', 'BTC'], BINGX_PERP: ['NAORIS'], MEXC: ['NAORIS', 'PEPE'] });
  assert.strictEqual(merged.length, 3);
  const naoris = merged.find((x) => x.s === 'NAORIS/USDT');
  assert.strictEqual(naoris.ex, 'BINGX_SPOT,BINGX_PERP,MEXC');
  assert.deepStrictEqual(merged.map((x) => x.s), ['BTC/USDT', 'NAORIS/USDT', 'PEPE/USDT']);
});

test('endpoint baru tersedia di jalur Functions', () => {
  const exists = fs.existsSync(path.join(process.cwd(), 'functions/api/market/symbols.js'));
  assert.ok(exists, 'functions/api/market/symbols.js harus ada');
});

test('klien memuat daftar multi-bursa saat startup', () => {
  const app = fs.readFileSync(path.join(process.cwd(), 'public/app.js'), 'utf8');
  assert.ok(app.includes("fetch('/api/market/symbols')"));
  assert.ok(app.includes('function loadMultiExchangePairs()'));
  assert.ok(/function lazyLoadCryptoPairs\(\) \{[\s\S]*loadMultiExchangePairs\(\);/.test(app), 'dipanggil dari lazyLoadCryptoPairs');
  assert.ok(app.includes('Binance, BingX, MEXC & OKX'));
});

test('daftar lengkap dimuat saat halaman siap dan saat pengguna mengetik', () => {
  const app = fs.readFileSync(path.join(process.cwd(), 'public/app.js'), 'utf8');
  assert.ok(/searchInp\.addEventListener\('input', function \(\) \{[\s\S]{0,400}?lazyLoadCryptoPairs\(\);/.test(app), 'input pencarian memicu pemuatan');
  assert.ok(/xs-engine-booted[\s\S]{0,200}?lazyLoadCryptoPairs\(\);/.test(app), 'boot engine memicu pemuatan');
});

test('render katalog pertama memicu pemuatan daftar lengkap', () => {
  const app = fs.readFileSync(path.join(process.cwd(), 'public/app.js'), 'utf8');
  assert.ok(/function renderInstrumentCatalog\(query\) \{[\s\S]{0,700}?lazyLoadCryptoPairs\(\);/.test(app));
});

test('scan crypto memakai cache candle D1 dan paralelisme lebih tinggi', () => {
  const scr = fs.readFileSync(path.join(process.cwd(), 'public/instrument/screener.js'), 'utf8');
  assert.ok(/cexConcurrency: 8/.test(scr));
  assert.ok(/dailyCacheMs: 900000/.test(scr));
  assert.ok(/cexDailyCache/.test(scr));
});

console.log(`\nMARKET SYMBOLS SUITE: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
