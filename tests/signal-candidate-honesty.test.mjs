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

test('terjemahan kandidat tersedia di locale id dan en', async () => {
  const id = (await import('../public/i18n/locales/id.js')).default;
  const en = (await import('../public/i18n/locales/en.js')).default;
  assert.ok(id.ui.eGateCandidate.includes('KANDIDAT SINYAL'));
  assert.ok(en.ui.eGateCandidate.includes('SIGNAL CANDIDATE'));
});
