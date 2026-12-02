// Audit i18n: keyset seragam, placeholder utuh, dan tidak ada kata yang hanya
// ada di bahasa Indonesia yang bocor ke locale lain (mis. ms/id tercampur).
// Jalankan: node scripts/check-i18n-coverage.mjs
import fs from 'node:fs';
import path from 'node:path';

const dir = path.join(process.cwd(), 'public/i18n/locales');
const langs = fs.readdirSync(dir).filter(f => f.endsWith('.js')).map(f => f.replace(/\.js$/, '')).sort();

const flat = (obj, prefix = '') => {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') Object.assign(out, flat(v, key));
    else out[key] = String(v);
  }
  return out;
};

const dicts = {};
for (const l of langs) dicts[l] = flat((await import(path.join(dir, `${l}.js`))).default);

const en = dicts.en;
const enKeys = Object.keys(en).sort();
const tokens = s => (s.match(/\{[a-zA-Z0-9_]+\}/g) || []).sort().join(',');

// Kata yang hanya dipakai bahasa Indonesia (bukan Melayu/Inggris/locale lain).
// Catatan: kata seperti "sinyal" (Turki) atau "terisi" (Melayu) sengaja tidak
// dipakai sebagai penanda karena juga sah di locale lain.
const ID_ONLY = /\b(bisa|posisi|ukuran|perangkat|karena|sembarang|telanjur|kedaluwarsa|likuidasi|rahasia|akun|uang|dimuat|diperbarui)\b/i;

/* Grup "page." = teks pemasaran (FAQ, tombol risiko, footer legal). Saat ini
   hanya id + en yang diterjemahkan penuh; 18 locale lain memakai fallback
   English lewat t(). Grup ini dikecualikan dari syarat keyset seragam supaya
   tidak ada teks Indonesia yang bocor ke UI berbahasa lain, dan checker tetap
   ketat untuk seluruh kunci UI. */
const fallbackOnly = k => k.startsWith('page.');
const enKeysStrict = enKeys.filter(k => !fallbackOnly(k));
const problems = [];
for (const l of langs) {
  const d = dicts[l];
  const keys = Object.keys(d).sort();
  const strictKeys = keys.filter(k => !fallbackOnly(k));
  if (strictKeys.length !== enKeysStrict.length || strictKeys.some((k, i) => k !== enKeysStrict[i])) {
    const missing = enKeysStrict.filter(k => !(k in d));
    const extra = strictKeys.filter(k => !(k in en));
    problems.push(`${l}: keyset tidak seragam (total ${keys.length}, kurang ${missing.length}, lebih ${extra.length})`);
  }
  if (l === 'id') continue;
  for (const k of keys) {
    if (!(k in en)) continue;
    if (tokens(d[k]) !== tokens(en[k])) {
      problems.push(`${l}: placeholder beda pada ${k}`);
      continue;
    }
    const m = d[k].match(ID_ONLY);
    if (m) problems.push(`${l}: kata Indonesia "${m[0]}" pada ${k} — "${d[k].slice(0, 100)}"`);
  }
}

const uiCount = Object.keys(en).filter(k => k.startsWith('ui.')).length;
console.log(`locale: ${langs.length} (${langs.join(', ')})`);
const pageKeys = enKeys.filter(fallbackOnly).length;
console.log(`kunci total: ${enKeys.length} | kunci ui: ${uiCount} | kunci page (fallback English): ${pageKeys}`);
console.log(problems.length
  ? `MASALAH (${problems.length}):\n${problems.slice(0, 40).join('\n')}`
  : 'OK: keyset seragam, placeholder utuh, tidak ada kata Indonesia di locale non-id.');
