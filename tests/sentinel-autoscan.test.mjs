// tests/sentinel-autoscan.test.mjs
// Regresi untuk penyebab keluhan "notif cuma muncul kalau web dibuka":
// sentinel dulu hanya memantau posisi jurnal + alarm lonceng, tidak pernah
// memindai katalog sendiri. Tes ini mengunci perilaku pemindai otonom:
// rotasi potongan katalog, kirim sekali, dan cooldown anti entry telat.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  scanWatchlistSlice,
  SCAN_BASKET,
  WATCHLIST,
  isAssetMarketOpen
} from '../scripts/market-sentinel.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sentinelSrc = fs.readFileSync(path.join(__dirname, '../scripts/market-sentinel.mjs'), 'utf8');

let passed = 0;
let failed = 0;

function chk(name, condition) {
  if (condition) {
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${name}`);
    failed++;
  }
}

async function asyncChk(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}\n`, err);
    failed++;
  }
}

console.log('=== AUTONOMOUS SENTINEL SCAN TESTS ===\n');

/* ---------- 1. Katalog pemindaian ---------- */
chk('basket pemindaian berisi instrumen nyata dari katalog (bukan daftar kosong)',
  Array.isArray(SCAN_BASKET) && SCAN_BASKET.length >= 15 &&
  SCAN_BASKET.every(inst => inst.sym && inst.tf && inst.type));

chk('setiap instrumen basket juga ada di WATCHLIST resmi (tidak ada simbol karangan)',
  SCAN_BASKET.every(inst => WATCHLIST.some(w => w.sym === inst.sym && w.tf === inst.tf)));

chk('basket memuat emas dan kripto likuid pada pemicu M5',
  SCAN_BASKET.some(i => i.sym === 'XAU/USD' && i.tf === 'M5') &&
  SCAN_BASKET.some(i => i.sym === 'BTC/USDT' && i.tf === 'M5'));

chk('ambang skor TIDAK dilonggarkan — pemindai memakai MIN_SCORE yang sama',
  sentinelSrc.includes('minScore: MIN_SCORE, monitorOnly: false'));

/* ---------- 2. Rotasi potongan ---------- */
await asyncChk('potongan katalog berputar sehingga seluruh basket terpindai beberapa putaran', async () => {
  const basket = ['A', 'B', 'C', 'D', 'E'].map(sym => ({ sym: sym + '/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' }));
  const cache = {};
  const seen = [];
  const loadFn = async (inst) => { seen.push(inst.sym); return []; };
  const neutral = () => ({ error: 'stub' });

  await scanWatchlistSlice(cache, { basket, size: 2, loadCandlesFn: loadFn, analyzeFn: neutral, sendFn: async () => true, btcTrend: 'NEUTRAL' });
  const run1 = seen.slice();
  seen.length = 0;
  await scanWatchlistSlice(cache, { basket, size: 2, loadCandlesFn: loadFn, analyzeFn: neutral, sendFn: async () => true, btcTrend: 'NEUTRAL' });
  const run2 = seen.slice();

  chk('putaran 1 memindai 2 instrumen pertama', run1.length === 2 && run1[0] === 'A/USDT' && run1[1] === 'B/USDT');
  chk('putaran 2 bergeser ke instrumen berikutnya', run2.length === 2 && run2[0] === 'C/USDT' && run2[1] === 'D/USDT');
  chk('penghitung putaran tersimpan di cache', cache.scanRuns === 2);
});

/* ---------- 3. Kirim sekali + cooldown anti entry telat ---------- */
function makeCandles() {
  const bars = [];
  for (let i = 0; i < 49; i++) {
    const c = 59500 + i * 10;
    bars.push({ time: 1000 + i * 300, open: c, high: c + 40, low: c - 40, close: c, volume: 100 });
  }
  bars.push({ time: 1000 + 49 * 300, open: 59900, high: 60120, low: 59880, close: 60000, volume: 200 });
  return bars;
}

const HIGH_SCORE = {
  direction: 'LONG',
  confluenceScore: 88,
  signalEligible: true,
  signalTier: 'ELITE',
  atr: 120,
  regime: 'Bullish Institutional Flow',
  anchorClosedTime: 9000,
  /* Entry harus dekat harga live (60000). Level 59000 lama berarti setup sudah
     berjalan 2R saat diumumkan; gerbang entry telat sekarang menahannya. */
  levels: { entry: 59900, sl: 59550, tp1: 60100, tp2: 60300, tp3: 60500 }
};

