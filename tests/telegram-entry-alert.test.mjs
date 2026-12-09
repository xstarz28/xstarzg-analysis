import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEntryAlert } from '../functions/api/market/journal-sync.js';

/* Regresi: dulu notifikasi entry hanya dikirim sentinel yang dijadwalkan tiap
   5 menit, sehingga entry tidak pernah diumumkan ketika cron tertunda berjam-jam
   sementara notifikasi SL tetap datang. Sekarang pesan entry dibangun di server
   tepat saat lock disimpan; tes ini mengunci kelengkapan levelnya. */

const lock = {
  symbol: 'BTC/USDT',
  tf: 'M5',
  direction: 'SHORT',
  score: 86,
  orderType: 'SELL LIMIT',
  entry: 60500.5,
  sl: 61200.25,
  tp1: 59600,
  tp2: 58800,
  tp3: 57800
};

test('buildEntryAlert memuat arah, entry, SL, dan TP1 pada pesan Indonesia', () => {
  const msg = buildEntryAlert(lock, 'id');
  assert.match(msg, /SETUP BARU MASUK JURNAL/);
  assert.match(msg, /BTC\/USDT/);
  assert.match(msg, /SELL \/ SHORT/);
  assert.match(msg, /86%/);
  assert.match(msg, /SELL LIMIT/);
  assert.match(msg, /60500\.50/);
  assert.match(msg, /61200\.25/);
  assert.match(msg, /59600\.00/);
  /* R dihitung dari level lock: entry 60500.50, SL 61200.25, TP1 59600
     = 1.29R. Dulu pesan menulis ~1.1R untuk semua TP. */
  assert.match(msg, /~1\.3R/);
  assert.match(msg, /SL\+/);
});

test('buildEntryAlert memakai label SCALPING untuk TF M5 dan SNIPER untuk H1', () => {
  assert.match(buildEntryAlert(lock, 'en'), /M5 • ⚡ SCALPING/);
  assert.match(buildEntryAlert({ ...lock, tf: 'H1' }, 'en'), /H1 • 🎯 SNIPER/);
  /* mode: 'scalping' menang walau TF-nya M30. */
  assert.match(buildEntryAlert({ ...lock, tf: 'M30', mode: 'scalping' }, 'en'), /SCALPING/);
});

test('buildEntryAlert memakai English untuk subscriber non-Indonesia', () => {
  const msg = buildEntryAlert(lock, 'en');
  assert.match(msg, /NEW SETUP ADDED TO JOURNAL/);
  assert.match(msg, /Order Type/);
  assert.match(msg, /Stop Loss/);
});

test('buildEntryAlert tidak menulis TP2/TP3 kosong sebagai level palsu', () => {
  const msg = buildEntryAlert({ ...lock, tp2: null, tp3: 0 }, 'id');
  assert.doesNotMatch(msg, /TP2/);
  assert.doesNotMatch(msg, /TP3/);
});

test('buildEntryAlert tetap aman saat skor tidak tersedia', () => {
  const msg = buildEntryAlert({ ...lock, score: undefined }, 'id');
  assert.match(msg, /0%/);
  assert.doesNotMatch(msg, /undefined|NaN/);
});
