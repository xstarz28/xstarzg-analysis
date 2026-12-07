/* ============================================================================
   GENERATOR KAMUS BAHASA SCREENER (18 bahasa selain Indonesia & Inggris)
   ----------------------------------------------------------------------------
   Sumber kebenaran teks tetap ADA DI KODE:
     • pasangan tx('Indonesia','English') dan tf('Indonesia','English', {...})
       di public/instrument/screener.js
     • nilai EN_PHRASES di berkas yang sama
     • FOOTER_EN di berkas yang sama
     • blok panjang di public/instrument/index.html yang ditandai
       data-i18n-block="block.*"

   Skrip mengambil teks INGGRIS dari sumber itu (kunci kamus selalu cocok dengan
   yang dipakai halaman), menerjemahkannya, lalu menulis
   public/i18n/screener-locales/<kode>.js.

   Placeholder {nama}, entitas HTML, dan istilah teknis dilindungi supaya tidak
   ikut diterjemahkan. Blok HTML diterjemahkan per simpul teks — tag, atribut,
   dan tautan tidak disentuh.

   Terjemahan dikirim per batch (beberapa q sekaligus) ke endpoint terjemahan
   publik Google, dengan cache di .screener-i18n-cache.json supaya proses yang
   terputus tidak mengulang pekerjaan. Berkas hasilnya ikut di-commit; endpoint
   hanya dipakai saat teks sumber berubah.

   Jalankan ulang hanya bila teks sumber berubah:
     node scripts/build-screener-i18n.mjs            (semua bahasa)
     node scripts/build-screener-i18n.mjs de ja      (bahasa tertentu)
   ========================================================================== */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SCREENER = path.join(ROOT, 'public/instrument/screener.js');
const INDEX = path.join(ROOT, 'public/instrument/index.html');
const OUT_DIR = path.join(ROOT, 'public/i18n/screener-locales');
const CACHE_FILE = path.join(ROOT, '.screener-i18n-cache.json');

const LANGUAGES = ['zh-CN', 'zh-TW', 'ja', 'ko', 'ar', 'ru', 'es', 'pt', 'fr', 'de', 'hi', 'tr', 'vi', 'th', 'ms', 'nl', 'it', 'pl'];

/* ------------------------------------------------------------------ sumber */

function unescapeJs(value) {
  return value.replace(/\\(['"\\])/g, '$1');
}

function readEnglishKeys() {
  const src = fs.readFileSync(SCREENER, 'utf8');
  const keys = new Set();

  const re = /(?:tx|tf)\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g;
  let m;
  while ((m = re.exec(src))) keys.add(unescapeJs(m[2]));

  const start = src.indexOf('const EN_PHRASES');
  const end = src.indexOf('const FOOTER_EN');
  for (const line of src.slice(start, end).split('\n').slice(1)) {
    const i = line.indexOf(": '");
    if (i < 0) continue;
    const value = readJsString(line.slice(i + 3));
    if (value) keys.add(value);
  }
  for (const key of readInlineEnglishKeys()) keys.add(key);
  return keys;
}

function readJsString(rest) {
  let out = '';
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i];
    if (c === '\\') { out += rest[++i]; continue; }
    if (c === "'") break;
    out += c;
  }
  return out;
}

function readFooter() {
  const src = fs.readFileSync(SCREENER, 'utf8');
  const start = src.indexOf('const FOOTER_EN =');
  const end = src.indexOf('/* Terjemahkan teks statis');
  const code = src.slice(start, end).trim().replace(/^const FOOTER_EN =/, 'return ');
  try { return new Function(code)(); } catch (e) { throw new Error('FOOTER_EN tidak bisa dibaca: ' + e.message); }
}

/* Elemen tempat penanda berada. Bukan regex "<[^>]+>" karena nilai atribut
   data-en-html sendiri berisi tag (<strong>, <b>). */
function elementTagAt(html, index) {
  const start = html.lastIndexOf('<', index);
  let quote = null;
  for (let i = start + 1; i < html.length; i++) {
    const c = html[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === '>') return html.slice(start, i + 1);
  }
  return html.slice(start);
}

/* Teks pendek di index.html yang memakai data-en (judul, tautan nav) tanpa
   data-i18n-block. Nilai atributnya di-decode dulu karena getAttribute di
   browser juga mengembalikan hasil decode (mis. &amp; → &). */
function decodeEntities(value) {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function readInlineEnglishKeys() {
  const html = fs.readFileSync(INDEX, 'utf8');
  const keys = new Set();
  const marker = /data-en="([^"]*)"/g;
  let m;
  while ((m = marker.exec(html))) {
    const tag = elementTagAt(html, m.index);
    if (/data-i18n-block=/.test(tag)) continue;
    const value = decodeEntities(m[1]);
    if (value) keys.add(value);
  }
  return keys;
}

