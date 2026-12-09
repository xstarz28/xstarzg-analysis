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
const liveWorkflow = read('.github/workflows/live-monitor.yml');
const sentinelWorkflow = read('.github/workflows/market-sentinel.yml');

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

chk('workflow pemantau hidup lama (5 jam 45 menit) dan tidak tumpang tindih',
  /timeout-minutes: 355/.test(liveWorkflow) &&
  /concurrency:\s*\n\s*group: xstarzg-live-monitor/.test(liveWorkflow) &&
  /cancel-in-progress: false/.test(liveWorkflow) &&
  /LIVE_RUN_FOR_MS: '20700000'/.test(liveWorkflow));

chk('pemantau berhenti sendiri sebelum batas job',
  monitor.includes("envNumber('LIVE_RUN_FOR_MS'") && monitor.includes("shutdown('RUN_FOR_MS')"));

chk('sentinel 5 menit dilewati saat pemantau detik hidup (anti pesan dobel)',
  /id: guard/.test(sentinelWorkflow) &&
  /actions\/workflows\/live-monitor\.yml\/runs\?per_page=10/.test(sentinelWorkflow) &&
  /'in_progress','queued'/.test(sentinelWorkflow) &&
  (sentinelWorkflow.match(/if: steps\.guard\.outputs\.skip != 'true'/g) || []).length >= 5);

chk('sentinel menyalakan pemantau detik bila ia mati (penjadwal GitHub tidak bisa diandalkan)',
  /gh workflow run live-monitor\.yml/.test(sentinelWorkflow) &&
  /actions: write/.test(sentinelWorkflow));

chk('panduan menyebut jalur tanpa kartu (GitHub Actions)',
  docs.includes('GitHub Actions') && docs.includes('tanpa kartu'));

console.log(`\n=== LIVE MONITOR: ${passed} pass, ${failed} fail ===`);
if (failed > 0) process.exitCode = 1;
