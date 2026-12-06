// tests/investor-workspace.test.mjs
// Workspace investor: metrik harus dihitung dari candle nyata (tidak mengarang),
// katalog investor tidak memuat meme coin, dan snapshot memakai cache.

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { computeInvestorMetrics, annualVol, maxDrawdown, sma } from '../functions/lib/investor-metrics.js';
import { INVESTOR_UNIVERSE, INVESTOR_GROUPS } from '../functions/lib/investor-universe.js';
import { dividendYieldPct } from '../functions/lib/fundamentals.js';
import { signJwt } from '../functions/lib/auth.js';

let passed = 0;
let failed = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

function series(n, start, step) {
  const out = [];
  let price = start;
  for (let i = 0; i < n; i++) {
    price = price * (1 + Math.sin(i / 7) * 0.005 + step);
    out.push({ time: 1700000000000 + i * 86400000, open: price, high: price * 1.01, low: price * 0.99, close: price, volume: 1000 });
  }
  return out;
}

test('metrik investor dihitung dari candle harian nyata', () => {
  const m = computeInvestorMetrics(series(320, 100, 0.001));
  assert.ok(m);
  assert.strictEqual(m.bars, 320);
  assert.ok(m.sma50 > 0 && m.sma200 > 0);
  assert.strictEqual(m.trend, 'UP');
  assert.ok(m.score > 50 && m.score <= 100);
  assert.ok(m.vol > 0 && m.vol < 2);
  assert.ok(m.maxDD <= 0);
  assert.ok(m.chg1d != null && m.chg1m != null && m.chg1y != null);
});

test('histori kurang dari 60 candle tidak menghasilkan metrik', () => {
  assert.strictEqual(computeInvestorMetrics(series(40, 100, 0.001)), null);
  assert.strictEqual(computeInvestorMetrics([]), null);
  assert.strictEqual(computeInvestorMetrics(null), null);
});

test('tren turun memberi skor lebih rendah daripada tren naik', () => {
  const up = computeInvestorMetrics(series(320, 100, 0.0015));
  const down = computeInvestorMetrics(series(320, 100, -0.0015));
  assert.ok(down.score < up.score, 'skor tren turun harus lebih rendah');
  assert.strictEqual(down.trend, 'DOWN');
});

test('sma / volatilitas / drawdown mengembalikan null bila data tidak cukup', () => {
  assert.strictEqual(sma([1, 2, 3], 50), null);
  assert.strictEqual(annualVol([100, 101], 20), null);
  assert.strictEqual(maxDrawdown([], 252), null);
});

test('katalog investor hanya aset investasi dan setiap entri punya sumber data', () => {
  assert.ok(INVESTOR_UNIVERSE.length >= 30);
  const symbols = new Set();
  INVESTOR_UNIVERSE.forEach((i) => {
    assert.ok(i.symbol && i.name && i.group, 'entri wajib punya symbol/name/group');
    assert.ok(!symbols.has(i.symbol), 'simbol duplikat: ' + i.symbol);
    symbols.add(i.symbol);
    assert.ok(!!i.yahoo || !!i.crypto, 'entri wajib punya sumber data: ' + i.symbol);
    if (!i.crypto) assert.ok(!!i.yahoo, 'entri non-kripto wajib punya simbol Yahoo: ' + i.symbol);
    assert.ok(INVESTOR_GROUPS.some((g) => g.id === i.group), 'kelompok tidak dikenal: ' + i.group);
    assert.ok(!/DOGE|SHIB|PEPE|MEME|WIF|BONK/i.test(i.symbol), 'meme coin tidak boleh masuk katalog investor');
  });
  INVESTOR_GROUPS.forEach((g) => {
    assert.ok(INVESTOR_UNIVERSE.some((i) => i.group === g.id), 'kelompok kosong: ' + g.id);
  });
});

