/* ============================================================================
   BAHASA HALAMAN SCREENER (/instrument/) — 20 bahasa, sama dengan terminal.
   ----------------------------------------------------------------------------
   Urutan prioritas: pilihan tersimpan (xstarzg_lang) -> bahasa sistem perangkat
   -> English. Indonesia memakai teks sumber yang memang ada di halaman; bahasa
   lain memakai kamus ./screener-locales/<kode>.js.

   Kamus dikunci dengan teks Inggris (bukan teks Indonesia) karena teks Inggris
   adalah versi yang sudah dipakai halaman ini untuk pembaca non-Indonesia.
   Kunci yang belum diterjemahkan jatuh ke Inggris — halaman tidak pernah
   menampilkan campuran Indonesia di tengah bahasa lain.
   ========================================================================== */

export const SCREENER_LANGUAGES = [
  'id', 'en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'ar', 'ru', 'es', 'pt',
  'fr', 'de', 'hi', 'tr', 'vi', 'th', 'ms', 'nl', 'it', 'pl'
];
export const SCREENER_LANGUAGE_NAMES = {
  id: 'Bahasa Indonesia', en: 'English', 'zh-CN': '简体中文', 'zh-TW': '繁體中文',
  ja: '日本語', ko: '한국어', ar: 'العربية', ru: 'Русский', es: 'Español', pt: 'Português',
  fr: 'Français', de: 'Deutsch', hi: 'हिन्दी', tr: 'Türkçe', vi: 'Tiếng Việt', th: 'ไทย',
  ms: 'Bahasa Melayu', nl: 'Nederlands', it: 'Italiano', pl: 'Polski'
};
const RTL_LANGUAGES = new Set(['ar']);
const DICT_VERSION = '2027.104';

/* Normalisasi tag apa pun (en-GB, pt-BR, zh-Hans, zh-HK, in-ID) ke kode yang
   tersedia. Tag yang tidak kita miliki menghasilkan '' (tidak didukung). */
export function resolveScreenerLang(tag) {
  const raw = String(tag || '').trim().replace('_', '-');
  if (!raw) return '';
  const lower = raw.toLowerCase();
  const exact = SCREENER_LANGUAGES.find((code) => code.toLowerCase() === lower);
  if (exact) return exact;
  if (lower.startsWith('zh')) return /hant|tw|hk|mo/.test(lower) ? 'zh-TW' : 'zh-CN';
  if (lower.startsWith('in')) return 'id';
  const base = lower.split('-')[0];
  const byBase = SCREENER_LANGUAGES.find((code) => code.toLowerCase() === base || code.toLowerCase().split('-')[0] === base);
  return byBase || '';
}

function browserTags() {
  const tags = [];
  try { if (Array.isArray(navigator.languages)) tags.push(...navigator.languages); } catch (e) {}
  try { if (navigator.language) tags.push(navigator.language); } catch (e) {}
  try { if (navigator.userLanguage) tags.push(navigator.userLanguage); } catch (e) {}
  return tags;
}

export function detectScreenerLang() {
  try {
    const saved = resolveScreenerLang(localStorage.getItem('xstarzg_lang'));
    if (saved) return saved;
  } catch (e) {}
  for (const tag of browserTags()) {
    const code = resolveScreenerLang(tag);
    /* Bahasa Indonesia adalah teks sumber halaman ini. Dulu browser Inggris
       langsung memilih English, sehingga kalimat Indonesia yang belum punya
       padanan tampil bercampur. Sekarang Indonesia tetap jadi pilihan pertama
       dan pembaca bahasa lain memakai pemilih bahasa di kepala halaman. */
    if (code === 'id' || code === 'en') return code;
  }
  return 'id';
}

let lang = 'en';
let dict = {};
const cache = new Map();

/* Dimuat sekali sebelum halaman menggambar apa pun (lihat boot di screener.js). */
export async function loadScreenerI18n() {
  lang = detectScreenerLang();
  if (lang === 'id' || lang === 'en') {
    dict = {};
    return lang;
  }
  if (cache.has(lang)) {
    dict = cache.get(lang);
    return lang;
  }
  try {
    const mod = await import(`./screener-locales/${lang}.js?v=${DICT_VERSION}`);
    dict = (mod && mod.default) || {};
  } catch (e) {
    dict = {};
  }
  cache.set(lang, dict);
  return lang;
}

export function screenerLang() { return lang; }
export function screenerDict() { return dict; }
export function screenerDir() { return RTL_LANGUAGES.has(lang) ? 'rtl' : 'ltr'; }
