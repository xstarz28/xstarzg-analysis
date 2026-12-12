#!/usr/bin/env node
/* ============================================================================
   XSTARZG LIVE MONITOR — pemantau yang jalan terus (jeda detik, bukan 5 menit)
   ----------------------------------------------------------------------------
   Kenapa ada berkas ini?
   Sentineldi GitHub Actions hanya bisa dipanggil penjadwal. Panggilan itu
   memakai antrean GitHub: jeda nyata 1-6 menit. Berkas ini dijalankan sebagai
   proses biasa di satu server kecil, jadi ia bisa memeriksa harga tiap 15 detik
   tanpa antrean.

   Yang dikerjakan tiap putaran (memakai mesin dan gerbang yang SAMA):
     - lock jurnal  : cek SL+/TP setiap LIVE_LOCK_TICK_MS (bawaan 15 detik)
     - alarm harga  : cek level setiap LIVE_ALARM_TICK_MS (bawaan 15 detik)
     - pindai pasar : satu putaran penuh katalog setiap LIVE_SCAN_TICK_MS
                      (bawaan 60 detik)
   Tidak ada ambang skor, veto, atau doktrin yang diubah di sini.

   Prasyarat lingkungan (sama dengan workflow GitHub):
     TELEGRAM_BOT_TOKEN, SENTINEL_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
     VAPID_SUBJECT (opsional), XSTARZG_API_HOST (opsional).
   Tanpa kunci, proses tetap jalan tetapi hanya mencatat ke log — tidak ada
   notifikasi palsu yang diklaim terkirim. Jalankan: node scripts/live-monitor.mjs
   Uji sekali jalan: node scripts/live-monitor.mjs --once
   ========================================================================== */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  syncActiveLocksFromCloud,
  syncActiveAlarmsFromCloud,
  scanWatchlistSlice,
  SCAN_BASKET,
  processInstrumentAnalysis,
  processAlarm,
  loadCandles,
  inferInstrument,
  WATCHLIST,
  isAssetMarketOpen,
  alertUpcomingNews
} from './market-sentinel.mjs';
import { runFullAnalysis } from '../public/js/shared/signal-engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
/* Berkas cache SAMA dengan sentinel: state kirim terakhir (cooldown, anti
   duplikat, lock yang sudah diumumkan) tetap dipakai. Jalankan hanya SATU
   pemroses dalam satu waktu (lihat docs/live-monitor.md). */
const CACHE_FILE = path.resolve(__dirname, '../.sentinel-cache.json');

function envNumber(name, fallback, min, max) {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(raw)));
}

const LOCK_TICK_MS = envNumber('LIVE_LOCK_TICK_MS', 15000, 5000, 120000);
const ALARM_TICK_MS = envNumber('LIVE_ALARM_TICK_MS', 15000, 5000, 120000);
const SCAN_TICK_MS = envNumber('LIVE_SCAN_TICK_MS', 60000, 20000, 600000);
const SCAN_SIZE = envNumber('LIVE_SCAN_SIZE', SCAN_BASKET.length, 1, SCAN_BASKET.length);
const NEWS_TICK_MS = envNumber('LIVE_NEWS_TICK_MS', 300000, 60000, 600000);
const CONCURRENCY = envNumber('LIVE_CONCURRENCY', 4, 1, 8);
/* Batas umur proses. Dipakai saat pemantau dijalankan di GitHub Actions: satu
   job hanya boleh hidup beberapa jam, jadi proses berhenti sendiri SEBELUM
   batas job, lalu job berikutnya menyambung. 0 = jalan terus. */
const RUN_FOR_MS = envNumber('LIVE_RUN_FOR_MS', 0, 0, 6 * 3600 * 1000);
const ONCE = process.argv.includes('--once');

console.log('⚡ [LIVE MONITOR] mulai — lock ' + LOCK_TICK_MS / 1000 + 's, alarm ' + ALARM_TICK_MS / 1000 +
  's, scan ' + SCAN_TICK_MS / 1000 + 's (' + SCAN_SIZE + ' instrumen/putaran).');

function loadCache() {
  try {
    if (fs.existsSync(CACHE_FILE)) return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch (e) {}
  return { notified: {}, slPlusLocks: {}, alarms: {}, scanCooldown: {}, signalCooldown: {} };
}

function saveCache(cache) {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf8');
  } catch (e) {}
}

const cache = loadCache();
const running = { lock: false, scan: false, alarm: false };

async function inChunks(items, fn) {
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    await Promise.all(items.slice(i, i + CONCURRENCY).map(fn));
  }
}