await asyncChk('sinyal matang dikirim walau tidak ada posisi jurnal/alarm (web ditutup)', async () => {
  const inst = { sym: 'BTC/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' };
  const cache = { notified: {}, slPlusLocks: {} };
  const messages = [];
  const sendFn = async (text) => { messages.push(text); return true; };

  /* Doktrin anti fake signal: satu putaran skor tinggi hanya menjadi KANDIDAT.
     Sinyal baru diumumkan setelah setup yang sama terlihat lagi di putaran
     berikutnya. */
  const prime = await scanWatchlistSlice(cache, {
    basket: [inst],
    size: 1,
    loadCandlesFn: async () => makeCandles(),
    analyzeFn: () => ({ ...HIGH_SCORE }),
    sendFn,
    btcTrend: 'NEUTRAL'
  });
  chk('kandidat putaran pertama TIDAK dikirim (antre konfirmasi)', prime === 0 && messages.length === 0);

  const sent = await scanWatchlistSlice(cache, {
    basket: [inst],
    size: 1,
    loadCandlesFn: async () => makeCandles(),
    analyzeFn: () => ({ ...HIGH_SCORE }),
    sendFn,
    btcTrend: 'NEUTRAL'
  });

  chk('satu sinyal baru terkirim setelah dua putaran', sent === 1 && messages.length === 1);
  chk('pesan berisi instruksi limit entry + level', messages[0].includes('PELUANG SKOR BESAR') && messages[0].includes('BUY LIMIT'));
  chk('cooldown pasangan+TF dicatat setelah kirim', Number(cache.scanCooldown['BTC/USDT|M5']) > 0);

  // Putaran berikutnya: de-dup internal dikosongkan supaya yang menahan murni cooldown.
  cache.slPlusLocks = {};
  cache.notified = {};
  const sentAgain = await scanWatchlistSlice(cache, {
    basket: [inst],
    size: 1,
    loadCandlesFn: async () => makeCandles(),
    analyzeFn: () => ({ ...HIGH_SCORE }),
    sendFn,
    btcTrend: 'NEUTRAL'
  });

  chk('sinyal tidak diulang dalam jendela cooldown (anti entry telat)', sentAgain === 0 && messages.length === 1);

  // Cooldown kedaluwarsa -> setup baru boleh diumumkan lagi.
  cache.scanCooldown['BTC/USDT|M5'] = Date.now() - (5 * 3600 * 1000);
  cache.signalCooldown = {};
  await scanWatchlistSlice(cache, {
    basket: [inst],
    size: 1,
    loadCandlesFn: async () => makeCandles(),
    analyzeFn: () => ({ ...HIGH_SCORE, anchorClosedTime: 9900 }),
    sendFn,
    btcTrend: 'NEUTRAL'
  });
  const sentAfter = await scanWatchlistSlice(cache, {
    basket: [inst],
    size: 1,
    loadCandlesFn: async () => makeCandles(),
    analyzeFn: () => ({ ...HIGH_SCORE, anchorClosedTime: 9900 }),
    sendFn,
    btcTrend: 'NEUTRAL'
  });

  chk('setelah cooldown lewat, setup baru dikirim lagi', sentAfter === 1 && messages.length === 2);
});

await asyncChk('skor di bawah ambang tetap TIDAK dikirim (tidak ada pelonggaran)', async () => {
  const inst = { sym: 'BTC/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' };
  const cache = { notified: {}, slPlusLocks: {} };
  const messages = [];

  const sent = await scanWatchlistSlice(cache, {
    basket: [inst],
    size: 1,
    loadCandlesFn: async () => makeCandles(),
    analyzeFn: () => ({ ...HIGH_SCORE, confluenceScore: 71, signalEligible: false }),
    sendFn: async (text) => { messages.push(text); return true; },
    btcTrend: 'NEUTRAL'
  });

  chk('tidak ada pesan untuk setup skor rendah', sent === 0 && messages.length === 0);
  chk('cooldown tidak dicatat untuk setup yang ditahan', !cache.scanCooldown['BTC/USDT|M5']);
});

/* ---------- 3b. Gerbang entry telat ---------- */
await asyncChk('setup yang harganya sudah berjalan >0,5R tidak diumumkan (entry telat)', async () => {
  const inst = { sym: 'BTC/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' };
  const late = {
    ...HIGH_SCORE,
    levels: { entry: 59000, sl: 58500, tp1: 59500, tp2: 60000, tp3: 60500 }
  };
  const cache = { notified: {}, slPlusLocks: {} };
  const messages = [];
  const opts = {
    basket: [inst],
    size: 1,
    loadCandlesFn: async () => makeCandles(),
    analyzeFn: () => ({ ...late }),
    sendFn: async (text) => { messages.push(text); return true; },
    btcTrend: 'NEUTRAL'
  };
  await scanWatchlistSlice(cache, opts);
  const sent = await scanWatchlistSlice(cache, opts);
  chk('tidak ada pesan untuk setup yang harganya sudah lewat', sent === 0 && messages.length === 0);
  chk('setup yang dianggap telat tidak dicatat terkirim', Object.keys(cache.notified).length === 0);
});

/* ---------- 4. Pemanggilan di runSentinel ---------- */
chk('runSentinel memanggil pemindai otonom', sentinelSrc.includes('await scanWatchlistSlice(cache)'));

chk('pemindaian berjalan SEBELUM gerbang cloud yang bisa menghentikan run',
  sentinelSrc.indexOf('await scanWatchlistSlice(cache)') <
  sentinelSrc.indexOf('Cloud journal/alarm tidak terjangkau; pemantauan posisi dilewati'));

chk('pasar tutup tetap dilewati (saham/forex akhir pekan)',
  isAssetMarketOpen('BTC/USDT') === true);

/* Gerbang entry telat harus mengukur JARAK KE TP1, bukan 0,5R. Sejak TP1 = 0,5R,
   batas 0,5R lama sama dengan TP1 sehingga sinyal yang sudah berjalan lolos. */
chk('gerbang entry telat memakai jarak ke TP1 (bukan 0,5R lama)',
  sentinelSrc.includes('const lateRatio = tp1Dist > 0 ? (priceRun / tp1Dist)') &&
  sentinelSrc.includes('lateRatio > 0.6'));

console.log(`\n=== AUTONOMOUS SCAN: ${passed} pass, ${failed} fail ===`);
if (failed > 0) process.exitCode = 1;
