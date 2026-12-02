import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const R = (p) => fs.readFileSync(path.join(ROOT, '..', p), 'utf8');

test('sentinel tidak mengumumkan ulang posisi yang masih berjalan (anti entry telat)', () => {
  const sentinel = R('scripts/market-sentinel.mjs');
  assert.ok(sentinel.includes('const runningLock = cache.slPlusLocks ? cache.slPlusLocks[lockKey] : null;'));
  assert.ok(sentinel.includes('!runningLive && a.signalEligible'), 'sinyal baru hanya saat tidak ada lock berjalan');
  assert.ok(sentinel.includes('anti entry telat'));
});

test('alert entry menyatakan harga saat alert dan aturan tidak mengejar', () => {
  const sentinel = R('scripts/market-sentinel.mjs');
  assert.ok(sentinel.includes('Harga saat alert:'));
  assert.ok(sentinel.includes('priceGapTxt'));
  assert.ok(sentinel.includes('batalkan dan tunggu setup baru — jangan kejar harga'));
  assert.ok(sentinel.includes('cancel it and wait for a new setup — never chase price'));
});

test('screener memakai label BIAS untuk SEMUA kelas aset, bukan hanya crypto', () => {
  const scr = R('public/instrument/screener.js');
  assert.ok(scr.includes("tag.textContent = 'BIAS ' + (row.timeframe || 'H1');"));
  assert.ok(!scr.includes("row.assetClass === 'CRYPTO' && (!row.m5 || !row.m5.ready)"), 'tidak ada standar ganda crypto-only');
  assert.ok(scr.includes('M5 entry'), 'kolom rencana menampilkan harga entry M5');
  assert.ok(scr.includes('assetClass: row.assetClass, timeframe: row.timeframe'), 'baris TradFi memakai jalur label yang sama');
});

test('endpoint mahal punya batas sendiri, bukan jatuh ke kuota default', async () => {
  const mod = await import('../functions/api/_middleware.js');
  const analyze = mod.limitFor('/api/market/analyze');
  const quotes = mod.limitFor('/api/market/quotes');
  assert.equal(analyze.label, 'analyze');
  assert.ok(analyze.max <= 180);
  assert.equal(quotes.label, 'quotes');
  assert.ok(quotes.max <= 180);
});

test('ohlcv mendukung bundel multi-TF dan terminal memakainya', () => {
  const ohlcv = R('functions/api/market/ohlcv.js');
  const app = R('public/app.js');
  assert.ok(ohlcv.includes("searchParams.get('tfs')"), 'server menerima parameter tfs');
  assert.ok(ohlcv.includes('bundled: true'));
  assert.ok(app.includes("'&tfs=' + TF_FEED_IDS.join(',')"), 'terminal meminta semua TF dalam satu panggilan');
});

test('pesan TP1 Telegram menyertakan instruksi memasang SL+ (BE+)', () => {
  const app = R('public/app.js');
  const at = app.indexOf("finalStatus === 'TP_HIT'");
  assert.ok(at > 0);
  const block = app.slice(at, at + 1600);
  assert.ok(block.includes('SL+ (0-RISK)'), 'pesan TP1 menyebut SL+');
  assert.ok(block.includes('formatPrice(lock.slPlus || lock.entry, symbol)'), 'pesan memuat harga BE+');
});

test('kartu NO-TRADE tidak lagi terbaca sebagai perintah SELL/BUY', () => {
  const app = R('public/app.js');
  assert.ok(app.includes("model.band === 'NO-TRADE' && (dirUp || dirDown)"));
  assert.ok(app.includes('BUKAN SINYAL'));
});