function mockYahoo(n) {
  const bars = series(n, 100, 0.001);
  return {
    chart: {
      result: [{
        timestamp: bars.map((b) => Math.floor(b.time / 1000)),
        indicators: { quote: [{ open: bars.map((b) => b.open), high: bars.map((b) => b.high), low: bars.map((b) => b.low), close: bars.map((b) => b.close), volume: bars.map(() => 1000) }] },
        meta: { regularMarketPrice: bars[bars.length - 1].close }
      }]
    }
  };
}
function mockBinance(n) {
  const bars = series(n, 100, 0.001);
  return bars.map((b) => [b.time, b.open, b.high, b.low, b.close, 1000]);
}

test('snapshot menghitung semua instrumen dan memakai cache D1/edge', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('binance')) return { ok: true, json: async () => mockBinance(320) };
    if (u.includes('yahoo') || u.includes('finance.yahoo')) return { ok: true, json: async () => mockYahoo(320) };
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const store = new Map();
  const DB = {
    prepare(sql) {
      const stmt = {
        bind(...args) {
          return {
            first: async () => (sql.includes('SELECT') ? (store.get(args[0]) || null) : null),
            run: async () => {
              if (sql.includes('INSERT')) store.set(args[0], { payload: args[1], updated_at: args[2] });
              return { success: true };
            }
          };
        },
        run: async () => ({ success: true })
      };
      return stmt;
    }
  };

  try {
    const mod = await import('../functions/api/investor/snapshot.js');
    /* Katalog penuh = fitur VIP: server hanya mengirim semua baris bila permintaan
       membawa sesi berhak. Tamu/Free menerima 3 baris + penanda `locked`. */
    const vipToken = await signJwt({ email: 'owner@xstarzg.local', tier: 'OWNER_VIP', role: 'owner' }, 'test-secret');
    const call = () => mod.onRequestGet({
      request: new Request('https://xstarzganalysis.pages.dev/api/investor/snapshot', {
        headers: { Authorization: 'Bearer ' + vipToken }
      }),
      env: { DB, JWT_SECRET: 'test-secret' },
      waitUntil: () => {}
    });
    const res1 = await call();
    const body1 = await res1.json();
    assert.strictEqual(res1.status, 200);
    assert.ok(body1.ok);
    assert.strictEqual(body1.rows.length, INVESTOR_UNIVERSE.length);
    assert.strictEqual(body1.coverage.failed, 0);
    assert.strictEqual(body1.cache, 'fresh');
    assert.strictEqual(body1.schema, 4, 'snapshot membawa versi skema');
    assert.ok(store.size >= 1, 'snapshot harus disimpan ke D1');

    const body2 = await (await call()).json();
    assert.ok(body2.cache === 'memory' || body2.cache === 'edge' || body2.cache === 'd1', 'panggilan kedua memakai cache');
    assert.strictEqual(body2.rows.length, body1.rows.length);
    const scores = body1.rows.map((r) => r.score);
    assert.deepStrictEqual(scores, scores.slice().sort((a, b) => b - a), 'baris terurut skor menurun');
    body1.rows.forEach((r) => {
      assert.ok(Array.isArray(r.spark) && r.spark.length === 60, 'setiap baris membawa 60 candle untuk grafik mini: ' + r.symbol);
      assert.ok(r.spark.every((v) => Number.isFinite(v) && v > 0));
    });
    const ko = body1.rows.find((r) => r.symbol === 'KO');
    assert.strictEqual(ko.hasFundamentals, true, 'emiten SEC ditandai agar halaman meminta valuasi');
    const spy = body1.rows.find((r) => r.symbol === 'SPY');
    assert.strictEqual(spy.hasFundamentals, false, 'ETF tidak boleh diminta valuasi SEC');

    /* Tanpa sesi VIP, server memotong daftar menjadi 3 baris (bukan menyembunyikan
       lewat CSS) dan menandai `locked` supaya halaman menampilkan CTA VIP. */
    const anon = await mod.onRequestGet({
      request: new Request('https://xstarzganalysis.pages.dev/api/investor/snapshot'),
      env: { DB, JWT_SECRET: 'test-secret' },
      waitUntil: () => {}
    });
    const anonBody = await anon.json();
    assert.strictEqual(anonBody.rows.length, 3, 'tamu hanya menerima 3 instrumen');
    assert.strictEqual(anonBody.locked, true);
    assert.strictEqual(anonBody.totalRows, INVESTOR_UNIVERSE.length);
    assert.match(anon.headers.get('cache-control') || '', /no-store/, 'respons terbatas tidak boleh di-cache publik');
    const usedCalls = 0;
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('dividend yield dihitung dari dividen per saham, bukan ditebak', () => {
  assert.strictEqual(dividendYieldPct(1.84, 92), 2);
  assert.strictEqual(dividendYieldPct(0, 92), null);
  assert.strictEqual(dividendYieldPct(1.84, 0), null);
  assert.strictEqual(dividendYieldPct(null, 92), null);
  assert.strictEqual(dividendYieldPct('abc', 92), null);
});

test('valuasi hanya dihitung untuk emiten pelapor SEC', () => {
  const withFund = INVESTOR_UNIVERSE.filter((i) => i.fundamental === 'US').map((i) => i.symbol).sort();
  assert.deepStrictEqual(withFund, ['JNJ', 'KO', 'PG']);
  INVESTOR_UNIVERSE.forEach((i) => {
    if (i.fundamental) assert.ok(i.yahoo, 'emiten SEC tetap butuh simbol Yahoo untuk harga');
  });
});

test('endpoint valuasi menolak simbol di luar katalog dan tidak mengarang untuk ETF', async () => {
  const mod = await import('../functions/api/investor/fundamentals.js');
  const call = (symbol) => mod.onRequestGet({
    request: new Request('https://xstarzganalysis.pages.dev/api/investor/fundamentals?symbol=' + encodeURIComponent(symbol)),
    waitUntil: () => {}
  });
  const outside = await call('TSLA');
  assert.strictEqual(outside.status, 404);
  const etf = await call('SPY');
  const etfBody = await etf.json();
  assert.strictEqual(etfBody.available, false);
  assert.ok(/ETF/i.test(etfBody.reason));
  assert.strictEqual(etfBody.metrics, null);
});

test('halaman investor memakai satu endpoint dan tidak memanggil data per instrumen', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'public/investor/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(process.cwd(), 'public/investor/investor.js'), 'utf8');
  assert.ok(html.includes('/investor/investor.js?v='));
  assert.ok(js.includes("fetch('/api/investor/snapshot?schema=4'"));
  assert.ok(!/api\/market\/ohlcv/.test(js), 'jangan memanggil candle per instrumen dari browser');
  assert.ok(js.includes('xstarzg_investor_snapshot_v3'), 'snapshot di-cache agar hemat kuota');
  assert.ok(js.includes("/api/investor/snapshot?schema=4"), 'URL snapshot membawa versi skema agar cache HTTP lama tidak dipakai');
  assert.ok(js.includes('Array.isArray(rows[0].spark)'), 'cache lama tanpa grafik tidak boleh dipakai');
  assert.ok(js.includes('/api/investor/fundamentals?symbol='), 'valuasi diambil dari endpoint terpisah (hemat subrequest)');
  assert.ok(js.includes('sparkSvg'), 'grafik mini dirender dari snapshot, bukan request baru');
  assert.ok(html.includes('bukan nasihat investasi'));
});

test('investor.js diberi cap versi isi dan tidak di-cache permanen', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'public/investor/index.html'), 'utf8');
  assert.ok(/\/investor\/investor\.js\?v=[a-f0-9]{6,}/.test(html), 'script investor wajib punya ?v=<hash>');
  const headers = fs.readFileSync(path.join(process.cwd(), 'public/_headers'), 'utf8');
  assert.ok(/\/investor\/investor\.js[\s\S]{0,80}no-cache/.test(headers), 'investor.js harus revalidate');
  const stamp = fs.readFileSync(path.join(process.cwd(), 'scripts/stamp-assets.mjs'), 'utf8');
  assert.ok(stamp.includes('public/investor/investor.js'), 'stamp-assets harus memperbarui versi investor.js');
});

for (const item of QUEUE) {
  try { await item.fn(); console.log(`  ✅ PASS: ${item.name}`); passed++; }
  catch (err) { console.error(`  ❌ FAIL: ${item.name}\n`, err.message); failed++; }
}
console.log(`\nINVESTOR WORKSPACE SUITE: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
