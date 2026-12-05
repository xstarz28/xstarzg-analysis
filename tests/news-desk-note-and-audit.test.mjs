import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const app = read('public/app.js');
const html = read('public/index.html');
const en = (await import('../public/i18n/locales/en.js')).default;
const id = (await import('../public/i18n/locales/id.js')).default;

test('catatan desk harian tampil di atas pilar teknikal & fundamental', () => {
  const desk = html.indexOf('id="deskNoteSection"');
  const tech = html.indexOf('data-i18n="ui.secTech"');
  const macro = html.indexOf('data-i18n="ui.secMacro"');
  assert.ok(desk > -1, 'kartu Morning Desk Note ada di dashboard analisis');
  assert.ok(desk < tech && desk < macro, 'posisi catatan di atas pilar teknikal & fundamental');
  assert.ok(html.includes('id="deskNoteBox"'));
  assert.ok(html.includes('id="newsAccuracyBar"'));
});

test('catatan dirakit dari kalender, bukan angka karangan', () => {
  assert.ok(app.includes('function renderDeskNote()'));
  assert.ok(app.includes('function newsTodayEvents('));
  assert.ok(app.includes('function newsBiasBoard('));
  assert.ok(app.includes('function newsCurrencyBoard('));
  assert.ok(app.includes("timeZone: 'UTC'"), 'stempel waktu UTC (patokan rilis AS/global)');
  assert.ok(!app.includes("timeZone: 'Asia/Jakarta'"), 'tidak ada label WIB di tampilan');
  assert.ok(app.includes('function deskMeasuredSentiment()'));
  assert.ok(app.includes('no invented index'), 'sentimen terukur, bukan indeks eksternal');
  assert.ok(app.includes('getClientInstitutionalEvents(Date.now())'), 'fallback jadwal kalender situs');
});

test('rilis 24 jam terakhir tetap tampil walau sudah lewat belasan jam', () => {
  // Regresi: NFP Jumat 13:30 UTC hilang pada Sabtu pagi karena ambang 12 jam.
  assert.ok(app.includes('now - 24 * 3600e3'), 'jendela hasil rilis 24 jam');
  assert.ok(app.includes("ui.newsUpcoming"), 'pembatas hasil rilis vs agenda berikutnya');
  assert.ok(app.includes('UTC'), 'jam ditampilkan dalam UTC');
});

test('akurasi rilis diukur dari jarak ke prakiraan, bukan sekadar arah', () => {
  assert.ok(app.includes('var relErr = Math.abs(act - fc)'), 'selisih aktual vs prakiraan dihitung');
  assert.ok(app.includes('relErr <= 0.10'), 'hanya selisih ≤10% disebut sesuai konsensus');
  assert.ok(app.includes('relErr >= 0.50'), 'selisih besar disebut deviasi, bukan konfirmasi');
  assert.ok(!app.includes('confirms analyst consensus'), 'klaim konfirmasi berlebihan dihapus');
});

test('tautan investor workspace menuju terminal spot investor', () => {
  const inv = read('public/investor/index.html');
  assert.ok(inv.includes('href="/?mode=investor"'), 'investor → terminal spot investor');
  assert.ok(!inv.includes('Buka terminal trader'), 'label lama tidak tersisa');
  assert.ok(app.includes("deep.get('mode')"), 'terminal membaca parameter mode');
  assert.ok(app.includes("setMode('investor')"), 'mode investor diterapkan dari tautan');
});

test('kelas volatilitas HIGH/MEDIUM/LOW berbeda untuk scalp', () => {
  assert.ok(/HIGH:\s*\{\s*mult:\s*2\.6,\s*guardMin:\s*15\s*\}/.test(app));
  assert.ok(/MEDIUM:\s*\{\s*mult:\s*1\.5,\s*guardMin:\s*10\s*\}/.test(app));
  assert.ok(/LOW:\s*\{\s*mult:\s*0\.8,\s*guardMin:\s*5\s*\}/.test(app));
  assert.ok(app.includes('newsVolRule(ev.impact)'));
});

test('audit prakiraan memakai angka rilis resmi & hasil nyata instrumen', () => {
  assert.ok(app.includes('function newsAccuracySummary('));
  assert.ok(app.includes('function newsRealizedCheck('));
  assert.ok(app.includes('newsRealizedCheck(ev, state.symbol)'));
  assert.ok(app.includes('releasedNoActual: isDone && act == null'));
  assert.ok(app.includes("T('ui.newsReleasedNoActual'"));
  assert.ok(app.includes("T('ui.newsAccuracyHead'"));
  assert.ok(app.includes("T('ui.newsPostHead'") && app.includes("T('ui.newsPreHead'"));
});

test('hasil nyata tidak diklaim dari event LOW atau reaksi terlalu dini', () => {
  assert.ok(app.includes("if (String(ev.impact || '').toUpperCase() === 'LOW') return null;"));
  assert.ok(app.includes('if (Date.now() - ev.ts < 60 * 60e3) return null;'));
  assert.ok(app.includes("T('ui.deskMoveEst'"));
  assert.ok(app.includes('ev.ts <= now || ev.ts > until'), 'konsensus hanya dari agenda yang belum rilis');
});

test('catatan menjadi konteks fundamental pilar Katalis Terdekat', () => {
  assert.ok(app.includes('function deskCatalystValue('));
  assert.ok(app.includes("deskCatalystValue(state.symbol, fc.upcomingCatalyst)"));
  assert.ok(app.includes("deskCatalystNote(state.symbol, fc.macroDriver)"));
  assert.ok(app.includes('try { renderDeskNote(); } catch (e) {}'));
});

test('kunci i18n catatan desk tersedia dalam English & Indonesia', () => {
  const keys = ['deskTitle', 'deskSub', 'deskAgenda', 'deskConsensus', 'deskVol', 'deskSentiment',
    'deskAudit', 'deskAuditLine', 'deskEngineLine', 'deskRefresh', 'deskOpenCal',
    'newsReleasedNoActual', 'newsAccuracyHead', 'newsVolTag', 'newsRealizedHead',
    'newsPreHead', 'newsPostHead', 'deskMoveEst'];
  for (const k of keys) {
    assert.equal(typeof en.ui[k], 'string', 'en.ui.' + k);
    assert.equal(typeof id.ui[k], 'string', 'id.ui.' + k);
  }
  assert.ok(id.ui.deskTitle.includes('Catatan'), 'versi Indonesia tersedia');
  assert.ok(!/Bahasa|Indonesia/.test(en.ui.deskEngineLine), 'English tidak bocor istilah Indonesia');
});
