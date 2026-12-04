// tests/market-symbols.test.mjs
// Pencarian instrumen harus memuat pair dari bursa yang didukung mesin, bukan
// hanya Binance. Kasus nyata: NAORIS/USDT hanya listed di BingX/MEXC sehingga
// dulu tidak bisa dicari di aplikasi.

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { __testHooks } from '../functions/api/market/symbols.js';
import * as QC_MOD from '../public/js/shared/quant-core.js';

let passed = 0;
let failed = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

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
  assert.ok(app.includes('/js/shared/symbol-universe.js'));
  assert.ok(app.includes('loadSymbolUniverse'));
  assert.ok(app.includes('function loadMultiExchangePairs()'));
  const uni = fs.readFileSync(path.join(process.cwd(), 'public/js/shared/symbol-universe.js'), 'utf8');
  assert.ok(/\/api\/market\/symbols/.test(uni) && /ticker\/price/.test(uni));
  const scr2 = fs.readFileSync(path.join(process.cwd(), 'public/instrument/screener.js'), 'utf8');
  assert.ok(/symbol-universe\.js/.test(scr2), 'screener memakai modul yang sama');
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

test('Binance ikut di endpoint server agar terminal & screener memakai satu daftar', () => {
  const rows = __testHooks.parseBinance([
    { symbol: 'NAORISUSDT', price: '0.03' },
    { symbol: 'BTCUSDT', price: '90000' },
    { symbol: 'DEADUSDT', price: '0' },
    { symbol: 'BRETT3LUSDT', price: '1' },
    { symbol: 'ETHBTC', price: '0.05' }
  ]);
  assert.deepStrictEqual(rows, ['NAORIS', 'BTC']);
  const src = fs.readFileSync(path.join(process.cwd(), 'functions/api/market/symbols.js'), 'utf8');
  assert.ok(/BINANCE: 'https:\/\//.test(src));
  const app = fs.readFileSync(path.join(process.cwd(), 'public/app.js'), 'utf8');
  const fn = app.slice(app.indexOf('function lazyLoadCryptoPairs()'), app.indexOf('function lazyLoadCryptoPairs()') + 600);
  assert.ok(/loadMultiExchangePairs\(\);/.test(fn));
  assert.ok(!/ticker\/price/.test(fn), 'klien tidak boleh menambah daftar Binance sendiri lagi');
  const scr = fs.readFileSync(path.join(process.cwd(), 'public/instrument/screener.js'), 'utf8');
  assert.ok(!/data-api\.binance\.vision\/api\/v3\/ticker\/price/.test(scr), 'screener memakai endpoint yang sama');
});

test('pendaftaran 3.000+ instrumen dinamis memakai indeks (tidak freeze)', () => {
  const QC = QC_MOD;
  const before = QC.DEFAULT_INSTRUMENTS.length;
  const t0 = Date.now();
  for (let i = 0; i < 3000; i++) {
    QC.registerDynamicInstrument({ symbol: 'T' + i + '/USDT', name: 'T' + i, assetClass: 'crypto', provider: 'multi', providerSymbol: 'T' + i + 'USDT' });
  }
  const ms = Date.now() - t0;
  assert.strictEqual(QC.DEFAULT_INSTRUMENTS.length, before + 3000);
  assert.ok(ms < 1500, 'pendaftaran 3.000 pair terlalu lambat: ' + ms + 'ms');
  assert.strictEqual(QC.getInstrumentMeta('T2999/USDT').symbol, 'T2999/USDT');
  // dedupe tetap bekerja
  QC.registerDynamicInstrument({ symbol: 'T0/USDT', name: 'dup', assetClass: 'crypto', provider: 'multi' });
  assert.strictEqual(QC.DEFAULT_INSTRUMENTS.length, before + 3000);
});

test('daftar simbol di-cache 30 menit agar tidak boros request Cloudflare', async () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); }
  };
  let calls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls++;
    const body = String(url).includes('/api/market/symbols')
      ? { ok: true, symbols: [{ s: 'BTC/USDT', ex: 'BINGX_SPOT' }] }
      : [{ symbol: 'ETHUSDT', price: '3000' }];
    return { ok: true, json: async () => body };
  };
  try {
    const uni = await import('../public/js/shared/symbol-universe.js');
    const first = await uni.loadSymbolUniverse(['XAU/USD']);
    const afterFirst = calls;
    const second = await uni.loadSymbolUniverse(['XAU/USD']);
    assert.ok(first.has('ETH/USDT') && first.has('BTC/USDT') && first.has('XAU/USD'));
    assert.ok(second.has('ETH/USDT'), 'cache harus tetap berisi pair bursa');
    assert.strictEqual(afterFirst, 2, 'pemuatan pertama memanggil dua sumber');
    assert.strictEqual(calls, afterFirst, 'pemuatan kedua tidak boleh memanggil jaringan');
    assert.strictEqual(first.size, second.size);
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.localStorage;
  }
});

test('tautan bot Telegram memakai domain produk yang benar', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'functions/api/notify/telegram-webhook.js'), 'utf8');
  assert.ok(!/xstarzg\.com/.test(src), 'jangan kirim pengguna ke domain yang tidak ada');
  assert.ok(/xstarzganalysis\.pages\.dev/.test(src));
});

for (const item of QUEUE) {
  try { await item.fn(); console.log(`  ✅ PASS: ${item.name}`); passed++; }
  catch (err) { console.error(`  ❌ FAIL: ${item.name}\n`, err.message); failed++; }
}

console.log(`\nMARKET SYMBOLS SUITE: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
