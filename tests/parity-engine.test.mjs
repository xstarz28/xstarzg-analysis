import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assetQualityGate, CLASS_PROFILES } from '../public/js/shared/asset-quality.js';
import { trailingTwelveMonths, latestPoint } from '../functions/lib/fundamentals.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const page = read('public/fundamentals/index.html');
const pageJs = read('public/fundamentals/fundamentals.js');
const dex = read('functions/api/dex/analysis.js');
const home = read('public/index.html');

function candles(n, price, rangePct) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const high = price * (1 + rangePct / 200);
    const low = price * (1 - rangePct / 200);
    out.push({ time: 1700000000 + i * 3600, open: price, high, low, close: price });
  }
  return out;
}

test('engine SMC yang sama dipakai untuk DEX, bukan otak terpisah', () => {
  assert.match(dex, /import \{ evaluateFullAnalysis \} from '\.\.\/\.\.\/lib\/signal-engine\.js'/);
  assert.match(dex, /evaluateFullAnalysis\(inst\.symbol, tf, candlesScaled/);
  assert.match(dex, /engine: 'shared-smc-v1'/);
});

test('gerbang kualitas DEX memakai profil kelas, bukan aturan global', () => {
  assert.match(dex, /assetQualityGate\(\{/);
  assert.match(dex, /assetClass: 'dex'/);
});

test('profil tiap kelas aset berbeda (volatilitas, sesi, jam bursa)', () => {
  assert.notEqual(CLASS_PROFILES.crypto.atrFloorPct, CLASS_PROFILES.dex.atrFloorPct);
  assert.notEqual(CLASS_PROFILES.forex.atrFloorPct, CLASS_PROFILES.stocks.atrFloorPct);
  assert.equal(CLASS_PROFILES.crypto.weekendOpen, true);
  assert.equal(CLASS_PROFILES.stocks.weekendOpen, false);
  assert.equal(CLASS_PROFILES.dex.minBarsDeep, 120);
  assert.equal(CLASS_PROFILES.crypto.minBarsDeep, 200);
});

test('gate memblokir DEX dengan likuiditas di bawah ambang', () => {
  const res = assetQualityGate({
    symbol: 'PEPE/USD', assetClass: 'dex',
    candles: candles(150, 0.00001, 12),
    liquidityUsd: 5000, volume24hUsd: 2000
  });
  assert.equal(res.blocked, true);
  assert.equal(res.ok, false);
  assert.match(res.reasons.join(' '), /Likuiditas DEX/);
});

test('gate memblokir saham saat akhir pekan tetapi tidak untuk kripto', () => {
  const saturday = Date.UTC(2026, 10, 28, 12, 0, 0); // Sabtu
  const stocks = assetQualityGate({ symbol: 'NVDA', assetClass: 'stocks', candles: candles(260, 150, 2), nowMs: saturday });
  const crypto = assetQualityGate({ symbol: 'BTC/USDT', assetClass: 'crypto', candles: candles(260, 90000, 1.2), nowMs: saturday });
  assert.equal(stocks.blocked, true);
  assert.match(stocks.reasons.join(' '), /tutup akhir pekan/);
  assert.equal(crypto.blocked, false);
});

test('volatilitas di bawah lantai kelas memunculkan peringatan spesifik', () => {
  /* nowMs dipatok ke hari bursa: forex tutup akhir pekan, jadi memakai Date.now
     membuat tes ini gagal setiap Sabtu/Minggu padahal gate-nya benar. */
  const weekday = Date.UTC(2026, 11, 2, 12, 0, 0); // Rabu
  const flat = assetQualityGate({ symbol: 'EUR/USD', assetClass: 'forex', candles: candles(260, 1.08, 0.0004), nowMs: weekday });
  assert.equal(flat.blocked, false);
  assert.match(flat.warnings.join(' '), /Volatilitas/);
});

test('salinan modul di fungsi server identik dengan versi klien', () => {
  const client = read('public/js/shared/asset-quality.js');
  const server = read('functions/lib/asset-quality.js');
  assert.equal(client, server, 'salinan tidak boleh berbeda agar gate klien dan server konsisten');
});

test('TTM menjumlahkan empat kuartal terakhir, bukan setahun kalender', () => {
  const rows = [
    { start: '2026-07-01', end: '2026-09-30', val: 10, form: '10-Q' },
    { start: '2026-04-01', end: '2026-06-30', val: 11, form: '10-Q' },
    { start: '2026-01-01', end: '2026-03-31', val: 12, form: '10-Q' },
    { start: '2025-10-01', end: '2025-12-31', val: 13, form: '10-K' },
    { start: '2025-01-01', end: '2025-12-31', val: 40, form: '10-K' }
  ].sort((a, b) => b.end.localeCompare(a.end));
  const ttm = trailingTwelveMonths(rows);
  assert.equal(ttm.value, 46);
  assert.match(ttm.basis, /TTM/);
  assert.equal(ttm.periodEnd, '2026-09-30');
});

test('metrik neraca memakai nilai terbaru, bukan penjumlahan', () => {
  const rows = [
    { start: null, end: '2026-09-30', val: 500 },
    { start: null, end: '2025-09-30', val: 450 }
  ];
  assert.equal(latestPoint(rows).value, 500);
});

test('halaman fundamental jujur saat data tidak tersedia', () => {
  assert.match(page, /data-i18n="statusIdle"/);
  assert.match(page, /data-i18n="noteBody"/);
  assert.match(pageJs, /data\.reason|statusNo/);
  assert.match(pageJs, /\/api\/market\/fundamentals/);
});

test('angka backtest di terminal tidak lagi hardcoded seolah hasil uji', () => {
  assert.doesNotMatch(home, /78\.4%/);
  assert.doesNotMatch(home, /2\.65/);
  assert.doesNotMatch(home, /\+34\.2%/);
  assert.match(home, /Menunggu data/);
});

test('data tertinggal hanya diperingatkan saat pasar benar-benar buka', () => {
  const now = Date.UTC(2026, 10, 30, 3, 30, 0); // Senin 03:30 UTC
  const staleCrypto = [];
  for (let i = 0; i < 260; i++) {
    staleCrypto.push({ time: Math.floor(now / 1000) - 8 * 3600 - (260 - i) * 3600, open: 90000, high: 90500, low: 89500, close: 90000 });
  }
  const crypto = assetQualityGate({ symbol: 'BTC/USDT', assetClass: 'crypto', candles: staleCrypto, nowMs: now });
  assert.equal(crypto.marketOpen, true);
  assert.match(crypto.warnings.join(' '), /data tertinggal 9\.0 jam/);

  // Saham AS: Senin 03:30 UTC bursa belum buka, data Jumat adalah hal normal.
  const friday = [];
  for (let i = 0; i < 260; i++) {
    friday.push({ time: Math.floor(now / 1000) - 57 * 3600 - (260 - i) * 3600, open: 150, high: 153, low: 148, close: 150 });
  }
  const beforeOpen = assetQualityGate({ symbol: 'NVDA', assetClass: 'stocks', candles: friday, nowMs: now });
  assert.equal(beforeOpen.marketOpen, false);
  assert.doesNotMatch(beforeOpen.warnings.join(' '), /data tertinggal/);

  // Saham AS saat bursa buka (Senin 15:00 UTC) dengan data 4 jam → peringatan.
  const openNow = Date.UTC(2026, 10, 30, 15, 0, 0);
  const lagging = [];
  for (let i = 0; i < 260; i++) {
    lagging.push({ time: Math.floor(openNow / 1000) - 4 * 3600 - (260 - i) * 3600, open: 150, high: 153, low: 148, close: 150 });
  }
  const stocksOpen = assetQualityGate({ symbol: 'NVDA', assetClass: 'stocks', candles: lagging, nowMs: openNow });
  assert.equal(stocksOpen.marketOpen, true);
  assert.match(stocksOpen.warnings.join(' '), /data tertinggal 5\.0 jam/);
});
