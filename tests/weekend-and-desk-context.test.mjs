import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { marketOpenAt } from '../scripts/build-screener.mjs';
import { INVESTOR_UNIVERSE, INVESTOR_GROUPS } from '../functions/lib/investor-universe.js';

const root = process.cwd();
const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf-8');
const screenerJs = fs.readFileSync(path.join(root, 'public', 'instrument', 'screener.js'), 'utf-8');

function utc(dateStr) {
  return new Date(dateStr + 'Z');
}

test('pasar TradFi tutup di akhir pekan — tidak boleh masuk screener', () => {
  const forex = { symbol: 'GBP/USD', assetClass: 'FOREX' };
  const gold = { symbol: 'XAU/USD', assetClass: 'METALS' };
  const usStock = { symbol: 'AAPL', assetClass: 'STOCKS' };
  const idx = { symbol: 'BBCA.JK', assetClass: 'STOCKS' };
  const crypto = { symbol: 'PEPE/USDT', assetClass: 'CRYPTO' };

  // Sabtu 5 Des 2026 03:00 UTC
  assert.equal(marketOpenAt(forex, utc('2026-12-05T03:00:00')), false);
  assert.equal(marketOpenAt(gold, utc('2026-12-05T03:00:00')), false);
  assert.equal(marketOpenAt(usStock, utc('2026-12-05T03:00:00')), false);
  assert.equal(marketOpenAt(idx, utc('2026-12-05T03:00:00')), false);
  assert.equal(marketOpenAt(crypto, utc('2026-12-05T03:00:00')), true);

  // Minggu 6 Des 2026: forex baru buka 21:00 UTC
  assert.equal(marketOpenAt(forex, utc('2026-12-06T20:00:00')), false);
  assert.equal(marketOpenAt(forex, utc('2026-12-06T21:30:00')), true);

  // Jumat 4 Des 2026: forex tutup 22:00 UTC
  assert.equal(marketOpenAt(forex, utc('2026-12-04T21:00:00')), true);
  assert.equal(marketOpenAt(forex, utc('2026-12-04T22:30:00')), false);

  // Rabu: saham AS buka 14:30–21:00 UTC, IDX 02:00–09:00 UTC
  assert.equal(marketOpenAt(usStock, utc('2026-12-02T15:00:00')), true);
  assert.equal(marketOpenAt(usStock, utc('2026-12-02T13:00:00')), false);
  assert.equal(marketOpenAt(idx, utc('2026-12-02T03:00:00')), true);
  assert.equal(marketOpenAt(idx, utc('2026-12-02T10:00:00')), false);
});

test('snapshot screener membuang pasar tutup dan menandainya', () => {
  const src = fs.readFileSync(path.join(root, 'scripts', 'build-screener.mjs'), 'utf-8');
  assert.ok(src.includes('const openUniverse = universe.filter(i => marketOpenAt(i, nowRef))'));
  assert.ok(src.includes('skippedMarketClosed: closedMarkets'));
  assert.ok(src.includes('marketSession:'));
  assert.ok(screenerJs.includes('pasar tutup (dilewati)'), 'UI menyebut jumlah pasar yang ditutup');
  assert.ok(screenerJs.includes('Pasar TradFi sedang tutup (akhir pekan)'), 'UI menjelaskan pasar tutup, bukan riwayat palsu');
  assert.ok(screenerJs.includes("snap.marketSession === 'CLOSED'"), 'riwayat disembunyikan saat pasar tutup');
  assert.ok(!screenerJs.includes('Asia/Jakarta'), 'screener memakai UTC, bukan WIB');
});

test('semua waktu yang tampil memakai UTC, termasuk jurnal dan snapshot investor', () => {
  const journal = fs.readFileSync(path.join(root, 'public', 'journal', 'journal.js'), 'utf-8');
  const investor = fs.readFileSync(path.join(root, 'public', 'investor', 'investor.js'), 'utf-8');
  const snapshot = fs.readFileSync(path.join(root, 'functions', 'api', 'investor', 'snapshot.js'), 'utf-8');
  assert.ok(journal.includes("timeZone: 'UTC'"), 'jurnal memakai UTC');
  assert.ok(!/Asia\/Jakarta|WIB/.test(journal), 'jurnal tidak lagi menampilkan WIB');
  assert.ok(investor.includes("timeZone: 'UTC'") && investor.includes("' (UTC): "), 'snapshot investor berlabel UTC');
  assert.ok(snapshot.includes('const D1_TTL_MS = 6 * 60 * 60 * 1000'), 'snapshot dihitung ulang paling lambat tiap 6 jam');
  assert.ok(!/Asia\/Jakarta|WIB/.test(fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf-8')), 'terminal tidak menyisakan WIB');
});

test('panel Nansen yang butuh kredit sudah dihapus', () => {
  assert.equal(fs.existsSync(path.join(root, 'functions', 'api', 'market', 'smart-money.js')), false);
  assert.ok(!app.includes('smartMoneyBlock'), 'tidak ada panel smart money');
  assert.ok(!app.includes('/api/market/smart-money'), 'tidak ada panggilan endpoint berbayar');
});

test('desk note memuat rilis penting kemarin dan mengirimkannya ke analisis', () => {
  assert.ok(app.includes('function deskYesterdayEvents('), 'ada pengumpul rilis kemarin');
  assert.ok(app.includes("newsWibDayKey(Date.now() - 86400e3)"), 'diambil dari hari UTC kemarin');
  assert.ok(app.includes("T('ui.deskYesterday',"), 'blok kemarin dirender di desk note');
  assert.ok(app.includes('engineYesterday'), 'rilis kemarin masuk input analisis');
  assert.ok(app.includes('function deskCatalystNote(') && app.includes('Kemarin: '), 'catatan pilar memakai konteks kemarin');
});

test('workspace investor punya tombol kembali ke terminal trader', () => {
  const html = fs.readFileSync(path.join(root, 'public', 'investor', 'index.html'), 'utf-8');
  assert.ok(html.includes('id="ctaTraderTerminal"'), 'tombol kembali ada');
  assert.ok(html.includes('href="/?mode=trader"'), 'menuju mode trader, bukan mode terakhir');
  assert.ok(app.includes("deepMode === 'trader'"), 'terminal menghormati parameter mode=trader');
  assert.ok(app.includes("setMode('trader')"), 'mode trader dipaksakan saat deep link');
});

test('katalog investor memuat negara besar tanpa menambah request per kunjungan', () => {
  const country = INVESTOR_UNIVERSE.filter((i) => i.group === 'COUNTRY');
  assert.equal(country.length, 8);
  ['EWJ', 'EWU', 'EWG', 'MCHI', 'INDA', 'EWZ', 'EWC', 'EWA'].forEach((sym) => {
    assert.ok(country.some((i) => i.symbol === sym), 'negara hilang: ' + sym);
  });
  assert.ok(INVESTOR_GROUPS.some((g) => g.id === 'COUNTRY'));
  const investorJs = fs.readFileSync(path.join(root, 'public', 'investor', 'investor.js'), 'utf-8');
  assert.ok(investorJs.includes("COUNTRY: tx('Negara Besar'"), 'label kelompok negara diterjemahkan');
  assert.ok(investorJs.includes('COUNTRY: 5'), 'negara besar ikut rencana alokasi');
  assert.ok(INVESTOR_UNIVERSE.length <= 43, 'tetap di bawah batas subrequest Yahoo (50)');
});
