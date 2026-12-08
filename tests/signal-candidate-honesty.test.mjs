import assert from 'node:assert';
import fs from 'node:fs';
import test from 'node:test';

const app = fs.readFileSync('public/app.js', 'utf8');
const sentinel = fs.readFileSync('scripts/market-sentinel.mjs', 'utf8');

test('kandidat sinyal tanpa kunci tidak dilabeli TERKUNCI/permanen', () => {
  assert.ok(app.includes("} else if (a.signalEligible) {"), 'harus ada cabang kandidat terpisah');
  assert.ok(app.includes("'ui.eGateCandidate'"), 'kandidat memakai pesan sendiri');
  assert.ok(app.includes('belum terbit & belum terkunci'), 'pesan kandidat menyebut belum terbit');
});

test('label terkunci hanya untuk sinyal yang benar-benar punya lock', () => {
  const gateStart = app.indexOf('function gateBlockHtml');
  const gateEnd = app.indexOf('function ', gateStart + 10);
  const gate = app.slice(gateStart, gateEnd);
  assert.ok(/if \(a\.lockedSignal\) \{/.test(gate), 'cabang lock memeriksa a.lockedSignal saja');
  assert.ok(!/if \(a\.lockedSignal \|\| a\.signalEligible\) \{\s*var dTxt/.test(gate), 'label lock tidak boleh dipakai kandidat');
});

test('alarm level menilai ulang setup M5 saat level tersentuh', () => {
  assert.ok(sentinel.includes('const setupLive ='), 'alarm menilai kelayakan setup terkini');
  assert.ok(sentinel.includes('Setup M5 sudah GUGUR'), 'alarm menyatakan setup gugur bila skor turun');
  assert.ok(sentinel.includes('JANGAN entry'), 'alarm melarang entry saat setup gugur');
});

test('banner aksi order hanya untuk sinyal yang sudah terbit', () => {
  const verdictStart = app.indexOf('function renderSetupVerdict');
  const verdictEnd = app.indexOf('function renderPanels', verdictStart);
  const verdict = app.slice(verdictStart, verdictEnd);
  assert.ok(verdict.includes('a.signalConfirmed === true'), 'ACTION wajib menuntut sinyal terbit (lock/dua siklus)');
  const orderAt = verdict.indexOf("'ui.verdictOrder'");
  const confirmedAt = verdict.indexOf('a.signalConfirmed === true');
  assert.ok(confirmedAt > -1 && confirmedAt < orderAt, 'penjaga konfirmasi harus mendahului cabang order');
  assert.ok(verdict.includes("'ui.eGateCandidate'"), 'kandidat memakai banner sendiri');
});

test('siklus konfirmasi sinyal bertahan saat layar di-refresh', () => {
  assert.ok(app.includes("var SIGNAL_WATCH_KEY = 'xs_sigwatch_v1';"), 'watch disimpan di sessionStorage');
  assert.ok(app.includes('loadSignalPublishWatch()') && app.includes('saveSignalPublishWatch()'));
});

test('alarm ponsel tidak berbunyi untuk bacaan yang belum terbit', () => {
  const start = app.indexOf('function checkSignalAlarm');
  const end = app.indexOf('function toggleSignalAlarm', start) > start ? app.indexOf('function toggleSignalAlarm', start) : start + 12000;
  const alarm = app.slice(start, end);
  assert.ok(alarm.includes("if (String(tf).toUpperCase() !== 'M5') return;"), 'alarm hanya di TF eksekusi M5');
  assert.ok(alarm.includes('if (analysis.signalConfirmed !== true) return;'), 'alarm menuntut sinyal sudah terbit');
  assert.ok(alarm.includes('if (analysis.signalJustPublished !== true) return;'), 'alarm hanya di siklus penerbitan, bukan tiap candle');
});

test('terjemahan kandidat tersedia di locale id dan en', async () => {
  const id = (await import('../public/i18n/locales/id.js')).default;
  const en = (await import('../public/i18n/locales/en.js')).default;
  assert.ok(id.ui.eGateCandidate.includes('KANDIDAT SINYAL'));
  assert.ok(en.ui.eGateCandidate.includes('SIGNAL CANDIDATE'));
});
