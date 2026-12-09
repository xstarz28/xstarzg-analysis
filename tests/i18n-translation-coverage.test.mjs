// tests/i18n-translation-coverage.test.mjs
// Penjaga terjemahan: panel keputusan (verdict + gerbang) tidak boleh kembali
// menjadi teks Inggris di locale non-Inggris, dan locale Indonesia tidak boleh
// menyisakan teks Inggris pada kunci yang dipakai di layar utama.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localeDir = path.join(__dirname, '..', 'public/i18n/locales');
const dicts = {};
for (const file of fs.readdirSync(localeDir).filter(f => f.endsWith('.js'))) {
  dicts[file.replace('.js', '')] = (await import(path.join(localeDir, file))).default;
}

const flat = (obj, prefix = '', out = {}) => {
  for (const key in obj) {
    const value = obj[key];
    if (value && typeof value === 'object') flat(value, prefix + key + '.', out);
    else out[prefix + key] = value;
  }
  return out;
};

const en = flat(dicts.en.ui || {});
const VERDICT_KEYS = [
  'verdictWait', 'verdictOrder', 'verdictLocked', 'verdictReleased',
  'verdictDone', 'verdictNoFeed', 'eGateCandidate', 'eLockedNoAdd'
];

let passed = 0;
let failed = 0;
function chk(name, condition) {
  if (condition) { console.log(`  ✅ PASS: ${name}`); passed++; }
  else { console.error(`  ❌ FAIL: ${name}`); failed++; }
}

console.log('=== I18N TRANSLATION COVERAGE ===\n');

for (const code of Object.keys(dicts)) {
  if (code === 'en') continue;
  const dict = flat(dicts[code].ui || {});
  const untranslated = VERDICT_KEYS.filter(k => en[k] && dict[k] === en[k]);
  chk(`${code}: panel keputusan diterjemahkan (${VERDICT_KEYS.length - untranslated.length}/${VERDICT_KEYS.length})`,
    untranslated.length === 0);
}

/* Placeholder wajib utuh: kalau hilang, kalimat tampil dengan {why} mentah. */
const placeholders = {
  verdictWait: ['{why}'], verdictOrder: ['{dir}', '{entry}', '{sl}', '{tp1}', '{rr}'],
  verdictLocked: ['{tf}', '{dir}', '{score}', '{wr}', '{now}'],
  verdictReleased: ['{status}', '{tf}', '{dir}', '{entry}', '{sl}', '{tp1}'],
  eGateCandidate: ['{tf}', '{dir}', '{s}']
};
let brokenPlaceholders = [];
for (const code of Object.keys(dicts)) {
  if (code === 'en') continue;
  const dict = flat(dicts[code].ui || {});
  for (const [key, tokens] of Object.entries(placeholders)) {
    const value = String(dict[key] || '');
    for (const token of tokens) {
      if (!value.includes(token)) brokenPlaceholders.push(`${code}.${key} kehilangan ${token}`);
    }
  }
}
chk('semua placeholder {..} tetap ada di setiap bahasa', brokenPlaceholders.length === 0);
if (brokenPlaceholders.length) console.error('   ' + brokenPlaceholders.slice(0, 10).join('\n   '));

/* Locale Indonesia: kunci yang dipakai di layar utama tidak boleh masih Inggris. */
const html = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'public/app.js'), 'utf8');
const used = new Set();
for (const m of html.matchAll(/data-i18n(?:-title|-html)?="ui\.([A-Za-z0-9_]+)"/g)) used.add(m[1]);
for (const m of app.matchAll(/T\('ui\.([A-Za-z0-9_]+)'/g)) used.add(m[1]);
const idDict = flat(dicts.id.ui || {});
/* Istilah dagang yang memang dipakai apa adanya dalam Bahasa Indonesia.
   Bukan terjemahan yang terlewat: "Entry", "Margin", "FOREX", nama indikator. */
const ID_SAME_BY_DESIGN = new Set([
  'modeTrader', 'btnUpgradeVip', 'ctArea', 'lblTP1', 'lblTP2', 'calcMargin', 'nfFx',
  'ePnVpvr', 'ePnTpo', 'ePnFvg', 'ePnPivot', 'ePnBb', 'eFeedLive', 'jnlEntry', 'cEntry', 'cPrem'
]);
const idGap = [...used].filter(k => en[k] && /[a-zA-Z]{3}/.test(en[k]) && idDict[k] === en[k] && !ID_SAME_BY_DESIGN.has(k));
chk(`id: tidak ada teks Inggris tersisa di layar utama (${idGap.length} tersisa)`, idGap.length === 0);
if (idGap.length) console.error('   ' + idGap.slice(0, 12).join(', '));

console.log(`\n=== I18N COVERAGE: ${passed} pass, ${failed} fail ===`);
if (failed > 0) process.exitCode = 1;
