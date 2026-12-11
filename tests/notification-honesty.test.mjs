/* ============================================================================
   TES KEHJUJURAN NOTIFIKASI & ANTI-SPINNER
   ----------------------------------------------------------------------------
   Dua keluhan nyata yang diuji di sini:

   1. Pengingat berita ditandai "sudah dikirim" walau tidak satu pun kanal
      berhasil, sehingga agenda tidak pernah dicoba lagi dan pengguna baru
      melihat statusnya "done" saat membuka aplikasi.
   2. Spinner grafik bisa berputar selamanya ketika analisis berhenti lebih awal
      tanpa menyentuh status chart — terjadi saat masuk dari scanner.

   Tes membaca sumber, bukan menebak perilaku: setiap penanda yang hilang akan
   menggagalkan build, bukan menunggu laporan pengguna.
   ========================================================================== */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const sentinel = fs.readFileSync(path.join(root, 'scripts/market-sentinel.mjs'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github/workflows/market-sentinel.yml'), 'utf8');

test('pengingat news hanya ditandai terkirim kalau ada kanal yang berhasil', () => {
  /* NEWS HANYA LEWAT WEB PUSH (APK/HP). Telegram tidak dipakai untuk news.
     Penanda terkirim sah hanya bila push benar-benar sampai ke minimal satu
     perangkat, dan tetap hanya ditulis sekali per event. */
  assert.match(sentinel, /const delivered = !!\(result && result\.ok\);/,
    'penanda sah hanya bila Web Push berhasil');
  /* Pengirim push tidak boleh menjawab ok:true saat tidak ada perangkat:
     dulu itu membuat news ditandai terkirim padahal HP tidak menerima apa pun. */
  const pushSend = fs.readFileSync(path.join(root, 'scripts/push-send.mjs'), 'utf8');
  assert.match(pushSend, /skipped: 'NO_DEVICES'/, 'tanpa perangkat harus dianggap belum terkirim');
  assert.ok(!/return \{ ok: true, sent: 0, total: 0 \}/.test(pushSend),
    'tidak boleh ada ok:true palsu saat daftar perangkat kosong');
  assert.match(sentinel, /if \(delivered\) cache\.newsNotified\[item\.key\] = now;/,
    'penandaan wajib bergantung pada hasil pengiriman');
  assert.ok(!/^\s*cache\.newsNotified\[item\.key\] = now;$/m.test(sentinel),
    'penandaan tanpa syarat yang lama tidak boleh kembali');
  assert.ok(sentinel.includes('dicoba lagi putaran berikutnya'),
    'kegagalan harus dinyatakan akan diulang');
});

test('spinner chart tidak bisa berputar selamanya', () => {
  assert.ok(app.includes('function armChartLoadingWatchdog'), 'ada pengawas loading');
  assert.ok(app.includes('}, 15000);'), 'batas waktu 15 detik');
  assert.ok(app.includes('armChartLoadingWatchdog(mySeq);'), 'pengawas dipasang tiap analisis');
  assert.ok(app.includes('clearChartLoadingWatchdog();'), 'pengawas dilepas saat status berubah');
  assert.ok(app.includes("setChartStatus('error'"), 'kegagalan ditampilkan sebagai error yang bisa dicoba lagi');
});

test('workflow menyebut sebab notifikasi tidak terkirim di ringkasan run', () => {
  assert.ok(workflow.includes('Diagnosa kanal notifikasi'), 'ada langkah diagnosa');
  assert.ok(workflow.includes('/api/push/subscriptions'), 'memeriksa daftar perangkat');
  assert.ok(workflow.includes('SENTINEL_SECRET di GitHub tidak cocok'), 'menyebut ketidakcocokan kunci');
  assert.ok(workflow.includes('VapidPkHashMismatch'), 'menyebut ketidakcocokan VAPID');
  assert.ok(!/echo\s+\$VAPID_PRIVATE_KEY/.test(workflow), 'kunci privat tidak boleh dicetak');
});