function readBlocks() {
  const html = fs.readFileSync(INDEX, 'utf8');
  const blocks = {};
  const marker = /data-i18n-block="([^"]+)"/g;
  let m;
  while ((m = marker.exec(html))) {
    const tag = elementTagAt(html, m.index);
    const htmlAttr = /data-en-html="([^"]*)"/.exec(tag);
    const textAttr = /data-en="([^"]*)"/.exec(tag);
    const value = htmlAttr ? htmlAttr[1] : textAttr ? textAttr[1] : '';
    if (value) blocks[m[1]] = { value, html: Boolean(htmlAttr) };
  }
  return blocks;
}

/* -------------------------------------------------------------- penerjemah */

/* v3: spasi di awal/akhir teks ikut dipertahankan (pemisah " • "). Tanpa versi,
   hasil lama yang spasinya dipangkas penerjemah akan dipakai ulang. */
const CACHE_VERSION = 'v3|';
const CACHE = (() => {
  try { return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch (e) { return {}; }
})();
let cacheDirty = false;

function saveCache() {
  if (!cacheDirty) return;
  try { fs.writeFileSync(CACHE_FILE, JSON.stringify(CACHE, null, 1)); } catch (e) {}
  cacheDirty = false;
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/* Istilah pendek yang keliru tanpa konteks (\"Instrument\" → alat musik,
   \"Age\" → usia manusia). Sumbernya diperjelas dulu; kunci kamus tetap aslinya. */
const PASSTHROUGH = new Set(['💸 Funding & Carry']);

const GLOSSARY = {
  'Instrument': 'Trading instrument',
  'Token': 'Crypto token',
  'Age': 'Pool age',
  'Why it passed': 'Why it passed the filter',
  'passed': 'passed the gate',
  '24h Vol': '24h volume',
  'SET AN ALARM AT {price}': 'Set a price alert at {price}',
  'PASANG ALARM DI {price}': 'Set a price alert at {price}',
  'terminal price alarm — not an order': 'Terminal price alert — not an order'
};

/* Token berbentuk {0}, {1}, … — bentuk inilah yang terbukti dipertahankan
   penerjemah di semua bahasa (token huruf seperti XZPH0XZ diubah jadi nama merek
   di bahasa Vietnam). */
function protect(text) {
  const tokens = [];
  const token = (value) => {
    const id = '{' + tokens.length + '}';
    tokens.push({ id, value });
    return id;
  };
  const out = String(text)
    .replace(/\{(\w+)\}/g, (m, name) => token('{' + name + '}'))
    .replace(/&[a-z]+;/gi, (m) => token(m))
    .replace(/\b(M5|H1|H4|D1|M15|SL|TP1|TP2|TP3|TF|UTC|LIQ|CEX|DEX|BIAS|BUY|SELL|LIMIT|USDT|BTC|ETH|WR|PWA|READY|NEW)\b/g, (m) => token(m));
  return { out, tokens };
}

function restore(text, tokens) {
  let out = String(text);
  for (const t of tokens) out = out.split(t.id).join(t.value);
  return out;
}

/* Placeholder {nama} pada teks sumber harus tetap ada di hasil. Kalau hilang,
   lebih baik simpan teks Inggris daripada kalimat tanpa angka. */
function placeholdersIntact(source, translated) {
  const wanted = String(source).match(/\{\w+\}/g) || [];
  return wanted.every((ph) => String(translated).includes(ph));
}


async function fetchTranslate(url) {
  let lastError = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) XStarZG-i18n/1.0' } });
      if (!res.ok) {
        lastError = new Error('HTTP ' + res.status);
        if (res.status === 429 || res.status >= 500) { await sleep(1500 * (attempt + 1)); continue; }
        throw lastError;
      }
      return await res.json();
    } catch (error) {
      lastError = error;
      await sleep(1200 * (attempt + 1));
    }
  }
  throw lastError || new Error('terjemahan gagal');
}

function endpoint(texts, target) {
  return 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=en&tl=' +
    encodeURIComponent(target) + '&' + texts.map((t) => 'q=' + encodeURIComponent(t)).join('&');
}

/* Satu permintaan untuk beberapa teks; kalau jumlah hasilnya tidak sama,
   ulangi satu per satu supaya tidak ada terjemahan yang tertukar. */
async function translateOneByOne(texts, target) {
  const out = [];
  for (const text of texts) {
    try {
      const data = await fetchTranslate(endpoint([text], target));
      const value = Array.isArray(data) ? (Array.isArray(data[0]) ? data[0][0] : data[0]) : '';
      out.push(typeof value === 'string' && value ? value : '');
    } catch (e) {
      out.push('');
    }
    await sleep(250);
  }
  return out;
}

