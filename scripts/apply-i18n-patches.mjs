// scripts/apply-i18n-patches.mjs
// Tulis terjemahan dari scripts/i18n-patches/*.json ke berkas locale.
// Setiap nilai diganti pada barisnya sendiri (format locale: satu nilai per
// baris), jadi tidak ada berkas yang dirapikan ulang dan diff tetap kecil.
// Pakai: node scripts/apply-i18n-patches.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const patchDir = path.join(root, 'scripts/i18n-patches');
const localeDir = path.join(root, 'public/i18n/locales');
const CHECK = process.argv.includes('--check');

const patches = {};
for (const file of fs.readdirSync(patchDir).filter(f => f.endsWith('.json'))) {
  const data = JSON.parse(fs.readFileSync(path.join(patchDir, file), 'utf8'));
  for (const [locale, entries] of Object.entries(data)) {
    patches[locale] = Object.assign(patches[locale] || {}, entries);
  }
}

let totalApplied = 0;
let missing = 0;
for (const [locale, entries] of Object.entries(patches)) {
  const file = path.join(localeDir, `${locale}.js`);
  if (!fs.existsSync(file)) {
    console.error(`✖ locale tidak ditemukan: ${locale}`);
    process.exitCode = 1;
    continue;
  }
  let text = fs.readFileSync(file, 'utf8');
  let applied = 0;
  for (const [key, value] of Object.entries(entries)) {
    const pattern = new RegExp(`("${key}"\\s*:\\s*)"(?:[^"\\\\]|\\\\.)*"`);
    if (!pattern.test(text)) {
      console.error(`✖ ${locale}: kunci "${key}" tidak ada`);
      missing++;
      continue;
    }
    text = text.replace(pattern, (_, head) => head + JSON.stringify(String(value)));
    applied++;
  }
  if (!CHECK) fs.writeFileSync(file, text, 'utf8');
  totalApplied += applied;
  console.log(`${CHECK ? 'cek' : 'tulis'} ${locale}: ${applied} kunci`);
}

if (missing > 0) {
  console.error(`✖ ${missing} kunci tidak ditemukan`);
  process.exitCode = 1;
} else {
  console.log(`✅ selesai: ${totalApplied} nilai terjemahan (${CHECK ? 'mode cek, tidak menulis' : 'ditulis'})`);
}