/* ---------- 1. Lock jurnal: SL+ / TP / penutupan ---------- */
async function sweepLocks() {
  // Sinkronisasi cloud (D1) tidak perlu tiap 15 detik: data lock berubah jarang.
  // Proses SL+/TP tetap berjalan tiap tick memakai cache terakhir; D1 dibaca
  // paling sering tiap 60 detik untuk menekan rows_read.
  const now = Date.now();
  if (!cache._lastLockSync || (now - Number(cache._lastLockSync)) > 60000) {
    const ok = await syncActiveLocksFromCloud(cache);
    if (!ok) return;
    cache._lastLockSync = now;
  }
  const targets = Object.entries(cache.slPlusLocks || {}).map(([journalLockKey, lock]) => {
    const watch = WATCHLIST.find(inst => inst.sym === lock.symbol && inst.tf === lock.tf);
    return {
      journalLockKey,
      toEmail: lock.ownerEmail || '',
      inst: watch || inferInstrument(lock.symbol, lock.tf)
    };
  }).filter(target => target.inst);

  await inChunks(targets, async (target) => {
    if (!isAssetMarketOpen(target.inst.sym)) return;
    try {
      const candles = await loadCandles(target.inst);
      if (!candles || candles.length < 35) return;
      const a = runFullAnalysis({ symbol: target.inst.sym, timeframe: target.inst.tf, candles });
      await processInstrumentAnalysis({
        inst: target.inst,
        candles,
        a,
        cache,
        monitorOnly: true,
        journalLockKey: target.journalLockKey,
        toEmail: target.toEmail
      });
    } catch (err) {
      console.log('  [lock] ' + target.inst.sym + ' ' + target.inst.tf + ' dilewati: ' + (err && err.message));
    }
  });
}

/* ---------- 2. Alarm harga yang dipasang pengguna ---------- */
async function sweepAlarms() {
  const now = Date.now();
  if (!cache._lastAlarmSync || (now - Number(cache._lastAlarmSync)) > 60000) {
    const ok = await syncActiveAlarmsFromCloud(cache);
    if (!ok) return;
    cache._lastAlarmSync = now;
  }
  const entries = Object.entries(cache.alarms || {});
  await inChunks(entries, async ([alarmId, alarm]) => {
    const inst = inferInstrument(alarm.symbol, alarm.tf);
    if (!inst || !isAssetMarketOpen(inst.sym)) return;
    try {
      const candles = await loadCandles(inst);
      if (!candles || candles.length < 35) return;
      const a = runFullAnalysis({ symbol: inst.sym, timeframe: inst.tf, candles });
      await processAlarm(inst, candles, a, cache, alarmId, alarm);
    } catch (err) {
      console.log('  [alarm] ' + alarm.symbol + ' dilewati: ' + (err && err.message));
    }
  });
}

/* ---------- 3. Pemindaian pasar (gerbang & cooldown tidak diubah) ---------- */
async function scanOnce() {
  cache.newAlertsThisRun = 0;
  await scanWatchlistSlice(cache, { size: SCAN_SIZE });
}

/* ---------- 4. Pengingat news (agar tetap jalan walau sentinel dilewati) ---------- */
async function checkNews() {
  try {
    const n = await alertUpcomingNews(cache);
    if (n) console.log('  [news] ' + n + ' pengingat news dikirim.');
  } catch (e) {
    console.log('  [news] gagal: ' + String((e && e.message) || e).slice(0, 120));
  }
}

/* ---------- 4b. Uji notifikasi dari panel (antrean D1) ----------
   Pemantau ini berjalan terus, jadi antrean uji dibaca tiap putaran dan
   langsung dikirim. Dulu tidak ada pemanggil sama sekali: tombol "Kirim
   notifikasi uji" hanya menulis antrean dan pengguna tidak pernah menerima
   apa pun. */
async function checkTestPush() {
  try {
    const { processTestPushRequest } = await import('./push-send.mjs');
    const out = await processTestPushRequest();
    if (out && out.sent) console.log('  [push-test] notifikasi uji terkirim.');
  } catch (e) {
    console.log('  [push-test] gagal: ' + String((e && e.message) || e).slice(0, 120));
  }
}

function schedule(name, everyMs, job) {
  const tick = async () => {
    if (running[name]) return;
    running[name] = true;
    const started = Date.now();
    try { await job(); } catch (err) {
      console.log('⚠️ [' + name + '] gagal: ' + (err && err.message));
    } finally {
      running[name] = false;
      saveCache(cache);
      const ms = Date.now() - started;
      if (ms > everyMs) console.log('  [' + name + '] putaran ' + ms + ' ms lebih lama dari jeda ' + everyMs + ' ms — putaran berikutnya langsung menyusul.');
    }
  };
  const timer = setInterval(tick, everyMs);
  tick();
  return timer;
}

const timers = [];
if (!ONCE) {
  timers.push(schedule('lock', LOCK_TICK_MS, sweepLocks));
  timers.push(schedule('alarm', ALARM_TICK_MS, sweepAlarms));
  timers.push(schedule('scan', SCAN_TICK_MS, scanOnce));
  timers.push(schedule('news', NEWS_TICK_MS, checkNews));
  timers.push(schedule('pushtest', 60000, checkTestPush));
}

function shutdown(signal) {
  console.log('⏹️ [LIVE MONITOR] berhenti (' + signal + ') — cache disimpan.');
  for (const t of timers) clearInterval(t);
  saveCache(cache);
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

if (RUN_FOR_MS > 0 && !ONCE) {
  setTimeout(() => {
    console.log('⏱️ [LIVE MONITOR] batas waktu ' + Math.round(RUN_FOR_MS / 60000) + ' menit tercapai — berhenti rapi, job berikutnya menyambung.');
    shutdown('RUN_FOR_MS');
  }, RUN_FOR_MS);
}

if (ONCE) {
  Promise.all([sweepLocks(), sweepAlarms(), scanOnce(), checkNews()]).then(() => {
    saveCache(cache);
    console.log('✅ [LIVE MONITOR] satu putaran selesai.');
    process.exit(0);
  }).catch((err) => {
    console.log('❌ [LIVE MONITOR] putaran gagal: ' + (err && err.message));
    process.exit(1);
  });
}
