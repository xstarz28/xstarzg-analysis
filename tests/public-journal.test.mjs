// tests/public-journal.test.mjs
// Jurnal publik: hanya level yang sudah ditutup, tanpa email pemilik, dan winrate
// dihitung hanya dari TP vs SL (EXPIRED/MISSED/CANCELLED dilaporkan terpisah).

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { onRequest } from '../functions/api/market/public-journal.js';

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

const HOUR = 3600 * 1000;
/* Statistik jurnal direset mulai 10 Des 2026 00:00 UTC, jadi contoh trade di
   sini dipaku setelah tanggal itu. Tanpa ini, trade "beberapa jam lalu" bisa
   jatuh sebelum reset dan ikut dibuang dari hitungan tes. */
const now = Date.UTC(2026, 11, 12, 12, 0, 0);

const ROWS = [
  {
    symbol: 'BTC/USDT', tf: 'M5', direction: 'SHORT', entry: 64000, sl: 65000, tp1: 62000,
    tp2: null, tp3: null, score: 85, issued_at: now - 10 * HOUR, filled: 1,
    outcome_status: 'TP_HIT', outcome_reason: 'Target Take Profit 1 tercapai', outcome_at: now - 2 * HOUR
  },
  {
    symbol: 'ETH/USDT', tf: 'M15', direction: 'LONG', entry: 3000, sl: 2950, tp1: 3100,
    tp2: null, tp3: null, score: 88, issued_at: now - 20 * HOUR, filled: 1,
    outcome_status: 'SL_HIT', outcome_reason: 'Posisi menyentuh stop loss', outcome_at: now - 5 * HOUR
  },
  {
    symbol: 'XRP/USDT', tf: 'M5', direction: 'LONG', entry: 0.52, sl: 0.5, tp1: 0.56,
    tp2: null, tp3: null, score: 79, issued_at: now - 30 * HOUR, filled: 0,
    outcome_status: 'EXPIRED', outcome_reason: 'Limit tidak terjemput dalam 24 jam', outcome_at: now - 6 * HOUR
  },
  {
    symbol: 'SOL/USDT', tf: 'M5', direction: 'SHORT', entry: 70, sl: 72, tp1: 66,
    tp2: null, tp3: null, score: 77, issued_at: now - 40 * HOUR, filled: 0,
    outcome_status: 'MISSED', outcome_reason: 'Target tercapai sebelum limit order terisi', outcome_at: now - 12 * HOUR
  },
  {
    symbol: 'AVAX/USDT', tf: 'M5', direction: 'LONG', entry: 30, sl: 29, tp1: 32,
    tp2: null, tp3: null, score: 80, issued_at: now - 8 * HOUR, filled: 1,
    outcome_status: 'BE_SAVED', outcome_reason: 'Posisi keluar di breakeven setelah SL+', outcome_at: now - 4 * HOUR
  }
];

function mockDb(rows) {
  return {
    prepare() {
      return {
        async all() {
          return { results: rows };
        }
      };
    }
  };
}

function request(method = 'GET') {
  return new Request('https://xstarzganalysis.pages.dev/api/market/public-journal', { method });
}

console.log('=== PUBLIC JOURNAL TESTS ===\n');

await test('hanya mengembalikan trade tertutup dan tidak pernah membocorkan email pemilik', async () => {
  const res = await onRequest({ request: request(), env: { DB: mockDb(ROWS) } });
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.ok, true);
  assert.strictEqual(data.trades.length, 5);

  const dump = JSON.stringify(data).toLowerCase();
  assert.ok(!dump.includes('@'), 'respons tidak boleh memuat alamat email');
  assert.ok(!dump.includes('owner_email'));

  for (const t of data.trades) {
    assert.ok(t.symbol && t.tf && t.direction, 'setiap trade menyebut pair, TF, dan arah');
    assert.ok(Number.isFinite(t.closedAt) && Number.isFinite(t.openedAt), 'timestamp buka dan tutup harus angka');
    assert.ok(!('ownerEmail' in t));
  }
});

await test('winrate hanya dari TP vs SL; EXPIRED dan MISSED dihitung terpisah', async () => {
  const res = await onRequest({ request: request(), env: { DB: mockDb(ROWS) } });
  const { stats } = await res.json();
  assert.strictEqual(stats.closed, 5);
  assert.strictEqual(stats.tp, 1);
  assert.strictEqual(stats.sl, 1);
  assert.strictEqual(stats.be, 1, 'breakeven bukan kerugian');
  assert.strictEqual(stats.neutral, 2);
  assert.strictEqual(stats.decided, 2);
  assert.strictEqual(stats.winRatePct, 50);
  assert.strictEqual(stats.byStatus.EXPIRED, 1);
  assert.strictEqual(stats.byStatus.MISSED, 1);
  assert.strictEqual(stats.avgHoldHours, 11.5);
});

await test('R rencana dan durasi pegang dihitung dari level yang benar-benar tayang', async () => {
  const res = await onRequest({ request: request(), env: { DB: mockDb(ROWS) } });
  const { trades } = await res.json();
  const btc = trades.find((t) => t.symbol === 'BTC/USDT');
  assert.strictEqual(btc.plannedR, 2);
  assert.strictEqual(btc.holdHours, 8);
  const eth = trades.find((t) => t.symbol === 'ETH/USDT');
  assert.strictEqual(eth.plannedR, 2);
});

await test('TP yang tercatat <5 detik setelah terbit dikeluarkan dari daftar dan statistik', async () => {
  const artifact = {
    symbol: 'XAU/USD', tf: 'H1', direction: 'LONG', entry: 2650, sl: 2640, tp1: 2670,
    tp2: 2685, tp3: 2700, score: 75, issued_at: now - 30 * HOUR, filled: 1,
    outcome_status: 'TP_HIT', outcome_reason: 'Target Take Profit 1 tercapai', outcome_at: now - 30 * HOUR + 388
  };
  const res = await onRequest({ request: request(), env: { DB: mockDb([...ROWS, artifact]) } });
  const data = await res.json();
  assert.strictEqual(data.integrity.excluded, 1, 'artefak dilaporkan jumlahnya');
  assert.strictEqual(data.trades.length, 5, 'record uji tidak tampil');
  assert.ok(!data.trades.some((t) => t.symbol === 'XAU/USD'));
  assert.strictEqual(data.stats.tp, 1, 'TP artefak tidak menambah kemenangan');
  assert.strictEqual(data.stats.closed, 5);
  assert.strictEqual(data.stats.winRatePct, 50);
});

await test('database tidak tersedia dijawab 503, bukan tabel kosong palsu', async () => {
  const env = { DB: { prepare() { throw new Error('no db'); } } };
  const res = await onRequest({ request: request(), env });
  assert.strictEqual(res.status, 503);
  const data = await res.json();
  assert.strictEqual(data.ok, false);
});

await test('halaman /journal/ ada dan memakai endpoint publik ini', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'public/journal/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(process.cwd(), 'public/journal/journal.js'), 'utf8');
  assert.ok(html.includes('/journal/journal.js'));
  assert.ok(html.includes('id="rows"'));
  assert.ok(js.includes("fetch('/api/market/public-journal'"));
  assert.ok(js.includes('xstarzg_lang'), 'bahasa halaman mengikuti pilihan bahasa situs');
});

console.log(`\nPUBLIC JOURNAL SUITE: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
void assert;
