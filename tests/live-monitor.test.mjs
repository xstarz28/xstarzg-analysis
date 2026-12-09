// tests/live-monitor.test.mjs
// Regresi untuk pemantau 24/7 berjeda detik: skrip harus memakai gerbang dan
// jalur notifikasi yang SAMA dengan sentinel, tidak menambah ambang baru, dan
// tidak mengirim data akun lain.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

const monitor = read('scripts/live-monitor.mjs');
const sentinel = read('scripts/market-sentinel.mjs');
const docs = read('docs/live-monitor.md');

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

console.log('=== LIVE MONITOR TESTS ===\n');

chk('memakai pemindai dan pemantau yang sama dengan sentinel',
  monitor.includes('scanWatchlistSlice') &&
  monitor.includes('processInstrumentAnalysis') &&
  monitor.includes('processAlarm') &&
  monitor.includes('syncActiveLocksFromCloud'));

chk('tidak menentukan ambang skor sendiri',
  !monitor.includes('MIN_SCORE') && !monitor.includes('confluenceScore >'));

chk('posisi jurnal membawa email pemilik (tidak bocor ke akun lain)',
  monitor.includes('toEmail: lock.ownerEmail') &&
  monitor.includes('toEmail: target.toEmail'));

chk('jeda bawaan dalam hitungan detik, bukan menit',
  monitor.includes("envNumber('LIVE_LOCK_TICK_MS', 15000") &&
  monitor.includes("envNumber('LIVE_ALARM_TICK_MS', 15000") &&
  monitor.includes("envNumber('LIVE_SCAN_TICK_MS', 60000"));

chk('putaran tidak menumpuk saat pekerjaan lebih lama dari jeda',
  monitor.includes('if (running[name]) return;'));

chk('mode --once tersedia untuk uji tanpa proses permanen',
  monitor.includes("process.argv.includes('--once')") &&
  monitor.includes('if (!ONCE)'));

chk('cache disimpan saat proses dimatikan',
  monitor.includes("process.on('SIGTERM'") && monitor.includes('saveCache(cache);'));

chk('sentinel mengekspor loadCandles untuk pemantau',
  sentinel.includes('export async function loadCandles(inst)'));

chk('panduan biaya menyebut Oracle Always Free dan kuota Cloudflare aman',
  docs.includes('Oracle Cloud Always Free') &&
  docs.includes('Kuota Cloudflare tidak berubah'));

console.log(`\n=== LIVE MONITOR: ${passed} pass, ${failed} fail ===`);
if (failed > 0) process.exitCode = 1;
