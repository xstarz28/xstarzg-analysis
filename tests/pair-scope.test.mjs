// tests/pair-scope.test.mjs
// Regresi untuk keluhan "bot mengirim SOL/BTC/ETH saat saya tidur": sinyal
// pemindaian pasar hanya boleh sampai ke penerima yang membuka pair itu.
// Aturan cakupan ada di functions/lib/pair-scope.js dan dipakai endpoint,
// sentinel, dan pengumuman jurnal.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parsePairs,
  pairMatches,
  addPair,
  removePair,
  serialisePairs,
  normaliseSymbol,
  MAX_FOLLOWED_PAIRS
} from '../functions/lib/pair-scope.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const sentinelSrc = read('scripts/market-sentinel.mjs');
const journalSrc = read('functions/api/market/journal-sync.js');
const subscribersSrc = read('functions/api/notify/telegram-subscribers.js');
const linkSrc = read('functions/api/notify/telegram-link.js');
const appSrc = read('public/app.js');
const html = read('public/index.html');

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

console.log('=== PAIR SCOPE TESTS ===\n');

/* ---------- 1. Aturan dasar ---------- */
chk('daftar kosong berarti TIDAK mengikuti pair mana pun',
  parsePairs('').length === 0 && pairMatches('', 'BTC/USDT') === false);
chk('daftar berisi symbol cocok tanpa peduli huruf besar/kecil',
  pairMatches('BTC/USDT,XAU/USD', 'btc/usdt') === true &&
  pairMatches('BTC/USDT', 'XAU/USD') === false);
chk('tanda * berarti semua pair', pairMatches('*', 'EUR/USD') === true);
chk('symbol aneh ditolak', normaliseSymbol('') === '' && normaliseSymbol('<script>') === '');
chk('duplikat dibuang dan urutan dipertahankan',
  serialisePairs(['BTC/USDT', 'btc/usdt', 'XAU/USD']) === 'BTC/USDT,XAU/USD');
chk('daftar dibatasi supaya baris D1 tidak membengkak',
  addPair(Array.from({ length: MAX_FOLLOWED_PAIRS }, (_, i) => 'P' + i + '/USDT'), 'NEW/USDT').length === MAX_FOLLOWED_PAIRS);
chk('menghapus pair mengembalikan daftar tanpa symbol itu',
  serialisePairs(removePair('BTC/USDT,XAU/USD', 'btc/usdt')) === 'XAU/USD');
chk('pengguna yang memilih semua pair tidak bisa ditambah lagi',
  serialisePairs(addPair('*', 'BTC/USDT')) === '*');

/* ---------- 2. Pemakaian di jalur pengiriman ---------- */
chk('sentinel menyaring penerima untuk sinyal pemindaian',
  sentinelSrc.includes('pairMatches(rec.pairs, symbol)') &&
  sentinelSrc.includes("if (scope === 'scan')"));
chk('sentinel menandai setiap pesan analisis dengan scope + symbol',
  sentinelSrc.includes("scope: payload.scope || 'scan'") &&
  sentinelSrc.includes('symbol: payload.symbol || sym'));
chk('endpoint subscriber mengirim daftar pair',
  subscribersSrc.includes('pairs: parsePairs(s.pairs)'));
chk('pengumuman entry sinyal bot disaring per pair',
  journalSrc.includes('telegramTargetsFor(env, lock && lock.symbol, lock && lock.ownerEmail)') &&
  journalSrc.includes('pairMatches(parsePairs(row.pairs), symbol)'));
chk('endpoint telegram-link menyimpan pair yang dibuka',
  linkSrc.includes("action === 'follow_pair'") &&
  linkSrc.includes('addPair(current, sym)') &&
  linkSrc.includes('serialisePairs(next)'));
chk('membuka pair TIDAK menambah cakupan alert secara otomatis',
  !appSrc.includes('recordFollowedPair') &&
  !/keepalive:\s*true[\s\S]{0,80}follow_pair/.test(appSrc));
chk('cakupan pair hanya berubah dari panel Telegram',
  appSrc.includes("$id('tgPairAddBtn')") &&
  appSrc.includes('function pairScopeAction(symbol, follow)') &&
  appSrc.includes("action: 'follow_pair', symbol: symbol, follow: follow !== false"));
chk('setiap pair di daftar bisa dicabut sendiri',
  appSrc.includes("className = 'tg-pair-remove'") &&
  appSrc.includes("btn.getAttribute('data-pair')"));
chk('panel Telegram menampilkan cakupan pair dan kolom tambah pair',
  html.includes('id="tgPairScopeList"') && html.includes('id="tgFollowAllPairs"') &&
  html.includes('id="tgPairAddInput"') && html.includes('id="tgPairAddBtn"'));
chk('petunjuk panel tidak lagi menyuruh membuka pair',
  !read('public/i18n/locales/en.js').includes('pairs you open in the Terminal') &&
  !read('public/i18n/locales/id.js').includes('pair yang Anda buka di Terminal'));

/* ---------- 3. Entry manual tetap privat ---------- */
chk('pengumuman entry jurnal mengirim email pemilik',
  journalSrc.includes('ownerEmail: scope.channel === \'user\' ? scope.email : \'\'') &&
  journalSrc.includes('telegramTargetsFor(env, lock && lock.symbol, lock && lock.ownerEmail)'));
chk('endpoint jurnal hanya mengambil chat milik pemilik entri',
  journalSrc.includes("WHERE LOWER(email) = ?1"));
chk('sentinel menyaring penerima berdasarkan email pemilik',
  sentinelSrc.includes("String(rec.email).toLowerCase() === toEmail") &&
  sentinelSrc.includes("toEmail: payload.toEmail || toEmail || ''"));
chk('monitor posisi jurnal membawa email pemilik',
  sentinelSrc.includes('toEmail: lock.ownerEmail || \'\'') &&
  sentinelSrc.includes('toEmail: target.toEmail'));
chk('alarm harga hanya dikirim ke pemasangnya',
  (sentinelSrc.match(/toEmail: alarm\.ownerEmail \|\| ''/g) || []).length >= 3);
chk('pesan penutup level membawa email pemilik',
  sentinelSrc.includes("toEmail: activeLock.ownerEmail || toEmail || ''") &&
  sentinelSrc.includes("toEmail: toEmail || '' });"));

/* ---------- 4. Dashboard tidak menampilkan data simbol lain ---------- */
chk('analisis simbol lain tidak menimpa layar',
  appSrc.includes('String(analysis.symbol).toUpperCase() !== String(state.symbol).toUpperCase()) return;'));
chk('header dibersihkan saat simbol berganti',
  appSrc.includes('function resetHeaderForSymbol(sym)') &&
  appSrc.includes('resetHeaderForSymbol(sym);'));
chk('harga header divalidasi terhadap simbol judul',
  appSrc.includes("isPriceCompatibleWithSymbol(state.livePrice, a.symbol)"));
chk('feed yang salah simbol/skala memberi pesan, bukan spinner 15 detik',
  appSrc.includes('function failFeedStatus(reason)') &&
  appSrc.includes('failFeedStatus(') &&
  appSrc.includes("state.feedSource = 'UNAVAILABLE'"));

console.log(`\n=== PAIR SCOPE: ${passed} pass, ${failed} fail ===`);
if (failed > 0) process.exitCode = 1;