async function translateTexts(texts, target) {
  const out = new Array(texts.length);
  const pending = [];
  texts.forEach((text, i) => {
    /* Istilah pasar yang lazim tetap Inggris di semua bahasa; diterjemahkan
       harfiah justru salah ("Funding & Carry" → "Finanzierung und Transport"). */
    if (PASSTHROUGH.has(text)) { out[i] = text; return; }
    const source = GLOSSARY[text] || text;
    const key = CACHE_VERSION + target + '|' + source;
    if (Object.prototype.hasOwnProperty.call(CACHE, key) && placeholdersIntact(text, CACHE[key])) out[i] = CACHE[key];
    else pending.push(i);
  });
  if (!pending.length) return out;

  /* Kelompokkan berdasarkan panjang URL supaya tidak melewati batas GET. */
  let batch = [];
  let length = 0;
  const flush = async () => {
    if (!batch.length) return;
    const current = batch;
    batch = [];
    length = 0;
    /* Penerjemah memangkas spasi di awal/akhir. Teks sumber memakai spasi itu
       sebagai pemisah (" • "), jadi spasinya dipisahkan dulu lalu dikembalikan. */
    const spaces = current.map((i) => splitSpaces(GLOSSARY[texts[i]] || texts[i]));
    const protectedList = spaces.map((s) => protect(s.core));
    let values = null;
    try {
      const data = await fetchTranslate(endpoint(protectedList.map((p) => p.out), target));
      if (Array.isArray(data) && data.length === current.length) {
        values = data.map((v) => (Array.isArray(v) ? v[0] : v));
      }
    } catch (e) {}
    if (!values) values = await translateOneByOne(protectedList.map((p) => p.out), target);
    current.forEach((index, k) => {
      const raw = values[k] || '';
      const translated = restore(raw, protectedList[k].tokens);
      const english = GLOSSARY[texts[index]] || texts[index];
      const spaced = translated ? spaces[k].lead + translated + spaces[k].trail : '';
      out[index] = (spaced.trim() && placeholdersIntact(texts[index], spaced)) ? spaced : (GLOSSARY[texts[index]] || texts[index]);
      CACHE[CACHE_VERSION + target + '|' + english] = out[index];
      cacheDirty = true;
    });
    saveCache();
    await sleep(180);
  };

  for (const index of pending) {
    const text = GLOSSARY[texts[index]] || texts[index];
    const cost = encodeURIComponent(text).length + 4;
    if (batch.length && (length + cost > 1400 || batch.length >= 20)) await flush();
    batch.push(index);
    length += cost;
  }
  await flush();
  return out;
}

/* ------------------------------------------------------------- blok HTML */

function htmlParts(html) {
  return String(html).split(/(<[^>]+>)/);
}

/* Spasi di awal/akhir simpul teks harus dipertahankan: tanpa itu kalimat
   menempel ke tag berikutnya ("</strong>Die Ordnung") di bahasa mana pun. */
function splitSpaces(part) {
  const lead = (part.match(/^\s+/) || [''])[0];
  const trail = (part.match(/\s+$/) || [''])[0];
  return { lead, trail, core: part.slice(lead.length, part.length - trail.length) };
}

async function translateHtmlBlocks(htmlList, target) {
  const unique = [];
  const seen = new Set();
  for (const html of htmlList) {
    for (const part of htmlParts(html)) {
      if (!part || part.startsWith('<') || !/[A-Za-z]/.test(part)) continue;
      const core = splitSpaces(part).core;
      if (!core || seen.has(core)) continue;
      seen.add(core);
      unique.push(core);
    }
  }
  const translated = await translateTexts(unique, target);
  const lookup = new Map(unique.map((text, i) => [text, translated[i]]));
  return htmlList.map((html) => htmlParts(html).map((part) => {
    if (!part || part.startsWith('<') || !/[A-Za-z]/.test(part)) return part;
    const { lead, trail, core } = splitSpaces(part);
    return lead + (lookup.get(core) || core) + trail;
  }).join(''));
}

/* ---------------------------------------------------------------- penulisan */

async function buildLanguage(target) {
  const keys = [...readEnglishKeys()].sort();
  const blocks = readBlocks();
  const footer = readFooter();

  const values = await translateTexts(keys, target);
  const dict = {};
  keys.forEach((key, i) => { dict[key] = values[i]; });

  const names = Object.keys(blocks);
  const htmlList = names.map((name) => blocks[name].value).concat([footer]);
  const rendered = await translateHtmlBlocks(htmlList, target);
  names.forEach((name, i) => { dict[name] = rendered[i]; });
  dict['block.footer'] = rendered[rendered.length - 1];

  const lines = Object.keys(dict).map((key) => '  ' + JSON.stringify(key) + ': ' + JSON.stringify(dict[key]) + ',');
  const body = '/* Kamus bahasa screener — dibuat oleh scripts/build-screener-i18n.mjs.\n' +
    '   Kunci = teks Inggris di sumber; nilai = terjemahan. Jangan sunting manual:\n' +
    '   ubah teks sumbernya lalu jalankan ulang skrip. */\nexport default {\n' +
    lines.join('\n') + '\n};\n';
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, target + '.js'), body, 'utf8');
  console.log('→ ' + target + '.js (' + Object.keys(dict).length + ' kunci)');
}

async function main() {
  const requested = process.argv.slice(2).filter((a) => LANGUAGES.includes(a));
  const targets = requested.length ? requested : LANGUAGES;
  for (const target of targets) {
    await buildLanguage(target);
    saveCache();
  }
}

main().catch((error) => {
  console.error('Gagal:', error && error.message);
  process.exitCode = 1;
});
