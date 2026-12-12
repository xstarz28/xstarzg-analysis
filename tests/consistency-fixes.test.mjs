// tests/consistency-fixes.test.mjs
// Regresi untuk keluhan nyata pengguna:
//  1. daftar instrumen di HP berisi ribuan pair bursa (pemilihan berat),
//  2. angka skor/Entry/SL/TP muncul lalu hilang dalam beberapa detik,
//  3. panel berbahasa Inggris disisipi potongan Bahasa Indonesia,
//  4. satu permintaan analisis bisa berjalan puluhan detik karena bursa dicoba
//     satu per satu.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const app = read('public/app.js');
const apiJs = read('public/js/api.js');
const analyze = read('functions/api/market/analyze.js');

let passed = 0;
let failed = 0;
function chk(name, condition) {
  if (condition) { console.log(`  ✅ PASS: ${name}`); passed++; }
  else { console.error(`  ❌ FAIL: ${name}`); failed++; }
}

console.log('=== CONSISTENCY FIXES ===\n');

chk('dropdown hanya memuat pair bursa saat pengguna mencari',
  /var searching = !!q;/.test(app) && /if \(!searching && inst\.isDynamic\) continue;/.test(app));

chk('pair bursa ditandai isDynamic saat didaftarkan',
  /isDynamic: true,/.test(app) && /isDynamic: true,/.test(apiJs));

chk('bacaan sah terakhir disimpan per simbol+TF',
  /xs_lastlevels_v1/.test(app) && /function effectiveLevelsCore\(/.test(app) &&
  /a\.levelsStaleAt = prev\.at;/.test(app));

chk('angka lama hanya dipakai bila arah sama',
  /var dirOk = !a\.direction \|\| a\.direction === 'NEUTRAL' \|\| a\.direction === prev\.dir;/.test(app));

chk('bacaan lama ditandai jelas, bukan order baru',
  /last valid reading/.test(app) && /bacaan terakhir yang sah/.test(app));

chk('teks pendek ikut bahasa aktif (bukan selalu Indonesia)',
  /function langIsId\(\)/.test(app) && /'above entry' : 'below entry'/.test(app) &&
  /'MISSED \(price ran before the limit filled\)'/.test(app));

chk('sumber candle crypto dicoba bersamaan dengan batas waktu',
  /function firstValidCandles\(promises, capMs\)/.test(analyze) &&
  /async function fetchCryptoCandlesFast\(s, tf\)/.test(analyze) &&
  /firstValidCandles\(\[\s*bin,\s*fetchBybitCandles/.test(analyze));

chk('urutan sumber lama (satu per satu) sudah tidak dipakai',
  !/fetchBinanceCandles\(s, tf\);\n    if \(binData\) return binData;/.test(analyze));

chk('ticker macet tidak menahan seluruh analisis (NI/USD dulu kosong)',
  /async function fetchWithTimeout\(url, opts, ms\)/.test(analyze) &&
  /fetchWithTimeout\('https:\/\/scanner\.tradingview\.com/.test(analyze) &&
  /Promise\.race\(\[\s*fetchSynchronizedMarketCandles/.test(analyze) &&
  /\}, 9000\)\)/.test(analyze));

console.log(`\n=== CONSISTENCY FIXES: ${passed} pass, ${failed} fail ===`);
if (failed > 0) process.exitCode = 1;

chk('logam industri LME (NI/SN/AL/LI) tidak diperlakukan sebagai forex',
  /\^\(XAU\|XAG\|XPT\|XPD\|XCU\|HG\|NI\|SN\|AL\|LI\)\\\[\//.test(app));
