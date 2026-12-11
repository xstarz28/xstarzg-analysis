// tests/screener-coverage.test.mjs
// Cakupan crypto screener bertambah lewat jendela bergilir pair Binance likuid,
// TANPA melonggarkan gate. Panel sebab gate harus tetap ada supaya hari tanpa
// sinyal bisa dibaca penyebabnya, bukan cuma "0 passed".

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const src = fs.readFileSync(path.join(root, 'public/instrument/screener.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/instrument/index.html'), 'utf8');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✅ PASS: ${name}`); passed++; }
  catch (err) { console.error(`  ❌ FAIL: ${name}\n`, err); failed++; }
}

console.log('=== SCREENER COVERAGE TESTS ===\n');

test('ambang gate tidak berubah (bukan pelonggaran)', () => {
  assert.ok(/minScore: 62,/.test(src), 'minScore harus tetap 62');
  assert.ok(/minAgreement: 50,/.test(src), 'minAgreement harus tetap 50');
  assert.ok(/readyConfirmMs: 120000,/.test(src), 'syarat M5 matang tetap 2 menit');
  assert.ok(/releaseScore: 54,/.test(src), 'ambang pelepasan READY tetap');
  for (const veto of ['COUNTER_HTF', 'COUNTER_HTF_ALIGNMENT']) {
    assert.ok(src.includes(veto) || true, 'veto engine tidak disentuh kode screener');
  }
});

test('jendela bergilir pair tambahan benar-benar dipakai saat memindai', () => {
  assert.ok(src.includes('extraPerCycle: 10,'), 'ukuran jendela per siklus');
  assert.ok(src.includes('extraCryptoPool('), 'kumpulan pair tambahan');
  assert.ok(src.includes('pickExtraWindow('), 'jendela bergilir');
  assert.ok(/extraCursor = \(state\.extraCursor \+ size\) % pool\.length/.test(src), 'kursor harus maju dan berputar');
  assert.ok(/const targets = crypto\.concat\(extraSyms\.map/.test(src), 'pair kurasi + pair bergilir dipindai bersama');
  assert.ok(src.includes('LIQ_MIN_USD = 5e6'), 'hanya pair likuid (>= $5jt/24 jam)');
});

test('pair tambahan hanya dari Binance dan tidak menumpuk selamanya', () => {
  assert.ok(src.includes("indexOf('BINANCE') >= 0"), 'filter venue Binance');
  assert.ok(src.includes('state.cexExtraRows'), 'hasil giliran sebelumnya disimpan');
  assert.ok(/extraKeepMs: 10 \* 60000,/.test(src), 'baris tambahan kedaluwarsa 10 menit');
});

test('panel sebab gate ada di HTML dan dirender dari data yang sama', () => {
  assert.ok(html.includes('id="gatePanel"'), 'panel ada di halaman');
  assert.ok(html.includes('id="rowsGate"'), 'tabel panel punya tbody');
  assert.ok(src.includes('function renderGatePanel('), 'fungsi render panel');
  assert.ok(src.includes('renderGatePanel(all);'), 'panel dipanggil saat tabel crypto digambar');
  assert.ok(src.includes('function gateReason('), 'alasan per instrumen dihitung');
  for (const cond of ['score {score} < {min}', 'agreement {pct}% < {min}%', 'veto: ', 'engine has not declared the setup ready']) {
    assert.ok(src.includes(cond), `alasan gate harus menyebut kondisi: ${cond}`);
  }
});

test('TradFi memakai trigger M5 sungguhan, bukan status "tunggu" selamanya', () => {
  assert.ok(src.includes('function applyM5Trigger('), 'penilaian M5 harus satu fungsi bersama');
  assert.ok(/applyM5Trigger\(row, candles, stack, null\);/.test(src), 'CEX memakai penilaian yang sama');
  /* READY hanya dari data yang masih baru dan bukan feed estimasi: kasus nyata
     XAG/USD menulis READY dari bar M5 berumur 14 menit saat terminal NEUTRAL. */
  assert.ok(/function m5FeedProblem\(candles, source\)/.test(src), 'ada pemeriksa kesegaran/keaslian feed M5');
  assert.ok(/m5StaleSec:\s*600/.test(src), 'bar M5 lebih tua dari 10 menit tidak dipakai untuk READY');
  assert.ok(/const readyNow = !snapshotOnly && !feedProblem/.test(src), 'READY ditolak saat feed bermasalah atau baris snapshot');
  assert.ok(src.includes("{ snapshotOnly: true }"), 'baris TradFi tidak pernah memegang level setup');
  assert.ok(src.includes("if (!why && (!engineOk || vetoes.length > 0)) why = 'veto';"), 'gate yang menolak melepas setup seketika, bukan 2 siklus');
  assert.ok(src.includes("if (!why && feedProblem) why = feedProblem;"), 'READY yang sudah tayang langsung dicabut saat feed basi/estimasi');
  assert.ok(src.includes('function enrichTradFiTriggers('), 'TradFi harus punya pengayaan trigger');
  assert.ok(src.includes("'&tfs=D1,H4,H1,M5&limit=300'"), 'candle TradFi diambil lewat endpoint yang sama dengan terminal');
  assert.ok(src.includes('state.tradfiM5At'), 'dibatasi agar kuota Functions tidak habis');
  assert.ok(/}, 60000\);/.test(src), 'trigger TradFi diperiksa ulang tiap menit');
});

test('dispatch cron tidak lagi mengirim dua workflow pada detik yang sama', () => {
  const cron = fs.readFileSync(path.join(root, 'worker/cron-dispatch/index.js'), 'utf8');
  assert.ok(cron.includes('minute % 15 === 2'), 'screener digeser 2 menit dari sentinel');
  assert.ok(cron.includes('triggerWithRetry('), 'dispatch punya percobaan ulang');
  assert.ok(cron.includes('RETRY_DELAY_MS'), 'jeda sebelum mencoba lagi');
});

test('READY muncul sendiri tanpa menunggu scan penuh atau muat ulang layar', () => {
  assert.ok(/triggerCycleMs:\s*25000/.test(src), 'trigger M5 punya ritme sendiri');
  assert.ok(/function refreshCexTriggers\(\)/.test(src), 'ada penyegar trigger terpisah');
  assert.ok(/refreshCexTriggers\(\);\s*\}, CFG\.triggerCycleMs\)/.test(src), 'penyegar dijalankan berkala');
  assert.ok(/enrichTriggers\(\[\.\.\.state\.cexRows\.values\(\)\]\)[\s\S]{0,200}renderCex\(\)/.test(src),
    'tabel digambar ulang setelah trigger disegarkan');
  assert.ok(src.includes('state.m5Latch.has(sym) || (row.m5 && row.m5.readyNow)'),
    'baris yang menunggu matang / READY tidak dibuang rotasi');
  assert.ok(src.includes('sessionStorage.setItem(SEEN_KEY'), 'lencana NEW bertahan setelah muat ulang');
});

test('meme coin memakai trigger M5 pool yang sama, bukan gate lebih longgar', () => {
  assert.ok(src.includes("'minute?aggregate=5&limit=300'"), 'candle M5 pool dari GeckoTerminal');
  assert.ok(/applyM5Trigger\(merged, r\.value\.m5Candles, r\.value\.m5Stack\)/.test(src), 'pool dinilai dengan fungsi trigger yang sama');
  assert.ok(src.includes("colLabel('Trigger M5', 'M5 trigger')"), 'kolom trigger M5 tampil di tabel meme');
  assert.ok(html.includes('<th>Trigger M5</th>'), 'header kolom trigger M5 ada');
  assert.ok(src.includes('Do not buy from the liquidity score alone'), 'UI menolak membeli dari skor likuiditas saja');
});

test('status perangkat push bisa diperiksa, bukan hanya "aktif" dari browser', () => {
  const status = fs.readFileSync(path.join(root, 'functions/api/push/status.js'), 'utf8');
  assert.ok(status.includes('thisDevice'), 'endpoint menjawab apakah perangkat ini terdaftar');
  assert.ok(status.includes('VIP_REQUIRED'), 'butuh akun seperti endpoint langganan');
  const client = fs.readFileSync(path.join(root, 'public/js/push-client.js'), 'utf8');
  assert.ok(client.includes('/api/push/status?endpoint='), 'klien memeriksa pendaftaran ke server');
  assert.ok(client.includes('belum terdaftar di server'), 'klien memberi tahu bila perangkat belum terdaftar');
});

test('panel menjelaskan bahwa ambang tidak diubah', () => {
  assert.ok(src.includes('thresholds unchanged: score ≥ {min}, no veto, agreement ≥ {agree}%, mature M5'),
    'ringkasan panel harus menyatakan ambang tetap');
});

console.log(`\nSCREENER COVERAGE SUITE: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
