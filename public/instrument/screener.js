/* ============================================================================
   XSTARZG INSTRUMENT SCREENER — pemindai live di browser
   ----------------------------------------------------------------------------
   Semua angka dihitung dengan engine yang SAMA dengan XStarZG Analysis
   (/js/shared/signal-engine.js → runFullAnalysis, 18 pilar + veto + tier).

   Sumber data (semua CORS-terbuka, jadi tidak perlu backend):
     • Crypto CEX  : data-api.binance.vision  (klines H1)
     • Meme DEX    : api.geckoterminal.com    (trending pools + OHLCV per pool)
     • TradFi      : /data/screener.json      (snapshot dari scripts/build-screener.mjs)

   Konsekuensi: tidak ada satu pun panggilan /api/*, jadi pemindaian berulang
   tidak memakai kuota Functions Cloudflare (100.000 request/hari).
   ========================================================================== */

const ENGINE_VERSION = '2027.105';

import { loadScreenerI18n, screenerLang, screenerDict, screenerDir, SCREENER_LANGUAGES, SCREENER_LANGUAGE_NAMES } from '/i18n/screener-i18n.js?v=2027.116';

/* ---------------------------------------------------------------------------
   BAHASA HALAMAN
   Halaman ini ikut bahasa sistem (atau pilihan bahasa yang tersimpan dari
   terminal). Indonesia hanya untuk browser berbahasa Indonesia; selain itu
   Inggris — supaya pengunjung non-Indonesia tidak melihat halaman yang
   setengah berbahasa Indonesia.
   ------------------------------------------------------------------------ */
/* Dua puluh bahasa: pilihan tersimpan -> bahasa sistem -> English. Kamus dimuat
   sebelum halaman menggambar apa pun (lihat boot). Indonesia memakai teks sumber
   yang memang ada di halaman; bahasa lain memakai kamus per-bahasa. */
await loadScreenerI18n();
const XS_LANG = screenerLang();
const IS_ID = XS_LANG === 'id';
/* Atribut lang/dir di <html> ikut bahasa yang benar-benar dipakai halaman; dulu
   tetap "id" walau isinya bahasa lain (salah untuk pembaca layar dan penerjemah). */
try {
  document.documentElement.setAttribute('lang', XS_LANG);
  document.documentElement.setAttribute('dir', screenerDir());
} catch (e) {}
function tx(id, en) {
  if (IS_ID) return id;
  return screenerDict()[en] || en;
}
/* Kalimat dengan angka: template {nama} diterjemahkan utuh, bukan disambung dari
   potongan yang urutan katanya berbeda di bahasa lain. */
function tf(id, en, vars) {
  const raw = IS_ID ? id : (screenerDict()[en] || en);
  return String(raw).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] != null ? String(vars[k]) : m));
}
/* Angka & label kolom juga ikut bahasa halaman. */
const NUM_LOCALE = IS_ID ? 'id-ID' : XS_LANG;
const colLabel = tx;

/* Kalimat statis di index.html (teks utuh per simpul teks). */
const EN_PHRASES = {
  'Hanya instrumen yang lolos skor engine — diperbarui otomatis': 'Only instruments that pass the engine score — updated automatically',
  'Entry & pemantauan di XStarZG Analysis ↗': 'Entry & monitoring in XStarZG Analysis ↗',
  'Menyalakan engine…': 'Starting engine…',
  'memuat…': 'loading…',
  'menunggu scan pertama…': 'waiting for the first scan…',
  'memuat snapshot…': 'loading snapshot…',
  'Menunggu scan crypto…': 'Waiting for the crypto scan…',
  'Menunggu scan DEX…': 'Waiting for the DEX scan…',
  'Memuat snapshot TradFi…': 'Loading the TradFi snapshot…',
  'Memuat teaser…': 'Loading teaser…',
  'Instrumen': 'Instrument',
  'Arah': 'Direction',
  'Skor': 'Score',
  'Harga': 'Price',
  'Tangga TF + trigger M5': 'TF ladder + M5 trigger',
  'Aksi order & level': 'Order action & levels',
  'Token': 'Token',
  'Skor M5': 'M5 score',
  '⚡ SCALPING — otak M5': '⚡ SCALPING — M5 brain',
  'Menunggu siklus M5 pertama…': 'Waiting for the first M5 cycle…',
  'Riwayat 24 jam — level yang keluar daftar': '24-hour history — levels that left the list',
  'Riwayat 24 jam — instrumen yang keluar daftar': '24-hour history — instruments that left the list',
  'Likuiditas': 'Liquidity',
  'Vol 24j': '24h Vol',
  'Beli/Jual': 'Buy/Sell',
  'Umur': 'Age',
  'Kenapa lolos': 'Why it passed',
  'Trigger M5': 'M5 trigger',
  'Kondisi gate': 'Gate conditions',
  'Sebab': 'Reason',
  'Sebab gate per instrumen': 'Why the gate fails — per instrument',
  'Crypto CEX:': 'Crypto CEX:',
  'Meme DEX:': 'Meme DEX:',
  'TradFi:': 'TradFi:',
  'Teaser publik — 3 instrumen': 'Public teaser — 3 instruments',
  'Teaser publik': 'Public teaser',
  'Skor & arah H1 saja, dihitung langsung di browser dari Binance Vision. Daftar lengkap (60+ instrumen), trigger M5, level entry, jurnal, dan bot Telegram hanya untuk Member VIP.': 'H1 score & direction only, computed in your browser straight from Binance Vision. The full list (60+ instruments), M5 triggers, entry levels, the journal, and the Telegram bot are for VIP members only.',
  'Crypto CEX — live': 'Crypto CEX — live',
  'Meme coin DEX — live': 'Meme coin DEX — live',
  'Saham · Forex · Logam · Komoditas': 'Stocks · Forex · Metals · Commodities',
  /* Paragraf panjang di kepala setiap kartu TIDAK diterjemahkan dari sini: teks
     itu dipasang dari atribut data-en di index.html (lihat translateDom). */
  'Buka screener penuh & bot sinyal 24/7': 'Open the full screener & 24/7 signal bot',
  '60+ instrumen lintas kelas aset, trigger M5, level entry/SL/TP, jurnal sinyal, dan alert Telegram.': '60+ instruments across asset classes, M5 triggers, entry/SL/TP levels, a signal journal, and Telegram alerts.',
  'Aktifkan VIP — $29 USDT / 30 hari ↗': 'Activate VIP — $29 USDT / 30 days ↗'
};

const FOOTER_EN = '<strong>This page is screening only.</strong> Whether to enter, the journal, and the monitoring afterwards live in '
  + '<a href="https://xstarzganalysis.pages.dev/">XStarZG Analysis</a>. Crypto &amp; TradFi scores are the same 18-pillar <em>confluence score</em>'
  + ' as the main app (ELITE ≥ 84, PRO ≥ 62); instruments vetoed by the engine are not listed.'
  + ' The <strong>BIAS H1</strong> / <strong>BIAS H4</strong> badge means the number is only the direction of a higher timeframe, not permission to enter — the same rule applies to crypto, forex, stocks, and metals.'
  + ' An entry only exists when the plan column shows <strong>M5 entry</strong> (after <strong>M5 ✓ SETUP</strong>), and that is a limit level inside the zone, not the market price.'
  + ' If price has already run past the zone (missed entry), XStarZG does not publish a catch-up signal — wait for a new setup, do not chase.'
  + ' Crypto rows are H1 bias computed live in your browser; stock/forex/metal/commodity rows are an H4 snapshot rebuilt every 15 minutes.'
  + ' A direction here is bias (the higher timeframe lean), not a signal: the terminal can still show NETRAL on the same score, and timeframes only line up when the M5 structure confirms — price does not have to reach a target first.'
  + ' Meme coins come from DEX only (not CEX) and must pass the liquidity/pool-age gate. Every scan runs in your browser'
  + ' straight against public sources — no <code>/api/*</code>, so zero Functions quota.'
  + ' The closed-trade record is public: see the <a href="/journal/">public journal</a>. Not financial advice.';

/* Terjemahkan teks statis di DOM sekali saat boot. */
function translateDom() {
  /* Judul tab juga ikut bahasa halaman (dua puluh bahasa, bukan hanya dua). */
  try { document.title = tx('Screener Instrumen Live — XStarZG', 'Instrument Screener Live — XStarZG'); } catch (e) {}
  if (IS_ID) return;
  const dict = screenerDict();
  const foot = document.querySelector('footer.note');
  if (foot) foot.innerHTML = dict['block.footer'] || FOOTER_EN;
  /* Paragraf panjang dipasang dari atribut data-en, bukan dicocokkan per simpul
     teks. Pencocokan itu gagal begitu teks Indonesia mengandung sesuatu yang
     dibaca sebagai tag (mis. "<level>" pada deskripsi CEX): simpul teksnya
     terpecah, paragraf tidak cocok, dan halaman Inggris menampilkan satu
     paragraf Indonesia — bahasa campur. Atribut tidak bisa terpecah tag. */
  /* data-i18n-block menandai blok panjang: terjemahannya disimpan dengan kunci
     pendek (block.cexDesc dst.), bukan seluruh paragraf sebagai kunci. */
  document.querySelectorAll('[data-en]').forEach(function (el) {
    const en = el.getAttribute('data-en') || '';
    const block = el.getAttribute('data-i18n-block');
    const text = (block && dict[block]) || dict[en] || en;
    if (text) el.textContent = text;
  });
  /* Kotak "screener = radar, BUKAN sinyal" berisi <strong> dan beberapa simpul
     teks. Dulu kotak ini tetap Bahasa Indonesia di halaman berbahasa Inggris /
     bahasa sistem lain karena tidak punya padanan. data-en-html memasang versi
     bahasa Inggris utuh, jadi tidak ada lagi paragraf campur bahasa. */
  document.querySelectorAll('[data-en-html]').forEach(function (el) {
    const en = el.getAttribute('data-en-html') || '';
    const block = el.getAttribute('data-i18n-block');
    const html = (block && dict[block]) || dict[en] || en;
    if (html) el.innerHTML = html;
  });
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const raw = n.nodeValue || '';
    const key = raw.trim();
    if (!key || !EN_PHRASES[key]) continue;
    const en = EN_PHRASES[key];
    n.nodeValue = raw.replace(key, dict[en] || en);
  }
}
const LOOSE_KEY = 'xs_scr_loose_v1';
const HIST_KEY = 'xs_scr_hist_v1';
let looseMode = false;
try { looseMode = localStorage.getItem(LOOSE_KEY) === '1'; } catch (e) {}
function loadHist() { try { return JSON.parse(localStorage.getItem(HIST_KEY) || '{}') || {}; } catch (e) { return {}; } }
function saveHist(h) { try { localStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch (e) {} }

const CFG = {
  cexCycleMs: 15000,        // scan ulang semua crypto tiap 15 detik
  /* Trigger M5 crypto punya ritme sendiri: cukup 12 permintaan candle 5 menit,
     bukan 32 pair × (H1 + D1 + M5). Scan penuh di HP bisa berjalan menit-an,
     dan selama itu lencana READY tidak pernah berubah karena hanya dihitung di
     akhir scan — layar terasa beku padahal level sudah matang. */
  triggerCycleMs: 25000,
  dexCycleMs: 90000,        // trending DEX tiap 90 detik (GeckoTerminal ~30 req/menit)
  /* 8 permintaan paralel (dulu 4): beban weight Binance Vision per siklus tidak
     berubah, hanya antreannya yang lebih pendek. */
  cexConcurrency: 8,
  candleLimit: 300,
  dailyLimit: 160,
  /* Candle D1 hanya berubah sekali sehari; disimpan 15 menit agar tidak diambil
     ulang tiap siklus 15 detik (dulu D1 = separuh dari seluruh request scan). */
  dailyCacheMs: 900000,
  dexCandleTtlMs: 300000,   // candle pool dipakai ulang 5 menit
  minScore: 62,             // PRO_MIN_SCORE engine
  minAgreement: 50,         // konsensus tangga TF minimal 50%
  /* Sinyal harus MATANG: lencana M5 ✓ SETUP dan level entry baru tayang setelah
     trigger searah bertahan 2 menit. Tanpa ini, READY bisa muncul satu siklus
     (15 detik) lalu hilang — trader sempat entry di sinyal yang sudah gugur. */
  readyConfirmMs: 120000,
  /* Pelepasan READY memakai histeresis, bukan pembatalan seketika. Dulu satu
     siklus 15 detik yang skornya turun sedikit langsung mencabut READY dan level
     entry, lalu muncul lagi beberapa detik kemudian — terasa seperti sinyal
     palsu. Sekarang READY hanya dilepas kalau benar-benar rusak: arah M5
     berbalik, harga menembus SL level yang tayang, atau gate/skor bertahan
     buruk selama 2 siklus. */
  releaseScore: 54,         // di bawah ini selama releaseBadCycles -> READY dilepas
  releaseBadCycles: 2,
  /* Candle M5 yang lebih tua dari ini bukan pasar sekarang (feed berhenti atau
     market tutup). Bar M5 asli paling tua berumur 5–10 menit, jadi 10 menit
     sudah berarti deretnya mati. READY dari data seperti itu = sinyal palsu;
     kasus nyata XAG/USD: bar M5 terakhir 14 menit, terminal sudah NEUTRAL. */
  m5StaleSec: 600,
  /* Cakupan crypto: 22 pair kurasi selalu dipindai, ditambah jendela bergilir
     dari pair Binance likuid lain (universe yang sama dengan terminal). Ambang
     skor, veto, konsensus, dan syarat M5 TIDAK berubah — hanya jumlah pair yang
     diperiksa per siklus, supaya hari tanpa sinyal bukan karena cuma 22 pair
     yang dilihat. */
  extraPerCycle: 10,        // pair tambahan per siklus (bergilir)
  extraKeepMs: 10 * 60000,  // baris tambahan tetap tampil 10 menit sejak pindaian terakhirnya
  extraPoolMax: 400,        // batas ukuran kumpulan pair tambahan
  dexPerCycle: 4,           // pool yang dianalisis penuh per siklus (rotasi)
  dexNets: ['solana', 'base', 'bsc'],
  dexGate: { minLiquidityUsd: 50000, minVolume24hUsd: 100000, minAgeHours: 24, minBuySellRatio: 0.85 },
  newBadgeMs: 90000
};

const state = {
  engine: null,
  core: null,
  catalog: [],
  cexRows: new Map(),     // symbol -> row
  cexDailyCache: new Map(),   // binanceSymbol -> { at, data } (candle D1)  dexRows: new Map(),     // pool address -> row
  tradfi: null,
  seenEligible: new Set(),
  firstSeen: new Map(),
  lastCexAt: 0,
  lastDexAt: 0,
  cexScanning: false,
  dexScanning: false,
  dexCursor: 0,
  dexEnriched: 0,
  dexCandleCache: new Map(),   // pool address -> { at, feed }
  dexRateLimited: false,
  catalogError: false,
  publicTeaser: false,
  m5ReadySince: new Map(),   // symbol -> waktu pertama trigger M5 searah (untuk kematangan)
  m5Latch: new Map(),        // symbol -> READY yang sudah tayang (level dibekukan)
  m5Lost: new Map(),         // symbol -> jejak READY yang gugur (level dibatalkan)
  cexExtraRows: new Map(),   // symbol -> baris pair tambahan dari giliran sebelumnya
  extraCursor: 0,            // posisi jendela pair tambahan
  tradfiM5At: 0,             // kapan trigger M5 TradFi terakhir dicek
  lastSig: { cex: '', dex: '', tradfi: '' },  // isi terakhir yang sudah digambar di DOM
  errors: { cex: 0, dex: 0 }
};

const CLASS_LABEL = {
  CRYPTO: tx('Crypto', 'Crypto'),
  STOCKS: tx('Saham', 'Stocks'),
  FOREX: tx('Forex', 'Forex'),
  METALS: tx('Logam', 'Metals'),
  COMMODITIES: tx('Komoditas', 'Commodities')
};

/* Label kelas aset dari katalog, bukan dari default tabel. Dulu baris scalping
   GBP/USD ditulis CRYPTO karena baris tanpa assetClass mewarisi default tabel
   crypto — pembaca mengira itu pair kripto. */
/* Batas baris untuk akun FREE: 5 pair per tabel (sniper CEX, meme DEX, TradFi,
   dan papan scalping). VIP/OWNER_VIP melihat semua. Sesi dibaca dari kunci yang
   sama dengan terminal, jadi tidak perlu request tambahan. */
const FREE_SCREENER_ROWS = 5;
function screenerVip() {
  try {
    const raw = JSON.parse(localStorage.getItem('xstarzg_user_v3') || 'null');
    const u = raw && (raw.user || raw);
    const tier = String((u && u.tier) || '').toUpperCase();
    if (tier === 'OWNER_VIP') return true;
    if (tier !== 'VIP') return false;
    const until = Number(u.vipUntil) || 0;
    return !(until > 0 && until <= Date.now());
  } catch (e) { return false; }
}

/* Potong daftar untuk FREE. Baris yang memegang alarm pengguna tidak pernah
   dipotong: rencana yang sudah dipasang tidak boleh hilang karena kuota. */
function freeCap(rows) {
  if (screenerVip()) return { shown: rows, hidden: 0 };
  const alarms = rows.filter(r => r._alarm);
  const rest = rows.filter(r => !r._alarm);
  const room = Math.max(0, FREE_SCREENER_ROWS - alarms.length);
  const shown = alarms.concat(rest.slice(0, room));
  return { shown, hidden: rows.length - shown.length };
}

function assetLabelOf(sym, fallback) {
  const s = String(sym || '').toUpperCase();
  try {
    const hit = (state.catalog || []).find(i => String(i.symbol || '').toUpperCase() === s);
    if (hit && hit.assetClass) return CLASS_LABEL[hit.assetClass] || hit.assetClass;
  } catch (e) {}
  if (/^[A-Z]{3}\/[A-Z]{3}$/.test(s)) return CLASS_LABEL.FOREX;
  const key = String(fallback || '').toUpperCase();
  return CLASS_LABEL[key] || fallback || '';
}
const TIER_CLASS = { ELITE: 'tier-elite', PRO: 'tier-pro' };

/* ------------------------------- utilitas -------------------------------- */

const el = id => document.getElementById(id);
/* Teks yang masuk atribut HTML (title) harus di-escape: label bahasa lain
   bisa memuat tanda kutip atau tanda kurung sudut. */
const escAttr = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  .replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* Jumlah instrumen katalog — SUMBER YANG SAMA dengan terminal (quant-core.js),
   bukan angka karangan. Dulu halaman ini dan beranda menulis "700+", padahal
   katalog bawaan hanya 225 instrumen (75 crypto + 28 forex + 10 logam +
   16 komoditas + 96 saham). Bila daftar pair Binance tambahan termuat, angka di
   terminal ikut naik; di sini yang ditampilkan adalah ukuran katalog inti. */
let CATALOG_TOTAL = 0;      // instrumen kurasi (yang benar-benar dipindai di sini)
let CATALOG_EXTRA = 0;      // pair bursa tambahan (Binance, BingX, MEXC, OKX)
/* Satu set untuk SEMUA simbol (kurasi + pair bursa) supaya BTC/USDT yang ada di
   dua sumber tidak dihitung dua kali — angka di sini harus sama dengan terminal. */
const EXTRA_SYMBOLS = new Set();
/* Pair yang benar-benar ada di Binance (dari universe bersama). Tanpa filter ini
   jendela bergilir akan meminta pair bursa lain ke Binance dan setiap siklus
   menghasilkan request gagal yang mengotori hitungan "gagal". */
const BINANCE_LISTED = new Set();
/* Pair Binance paling likuid, urut volume 24 jam menurun. Inilah kumpulan yang
   dipakai jendela bergilir: cakupan lebih luas tapi tetap pair yang bisa
   diisi order, bukan pair mati. */
let LIQUID_PAIRS = [];
const LIQ_KEY = 'xs_scr_binance_liquid_v1';
const LIQ_TTL = 30 * 60000;
const LIQ_MIN_USD = 5e6;
/* Pair stablecoin-vs-stablecoin (USDC/USDT, USD1/USDT) selalu flat: volume besar
   tapi tidak ada arah yang bisa ditradingkan, jadi tidak dimasukkan ke jendela
   bergilir supaya slot tidak terbuang. */
const STABLE_BASE = /^(USDC|FDUSD|TUSD|BUSD|USDP|DAI|USDD|USDE|USD1|PYUSD|AEUR|EUR)$/i;
function renderCatalogTotal() {
  const node = el('pillUniverse');
  if (!node) return;
  const total = (CATALOG_TOTAL || 0) + (CATALOG_EXTRA || 0);
  /* Rincian kurasi + pair bursa: angka 865 sempat dikira "katalog menyusut"
     padahal 225 kurasi + pair bursa. Sekarang keduanya ditulis. */
  node.innerHTML = tx('Katalog', 'Catalog') + ': <b>' + (total || '—') + '</b> ' + tx('instrumen', 'instruments') +
    (CATALOG_EXTRA ? ' (' + (CATALOG_TOTAL || 0) + ' ' + tx('kurasi', 'curated') + ' + ' + CATALOG_EXTRA + ' ' + tx('pair bursa', 'exchange pairs') + ')' : '');
  node.title = tf('Katalog lengkap: {total} instrumen kurasi dipindai di tabel ini, plus {extra} pair bursa (Binance, BingX, MEXC, OKX) yang bisa dianalisis di terminal dengan mengetik simbolnya.',
    'Full catalog: {total} curated instruments scanned on this page, plus {extra} exchange pairs (Binance, BingX, MEXC, OKX) available in the terminal by typing the symbol.',
    { total: CATALOG_TOTAL || 0, extra: CATALOG_EXTRA || 0 });
}
/* Pair bursa tambahan: dihitung dari sumber yang sama dengan terminal supaya
   angka di beranda, bar instrumen, dan halaman ini tidak saling bertentangan. */
function syncCatalogExtra() {
  CATALOG_EXTRA = Math.max(0, EXTRA_SYMBOLS.size - (CATALOG_TOTAL || 0));
  renderCatalogTotal();
}
function loadCatalogExtra() {
  /* Modul yang sama dengan terminal: kurasi + /api/market/symbols + ticker
     Binance, digabung tanpa duplikasi. Angka katalog di dua halaman jadi sama. */
  const curated = Array.from(EXTRA_SYMBOLS);
  import('/js/shared/symbol-universe.js?v=' + ENGINE_VERSION)
    .then(mod => mod.loadSymbolUniverse(curated))
    .then(universe => {
      EXTRA_SYMBOLS.clear();
      BINANCE_LISTED.clear();
      universe.forEach(item => {
        EXTRA_SYMBOLS.add(item.symbol);
        if ((item.venues || []).indexOf('BINANCE') >= 0) BINANCE_LISTED.add(String(item.symbol).toUpperCase());
      });
      syncCatalogExtra();
    })
    .catch(() => {});
}

/* Volume 24 jam Binance: satu request per 30 menit, disimpan di perangkat.
   Dipakai untuk memilih pair likuid saja (>= $5 juta/24 jam). */
function loadLiquidPairs() {
  try {
    const raw = JSON.parse(localStorage.getItem(LIQ_KEY) || 'null');
    if (raw && raw.at && Date.now() - raw.at < LIQ_TTL && Array.isArray(raw.pairs) && raw.pairs.length) {
      LIQUID_PAIRS = raw.pairs;
      return;
    }
  } catch (e) {}
  fetch('https://data-api.binance.vision/api/v3/ticker/24hr', { cache: 'no-store' })
    .then(res => (res.ok ? res.json() : null))
    .then(list => {
      if (!Array.isArray(list)) return;
      const pairs = list
        .filter(t => String(t.symbol || '').endsWith('USDT') && Number(t.quoteVolume) >= LIQ_MIN_USD)
        .sort((a, b) => Number(b.quoteVolume) - Number(a.quoteVolume))
        .map(t => {
          const base = String(t.symbol).slice(0, -4);
          if (base.length < 2 || base.length > 12) return null;
          if (/(3L|3S|5L|5S|UP|DOWN|BULL|BEAR)$/.test(base)) return null;
          if (STABLE_BASE.test(base)) return null;
          return base + '/USDT';
        })
        .filter(Boolean);
      LIQUID_PAIRS = pairs;
      try { localStorage.setItem(LIQ_KEY, JSON.stringify({ at: Date.now(), pairs })); } catch (e) {}
    })
    .catch(() => {});
}
renderCatalogTotal();
import('/js/shared/quant-core.js?v=' + ENGINE_VERSION).then((m) => {
  CATALOG_TOTAL = Array.isArray(m.DEFAULT_INSTRUMENTS) ? m.DEFAULT_INSTRUMENTS.length : 0;
  if (Array.isArray(m.DEFAULT_INSTRUMENTS)) {
    m.DEFAULT_INSTRUMENTS.forEach(i => { if (i && i.symbol) EXTRA_SYMBOLS.add(i.symbol); });
  }
  renderCatalogTotal();
  loadCatalogExtra();
  loadLiquidPairs();
}).catch(() => {});

/* Mode longgar (opsional): tampilkan kandidat yang skornya mendekati ambang
   sebagai KANDIDAT — bukan sinyal, tanpa M5, tanpa jurnal, tanpa Telegram. */
(function initLooseToggle() {
  const box = document.getElementById('chkCexLoose');
  const lbl = document.getElementById('cexLooseLbl');
  if (lbl) lbl.textContent = tx('Mode longgar: tampilkan kandidat mendekati lolos (label KANDIDAT, bukan sinyal)',
    'Loose mode: show near-miss candidates (labelled CANDIDATE, not a signal)');
  if (!box) return;
  box.checked = looseMode;
  box.addEventListener('change', () => {
    looseMode = box.checked;
    try { localStorage.setItem(LOOSE_KEY, looseMode ? '1' : '0'); } catch (e) {}
    state.lastSig.cex = null;
    try { renderCex(); } catch (e) {}
  });
})();

function fmtNum(value, digits) {
  if (value === null || value === undefined || !isFinite(value)) return '—';
  return Number(value).toLocaleString(NUM_LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtPrice(value) {
  if (value === null || value === undefined || !isFinite(value)) return '—';
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 2 : abs >= 10 ? 2 : abs >= 1 ? 3 : abs >= 0.01 ? 5 : 8;
  return fmtNum(value, digits);
}

function fmtSigned(value) {
  if (value === null || value === undefined || !isFinite(value)) return '—';
  return (value > 0 ? '+' : '') + value.toFixed(2) + '%';
}

function fmtUsdShort(value) {
  if (!isFinite(value) || value === null) return '—';
  if (value >= 1e9) return '$' + (value / 1e9).toFixed(2) + 'B';
  if (value >= 1e6) return '$' + (value / 1e6).toFixed(2) + 'M';
  if (value >= 1e3) return '$' + (value / 1e3).toFixed(1) + 'K';
  return '$' + value.toFixed(0);
}

/* Satuan umur pool memakai Intl supaya singkatan jam/hari/bulan benar di 20
   bahasa (dulu "j/h/bl" hanya Indonesia/Inggris). */
function unitShort(value, unit) {
  try {
    return new Intl.NumberFormat(NUM_LOCALE, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value);
  } catch (e) {
    return value + (unit === 'hour' ? 'h' : unit === 'day' ? 'd' : 'mo');
  }
}
function fmtAge(ms) {
  if (!isFinite(ms) || ms <= 0) return '—';
  const hours = ms / 36e5;
  if (hours < 48) return unitShort(Math.round(hours), 'hour');
  const days = hours / 24;
  if (days < 60) return unitShort(Math.round(days), 'day');
  return unitShort(Math.round(days / 30), 'month');
}

function wibTime(ts) {
  return new Date(ts).toLocaleTimeString(NUM_LOCALE, { timeZone: 'UTC', hour12: false });
}

function ago(ts) {
  if (!ts) return '—';
  const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  try {
    const rtf = new Intl.RelativeTimeFormat(NUM_LOCALE, { numeric: 'auto', style: 'short' });
    return sec < 60 ? rtf.format(-sec, 'second') : rtf.format(-Math.round(sec / 60), 'minute');
  } catch (e) {
    return sec < 60 ? sec + 's ago' : Math.round(sec / 60) + 'm ago';
  }
}

function tierOf(score, engineTier) {
  if (engineTier === 'ELITE' || engineTier === 'PRO') return engineTier;
  return score >= 84 ? 'ELITE' : 'PRO';
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      try { out[i] = { ok: true, value: await fn(items[i]) }; }
      catch (error) { out[i] = { ok: false, item: items[i], error }; }
    }
  });
  await Promise.all(workers);
  return out;
}

/* ------------------------------- data feed -------------------------------- */

function binanceKlines(binanceSymbol, interval = '1h', limit = CFG.candleLimit) {
  const url = `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(binanceSymbol)}&interval=${interval}&limit=${limit}`;
  return fetch(url, { cache: 'no-store' }).then(res => {
    if (!res.ok) throw new Error('binance ' + res.status);
    return res.json();
  }).then(rows => rows.map(k => ({
    time: Math.floor(k[0] / 1000),
    open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5]
  })));
}

function geckoOhlcv(network, poolAddress, path, retry = 1) {
  const url = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(network)}/pools/${encodeURIComponent(poolAddress)}/ohlcv/${path}`;
  return fetch(url, { cache: 'no-store' }).then(res => {
    if (!res.ok) throw new Error('geckoterminal ' + res.status);
    return res.json();
  }).catch(error => {
    // Gangguan jaringan/rate-limit sesaat: coba sekali lagi sebelum menyerah.
    if (retry > 0) {
      return new Promise(done => setTimeout(done, 900))
        .then(() => geckoOhlcv(network, poolAddress, path, retry - 1));
    }
    throw error;
  }).then(d => {
    const list = d && d.data && d.data.attributes ? d.data.attributes.ohlcv_list : null;
    if (!Array.isArray(list)) return [];
    return list.slice().reverse().map(row => ({
      time: +row[0], open: +row[1], high: +row[2], low: +row[3], close: +row[4], volume: +row[5]
    })).filter(c => isFinite(c.close) && c.close > 0);
  });
}

/* Pool meme sering baru berumur beberapa hari, jadi candle per jam belum
   mencapai 60 bar. Kalau begitu, pakai candle 15 menit (masih TF yang sah
   untuk engine) supaya pool muda tetap bisa diskor, bukan langsung dibuang. */
function geckoPoolCandles(network, poolAddress) {
  return geckoOhlcv(network, poolAddress, 'hour?limit=250').then(candles => {
    if (candles.length >= 40) return { candles, timeframe: 'H1' };
    return geckoOhlcv(network, poolAddress, 'minute?aggregate=15&limit=250')
      .then(fine => ({ candles: fine, timeframe: 'M15' }));
  });
}

function geckoTrending(network) {
  return fetch(`https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(network)}/trending_pools?page=1`, { cache: 'no-store' })
    .then(res => (res.ok ? res.json() : { data: [] }))
    .then(d => (Array.isArray(d.data) ? d.data : []).map(item => ({
      network,
      pool: item.attributes || {},
      dex: (item.relationships && item.relationships.dex && item.relationships.dex.data && item.relationships.dex.data.id) || null
    })))
    .catch(() => []);
}

/* ------------------------------ analisis ---------------------------------- */

function analyze(symbol, timeframe, candles, candlesMap) {
  const SE = state.engine;
  if (!SE || !Array.isArray(candles) || candles.length < 60) return null;
  let a;
  try {
    a = SE.runFullAnalysis({ symbol, timeframe, mode: 'trader', candles, candlesMap: candlesMap || null });
  } catch (error) {
    return null;
  }
  if (!a || a.error || !isFinite(a.confluenceScore)) return null;
  const agreement = a.topDown && isFinite(a.topDown.agreementPct) ? a.topDown.agreementPct : null;
  const tfRows = (a.timeframes && Array.isArray(a.timeframes.rows) ? a.timeframes.rows : [])
    .filter(r => r.available).map(r => ({ id: r.id, bias: r.bias }));
  return { analysis: a, agreement, tfRows };
}

function cexEligible(row) {
  return row.eligible === true && row.score >= CFG.minScore &&
    (row.agreement === null || row.agreement >= CFG.minAgreement);
}

/* Pair tambahan: jendela bergilir dari universe bersama (symbol-universe).
   Tujuannya cakupan, bukan pelonggaran: pair tambahan tetap harus lolos gate
   yang sama persis (skor, veto, konsensus, M5). */
function extraCryptoPool(curatedSet) {
  const pool = [];
  const seen = new Set(curatedSet);
  /* Sumber utama: pair Binance likuid urut volume. Kalau daftar volume belum
     termuat, jatuh ke universe yang diketahui ada di Binance — tetap tanpa
     pair bursa lain. Kalau keduanya kosong, cakupan kembali ke 22 pair kurasi
     (perilaku lama) alih-alih menebak. */
  const source = LIQUID_PAIRS.length
    ? LIQUID_PAIRS
    : Array.from(BINANCE_LISTED);
  source.forEach(sym => {
    if (pool.length >= CFG.extraPoolMax) return;
    const s = String(sym || '').toUpperCase();
    if (!s.endsWith('/USDT')) return;
    if (seen.has(s)) return;
    const base = s.slice(0, -5);
    if (base.length < 2 || base.length > 12) return;
    if (/(3L|3S|5L|5S|UP|DOWN|BULL|BEAR)$/.test(base)) return;
    if (STABLE_BASE.test(base)) return;
    seen.add(s);
    pool.push(s);
  });
  return pool;
}

function pickExtraWindow(pool) {
  if (!pool.length) return [];
  const size = Math.min(CFG.extraPerCycle, pool.length);
  const out = [];
  for (let i = 0; i < size; i++) out.push(pool[(state.extraCursor + i) % pool.length]);
  state.extraCursor = (state.extraCursor + size) % pool.length;
  return out;
}

function scanCryptoOnce() {
  if (state.cexScanning) return Promise.resolve();
  state.cexScanning = true;
  setLive('Crypto CEX: memindai…', 'busy');

  const crypto = state.catalog.filter(i => i.assetClass === 'CRYPTO' && i.binanceSymbol);
  /* Pair kurasi selalu dipindai; sisanya bergilir 10 pair per siklus supaya
     tidak menabrak rate limit Binance dan tetap 15 detik per siklus. */
  const extraPool = extraCryptoPool(new Set(crypto.map(i => String(i.symbol).toUpperCase())));
  const extraSyms = pickExtraWindow(extraPool);
  const targets = crypto.concat(extraSyms.map(sym => ({
    symbol: sym, name: sym, assetClass: 'CRYPTO', binanceSymbol: sym.replace('/', ''), extra: true
  })));
  /* Baris yang sedang memegang level READY (latch) dipindai ulang tiap siklus
     supaya skor H1-nya tidak basi dan keputusannya tetap sinkron dengan terminal. */
  try {
    const latchedSyms = Array.from(state.m5Latch ? state.m5Latch.keys() : []);
    const already = new Set(targets.map(t => String(t.symbol).toUpperCase()));
    latchedSyms.forEach(sym => {
      const row = (state.cexRows && state.cexRows.get(sym)) || (state.cexExtraRows && state.cexExtraRows.get(sym));
      if (row && !already.has(String(row.symbol).toUpperCase())) {
        targets.push({ symbol: row.symbol, name: row.name || row.symbol, assetClass: 'CRYPTO', binanceSymbol: row.binanceSymbol || String(row.symbol).replace('/', ''), extra: true });
        already.add(String(row.symbol).toUpperCase());
      }
    });
  } catch (e) {}
  const scanAt = Date.now();
  return mapLimit(targets, CFG.cexConcurrency, inst => {
    // D1 native supaya tier makro (1D-4H) benar-benar terbaca, bukan hasil
    // resample dari H1 yang hanya menyisakan ~12 bar. Diambil sekali lalu
    // dipakai ulang (lihat CFG.dailyCacheMs).
    const cachedDaily = state.cexDailyCache.get(inst.binanceSymbol);
    const dailyPromise = (cachedDaily && (scanAt - cachedDaily.at) < CFG.dailyCacheMs)
      ? Promise.resolve(cachedDaily.data)
      : binanceKlines(inst.binanceSymbol, '1d', CFG.dailyLimit)
        .then(d => { state.cexDailyCache.set(inst.binanceSymbol, { at: Date.now(), data: d }); return d; })
        .catch(() => null);
    return Promise.all([
      binanceKlines(inst.binanceSymbol, '1h', CFG.candleLimit),
      dailyPromise
    ]).then(([candles, daily]) => {
    const parsed = analyze(inst.symbol, 'H1', candles, daily && daily.length >= 40 ? { D1: daily } : null);
    if (!parsed) throw new Error('engine tanpa skor');
    const a = parsed.analysis;
    const row = {
      symbol: inst.symbol,
      name: inst.name,
      assetClass: 'CRYPTO',
      price: a.lastPrice,
      changePct: a.changePct,
      score: a.confluenceScore,
      quality: Number(a.rawQualityScore) || Number(a.confluenceScore) || 0,
      tier: tierOf(a.confluenceScore, a.signalTier),
      eligible: a.signalEligible === true,
      direction: a.direction,
      action: a.action,
      agreement: parsed.agreement,
      tfRows: parsed.tfRows,
      winRate: a.gating && isFinite(a.gating.winRate) ? a.gating.winRate : null,
      levels: a.levels || {},
      vetoes: (a.direction === 'SHORT' ? (a.gating && a.gating.vetoShort) : (a.gating && a.gating.vetoLong)) || [],
      /* Kode gerbang yang aktif, apa adanya dari mesin. Ini yang membuat
         "kenapa belum ada sinyal" bisa dijawab dari data, bukan dugaan. */
      gates: (a.gating && Array.isArray(a.gating.active)) ? a.gating.active : [],
      timeframe: 'H1',
      extra: inst.extra === true,
      scanAt: Date.now(),
      binanceSymbol: inst.binanceSymbol || String(inst.symbol).replace('/', ''),
      /* Candle H1/D1 dipakai ulang untuk analisis M5 (bukan properti tampilan).
         Terminal menganalisis M5 dengan tangga TF native; tanpa ini skor M5
         screener (tanpa D1/H1) berbeda dari skor M5 terminal untuk pair yang sama. */
      h1Candles: candles,
      d1Candles: daily && daily.length >= 40 ? daily : null,
      m5: null,
      source: 'Binance Vision H1',
      at: Date.now()
    };
      row.pass = cexEligible(row);
      return row;
    });
  }).then(results => {
    const rows = new Map();
    let failed = 0;
    results.forEach(r => {
      if (r.ok) rows.set(r.value.symbol, r.value);
      else failed++;
    });
    state.errors.cex = failed;
    /* Hasil pair tambahan disimpan supaya barisnya tidak berkedip hilang saat
       gilirannya lewat; yang lebih tua dari extraKeepMs dibuang agar level
       basi tidak menumpuk di tabel. */
    const mergedAt = Date.now();
    rows.forEach(row => { if (row.extra) state.cexExtraRows.set(row.symbol, row); });
    state.cexExtraRows.forEach((row, sym) => {
      if (rows.has(sym)) return;
      /* Baris yang sedang menunggu matang atau sudah READY TIDAK dibuang walau
         gilirannya lewat: level yang tayang tidak boleh hilang sendiri lalu
         muncul lagi sebagai "baru". Baris seperti ini tetap disegarkan oleh
         loop trigger M5, jadi level basi langsung gugur dengan alasannya. */
      const live = state.m5Latch.has(sym) || (row.m5 && row.m5.readyNow);
      if (!live && mergedAt - Number(row.scanAt || 0) > CFG.extraKeepMs) { state.cexExtraRows.delete(sym); return; }
      rows.set(sym, row);
    });
    /* Skor H1/H4 hanyalah SETUP. Yang boleh disebut siap entry adalah yang
       trigger M5-nya searah dan lolos gate — persis yang dipakai sniper di
       terminal. Tanpa langkah ini, baris "PRO 79" tampil seolah siap ditembak
       padahal terminal M5 menolaknya. */
    return enrichTriggers([...rows.values()]).then(() => {
      state.cexRows = rows;
      state.lastCexAt = Date.now();
      state.cexScanning = false;
      renderCex();
      setLive('Live', 'on');
    });
  }).catch(() => {
    state.cexScanning = false;
    setLive(tx('Gagal scan crypto', 'Crypto scan failed'), 'off');
    renderCex();
  });
}

/* Satu tempat untuk menilai trigger M5 + histeresis READY. Dipakai crypto CEX
   (candle Binance) dan TradFi (candle dari /api/market/ohlcv) supaya kedua
   kelas aset memakai syarat yang sama persis: arah searah, lolos gate, skor ≥
   ambang, tanpa veto, dan bertahan 2 menit sebelum level dibekukan. */
/* Data M5 dipakai hanya bila datang dari feed asli dan masih baru. Dulu baris
   logam/forex tetap menulis READY dari candle estimasi atau snapshot berjam-jam
   lalu, sementara terminal di pair yang sama menulis NEUTRAL karena feed-nya
   ditolak. Sekarang sebabnya ditulis, bukan disembunyikan. */
const BAD_FEED_RE = /ESTIMATE|SYNTHETIC|LOCAL|CALIBRATED|DEFAULT|ANCHOR|SEED|FALLBACK/i;
function m5FeedProblem(candles, source) {
  if (source && BAD_FEED_RE.test(String(source))) return 'feed';
  const last = candles && candles.length ? Number(candles[candles.length - 1].time) : NaN;
  if (!isFinite(last) || last <= 0) return 'feed';
  const ageSec = Date.now() / 1000 - last;
  if (ageSec > CFG.m5StaleSec) return 'stale';
  return '';
}

function applyM5Trigger(row, candles, stack, source, opts) {
      const parsed = analyze(row.symbol, 'M5', candles, stack);
      if (!parsed) { row.m5 = null; return; }
      const m5 = parsed.analysis;
      const feedProblem = m5FeedProblem(candles, source);
      /* Baris snapshot (saham/forex/logam/komoditas) TIDAK PERNAH memegang level
         setup. Datanya dari snapshot Yahoo, sedangkan keputusan entry di terminal
         memakai feed broker. Kasus nyata TSLA: papan screener menulis setup,
         terminal menulis "M5 FORBIDDEN — momentum only 1 candle". Dua feed berbeda
         tidak boleh menghasilkan izin yang sama. */
      const snapshotOnly = !!(opts && opts.snapshotOnly);
      const vetoes = m5.direction === 'SHORT'
        ? ((m5.gating && m5.gating.vetoShort) || [])
        : ((m5.gating && m5.gating.vetoLong) || []);
      const levelsNow = m5.levels
        ? { entry: m5.levels.entry || null, sl: m5.levels.sl || null, tp1: m5.levels.tp1 || null }
        : null;
      const lastClose = Number(candles && candles.length ? candles[candles.length - 1].close : NaN);
      /* SCALP punya kelayakan sendiri (scalpEligible) yang dihitung mesin sesuai
         horizon cepat. Tanpa ini trigger M5 tidak pernah siap karena menunggu
         gerbang sniper H1 yang jauh lebih ketat. */
      const engineOkNow = m5.signalEligible === true || m5.scalpEligible === true;
      const readyNow = !snapshotOnly && !feedProblem && m5.direction === row.direction &&
        (m5.signalEligible === true || m5.scalpEligible === true) &&
        vetoes.length === 0 && m5.confluenceScore >= CFG.minScore;

      let readySince = state.m5ReadySince.get(row.symbol) || 0;
      let latch = state.m5Latch.get(row.symbol) || null;

      if (readyNow && !readySince) {
        readySince = Date.now();
        state.m5ReadySince.set(row.symbol, readySince);
        saveLatchStore();
      }
      const stableMs = readyNow && readySince ? Date.now() - readySince : 0;
      const matured = stableMs >= CFG.readyConfirmMs;

      if (readyNow) {
        if (latch) {
          latch.bad = 0;
          latch.paused = '';
          latch.lastPrice = isFinite(lastClose) ? lastClose : latch.lastPrice;
        } else if (matured && levelsNow && isFinite(levelsNow.entry)) {
          /* READY pertama: level dibekukan di sini dan TIDAK ikut berubah tiap
             siklus. Satu level, satu alarm — bukan level baru tiap 15 detik. */
          latch = { since: Date.now(), dir: row.direction, score: m5.confluenceScore, levels: levelsNow, bad: 0,
            assetClass: row.assetClass || 'CRYPTO', table: row.binanceSymbol ? 'cex' : (row.poolAddress ? 'dex' : 'tradfi'),
            lastPrice: isFinite(lastClose) ? lastClose : null };
          state.m5Latch.set(row.symbol, latch);
          saveLatchStore();
        }
      } else if (latch) {
        let why = '';
        if (m5.direction !== latch.dir) {
          why = 'dir';
        } else if (latch.levels && isFinite(latch.levels.sl) && isFinite(lastClose)) {
          const sl = latch.levels.sl;
          if (latch.dir === 'LONG' ? lastClose < sl : lastClose > sl) why = 'sl';
        }
        /* Harga sudah mencapai TP1 dari level yang tayang = rencana SELESAI.
           Tanpa pemeriksaan ini level lama tetap ditayangkan sebagai "pasang
           alarm di ..." padahal harga sudah lewat — persis yang membuat trader
           menunggu level yang tidak akan kembali. */
        if (!why && latch.levels && isFinite(latch.levels.tp1) && isFinite(lastClose)) {
          const tp1 = Number(latch.levels.tp1);
          if (latch.dir === 'LONG' ? lastClose >= tp1 : lastClose <= tp1) why = 'tp1';
        }
        /* Gerbang engine (termasuk tolak melawan tren 1D/4H) ikut membatalkan
           READY. Dulu latch hanya dilepas bila daftar veto arah berisi atau skor
           jatuh, sehingga baris tetap menulis READY beberapa siklus setelah
           terminal menolak setup yang sama — pembaca masuk tanpa izin gate. */
        const engineOk = engineOkNow;
        /* Feed estimasi/basi melepas READY SEKETIKA: level dari data yang tidak
           bisa dibaca terminal tidak boleh tetap ditawarkan. */
        if (!why && feedProblem) why = feedProblem;
        /* Gerbang engine yang MENOLAK juga melepas SEKETIKA, tanpa menunggu 2
           siklus. Dulu ada jeda sampai 2 menit: papan masih menulis setup padahal
           terminal sudah menulis "M5 FORBIDDEN — momentum only 1 candle". Histeresis
           2 siklus sekarang hanya untuk skor yang turun sedikit. */
        if (!why && (!engineOk || vetoes.length > 0)) why = 'veto';
        if (!why && m5.confluenceScore < CFG.releaseScore) {
          latch.bad = (latch.bad || 0) + 1;
          if (latch.bad >= CFG.releaseBadCycles) why = 'score';
        } else if (!why) {
          latch.bad = 0;
        }
        if (why) {
          /* HANYA harga yang membatalkan rencana alarm. Dulu feed yang sesaat
             kosong, gate yang menolak satu siklus, atau skor yang turun
             sedikit langsung menghapus level yang sudah dipasang pengguna di
             alarm harga — barisnya hilang dan rencananya lenyap. Sekarang
             rencana DITAHAN dengan sebab tertulis sampai harga benar-benar
             menyentuh entry, SL, atau TP1. */
          if (why === 'sl' || why === 'tp1') {
            state.m5Lost.set(row.symbol, {
              at: Date.now(),
              dir: latch.dir,
              score: latch.score,
              levels: latch.levels,
              reason: why
            });
            state.m5Latch.delete(row.symbol);
            state.m5ReadySince.delete(row.symbol);
            saveLatchStore();
            latch = null;
            readySince = 0;
          } else {
            latch.paused = why;
            latch.pausedAt = Date.now();
            latch.pausedCount = (latch.pausedCount || 0) + 1;
            saveLatchStore();
          }
        }
      } else {
        state.m5ReadySince.delete(row.symbol);
        readySince = 0;
      }

      /* Level acuan yang DIPAKAI. Bila ada latch, level beku itu yang berlaku;
         bila belum, level M5 terbaru. Dipakai juga untuk menandai "harga sudah
         melewati entry / TP1" supaya kolom rencana tidak menyuruh menunggu
         level yang sudah dilewati pasar. */
      const refLevels = latch ? latch.levels : levelsNow;
      const refDir = latch ? latch.dir : m5.direction;
      let entryPassed = false;
      let tp1Passed = false;
      if (refLevels && isFinite(lastClose)) {
        const up = refDir === 'LONG';
        const e = Number(refLevels.entry);
        const t1 = Number(refLevels.tp1);
        if (isFinite(e)) entryPassed = up ? lastClose >= e : lastClose <= e;
        if (isFinite(t1)) tp1Passed = up ? lastClose >= t1 : lastClose <= t1;
      }
      row.m5 = {
        score: m5.confluenceScore,
        direction: m5.direction,
        eligible: m5.signalEligible === true,
        scalpEligible: m5.scalpEligible === true,
        levels: refLevels,
        livePrice: isFinite(lastClose) ? lastClose : null,
        entryPassed,
        tp1Passed,
        quality: m5.rawQualityScore != null ? Number(m5.rawQualityScore) : m5.confluenceScore,
        feedProblem,
        snapshotOnly,
        engineOk: engineOkNow,
        readyNow,
        readySince,
        stableMs,
        heldMs: latch ? Date.now() - latch.since : 0,
        /* ready = trigger searah bertahan readyConfirmMs, lalu DITAHAN sampai
           batal secara sah (arah berbalik / SL tembus / rusak 2 siklus). */
        ready: !!latch,
        paused: latch ? (latch.paused || '') : '',
        planDir: latch ? (latch.dir || '') : '',
        latchTable: latch ? (latch.table || '') : ''
      };
    }

/* Cek trigger M5 untuk baris crypto yang lolos gate H1 (maks 12 teratas). */
function enrichTriggers(rows) {
  const passRows = rows.filter(r => r.pass).sort((a, b) => b.score - a.score).slice(0, 12);
  /* Tab SCALPING tidak boleh bergantung pada gate sniper H1. Dulu hanya baris
     yang lolos gate H1 yang dihitung M5-nya, jadi kalau sniper kosong papan
     scalping pasti kosong juga. Sekarang 6 kandidat skor tertinggi tetap
     dihitung M5-nya saat tab scalping aktif. */
  let scalpPool = [];
  if (scalpViewOn()) {
    /* Ambil 10 skor tertinggi tanpa ambang: papan scalping harus tetap terisi
       walaupun sniper H1 sedang menahan semua instrumen. */
    /* 18 kandidat, bukan 10: papan scalping yang hanya berisi satu setup bukan
       karena pasar tidak punya peluang, tetapi karena kandidat M5-nya tidak
       pernah dihitung. Biaya tambahan tetap dibatasi mapLimit di bawah. */
    scalpPool = rows.filter(r => !r.pass)
      .sort((a, b) => (Number(b.quality) || 0) - (Number(a.quality) || 0)).slice(0, 18);
  }
  /* Baris yang sedang memegang level READY (latch) HARUS ikut diperiksa M5
     supaya level lama langsung gugur bila pasar sudah berubah — tanpa ini
     latch lama tetap tayang (scaler) dan tidak sinkron dengan terminal. */
  const latchedPool = rows.filter(r => state.m5Latch && state.m5Latch.has(String(r.symbol).toUpperCase()));
  const candidateSet = new Set();
  const candidates = [];
  const pushCandidate = (r) => {
    const k = String(r && r.symbol ? r.symbol : '').toUpperCase();
    if (!k || candidateSet.has(k)) return;
    candidateSet.add(k);
    candidates.push(r);
  };
  passRows.forEach(pushCandidate);
  scalpPool.forEach(pushCandidate);
  latchedPool.forEach(pushCandidate);
  return mapLimit(candidates, 4, row => {
    const bs = row.binanceSymbol || String(row.symbol).replace('/', '');
    return binanceKlines(bs, '5m', 300)
      .then(candles => {
        const stack = (row.h1Candles && row.h1Candles.length >= 40)
          ? { H1: row.h1Candles, ...(row.d1Candles ? { D1: row.d1Candles } : {}) }
          : null;
        applyM5Trigger(row, candles, stack, null);
      })
      .catch(() => { row.m5 = null; });
  });
}

/* Penyegar trigger M5 crypto: hanya candle 5 menit untuk baris yang lolos gate,
   lalu gambar ulang tabel. Dipakai loop 25 detik supaya READY muncul sendiri
   (dan gugur sendiri) tanpa menunggu scan penuh atau sentuhan layar. */
function refreshCexTriggers() {
  if (!state.cexRows.size) return Promise.resolve();
  return enrichTriggers([...state.cexRows.values()])
    .then(() => {
      renderCex();
      if (scalpViewOn()) { try { renderScalpBoard(); } catch (e) {} }
    })
    .catch(() => {});
}

/* TradFi (forex, logam, komoditas, saham): Yahoo menolak CORS di browser, jadi
   candle M5 diambil lewat endpoint Functions yang sama dengan terminal. Dulu
   baris TradFi TIDAK PERNAH punya trigger M5 — kolom rencananya selalu "belum
   ada order", sehingga sinyal forex/komoditas terasa palsu atau kedaluwarsa.
   Sekarang baris yang lolos snapshot diperiksa trigger M5-nya dengan aturan
   yang identik dengan crypto.
   Kuota dijaga: hanya 3 baris skor tertinggi, maksimal sekali per menit. */
function enrichTradFiTriggers(rows) {
  const base = (rows || []).filter(r => r && r.symbol);
  /* Baris yang sedang memegang level READY (latch) HARUS ikut diperiksa M5
     supaya level lama langsung gugur bila pasar sudah berubah. */
  const latchedSyms = Array.from(state.m5Latch ? state.m5Latch.keys() : []);
  const latchedRows = latchedSyms.map(sym => base.find(r => String(r.symbol).toUpperCase() === String(sym).toUpperCase()) || { symbol: sym, score: 0 });
  const topRows = base.slice().sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 3);
  const seen = new Set();
  const list = [];
  for (const r of topRows.concat(latchedRows)) {
    const k = String(r.symbol).toUpperCase();
    if (seen.has(k)) continue;
    seen.add(k);
    list.push(r);
  }
  if (!list.length) return Promise.resolve();
  const nowTs = Date.now();
  if (state.tradfiM5At && nowTs - state.tradfiM5At < 60000) return Promise.resolve();
  state.tradfiM5At = nowTs;
  return mapLimit(list, 2, row => fetch('/api/market/ohlcv?symbol=' + encodeURIComponent(row.symbol) + '&tfs=D1,H4,H1,M5&limit=300', { cache: 'no-store' })
    .then(res => (res.ok ? res.json() : null))
    .then(j => {
      if (!j || !j.ok || !j.series) return;
      const m5 = j.series.M5 && j.series.M5.candles;
      const d1 = j.series.D1 && j.series.D1.candles;
      const h4 = j.series.H4 && j.series.H4.candles;
      const h1 = j.series.H1 && j.series.H1.candles;
      if (!Array.isArray(m5) || m5.length < 60) return;
      row.h1Candles = Array.isArray(h1) ? h1 : null;
      const stack = {};
      if (Array.isArray(d1) && d1.length >= 40) stack.D1 = d1;
      if (Array.isArray(h4) && h4.length >= 40) stack.H4 = h4;
      if (Array.isArray(h1) && h1.length >= 40) stack.H1 = h1;
      applyM5Trigger(row, m5, Object.keys(stack).length ? stack : null, j.series.M5 && j.series.M5.source, { snapshotOnly: true });
    })
    .catch(() => {}));
}

function dexGate(pool) {
  const liq = Number(pool.reserve_in_usd) || 0;
  const vol24 = Number(pool.volume_usd && pool.volume_usd.h24) || 0;
  const created = Date.parse(pool.pool_created_at || '');
  const ageMs = isFinite(created) ? Date.now() - created : 0;
  const tx = pool.transactions && pool.transactions.h24 ? pool.transactions.h24 : null;
  const buys = tx ? Number(tx.buys) || 0 : 0;
  const sells = tx ? Number(tx.sells) || 0 : 0;
  const ratio = sells > 0 ? buys / sells : (buys > 0 ? 2 : 0);
  const reasons = [];
  if (liq < CFG.dexGate.minLiquidityUsd) reasons.push('likuiditas < $50K');
  if (vol24 < CFG.dexGate.minVolume24hUsd) reasons.push('volume 24j < $100K');
  if (ageMs < CFG.dexGate.minAgeHours * 36e5) reasons.push('pool < 24 jam');
  if (ratio < CFG.dexGate.minBuySellRatio) reasons.push('tekanan jual dominan');
  return {
    ok: reasons.length === 0,
    reasons,
    liq, vol24, buys, sells, ratio, ageMs,
    priceChangeH1: Number(pool.price_change_percentage && pool.price_change_percentage.h1) || 0
  };
}

function dexMetricScore(gate, pool) {
  const liqScore = Math.min(100, Math.max(0, (Math.log10(Math.max(gate.liq, 1)) / 7) * 100));
  const turnover = gate.liq > 0 ? gate.vol24 / gate.liq : 0;
  const turnScore = Math.min(100, (turnover / 3) * 100);
  const pressure = Math.min(100, Math.max(0, ((gate.ratio - 0.85) / (1.6 - 0.85)) * 100));
  const chg = (pool && pool.price_change_percentage) || {};
  const momentum = Math.min(100, Math.max(0,
    50 + (Number(chg.h1) || 0) * 1.5 + (Number(chg.h6) || 0) * 0.3));
  const ageScore = Math.min(100, (gate.ageMs / 36e5 / 168) * 100);
  return Math.round(0.22 * liqScore + 0.28 * turnScore + 0.25 * pressure + 0.15 * momentum + 0.10 * ageScore);
}

/* Alamat pool GeckoTerminal memakai slug jaringan yang berbeda untuk Ethereum:
   API menyebut 'eth', situsnya 'ethereum'. Tanpa peta ini tautan pool 404. */
const GECKO_NET_SLUG = { eth: 'ethereum', ethereum: 'ethereum', bsc: 'bsc', solana: 'solana', base: 'base', polygon_pos: 'polygon' };
function dexPoolUrl(network, address) {
  const slug = GECKO_NET_SLUG[String(network || '').toLowerCase()] || String(network || '').toLowerCase();
  if (!slug || !address) return '';
  return 'https://www.geckoterminal.com/' + slug + '/pools/' + encodeURIComponent(address);
}

function dexBaseRow(entry) {
  const pool = entry.pool;
  const baseSymbol = String(pool.name || 'DEX/PAIR').split('/')[0].trim()
    .replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 10) || 'DEX';
  return {
    symbol: baseSymbol + '/USDT',
    pair: pool.name,
    network: entry.network,
    dex: entry.dex || guessDex(entry.network),
    address: pool.address,
    poolUrl: dexPoolUrl(entry.network, pool.address),
    price: Number(pool.base_token_price_usd) || null,
    priceChangeH1: entry.gate.priceChangeH1,
    score: dexMetricScore(entry.gate, pool),
    scoreKind: 'LIQ',
    tier: null,
    engineScore: null,
    timeframe: null,
    direction: null,
    agreement: null,
    gate: entry.gate,
    fdv: Number(pool.fdv_usd) || null,
    at: Date.now(),
    pass: true
  };
}

function scanDexOnce() {
  if (state.dexScanning) return Promise.resolve();
  state.dexScanning = true;
  setLive('Meme DEX: memindai…', 'busy');

  return Promise.all(CFG.dexNets.map(net => geckoTrending(net))).then(groups => {
    const gated = [];
    groups.forEach(list => list.forEach(entry => {
      const gate = dexGate(entry.pool);
      if (gate.ok) gated.push({ ...entry, gate });
    }));

    // 1. Semua pool yang lolos gate langsung masuk daftar dengan skor
    //    likuiditas/volume/tekanan beli — panel tidak pernah kosong hanya karena
    //    feed candle pool sedang dibatasi.
    const rows = new Map(state.dexRows);
    const cutoff = Date.now() - 10 * 60 * 1000;
    [...rows.entries()].forEach(([key, row]) => { if (row.at < cutoff) rows.delete(key); });
    gated.forEach(entry => {
      const existing = rows.get(entry.pool.address);
      const base = dexBaseRow(entry);
      rows.set(entry.pool.address, (existing && existing.scoreKind === 'ENGINE')
        ? { ...base, score: existing.score, scoreKind: 'ENGINE', tier: existing.tier, engineScore: existing.engineScore, timeframe: existing.timeframe, direction: existing.direction }
        : base);
    });

    // 2. Enrichment opsional: skor engine 18 pilar untuk beberapa pool bergiliran.
    //    Gagal (rate limit / riwayat pool pendek) bukan error: baris tetap tampil
    //    dengan skor likuiditas.
    gated.sort((a, b) => (b.gate.vol24 - a.gate.vol24));
    const picks = [];
    for (let i = 0; i < Math.min(CFG.dexPerCycle, gated.length); i++) {
      picks.push(gated[(state.dexCursor + i) % gated.length]);
    }
    state.dexCursor = (state.dexCursor + CFG.dexPerCycle) % Math.max(1, gated.length);

    return mapLimit(picks, 1, entry => {
      const cached = state.dexCandleCache.get(entry.pool.address);
      const fresh = cached && (Date.now() - cached.at) < CFG.dexCandleTtlMs;
      const feedPromise = fresh
        ? Promise.resolve(cached.feed)
        : geckoPoolCandles(entry.network, entry.pool.address).then(feed => {
            state.dexCandleCache.set(entry.pool.address, { at: Date.now(), feed });
            return feed;
          });
      /* Candle M5 pool diambil terpisah dari skor engine: pool baru yang riwayat
         H1-nya belum 40 bar tetap punya status trigger M5, bukan kolom kosong.
         Hanya CFG.dexPerCycle (4) pool teratas per siklus, jadi tidak menambah
         beban rate limit GeckoTerminal. */
      const m5Promise = geckoOhlcv(entry.network, entry.pool.address, 'minute?aggregate=5&limit=300')
        .catch(() => null)
        .then(list => (Array.isArray(list) && list.length >= 60 ? list : null));

      return Promise.all([feedPromise.catch(() => null), m5Promise]).then(([feed, m5Candles]) => {
        const candles = feed && feed.candles ? feed.candles : [];
        const symbol = dexBaseRow(entry).symbol;
        let scored = null;
        if (candles.length >= 40 && feed) {
          if (state.core && state.core.registerDynamicInstrument) {
            state.core.registerDynamicInstrument({
              symbol, name: entry.pool.name || symbol, assetClass: 'crypto',
              provider: 'geckoterminal', providerSymbol: entry.pool.address,
              isRealtime: true, delayMinutes: 0,
              basePrice: Number(entry.pool.base_token_price_usd) || 1, cotCategory: 'DEX'
            });
          }
          const parsed = analyze(symbol, feed.timeframe, candles);
          if (parsed) {
            scored = {
              a: parsed.analysis,
              agreement: parsed.agreement,
              timeframe: feed.timeframe,
              stack: feed.timeframe === 'H1' ? { H1: candles } : null
            };
          }
        }
        if (!scored && !m5Candles) throw new Error('riwayat pool kurang');
        const value = { address: entry.pool.address, m5Candles, m5Stack: scored ? scored.stack : null };
        if (scored) {
          value.engineScore = scored.a.confluenceScore;
          value.scoreKind = 'ENGINE';
          value.tier = tierOf(scored.a.confluenceScore, scored.a.signalTier);
          value.timeframe = scored.timeframe;
          value.direction = scored.a.direction;
          value.agreement = scored.agreement;
        }
        return value;
      });
    }).then(results => {
      let enriched = 0;
      let warned = false;
      results.forEach(r => {
        if (!r.ok) {
          // Satu peringatan per siklus: cukup untuk mendiagnosis kegagalan feed
          // tanpa membanjiri konsol tiap 90 detik.
          if (!warned) {
            warned = true;
            console.warn('[dex] skor engine/M5 ditunda:', r.error && r.error.message);
          }
          return;
        }
        const row = rows.get(r.value.address);
        if (!row) return;
        const merged = { ...row, ...r.value, at: Date.now() };
        delete merged.m5Candles;
        delete merged.m5Stack;
        if (typeof merged.engineScore === 'number') {
          merged.score = merged.engineScore;
          enriched++;
        }
        if (r.value.m5Candles) {
          try { applyM5Trigger(merged, r.value.m5Candles, r.value.m5Stack); } catch (e) { merged.m5 = null; }
        }
        rows.set(r.value.address, merged);
      });
      state.errors.dex = results.filter(r => !r.ok).length;
      state.dexRateLimited = false;
      state.dexRows = rows;
      state.lastDexAt = Date.now();
      state.dexScanning = false;
      state.dexEnriched = enriched;
      renderDex();
      setLive('Live', 'on');
    });
  }).catch(() => {
    state.dexScanning = false;
    setLive(tx('Gagal scan DEX', 'DEX scan failed'), 'off');
    renderDex();
  });
}

function guessDex(network) {
  if (network === 'bsc') return 'pancakeswap';
  if (network === 'solana') return 'raydium';
  if (network === 'base') return 'uniswap';
  return network;
}

/* ------------------------------- render ----------------------------------- */

/* Skor screener TradFi dihitung pada satu TF (snapshot default H4), sedangkan
   terminal bisa dibuka di TF lain. Dulu baris tidak memberi tahu TF-nya, jadi
   skor 88 SELL di sini terlihat "kontradiksi" dengan M5 57/100 NO-TRADE di
   terminal. Tautan ini membuka terminal pada TF yang sama dengan skornya. */
function detailLink(symbol) {
  const a = document.createElement('a');
  a.className = 'detail-link';
  /* Entry strategi ini SELALU di TF kecil (M5). TF besar (H1/H4) hanya bias &
     level acuan, jadi tautan detail membuka M5 — bukan TF skornya. */
  /* Level yang tayang ikut dibawa ke terminal supaya kedua halaman bisa
     dibandingkan angkanya, bukan cuma nama instrumennya. */
  const row = (state.cexRows && state.cexRows.get(symbol)) ||
    (Array.isArray(state.tradfi) ? state.tradfi.find(r => r && r.symbol === symbol) : null) || null;
  const lv = row && row.m5 && row.m5.ready && row.m5.levels ? row.m5.levels : null;
  a.href = '/?symbol=' + encodeURIComponent(symbol) + '&tf=M5' +
    (lv && isFinite(Number(lv.entry))
      ? '&entry=' + encodeURIComponent(Number(lv.entry)) +
        '&sl=' + encodeURIComponent(Number(lv.sl)) +
        '&tp1=' + encodeURIComponent(Number(lv.tp1)) +
        '&dir=' + encodeURIComponent((row.m5 && row.m5.direction) || row.direction || '')
      : '');
  a.textContent = 'Entry M5 ↗';
  a.title = tx('Buka terminal XStarZG di M5 untuk trigger entry (bias H1/H4 tetap ditampilkan di sana)',
    'Open the XStarZG terminal on M5 for entry triggers (H1/H4 bias is still shown there)');
  return a;
}

function cell(text, className, label) {
  const td = document.createElement('td');
  td.textContent = text;
  if (className) td.className = className;
  if (label) td.setAttribute('data-l', label);
  return td;
}

/* Pemisah kelompok di dalam tabel: RUNNING (posisi berjalan) dan BARU
   (pantau entry). Dulu dua keadaan ini bercampur dan diurutkan hanya lewat
   skor, sehingga pair yang sudah berjalan menyelinap di antara pair baru yang
   masih menunggu entry. */
const GROUP_COLSPAN = 10;
function isRunningRow(row) {
  const m5 = row && row.m5;
  return !!(m5 && m5.ready && m5.entryPassed && !m5.tp1Passed);
}
function groupHeaderRow(body, text, color) {
  const tr = document.createElement('tr');
  tr.className = 'group-row';
  const td = document.createElement('td');
  td.colSpan = GROUP_COLSPAN;
  td.style.cssText = 'padding:8px 10px;font-size:11.5px;font-weight:700;letter-spacing:.3px;color:' + color +
    ';background:rgba(148,163,184,.08);border-top:1px solid rgba(148,163,184,.18);';
  td.textContent = text;
  tr.appendChild(td);
  body.appendChild(tr);
  return tr;
}
function groupHeaderText(kind, count) {
  if (kind === 'running') {
    return '▶ ' + tf('RUNNING — posisi berjalan, jangan entry lagi', 'RUNNING — position in progress, do not enter again', {}) +
      ' (' + count + ')';
  }
  return '🆕 ' + tf('BARU — pantau level entry', 'NEW — watch the entry level', {}) + ' (' + count + ')';
}

function scoreCell(row) {
  const td = document.createElement('td');
  td.setAttribute('data-l', colLabel('Skor', 'Score'));
  const wrap = document.createElement('div');
  wrap.className = 'score';
  const n = document.createElement('span');
  n.className = 'n';
  n.textContent = String(row.score);
  const bar = document.createElement('div');
  bar.className = 'bar';
  const fill = document.createElement('span');
  fill.style.width = Math.max(6, Math.min(100, row.score)) + '%';
  if (row.tier === 'ELITE') fill.className = 'fill-elite';
  bar.appendChild(fill);
  wrap.appendChild(n);
  wrap.appendChild(bar);
  td.appendChild(wrap);
  const tag = document.createElement('span');
  if (row.scoreKind === 'LIQ') {
    tag.className = 'tag tier-liq';
    tag.textContent = 'LIQ';
    tag.title = tx('Skor likuiditas/volume/tekanan beli (riwayat candle pool belum cukup untuk engine 18 pilar)',
      'Liquidity/volume/buy-pressure score (pool candle history is too short for the 18-pillar engine)');
  } else if (!row.m5 || !row.m5.ready) {
    /* Skor TF besar hanya BIAS. Menempelkan lencana PRO di sini membuat baris 88
       terlihat seperti izin entry, padahal terminal M5 bisa NEUTRAL. Berlaku untuk
       SEMUA kelas aset (crypto, saham, forex, logam) supaya tidak ada standar ganda. */
    tag.className = 'tag tier-bias';
    tag.textContent = 'BIAS ' + (row.timeframe || 'H1');
    tag.title = tf('Skor ini mengukur bias {tf}, bukan entry. Entry menunggu trigger M5',
      'This score measures {tf} bias, not an entry. An entry waits for the M5 trigger', { tf: row.timeframe || 'H1' }) +
      (row.m5 ? ' (M5 ' + row.m5.direction + ' ' + row.m5.score + '/100).' : tx(' (belum dihitung siklus ini).', ' (not computed this cycle).'));
  } else {
    tag.className = 'tag ' + (TIER_CLASS[row.tier] || '');
    tag.textContent = row.tier || '';
  }
  /* Skor di bawah gate ditulis apa adanya. Baris alarm yang levelnya dibekukan
     tetap tampil walau skornya turun, jadi tanpa label ini angka 55–59 terbaca
     seperti lolos gate padahal bukan. */
  if (row.scoreKind !== 'LIQ' && isFinite(row.score) && row.score < CFG.minScore) {
    const low = document.createElement('span');
    low.className = 'tag tier-bias';
    low.style.marginLeft = '4px';
    low.textContent = 'GATE ' + CFG.minScore;
    low.title = tf('Skor {score} di bawah ambang {min} — baris ini bukan izin entry',
      'Score {score} is below the {min} gate — this row is not an entry permit',
      { score: row.score, min: CFG.minScore });
    td.appendChild(low);
  }
  td.appendChild(tag);
  return td;
}

function dirCell(row) {
  const td = document.createElement('td');
  td.setAttribute('data-l', colLabel('Arah', 'Direction'));
  /* Baris alarm menampilkan ARAH RENCANA (level yang dibekukan), bukan bias H1
     siklus ini. Dulu arah berubah jadi NEUTRAL padahal rencana alarm tetap SELL,
     sehingga barisnya terbaca seperti setup yang berbeda. */
  const shownDir = (row._alarm && row.m5 && row.m5.planDir) ? row.m5.planDir : row.direction;
  const span = document.createElement('span');
  span.className = shownDir === 'LONG' ? 'bias-long' : (shownDir === 'SHORT' ? 'bias-short' : 'bias-flat');
  span.textContent = shownDir || '—';
  td.appendChild(span);
  if (row._alarm && row.m5 && row.m5.planDir) {
    const planTag = document.createElement('span');
    planTag.className = 'sub';
    planTag.textContent = tx('arah rencana alarm', 'the alarm plan direction');
    td.appendChild(planTag);
  }
  /* Skor dekat 50 = tidak ada tekanan arah. Menampilkan "SELL" telanjang pada
     skor 51 membuat orang mengira TF besar sudah kompak sell, padahal terminal
     akan menulis NETRAL untuk angka yang sama. Beri penanda eksplisit. */
  const score = Number(row.score);
  if (Number.isFinite(score) && score < 56 && row.direction && row.direction !== 'NETRAL') {
    const weak = document.createElement('span');
    weak.className = 'sub';
    weak.textContent = tx('bias lemah', 'weak bias');
    td.appendChild(weak);
  }
  if (row.action && row.action !== row.direction) {
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = row.action;
    td.appendChild(sub);
  }
  return td;
}

function tfCell(row) {
  const td = document.createElement('td');
  td.setAttribute('data-l', colLabel('Tangga TF', 'TF ladder'));
  const span = document.createElement('span');
  span.className = 'tf';
  if (!row.tfRows || !row.tfRows.length) {
    span.textContent = '—';
  } else {
    span.innerHTML = row.tfRows.map(r => {
      const mark = r.bias === 'BULLISH' ? '▲' : r.bias === 'BEARISH' ? '▼' : '◆';
      const cls = r.bias === 'BULLISH' ? 'up' : r.bias === 'BEARISH' ? 'down' : 'flat';
      return '<b>' + r.id + '</b><span class="' + cls + '">' + mark + '</span>';
    }).join(' ') + (row.agreement !== null ? ' · ' + Math.round(row.agreement) + '%' : '');
  }
  if (row.m5) {
    const trig = document.createElement('span');
    /* READY hanya untuk level yang BELUM dilewati harga. Kalau harga sudah
       menembus entry (dan TP1 belum kena), trade-nya sedang berjalan: itu
       RUNNING, bukan izin entry baru. Dulu dua keadaan ini sama-sama ditulis
       READY sehingga pembaca masuk di harga yang sudah jauh dari entry. */
    const running = !!(row.m5.ready && row.m5.entryPassed && !row.m5.tp1Passed);
    trig.className = 'trig wait';
    if (running) trig.style.color = '#fbbf24';
    const waited = Math.max(0, Math.round((row.m5.stableMs || 0) / 1000));
    trig.textContent = running
      ? tf('M5 ▶ RUNNING — entry {entry} sudah lewat', 'M5 ▶ RUNNING — entry {entry} already passed',
        { entry: fmtPrice(row.m5.levels && row.m5.levels.entry) })
      : row.m5.ready && row.m5.paused
      ? 'ALARM DITAHAN · ' + fmtPrice(row.m5.levels && row.m5.levels.entry) + ' — ' +
        (row.m5.paused === 'dir' ? tx('arah M5 berbalik, level tetap', 'M5 direction flipped, level unchanged')
          : row.m5.paused === 'feed' || row.m5.paused === 'stale' ? tx('feed M5 sedang jeda, level tetap', 'M5 feed paused, level unchanged')
          : row.m5.paused === 'veto' ? tx('gate menolak siklus ini, level tetap', 'gate rejected this cycle, level unchanged')
          : tx('skor turun siklus ini, level tetap', 'score fell this cycle, level unchanged'))
      : row.m5.ready
      ? 'M5 ✓ SETUP @ ' + fmtPrice(row.m5.levels && row.m5.levels.entry) + ' — ' + tx('cek terminal', 'check the terminal')
      : row.m5.snapshotOnly && row.m5.engineOk && row.m5.direction === row.direction
      ? tx('M5 ✓ SETUP (snapshot) — cek terminal', 'M5 ✓ SETUP (snapshot) — check the terminal')
      : row.m5.feedProblem === 'feed'
      ? tx('M5 feed estimasi — tunggu feed asli', 'M5 feed is an estimate — wait for a real feed')
      : row.m5.feedProblem === 'stale'
      ? tx('M5 data basi — tunggu candle baru (market tutup atau feed berhenti)', 'M5 data is stale — wait for a new candle (market closed or feed stopped)')
      : (row.m5.readyNow
        ? tf('M5 searah {sec} dtk — tunggu 2 mnt', 'M5 aligned {sec}s — hold for 2 min', { sec: waited })
        : 'M5 ' + row.m5.direction + ' ' + row.m5.score);
    const heldMin = Math.max(1, Math.round((row.m5.heldMs || 0) / 60000));
    if (running) {
      trig.title = tf('Harga sudah melewati entry {entry}: posisi ini sedang berjalan. Jangan entry di sini — tunggu setup baru atau kelola posisi yang sudah ada.',
        'Price already passed the entry at {entry}: this position is running. Do not enter here — wait for a new setup or manage the position you already hold.',
        { entry: fmtPrice(row.m5.levels && row.m5.levels.entry) });
    }
    if (!trig.title && row.m5.feedProblem) {
      trig.title = row.m5.feedProblem === 'feed'
        ? tx('M5 feed estimasi — tunggu feed asli', 'M5 feed is an estimate — wait for a real feed')
        : tx('M5 data basi — tunggu candle baru (market tutup atau feed berhenti)', 'M5 data is stale — wait for a new candle (market closed or feed stopped)');
    }
    if (!trig.title && row.m5.ready && row.m5.paused) {
      trig.title = tx('Level entry dibekukan dan TIDAK berubah walau data/gate sedang jeda. Rencana alarm tetap berlaku sampai harga menyentuh entry (jadi setup), SL, atau TP1.',
        'The entry level is frozen and does NOT change while data or the gate is paused. The alarm plan stands until price touches the entry (it becomes a setup), the stop, or TP1.');
    }
    trig.title = trig.title || (row.m5.ready
      ? tf('READY bertahan {min} mnt — level entry dibekukan di {entry} dan TIDAK berubah tiap siklus. Alarm/order dari level ini berlaku sampai batal: arah M5 berbalik, harga menembus SL, atau gate menolak 2 siklus berturut-turut.',
        'READY held {min} min — the entry level is frozen at {entry} and does NOT change each cycle. An alarm/order from this level stands until it is cancelled: M5 direction flips, price breaks the stop, or the gate rejects it for 2 consecutive cycles.',
        { min: heldMin, entry: fmtPrice(row.m5.levels && row.m5.levels.entry) })
      : (row.m5.readyNow
        ? tf('Trigger M5 sudah searah tetapi belum matang (baru {sec} dtk, syarat 2 menit). Level entry belum ditulis dan order belum boleh dipasang — sinyal yang berubah beberapa menit kemudian lebih berbahaya daripada sinyal yang telat.',
          'The M5 trigger is aligned but not mature yet ({sec}s, requires 2 minutes). No entry level is printed and no order should be placed — a signal that dies minutes later is worse than a late one.', { sec: waited })
        : tf('Bias H1 hanya acuan. Entry belum siap: M5 {dir} {score}/100 — tunggu trigger searah di M5. Kalau harga sudah jauh dari zona, tunggu setup baru, jangan kejar.',
          'H1 bias only. The entry is not ready: M5 {dir} {score}/100 — wait for an aligned M5 trigger. If price has already run past the zone, wait for a new setup; do not chase.', { dir: row.m5.direction, score: row.m5.score })));
    span.appendChild(trig);
    if (!row.m5.ready) {
      const lost = state.m5Lost.get(row.symbol);
      if (lost && Date.now() - lost.at < 10 * 60 * 1000) {
        const badge = document.createElement('span');
        badge.className = 'trig wait';
        badge.style.color = '#fbbf24';
        badge.textContent = tf('READY gugur {min}m lalu', 'READY lost {min}m ago', { min: Math.max(1, Math.round((Date.now() - lost.at) / 60000)) });
        badge.title = tx('Trigger M5 sempat READY lalu berbalik — level entry yang tadi tayang sudah dibatalkan. Jangan pasang order dari level itu.', 'The M5 trigger was READY and then reversed — the entry level shown earlier is cancelled. Do not place an order from that level.');
        span.appendChild(badge);
      }
    }
  } else if (row.pass) {
    const trig = document.createElement('span');
    trig.className = 'trig wait';
    trig.textContent = 'M5 —';
    trig.title = tx('Trigger M5 belum bisa dihitung pada siklus ini.', 'The M5 trigger could not be computed this cycle.');
    span.appendChild(trig);
  }
  td.appendChild(span);
  return td;
}

function isNew(row) {
  const first = state.firstSeen.get(row.symbol);
  return first && Date.now() - first < CFG.newBadgeMs;
}

function markSeen(row) {
  if (!row.pass) return;
  if (!state.seenEligible.has(row.symbol)) {
    state.seenEligible.add(row.symbol);
    state.firstSeen.set(row.symbol, Date.now());
    /* Disimpan per sesi: tanpa ini, satu kali muat ulang halaman membuat semua
       baris dicap NEW lagi padahal instrumennya sama — persis yang membuat
       level yang tadi "menunggu order" terlihat seperti sinyal baru. */
    saveSeen();
  }
}

const SEEN_KEY = 'xs_scr_seen_v1';
function loadSeen() {
  try { return JSON.parse(sessionStorage.getItem(SEEN_KEY) || '{}') || {}; } catch (e) { return {}; }
}
function saveSeen() {
  try { sessionStorage.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(state.firstSeen))); } catch (e) {}
}
/* Latch READY disimpan di perangkat. Tanpa ini, satu muat ulang halaman atau
   pindah tab Terminal -> Screener menghapus level yang sudah tayang dan
   memulai lagi hitungan "tunggu 2 menit", jadi baris yang tadi SETUP terlihat
   hilang dan instrumennya seolah berganti. Level yang dipulihkan tetap dinilai
   ulang setiap siklus: arah berbalik, SL/TP1 tersentuh, feed basi, atau gate
   menolak akan melepasnya dengan alasan yang tertulis. */
const LATCH_KEY = 'xs_scr_latch_v1';
const LATCH_TTL = 24 * 3600e3;
function loadLatchStore() {
  try { return JSON.parse(localStorage.getItem(LATCH_KEY) || '{}') || {}; } catch (e) { return {}; }
}
function saveLatchStore() {
  try {
    const now = Date.now();
    const latches = {};
    state.m5Latch.forEach((v, sym) => {
      if (!v || !v.levels || !isFinite(Number(v.levels.entry))) return;
      if (now - Number(v.since || 0) > LATCH_TTL) return;
      latches[sym] = v;
    });
    const ready = {};
    state.m5ReadySince.forEach((at, sym) => {
      if (!at || now - Number(at) > CFG.readyConfirmMs * 5) return;
      ready[sym] = at;
    });
    localStorage.setItem(LATCH_KEY, JSON.stringify({ latches, ready, at: now }));
  } catch (e) {}
}
(function restoreLatchStore() {
  const store = loadLatchStore();
  const now = Date.now();
  const latches = (store && store.latches) || {};
  Object.keys(latches).forEach(sym => {
    const v = latches[sym];
    if (!v || !v.levels || !isFinite(Number(v.levels.entry))) return;
    if (now - Number(v.since || 0) > LATCH_TTL) return;
    state.m5Latch.set(sym, v);
  });
  const ready = (store && store.ready) || {};
  Object.keys(ready).forEach(sym => {
    const at = Number(ready[sym]);
    if (!isFinite(at) || now - at > CFG.readyConfirmMs * 5) return;
    if (state.m5Latch.has(sym)) return;
    state.m5ReadySince.set(sym, at);
  });
  /* READY dari snapshot harus TAMPIL saat halaman dibuka, bukan setelah siklus
     scan pertama (yang bisa 15-30 detik). Tanpa ini baris yang tadi ditandai
     "pasang alarm di <entry>" terlihat hilang saat pengguna kembali ke halaman. */
  try { if (seedLatchRows()) renderCex(); } catch (e) {}
})();

/* Bangun baris tabel dari level READY yang tersimpan. Dipakai saat halaman
   dimuat dan sebelum tiap siklus scan, supaya level alarm tidak berkedip hilang. */
function seedLatchRows() {
  let added = 0;
  try {
    const now = Date.now();
    state.m5Latch.forEach((v, sym) => {
      if (!v || !v.levels || !isFinite(Number(v.levels.entry))) return;
      if (now - Number(v.since || 0) > LATCH_TTL) return;
      const table = v.table || (String(v.assetClass || '').toUpperCase() === 'CRYPTO' ? 'cex' : 'tradfi');
      if (table !== 'cex') return;
      const key = String(sym).toUpperCase();
      if (state.cexRows.has(key)) return;
      const lv = v.levels;
      const px = Number(v.lastPrice) > 0 ? Number(v.lastPrice) : null;
      const score = Number(v.score) || 0;
      const row = {
        symbol: key, name: key, assetClass: 'CRYPTO', price: px, changePct: null,
        score: score, quality: score, tier: 'READY', eligible: true,
        direction: String(v.dir || '').toUpperCase(), action: 'WAIT',
        agreement: null, tfRows: [], winRate: null, levels: lv, vetoes: [], gates: [],
        timeframe: 'H1', extra: true, scanAt: now, seeded: true,
        binanceSymbol: key.replace('/', ''), h1Candles: null, d1Candles: null,
        source: 'latch', at: now,
        m5: {
          score: score, direction: String(v.dir || '').toUpperCase(), eligible: true,
          scalpEligible: false, levels: lv, livePrice: px,
          entryPassed: false, tp1Passed: false, feedProblem: '', snapshotOnly: false,
          engineOk: true, readyNow: false, readySince: Number(v.since) || now,
          stableMs: now - (Number(v.since) || now), heldMs: now - (Number(v.since) || now),
          ready: true, paused: v.paused || '', latchTable: 'cex'
        }
      };
      row.pass = true;
      state.cexRows.set(key, row);
      added++;
    });
  } catch (e) {}
  return added;
}

/* Lencana NEW hanya berguna untuk instrumen yang benar-benar baru masuk daftar.
   Satu jam setelah pertama terlihat, instrumen itu bukan berita lagi. */
(function restoreSeen() {
  const saved = loadSeen();
  const now = Date.now();
  Object.keys(saved).forEach(sym => {
    const at = Number(saved[sym]);
    if (!isFinite(at) || now - at > 3600000) return;
    state.seenEligible.add(sym);
    state.firstSeen.set(sym, at);
  });
})();

/* Kolom rencana menjawab satu pertanyaan: SEKARANG pasang order apa?
   Dulu kolom ini hanya menampilkan level + kalimat "bias saja ... jangan market",
   sehingga pembaca tidak pernah tahu apakah harus memasang limit, atau justru
   tidak boleh memasang order sama sekali. Sekarang dua keadaan itu ditulis
   sebagai perintah yang berbeda dan tidak bisa tertukar. */
/* Sebab pembatalan READY, ditulis apa adanya. Tanpa ini kolom rencana hanya
   bilang "READY gugur" dan pembaca menebak-nebak apa yang berubah. */
function lostReasonText(reason) {
  if (reason === 'stale') return tx('data M5 sudah basi (market tutup / feed berhenti) — level dibatalkan', 'the M5 data is stale (market closed / feed stopped) — the level is cancelled');
  if (reason === 'feed') return tx('feed M5 masih estimasi — level dibatalkan', 'the M5 feed is an estimate — the level is cancelled');
  if (reason === 'tp1') return tx('harga mencapai TP1 level yang tayang — rencana selesai', 'price reached TP1 of the level that was shown — the plan is complete');
  if (reason === 'sl') return tx('harga menembus SL level yang tayang', 'price broke the stop of the level that was shown');
  if (reason === 'dir') return tx('arah M5 berbalik', 'M5 direction flipped');
  if (reason === 'veto') return tx('gate menolak 2 siklus berturut-turut', 'the gate rejected it for 2 consecutive cycles');
  if (reason === 'score') return tx('skor jatuh 2 siklus berturut-turut', 'the score fell for 2 consecutive cycles');
  return tx('trigger tidak lagi searah', 'the trigger is no longer aligned');
}

/* Alasan entry belum terbit, dibaca dari angka siklus ini (bukan tebakan).
   Beda sebab, beda tindakan: arah lawan = tunggu pembalikan; gate menolak =
   tunggu struktur HTF; skor kurang = tunggu konfluensi. Kalau semuanya ditulis
   "M5 belum searah", trader menunggu hal yang salah. */
function m5BlockReason(row) {
  const m5 = row.m5;
  if (!m5) return tx('M5 belum dihitung', 'M5 not computed');
  if (m5.snapshotOnly) {
    return tx('baris snapshot (feed Yahoo): level entry hanya dari terminal broker — angka di sini acuan, bukan order',
      'snapshot row (Yahoo feed): the entry level comes only from the broker terminal — the numbers here are reference, not an order');
  }
  if (m5.feedProblem === 'feed') {
    return tx('M5 feed estimasi — tunggu feed asli', 'M5 feed is an estimate — wait for a real feed');
  }
  if (m5.feedProblem === 'stale') {
    return tx('M5 data basi — tunggu candle baru (market tutup atau feed berhenti)', 'M5 data is stale — wait for a new candle (market closed or feed stopped)');
  }
  const dirTxt = (m5.direction || '—') + (m5.score != null ? ' ' + m5.score + '/100' : '');
  if (m5.direction !== row.direction) {
    return tf('M5 {m5} — M5 tidak searah dengan bias {tf}', 'M5 {m5} — M5 is not aligned with the {tf} bias',
      { m5: dirTxt, tf: row.timeframe || 'H1' });
  }
  if (m5.eligible !== true && m5.scalpEligible !== true) {
    return tf('M5 {m5} searah, tetapi engine belum menyatakan setup siap — alasan lengkap ada di terminal (Entry M5)',
      'M5 {m5} is aligned, but the engine has not declared the setup ready — the full reason is in the terminal (Entry M5)',
      { m5: dirTxt });
  }
  if (Number(m5.score) < CFG.minScore) {
    return tf('skor {score} < {min} (M5)', 'score {score} < {min} (M5)', { score: m5.score, min: CFG.minScore });
  }
  return tx('trigger M5 sudah searah — level entry menunggu matang 2 menit',
    'M5 aligned — the entry level is holding for 2 minutes');
}

function planCell(row) {
  const td = document.createElement('td');
  td.className = 'plan';
  td.setAttribute('data-l', colLabel('Rencana', 'Plan'));
  const m5 = row.m5;
  const m5lv = m5 && m5.ready && m5.levels ? m5.levels : null;
  const dirWord = row.direction === 'LONG' ? 'BUY' : 'SELL';
  const isSnapshot = row.assetClass !== 'CRYPTO';
  /* Baris mode longgar: muncul karena skor mendekati ambang, BUKAN karena lolos.
     Tidak ada M5, tidak ada level, tidak masuk jurnal, tidak dikirim ke Telegram. */
  if (row._cand) {
    const vetoTxt = (row.vetoes && row.vetoes.length)
      ? row.vetoes.slice(0, 2).join('; ')
      : (row.score < CFG.minScore ? tf('skor {score} < ambang {min}', 'score {score} < gate {min}', { score: row.score, min: CFG.minScore })
        : tf('konsensus TF < {min}%', 'TF consensus < {min}%', { min: CFG.minAgreement }));
    td.innerHTML =
      '<strong style="color:#fbbf24;letter-spacing:.2px;">' + tx('KANDIDAT — BUKAN SINYAL', 'CANDIDATE — NOT A SIGNAL') + '</strong>' +
      '<span class="sub">' + tx('mode longgar', 'loose mode') + ': ' + row.score + '/100 · ' + String(vetoTxt).replace(/[<>&]/g, '') + '</span>' +
      '<span class="sub">' + tx('tidak masuk jurnal, tidak dikirim ke Telegram, tidak menyuruh pasang order', 'not journaled, not sent to Telegram, and not an order instruction') + '</span>';
    td.appendChild(detailLink(row.symbol));
    return td;
  }
  /* LEVEL JAUH DARI HARGA = TIDAK DIPAKAI.
     Kasus nyata: baris saham menulis BUY 423,25 sementara harga live 347 —
     level itu datang dari snapshot lama, bukan dari pasar sekarang. Menampilkan
     angka itu sebagai "pasang alarm" sama dengan menyuruh entry di harga yang
     tidak ada. Batas 3% cukup lebar untuk volatilitas normal, cukup ketat untuk
     menangkap level basi. */
  if (m5lv && isFinite(m5lv.entry) && Number(m5.livePrice) > 0 &&
      Math.abs(m5lv.entry - Number(m5.livePrice)) / Number(m5.livePrice) > 0.03) {
    const gapPct = ((m5lv.entry - Number(m5.livePrice)) / Number(m5.livePrice)) * 100;
    td.innerHTML =
      '<strong style="color:#94a3b8;letter-spacing:.2px;">' + tx('LEVEL BASI — JANGAN DIPAKAI', 'STALE LEVEL — DO NOT USE') + '</strong>' +
      '<span class="sub" style="color:#fbbf24;">' +
      tf('level {entry} berjarak {pct}% dari harga sekarang {price}; angka ini dari snapshot/siklus lama',
        'level {entry} is {pct}% away from the current price {price}; this number comes from an older snapshot/cycle',
        { entry: fmtPrice(m5lv.entry), pct: gapPct.toFixed(1), price: fmtPrice(m5.livePrice) }) + '</span>' +
      '<span class="sub">' + tx('tunggu level baru dari siklus berikutnya; keputusan akhir di terminal',
        'wait for a new level from the next cycle; the final decision is in the terminal') + '</span>';
    td.appendChild(detailLink(row.symbol));
    return td;
  }
  if (m5lv && isFinite(m5lv.entry)) {
    if (isSnapshot) {
      /* TradFi row = snapshot H4 yang dibangun tiap 15 menit dan dihitung dari feed
         Yahoo, sedangkan keputusan entry resmi datang dari feed broker di terminal.
         Kasus nyata UNTR.JK: snapshot menulis PASANG BUY LIMIT sementara terminal
         masih WATCH (M5/M1 berbalik) — order dari snapshot bisa jadi pisau jatuh.
         Jadi untuk baris snapshot perintahnya BUKAN "pasang order", melainkan
         "pasang alarm di level itu", lalu putuskan di terminal. Level tetap
         ditulis lengkap supaya trader tahu persis angka yang ditunggu. */
      /* Tautan membawa levelnya ke terminal (&alert=): kolom alarm di terminal
         langsung terisi, trader tinggal menekan Pasang. Jadi perintah "pasang
         alarm di 24.742,71" benar-benar bisa dijalankan dalam satu klik. */
      td.innerHTML =
        '<strong style="color:#fbbf24;letter-spacing:.2px;">' +
        '<a href="/?symbol=' + encodeURIComponent(row.symbol) + '&tf=M5&alert=' + encodeURIComponent(m5lv.entry) + '" ' +
        'style="color:#fbbf24;text-decoration:none;border-bottom:1px dotted rgba(251,191,36,.6);" ' +
        'title="' + tx('Buka terminal dengan level ini sudah terisi, lalu tekan Pasang', 'Open the terminal with this level prefilled, then press Set') + '">' +
        tf('PASANG ALARM DI {price}', 'SET AN ALARM AT {price}', { price: fmtPrice(m5lv.entry) }) + ' ↗</a></strong>' +
        '<span class="sub">' + tx('alarm harga di terminal — order hanya bila terminal menunjukkan M5 siap', 'terminal price alarm — order only when the terminal shows M5 ready') + '</span>' +
        '<span class="sub">' + tx('acuan', 'reference') + ': ' + dirWord + ' LIMIT ' + fmtPrice(m5lv.entry) +
        ' · <em>SL</em> ' + fmtPrice(m5lv.sl) + ' · <em>TP1</em> ' + fmtPrice(m5lv.tp1) + '</span>';
    } else {
      /* CEX juga radar, bukan order. Baris ini dihitung ulang tiap 15 detik
         (skor, konsensus, trigger M5), jadi level yang tayang bisa berubah atau
         keluar daftar pada siklus berikutnya. Dulu kolom ini menulis "PASANG
         SELL LIMIT" sehingga pembaca memasang order dari angka yang belum tentu
         bertahan semenit, lalu bingung saat barisnya hilang. Sekarang perintahnya
         sama dengan baris snapshot: pasang ALARM di level itu, putuskan di
         terminal saat harga datang. */
      td.innerHTML =
        '<strong style="color:#fbbf24;letter-spacing:.2px;">' +
        '<a href="/?symbol=' + encodeURIComponent(row.symbol) + '&tf=M5&alert=' + encodeURIComponent(m5lv.entry) + '" ' +
        'style="color:#fbbf24;text-decoration:none;border-bottom:1px dotted rgba(251,191,36,.6);" ' +
        'title="' + tx('Buka terminal dengan level ini sudah terisi, lalu tekan Pasang', 'Open the terminal with this level prefilled, then press Set') + '">' +
        tf('PASANG ALARM DI {price}', 'SET AN ALARM AT {price}', { price: fmtPrice(m5lv.entry) }) + ' ↗</a></strong>' +
        '<span class="sub">' + tx('alarm harga di terminal — bukan order', 'terminal price alarm — not an order') + '</span>' +
        '<span class="sub">' + tx('acuan', 'reference') + ': ' + dirWord + ' LIMIT ' + fmtPrice(m5lv.entry) +
        ' · <em>SL</em> ' + fmtPrice(m5lv.sl) + ' · <em>TP1</em> ' + fmtPrice(m5lv.tp1) + '</span>';
    }
  } else {
    /* Kenapa entry belum ada, ditulis APA ADANYA. Dulu semua kasus ditulis
       "trigger M5 belum searah" — padahal sering kali arah M5 sudah sama dan
       yang menahan adalah gerbang engine. Kalimat yang salah membuat trader
       menunggu hal yang tidak akan terjadi. */
    const why = m5BlockReason(row);
    /* Level acuan: pakai level M5 engine (angka yang SAMA dengan terminal).
       Level snapshot H4 hanya dipakai bila M5 belum dihitung siklus ini. */
    const lvSrc = (m5 && m5.levels) ? m5.levels : (row.levels || null);
    const lvLabel = (m5 && m5.levels)
      ? tx('acuan M5 (sama seperti terminal)', 'M5 reference (same as the terminal)')
      : tf('acuan snapshot {tf} — M5 belum dihitung',
        '{tf} snapshot reference — M5 not computed yet', { tf: row.timeframe || 'H4' });
    const refEntry = lvSrc ? lvSrc.entry : null;
    const refSl = lvSrc ? (lvSrc.sl != null ? lvSrc.sl : lvSrc.stopLoss) : null;
    const refTp1 = lvSrc ? lvSrc.tp1 : null;
    const livePrice = m5 && Number.isFinite(m5.livePrice) ? m5.livePrice : null;
    /* Acuan yang jauh dari harga (level snapshot lama) tidak boleh ditulis
       seolah bisa ditunggu. Tandai basi, jangan dipakai. */
    const farFromLive = Number(livePrice) > 0 && Number(refEntry) > 0 &&
      Math.abs(Number(refEntry) - Number(livePrice)) / Number(livePrice) > 0.03;
    let head = '<strong style="color:#fb7185;letter-spacing:.2px;">' + tx('BELUM ADA ORDER — TUNGGU', 'NO ORDER YET — WAIT') + '</strong>';
    let note = '';
    /* M5 BERLAWANAN DENGAN BIAS = TIDAK ADA ENTRY SAMA SEKALI.
       Kasus BARD/USDT: bias H1 LONG (skor 81) sementara M5 SHORT 85. Baris itu
       terbaca seperti sinyal, padahal dua arah saling bertabrakan. Sekarang
       sebabnya ditulis di baris pertama, bukan disembunyikan di baris kecil. */
    const m5DirNow = m5 && m5.direction ? String(m5.direction).toUpperCase() : '';
    const m5Conflicts = m5DirNow && row.direction && m5DirNow !== String(row.direction).toUpperCase();
    if (m5Conflicts) {
      head = '<strong style="color:#94a3b8;letter-spacing:.2px;">' + tx('TIDAK ADA ENTRY — M5 MELAWAN BIAS', 'NO ENTRY — M5 FIGHTS THE BIAS') + '</strong>';
      note = tf('bias {tf} {bias}, tetapi M5 {m5}: tidak ada order sampai M5 berbalik searah. Angka di bawah hanya acuan.',
        '{tf} bias is {bias}, but M5 is {m5}: there is no order until M5 turns the same way. The numbers below are reference only.',
        { tf: row.timeframe || 'H1', bias: row.direction === 'LONG' ? 'LONG' : 'SHORT', m5: m5DirNow });
    } else if (farFromLive) {
      const gap = ((Number(refEntry) - Number(livePrice)) / Number(livePrice)) * 100;
      head = '<strong style="color:#94a3b8;letter-spacing:.2px;">' + tx('LEVEL BASI — JANGAN DIPAKAI', 'STALE LEVEL — DO NOT USE') + '</strong>';
      note = tf('acuan {e} berjarak {pct}% dari harga {p}; level ini dari snapshot lama — tunggu level baru dan putuskan di terminal',
        'reference {e} is {pct}% away from the price {p}; this level is from an older snapshot — wait for a new level and decide in the terminal',
        { e: fmtPrice(refEntry), pct: gap.toFixed(1), p: fmtPrice(livePrice) });
    } else if (m5 && m5.tp1Passed) {
      /* Harga sudah melewati TP1 level ini: bukan lagi "tunggu order",
         melainkan level basi. Menyuruh menunggu di sini = sinyal palsu. */
      head = '<strong style="color:#94a3b8;letter-spacing:.2px;">' + tx('SUDAH LEWAT — TUNGGU SETUP BARU', 'ALREADY MISSED — WAIT FOR A NEW SETUP') + '</strong>';
      note = tf('harga {p} sudah melewati TP1 {t}; level ini basi — jangan dikejar, tunggu setup berikutnya',
        'price {p} already passed TP1 {t}; this level is stale — do not chase it, wait for the next setup',
        { p: fmtPrice(livePrice), t: fmtPrice(refTp1) });
    } else if (m5 && m5.entryPassed) {
      head = '<strong style="color:#fbbf24;letter-spacing:.2px;">' + tx('LEVEL SUDAH TERSENTUH — MENUNGGU KONFIRMASI M5', 'LEVEL ALREADY TOUCHED — WAITING FOR M5 CONFIRMATION') + '</strong>';
      note = tf('harga {p} sudah menyentuh zona {e}; entry tidak lagi di harga itu',
        'price {p} already reached the zone at {e}; the entry is no longer at that price',
        { p: fmtPrice(livePrice), e: fmtPrice(refEntry) });
    }
    td.innerHTML = head +
      '<span class="sub">' + why + '</span>' +
      '<span class="sub">' + lvLabel + ': ' + tx('zona', 'zone') + ' ' + fmtPrice(refEntry) +
      ' · SL ' + fmtPrice(refSl) + ' (' + tx('bukan order', 'not an order') + ')</span>' +
      (note ? '<span class="sub" style="color:#fbbf24;">' + note + '</span>' : '');
    const lost = state.m5Lost.get(row.symbol);
    if (lost && Date.now() - lost.at < 10 * 60 * 1000) {
      const note = document.createElement('span');
      note.className = 'sub';
      note.style.color = '#fbbf24';
      note.textContent = tf('M5 READY gugur {at} UTC ({why}) — level {entry} dibatalkan; tunggu setup baru.',
        'M5 READY lost at {at} UTC ({why}) — level {entry} cancelled; wait for a new setup.',
        { at: wibTime(lost.at), entry: fmtPrice(lost.levels && lost.levels.entry), why: lostReasonText(lost.reason) });
      td.appendChild(note);
    }
  }
  td.appendChild(detailLink(row.symbol));
  return td;
}

/* Kenapa baris ini keluar daftar? Dibaca dari kondisi siklus terakhir, bukan
   ditebak: skor di bawah ambang, konsensus TF turun, atau gate engine (veto /
   top-down) menolak. */
function leaveReason(row) {
  if (!row) return tx('data instrumen gagal dianalisis pada siklus ini', 'instrument data failed to analyse this cycle');
  if (isFinite(row.score) && row.score < CFG.minScore) {
    return tf('skor turun ke {score} (ambang {min})', 'score fell to {score} (gate {min})', { score: row.score, min: CFG.minScore });
  }
  if (row.agreement !== null && row.agreement !== undefined && row.agreement < CFG.minAgreement) {
    return tf('konsensus TF turun ke {pct}% (minimal {min}%)', 'TF consensus fell to {pct}% (minimum {min}%)', { pct: Math.round(row.agreement), min: CFG.minAgreement });
  }
  return tx('gate engine tidak lagi lolos (veto / top-down tidak searah)', 'the engine gate is no longer met (veto / top-down not aligned)');
}

/* Nasib level yang tadi tayang: belum tersentuh, tersentuh tapi belum SL/TP1,
   atau sudah kena SL / TP1. Diisi dari harga siklus berikutnya, jadi pertanyaan
   "limit saya kena lalu kena SL?" dijawab angkanya, bukan cuma "hilang". */
function planStatusText(h) {
  if (!h || !h.entry) {
    return { color: '#94a3b8', text: tx('tidak ada level yang sempat tayang — tidak ada yang bisa terisi', 'no level was ever shown — nothing could be filled') };
  }
  const at = wibTime(h.touchedAt || h.publishedAt || h.ts);
  if (h.outcome === 'SL') {
    return { color: '#fb7185', text: tf('entry tersentuh {at} UTC lalu SL kena sebelum TP1 — rencana ini KALAH', 'entry was reached {at} UTC and SL hit before TP1 — this plan LOST', { at }) };
  }
  if (h.outcome === 'TP1') {
    return { color: '#34d399', text: tf('entry tersentuh {at} UTC lalu TP1 kena', 'entry was reached {at} UTC and TP1 hit', { at }) };
  }
  if (h.touchedAt) {
    return { color: '#fbbf24', text: tf('entry tersentuh {at} UTC, belum SL/TP1', 'entry was reached {at} UTC, neither SL nor TP1 yet', { at }) };
  }
  return { color: '#94a3b8', text: tx('entry belum tersentuh — limit tidak jadi terisi', 'entry never reached — the limit was never filled') };
}

/* Sebab gate, per instrumen. Tanpa panel ini, hari tanpa sinyal hanya
   menampilkan "0 passed" tanpa bisa dibaca: skor kurang, veto, konsensus, atau
   M5 belum searah. Ambangnya TIDAK diubah — panel hanya menjelaskan. */
function gateReason(row) {
  if (row.pass) {
    if (row.m5 && row.m5.ready) return tx('lolos gate H1 dan trigger M5 masih segar — cek terminal untuk izin order', 'the H1 gate passed and the M5 trigger is still fresh — check the terminal for permission to order');
    if (row.m5 && row.m5.readyNow) return tx('lolos gate H1 — M5 searah, menunggu matang 2 menit', 'passed the H1 gate — M5 aligned, holding for 2 minutes');
    return tx('lolos gate H1 — menunggu trigger M5 searah', 'passed the H1 gate — waiting for an aligned M5 trigger');
  }
  const why = [];
  if (!isFinite(row.score) || row.score < CFG.minScore) {
    why.push(tf('skor {score} < {min}', 'score {score} < {min}', { score: isFinite(row.score) ? row.score : '—', min: CFG.minScore }));
  }
  if (row.vetoes && row.vetoes.length) {
    why.push(tx('veto: ', 'veto: ') + row.vetoes.slice(0, 3).join(', '));
  }
  if (row.agreement !== null && row.agreement !== undefined && row.agreement < CFG.minAgreement) {
    why.push(tf('konsensus {pct}% < {min}%', 'agreement {pct}% < {min}%', { pct: Math.round(row.agreement), min: CFG.minAgreement }));
  }
  if (row.eligible !== true) {
    why.push(tx('engine belum menyatakan setup siap', 'engine has not declared the setup ready'));
  }
  if (!row.m5) {
    why.push(tx('M5 belum dihitung', 'M5 not computed'));
  } else if (!row.m5.readyNow && row.m5.direction !== row.direction) {
    why.push(tx('M5 tidak searah dengan bias H1', 'M5 is not aligned with the H1 bias'));
  }
  return why.join(' · ') || tx('tidak memenuhi gate', 'does not meet the gate');
}

function renderGatePanel(all) {
  const box = el('gatePanel');
  const body = el('rowsGate');
  const sum = el('gateSum');
  if (!box || !body || !sum) return;
  if (!all || !all.length) {
    box.hidden = true;
    body.textContent = '';
    return;
  }
  box.hidden = false;
  const pass = all.filter(r => r.pass).length;
  sum.textContent = tf('Sebab gate per instrumen — {n} dipindai, {pass} lolos (ambang tetap: skor ≥ {min}, tanpa veto, konsensus ≥ {agree}%, M5 matang)',
    'Why the gate fails — {n} scanned, {pass} passed (thresholds unchanged: score ≥ {min}, no veto, agreement ≥ {agree}%, mature M5)',
    { n: all.length, pass, min: CFG.minScore, agree: CFG.minAgreement });
  const sig = 'gate|' + all.map(r => [r.symbol, r.score, r.pass ? 1 : 0, (r.vetoes || []).join('|'), r.agreement, r.m5 ? (r.m5.ready ? 'R' : r.m5.readyNow ? 'W' : r.m5.direction) : '-'].join(':')).join('~');
  if (state.lastSig.gate === sig) return;
  state.lastSig.gate = sig;
  body.textContent = '';
  all.slice()
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .forEach(row => {
      const tr = document.createElement('tr');
      const tdSym = document.createElement('td');
      tdSym.innerHTML = '<b>' + row.symbol + '</b>' + (row.extra ? '<span class="sub">' + tx('pair tambahan', 'extra pair') + '</span>' : '');
      const tdScore = document.createElement('td');
      tdScore.className = 'num ' + (isFinite(row.score) && row.score >= CFG.minScore ? 'up' : 'down');
      tdScore.textContent = isFinite(row.score) ? String(row.score) : '—';
      if (isFinite(row.quality) && row.quality !== row.score) {
        tdScore.textContent += ' (' + Math.round(row.quality) + ')';
        tdScore.title = 'angka dalam kurung = skor mentah sebelum ditahan gerbang';
      }
      const tdCond = document.createElement('td');
      tdCond.innerHTML = (row.eligible === true ? '<span class="up">✓</span> ' : '<span class="down">✗</span> ') + 'engine · ' +
        (row.vetoes && row.vetoes.length ? '<span class="down">✗</span> ' : '<span class="up">✓</span> ') + tx('tanpa veto', 'no veto') + ' · ' +
        (row.agreement === null || row.agreement === undefined
          ? '<span class="sub">—</span>'
          : (row.agreement >= CFG.minAgreement ? '<span class="up">✓</span> ' : '<span class="down">✗</span> ') + Math.round(row.agreement) + '%');
      const tdWhy = document.createElement('td');
      tdWhy.textContent = gateReason(row) +
        (row.gates && row.gates.length ? ' · ' + row.gates.join(', ') : '');
      tr.appendChild(tdSym);
      tr.appendChild(tdScore);
      tr.appendChild(tdCond);
      tr.appendChild(tdWhy);
      body.appendChild(tr);
    });
}

function renderCex() {
  /* Level READY tersimpan dimasukkan lagi di sini, karena peta baris diganti
     utuh oleh tiap siklus scan (pair tambahan yang tidak dipindai bisa hilang). */
  try { seedLatchRows(); } catch (e) {}
  const all = [...state.cexRows.values()];
  const looseTh = Math.max(40, CFG.minScore - 8);
  const passRows = all.filter(r => r.pass);
  passRows.forEach(r => { r._cand = false; });
  const candRows = looseMode ? all.filter(r => !r.pass && r.score >= looseTh) : [];
  candRows.forEach(r => { r._cand = true; });
  /* Baris yang memegang level READY (alarm sudah dipasang pengguna) SELALU
     tampil, walau gate H1 menolaknya di siklus ini. Dulu barisnya keluar dari
     tabel live lalu pindah ke riwayat sebagai "keluar daftar", jadi alarm yang
     sudah dipasang terlihat hilang. Level tetap dibekukan sampai harga
     menyentuh entry, SL, atau TP1. */
  const passSet = new Set(passRows.map(r => r.symbol));
  const alarmRows = all.filter(r => r.m5 && r.m5.ready && !passSet.has(r.symbol));
  alarmRows.forEach(r => { r._alarm = true; });
  const allRows = passRows.concat(alarmRows).concat(candRows).sort((a, b) =>
    (a._cand ? 1 : 0) - (b._cand ? 1 : 0) ||
    ((b.m5 && b.m5.ready) ? 1 : 0) - ((a.m5 && a.m5.ready) ? 1 : 0) ||
    (b.score - a.score) || (b.agreement || 0) - (a.agreement || 0));
  const cap = freeCap(allRows);
  const rows = cap.shown;
  const hiddenPairs = cap.hidden;
  const readyCount = passRows.filter(r => r.m5 && r.m5.ready).length;
  passRows.forEach(markSeen);

  /* Riwayat 24 jam (sama seperti TradFi): simbol yang kemarin lolos lalu hari ini
     tidak, dulu HILANG tanpa jejak — persis yang membuat SOL/USDT terlihat "sinyal
     palsu yang dihapus". Sekarang barisnya tetap tampil sebagai DIBATALKAN,
     lengkap dengan alasan keluar, level yang tadi tayang, dan nasib level itu. */
  const hist = loadHist();
  const nowTs = Date.now();
  Object.keys(hist).forEach(k => { if (nowTs - Number(hist[k].ts || 0) > 24 * 3600e3) delete hist[k]; });
  const liveBySym = {};
  all.forEach(r => { liveBySym[r.symbol] = r; });
  const seen = {};
  [...passRows, ...alarmRows].forEach(r => {
    seen[r.symbol] = true;
    const prev = hist[r.symbol] || {};
    /* Episode baru = simbol ini sebelumnya keluar daftar (punya reason). Dalam
       satu episode, rencana PERTAMA yang tayang dibekukan: baris riwayat harus
       menunjuk level yang benar-benar dilihat pengguna, bukan level siklus
       terakhir yang tidak pernah dia pasang. */
    const base = prev.reason ? null : prev;
    const m5lv = r.m5 && r.m5.ready && r.m5.levels ? r.m5.levels : null;
    let entry = null, sl = null, tp1 = null, publishedAt = 0, touchedAt = 0, outcome = null;
    if (m5lv && !(base && base.entry)) {
      entry = m5lv.entry; sl = m5lv.sl; tp1 = m5lv.tp1; publishedAt = nowTs;
    } else if (base && base.entry) {
      entry = base.entry; sl = base.sl; tp1 = base.tp1;
      publishedAt = base.publishedAt || 0; touchedAt = base.touchedAt || 0; outcome = base.outcome || null;
    }
    hist[r.symbol] = {
      score: r.score, dir: r.direction, tier: r.tier, name: r.name,
      assetClass: 'CRYPTO', timeframe: 'H1', ts: nowTs,
      entry, sl, tp1, publishedAt, touchedAt, outcome, reason: null
    };
  });
  /* Harga siklus berikutnya dipakai untuk menilai level yang SUDAH tayang,
     termasuk setelah barisnya keluar daftar (state.cexRows masih memuat semua
     instrumen yang berhasil dianalisis). */
  Object.keys(hist).forEach(sym => {
    const h = hist[sym];
    if (!h || h.assetClass !== 'CRYPTO' || !h.entry) return;
    const live = liveBySym[sym];
    if (!live || !isFinite(live.price) || live.price <= 0) {
      if (!seen[sym] && !h.reason) h.reason = leaveReason(null);
      return;
    }
    const short = String(h.dir || '').toUpperCase() === 'SHORT';
    if (!h.touchedAt) {
      const crossed = short ? live.price >= h.entry : live.price <= h.entry;
      if (crossed) h.touchedAt = nowTs;
    }
    if (h.touchedAt && !h.outcome && isFinite(h.sl) && isFinite(h.tp1)) {
      const hitSl = short ? live.price >= h.sl : live.price <= h.sl;
      const hitTp = short ? live.price <= h.tp1 : live.price >= h.tp1;
      if (hitSl) h.outcome = 'SL';
      else if (hitTp) h.outcome = 'TP1';
    }
    if (!seen[sym] && !h.reason) h.reason = leaveReason(live);
  });
  saveHist(hist);
  const gone = Object.keys(hist)
    .filter(sym => !seen[sym] && hist[sym] && hist[sym].assetClass === 'CRYPTO' && hist[sym].score != null)
    .map(sym => Object.assign({ symbol: sym }, hist[sym]))
    .sort((a, b) => b.ts - a.ts);

  const body = el('rowsCex');
  el('cexMeta').textContent = all.length
    ? tf('{n} dipindai • {pass} lolos gate H1 • {cand} kandidat longgar • {ready} siap entry M5 • {failed} gagal • {ago}',
      '{n} scanned • {pass} passed the H1 gate • {cand} loose candidates • {ready} ready for an M5 entry • {failed} failed • {ago}',
      { n: all.length, pass: passRows.length, cand: candRows.length, ready: readyCount, failed: state.errors.cex, ago: ago(state.lastCexAt) })
      + (gone.length ? tf(' • {n} keluar daftar (riwayat 24 jam)', ' • {n} left the list (24-hour history)', { n: gone.length }) : '')
    : tx('menunggu scan pertama…', 'waiting for the first scan…');
  el('pillCex').innerHTML = `Crypto CEX: <b>${passRows.length}</b> ${tx('lolos', 'passed')} / ${all.length}`;
  renderGatePanel(all);

  if (!rows.length) {
    /* Tabel live kosong: sembunyikan tabelnya. Riwayat 24 jam punya bagiannya
       sendiri di bawah, jadi halaman tetap pendek dan kosongnya tidak
       menyembunyikan level lama yang masih dilacak. */
    el('tableCex').hidden = true;
    el('stateCex').hidden = false;
    el('stateCex').className = 'empty';
    el('stateCex').textContent = all.length
      ? tf('Belum ada crypto yang lolos gate: skor ≥ {min}, tanpa veto, konsensus TF ≥ {agree}%.',
        'No crypto passes the gate yet: score ≥ {min}, no veto, TF consensus ≥ {agree}%.', { min: CFG.minScore, agree: CFG.minAgreement })
        + (gone.length ? tf(' {n} level lama ada di riwayat 24 jam di bawah.', ' {n} older levels are in the 24-hour history below.', { n: gone.length }) : '')
      : (state.catalogError
        ? tx('Katalog instrumen tidak bisa dimuat (sesi/izin ditolak atau koneksi gagal), jadi daftar crypto belum bisa dipindai. Muat ulang halaman setelah masuk ulang.',
          'The instrument catalog could not be loaded (session/permission denied or connection failed), so the crypto list cannot be scanned yet. Reload the page after signing in again.')
        : tx('Menunggu scan crypto…', 'Waiting for the crypto scan…'));
  } else {
    el('stateCex').hidden = true;
    el('tableCex').hidden = false;
  }
  if (!rows.length && !gone.length) {
    el('cexHist').hidden = true;
    el('rowsCexHist').textContent = '';
    state.lastSig.cex = 'empty';
    return;
  }

  /* Kunci anti-jitter: kalau isi tabel sama dengan yang sudah tergambar, DOM
     tidak disentuh sama sekali. Sebelumnya tiap siklus memanggil
     body.innerHTML = '' sehingga tinggi halaman berubah dan layar HP
     "ikut bergerak" saat CEX/DEX memindai. */
  const sig = 'cex|' + rows.map(r => [r.symbol, r._cand ? 'C' : 'P', r.score, r.direction, r.action,
    r.m5 ? (r.m5.ready ? 'R' : 'W') + r.m5.score + (isRunningRow(r) ? 'RUN' : 'NEW') : '-',
    r.levels && r.levels.entry, r.levels && r.levels.tp1, r.levels && r.levels.sl,
    r.price, r.changePct, isNew(r) ? 1 : 0].join('|')).join('~')
    + '|gone:' + gone.map(g => [g.symbol, g.score, g.ts, g.reason || '', g.entry || '', g.touchedAt || 0, g.outcome || ''].join(':')).join(',');
  if (state.lastSig.cex === sig) return;
  state.lastSig.cex = sig;
  const scrollY = window.scrollY;
  body.textContent = '';
  /* Akun FREE melihat 5 pair; sisanya ditutup dengan satu baris ajakan VIP. */
  if (hiddenPairs > 0) {
    const trCap = document.createElement('tr');
    trCap.innerHTML = '<td colspan="10" style="padding:8px 10px;font-size:12px;color:#94a3b8;">' +
      tf('{shown} dari {total} pair ditampilkan (akun FREE). ', '{shown} of {total} pairs shown (FREE tier). ', { shown: rows.length, total: allRows.length }) +
      '<a class="cta" style="display:inline-block;margin-left:6px;padding:3px 9px;font-size:11px;" href="/?gate=instrument">' +
      tx('VIP: semua pair ↗', 'VIP: all pairs ↗') + '</a></td>';
    body.appendChild(trCap);
  }
  /* Baris yang keluar daftar pindah ke bagian lipat sendiri di bawah tabel:
     level yang sudah berlalu tidak boleh memperpanjang daftar live. */
  const histBody = el('rowsCexHist');
  const histBox = el('cexHist');
  histBody.textContent = '';
  histBox.hidden = !gone.length;
  if (!gone.length) histBox.open = false;
  el('cexHistSum').textContent = gone.length
    ? tf('Riwayat 24 jam — {n} level keluar daftar (klik untuk buka)',
      '24-hour history — {n} levels left the list (click to open)', { n: gone.length })
    : '';

  /* Dua kelompok: RUNNING di atas (posisi sudah jalan), BARU di bawah (pantau
     level entry). Pair yang harga sudah melewati entry tidak dicampur lagi
     dengan pair yang masih menunggu. */
  const cexRunningRows = rows.filter(isRunningRow);
  const cexNewRows = rows.filter(r => !isRunningRow(r));
  const cexOrdered = cexRunningRows.concat(cexNewRows);
  cexOrdered.forEach((row, i) => {
    if (i === 0 && cexRunningRows.length) groupHeaderRow(body, groupHeaderText('running', cexRunningRows.length), '#fbbf24');
    if (i === cexRunningRows.length && cexNewRows.length) groupHeaderRow(body, groupHeaderText('new', cexNewRows.length), '#38bdf8');
    const tr = document.createElement('tr');
    tr.appendChild(cell(String(i + 1), 'num rank', '#'));

    const tdSym = document.createElement('td');
    tdSym.className = 'sym-cell';
    tdSym.setAttribute('data-l', colLabel('Instrumen', 'Instrument'));
    const wrap = document.createElement('div');
    const sym = document.createElement('span');
    sym.className = 'sym';
    sym.textContent = row.symbol;
    wrap.appendChild(sym);
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = row.name + (row.winRate ? ' • WR ' + row.winRate + '%' : '') +
      (row.m5 && !row.m5.ready
        ? tf(' • skor {score} = bias H1', ' • score {score} = H1 bias', { score: row.score })
        : '');
    wrap.appendChild(sub);
    if (isNew(row)) {
      const badge = document.createElement('span');
      badge.className = 'new';
      badge.textContent = tx('BARU', 'NEW');
      wrap.appendChild(badge);
    }
    tdSym.appendChild(wrap);
    tr.appendChild(tdSym);

    tr.appendChild(dirCell(row));
    tr.appendChild(scoreCell(row));
    tr.appendChild(tfCell(row));
    tr.appendChild(cell(fmtPrice(row.price), 'num', colLabel('Harga', 'Price')));
    tr.appendChild(cell(fmtSigned(row.changePct), 'num', 'Δ'));
        tr.appendChild(planCell(row));
    body.appendChild(tr);
  });

  gone.slice(0, 20).forEach(h => {
    const tr = document.createElement('tr');
    tr.style.opacity = '0.62';
    tr.appendChild(cell('—', 'num rank', '#'));

    const tdSym = document.createElement('td');
    tdSym.className = 'sym-cell';
    tdSym.setAttribute('data-l', colLabel('Instrumen', 'Instrument'));
    const sym = document.createElement('span');
    sym.className = 'sym';
    sym.textContent = h.symbol;
    tdSym.appendChild(sym);
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = (h.name || '') + ' • ' + tx('keluar daftar', 'left the list');
    tdSym.appendChild(sub);
    tr.appendChild(tdSym);

    tr.appendChild(dirCell({ direction: h.dir || 'NEUTRAL' }));
    tr.appendChild(scoreCell({ score: h.score, tier: h.tier, assetClass: 'CRYPTO', timeframe: h.timeframe || 'H1' }));
    /* Pengisi kolom Tangga TF: baris riwayat tidak punya tangga TF lagi, tetapi
       tanpa sel ini kolom rencana bergeser satu kolom ke kiri. */
    tr.appendChild(cell('—', 'num', colLabel('Tangga TF + trigger M5', 'TF ladder + M5 trigger')));
    tr.appendChild(cell('—', 'num', colLabel('Harga', 'Price')));
    tr.appendChild(cell('—', 'num', 'Δ'));

    const td = document.createElement('td');
    td.className = 'plan';
    td.setAttribute('data-l', colLabel('Rencana', 'Plan'));
    const goneWord = String(h.dir || '').toUpperCase() === 'LONG' ? 'BUY' : 'SELL';
    const st = planStatusText(h);
    td.innerHTML =
      '<strong style="color:#94a3b8;letter-spacing:.2px;">' + tx('DIBATALKAN — BUKAN SINYAL', 'CANCELLED — NOT A SIGNAL') + '</strong>' +
      '<span class="sub">' + tx('alasan', 'reason') + ': ' + String(h.reason || leaveReason(liveBySym[h.symbol])).replace(/[<>&]/g, '') +
      ' · ' + tf('terakhir lolos {at} UTC', 'last listed {at} UTC', { at: wibTime(h.ts) }) + '</span>' +
      (h.entry
        ? '<span class="sub">' + tx('level yang tadi tayang', 'the level shown') + ': ' + goneWord + ' LIMIT ' + fmtPrice(h.entry) +
          ' · <em>SL</em> ' + fmtPrice(h.sl) + ' · <em>TP1</em> ' + fmtPrice(h.tp1) +
          (h.publishedAt ? ' · ' + tf('tayang {at} UTC', 'shown {at} UTC', { at: wibTime(h.publishedAt) }) : '') + '</span>'
        : '') +
      '<span class="sub" style="color:' + st.color + ';">' + st.text + '</span>' +
      (h.entry
        ? '<span class="sub">' + tx('status dinilai dari harga tutup H1 tiap siklus — bukan wick', 'status is judged from the H1 close each cycle — not wicks') + '</span>'
        : '');
    td.appendChild(detailLink(h.symbol));
    tr.appendChild(td);
    histBody.appendChild(tr);
  });
  if (Math.abs(window.scrollY - scrollY) > 1) window.scrollTo(0, scrollY);
}

function renderDex() {
  const all = [...state.dexRows.values()];
  const ranked = all.filter(r => r.pass)
    .sort((a, b) => (b.score - a.score) || (b.gate.vol24 - a.gate.vol24));
    const dexCap = screenerVip() ? ranked.slice(0, 8) : ranked.slice(0, FREE_SCREENER_ROWS);
  const rows = dexCap;

  const body = el('rowsDex');
  el('dexMeta').textContent = all.length
    ? tf('{n} pool lolos gate • {scored} sudah diskor engine 18 pilar • {ago}',
      '{n} pools passed the gate • {scored} scored by the 18-pillar engine • {ago}',
      { n: all.length, scored: state.dexEnriched || 0, ago: ago(state.lastDexAt) }) +
      (state.errors.dex ? tf(' • {n} skor engine ditunda', ' • {n} engine scores deferred', { n: state.errors.dex }) : '')
    : tx('menunggu scan pertama…', 'waiting for the first scan…');
  el('pillDex').innerHTML = `Meme DEX: <b>${rows.length}</b> ${tx('lolos', 'passed')} / ${all.length}`;

  if (!rows.length) {
    el('tableDex').hidden = true;
    el('stateDex').hidden = false;
    el('stateDex').className = 'empty';
    el('stateDex').textContent = all.length
      ? tx('Tidak ada pool DEX yang lolos gate likuiditas/volume/umur/tekanan beli pada siklus terakhir.',
        'No DEX pool passed the liquidity/volume/age/buy-pressure gate in the last cycle.')
      : (state.errors.dex
        ? tf('{n} pool gagal dianalisis (rate limit GeckoTerminal atau data pool kurang) — dicoba lagi siklus berikutnya.',
          '{n} pools failed analysis (GeckoTerminal rate limit or insufficient pool data) — retried next cycle.', { n: state.errors.dex })
        : tx('Menunggu scan DEX…', 'Waiting for the DEX scan…'));
    return;
  }
  el('stateDex').hidden = true;
  el('tableDex').hidden = false;

  const sig = 'dex|' + rows.map(r => [r.symbol, r.score, r.price, r.gate.liq, r.gate.vol24,
    r.gate.buys, r.gate.sells, r.priceChangeH1,
    r.m5 ? (r.m5.ready ? 'R' : r.m5.readyNow ? 'W' : '-') + r.m5.score : '-'].join('|')).join('~');
  if (state.lastSig.dex === sig) return;
  state.lastSig.dex = sig;
  const scrollY = window.scrollY;
  body.textContent = '';

  rows.forEach((row, i) => {
    const tr = document.createElement('tr');
    tr.appendChild(cell(String(i + 1), 'num rank', '#'));

    const tdSym = document.createElement('td');
    tdSym.className = 'sym-cell';
    tdSym.setAttribute('data-l', colLabel('Token', 'Token'));
    const sym = document.createElement('span');
    sym.className = 'sym';
    sym.textContent = row.symbol;
    tdSym.appendChild(sym);
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = (row.pair || '') + ' • ' + row.network + ' / ' + row.dex;
    tdSym.appendChild(sub);
    /* Titik "worth dicek" untuk DEX: pool aslinya di GeckoTerminal (likuiditas,
       transaksi, dan chart pool), bukan sekadar angka skor di tabel ini. */
    if (row.poolUrl) {
      const link = document.createElement('a');
      link.className = 'detail-link';
      link.href = row.poolUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = tx('pool asli di GeckoTerminal ↗', 'the pool on GeckoTerminal ↗');
      tdSym.appendChild(link);
    }
    tr.appendChild(tdSym);

    tr.appendChild(scoreCell(row));
    tr.appendChild(cell(fmtUsdShort(row.gate.liq), 'num', colLabel('Likuiditas', 'Liquidity')));
    tr.appendChild(cell(fmtUsdShort(row.gate.vol24), 'num', colLabel('Vol 24j', '24h vol')));

    const tdBs = document.createElement('td');
    tdBs.className = 'num';
    tdBs.setAttribute('data-l', colLabel('Beli/Jual', 'Buy/Sell'));
    tdBs.textContent = row.gate.buys + ' / ' + row.gate.sells;
    const ratio = document.createElement('span');
    ratio.className = 'sub';
    ratio.textContent = tx('rasio ', 'ratio ') + row.gate.ratio.toFixed(2);
    tdBs.appendChild(ratio);
    tr.appendChild(tdBs);

    tr.appendChild(cell(fmtAge(row.gate.ageMs), 'num', colLabel('Umur', 'Age')));
    tr.appendChild(cell(fmtPrice(row.price), 'num', colLabel('Harga', 'Price')));
    tr.appendChild(cell(fmtSigned(row.priceChangeH1), 'num', colLabel('Δ 1j', 'Δ 1h')));
    /* Trigger M5 pool: satu-satunya dasar "worth dibeli" di tabel ini. Tanpa
       READY, kolom ini jujur menulis menunggu, bukan menjual sinyal. */
    const tdTrig = document.createElement('td');
    tdTrig.setAttribute('data-l', colLabel('Trigger M5', 'M5 trigger'));
    if (row.m5) {
      const trig = document.createElement('span');
      trig.className = 'trig ' + (row.m5.ready ? 'ready' : 'wait');
      trig.textContent = row.m5.ready
        ? tx('M5 ✓ SETUP — CEK TERMINAL', 'M5 ✓ SETUP — CHECK TERMINAL')
        : (row.m5.readyNow ? tx('M5 searah — tunggu 2 mnt', 'M5 aligned — hold 2 min') : 'M5 ' + row.m5.direction + ' ' + row.m5.score);
      trig.title = row.m5.ready
        ? tx('Trigger M5 pool searah dan sudah mature — level entry dibekukan, boleh dipasang alarm.',
          'The pool M5 trigger is aligned and mature — the entry level is frozen, an alarm may be set.')
        : tx('Trigger M5 pool belum siap. Jangan beli dari skor likuiditas saja.',
          'The pool M5 trigger is not ready. Do not buy from the liquidity score alone.');
      tdTrig.appendChild(trig);
    } else {
      tdTrig.textContent = '—';
      tdTrig.title = tx('Candle M5 pool belum tersedia pada siklus ini.', 'Pool M5 candles are not available this cycle.');
    }
    tr.appendChild(tdTrig);
    tr.appendChild(dexWhyCell(row));
    body.appendChild(tr);
  });
  if (Math.abs(window.scrollY - scrollY) > 1) window.scrollTo(0, scrollY);
}

/* "Kenapa lolos": nilai gate yang benar-benar diukur, bukan label kosong.
   Tanpa ini pengguna hanya melihat skor dan tidak tahu apa yang membuat baris
   itu muncul — atau bahwa skor LIQ bukan izin entry. */
function dexWhyCell(row) {
  const td = document.createElement('td');
  td.className = 'why';
  td.setAttribute('data-l', colLabel('Kenapa lolos', 'Why it passed'));
  const g = row.gate || {};
  const ok = (v) => (v ? ' ✓' : '');
  const gateLine = document.createElement('span');
  gateLine.className = 'sub';
  gateLine.textContent = tx('gate', 'gate') + ': ' +
    'liq ' + fmtUsdShort(g.liq) + ok(g.liq >= CFG.dexGate.minLiquidityUsd) + ' · ' +
    'vol24 ' + fmtUsdShort(g.vol24) + ok(g.vol24 >= CFG.dexGate.minVolume24hUsd) + ' · ' +
    tx('umur ', 'age ') + fmtAge(g.ageMs) + ok(g.ageMs >= CFG.dexGate.minAgeHours * 36e5) + ' · ' +
    'b/s ' + (Number(g.ratio) || 0).toFixed(2) + ok((Number(g.ratio) || 0) >= CFG.dexGate.minBuySellRatio);
  const scoreLine = document.createElement('span');
  scoreLine.className = 'sub';
  scoreLine.textContent = row.scoreKind === 'ENGINE'
    ? tf('skor engine 18 pilar {score} ({tf}) — masih bias, entry tunggu M5 di terminal',
      'engine 18-pillar score {score} ({tf}) — still bias, entry waits for M5 in the terminal', { score: row.score, tf: row.timeframe || 'TF' })
    : tf('skor LIQ {score}/100 = likuiditas + perputaran + tekanan beli; bukan level entry',
      'LIQ score {score}/100 = liquidity + turnover + buy pressure; not an entry level', { score: row.score });
  td.appendChild(gateLine);
  td.appendChild(scoreLine);
  return td;
}

function renderTradFi() {
  const snap = state.tradfi;
  const body = el('rowsTradfi');
  body.innerHTML = '';
  if (!snap) {
    el('tableTradfi').hidden = true;
    el('stateTradfi').hidden = false;
    el('stateTradfi').textContent = tx('Snapshot TradFi belum tersedia. Jalankan `node scripts/build-screener.mjs` lalu deploy ulang.',
      'The TradFi snapshot is not available yet. Run `node scripts/build-screener.mjs` and deploy again.');
    return;
  }
  const builtAt = Date.parse(snap.generatedAt) || 0;
  const ageMin = builtAt ? Math.max(0, Math.round((Date.now() - builtAt) / 60000)) : null;
  const stale = ageMin !== null && ageMin > 45;

  const rows = Array.isArray(snap.instruments) ? snap.instruments : [];

  /* Snapshot hanya berisi instrumen yang LOLOS gate. Tanpa jejak, baris yang
     hilang pada rebuild berikutnya tampak seperti "sinyal palsu" — persis kasus
     UNTR.JK. Sekarang setiap simbol yang pernah tampil disimpan 24 jam; kalau
     tidak lagi lolos, barisnya tetap tampil dengan label KELUAR DAFTAR beserta
     waktu & skor terakhirnya, sehingga jelas ini filter yang berubah, bukan
     sinyal yang dibatalkan diam-diam. */
  const hist = loadHist();
  const nowTs = Date.now();
  const stampTs = builtAt || nowTs;
  Object.keys(hist).forEach(k => { if (nowTs - Number(hist[k].ts || 0) > 24 * 3600e3) delete hist[k]; });
  const seen = {};
  rows.forEach(row => {
    if (!row || !row.symbol) return;
    seen[row.symbol] = true;
    hist[row.symbol] = {
      score: row.score, dir: row.direction, tier: row.tier, name: row.name,
      assetClass: row.assetClass, timeframe: row.timeframe || snap.timeframe, ts: stampTs
    };
  });
  saveHist(hist);
  /* Saat seluruh pasar TradFi tutup (akhir pekan), riwayat 24 jam hanya akan
     menampilkan forex/saham Jumat sebagai "keluar daftar" — menyesatkan. */
  const sessionClosed = snap.marketSession === 'CLOSED';
  const gone = (sessionClosed ? [] : Object.keys(hist))
    .filter(sym => !seen[sym] && hist[sym] && hist[sym].score != null)
    .map(sym => Object.assign({ symbol: sym }, hist[sym]))
    .sort((a, b) => b.ts - a.ts);

  el('tradfiMeta').textContent = tf('{n} dipindai • TF {tf} • {pass} lolos • snapshot {at} UTC',
    '{n} scanned • TF {tf} • {pass} passed • snapshot {at} UTC', { n: snap.universeSize, tf: snap.timeframe, pass: snap.passed, at: wibTime(builtAt) })
    + (ageMin !== null ? tf(' ({min} mnt lalu)', ' ({min} min ago)', { min: ageMin }) : '')
    + (Array.isArray(snap.skippedMarketClosed) && snap.skippedMarketClosed.length
        ? ' • ' + snap.skippedMarketClosed.length + tx(' pasar tutup (dilewati)', ' markets closed (skipped)')
        : '')
    + (stale ? tx(' ⚠️ snapshot lama — angka live ada di terminal', ' ⚠️ stale snapshot — live numbers are in the terminal') : '')
    + tx(' • trigger M5 dihitung saat snapshot dibuat', ' • M5 triggers computed when the snapshot was built')
    + (gone.length ? tf(' • {n} keluar daftar (riwayat 24 jam)', ' • {n} left the list (24-hour history)', { n: gone.length }) : '');
  el('pillTradfi').innerHTML = `TradFi: <b>${snap.passed}</b> ${tx('lolos', 'passed')}`;

  /* Tabel live hanya berisi instrumen yang LOLOS snapshot SEKARANG. Baris yang
     sudah keluar daftar tidak lagi memperpanjang tabel ini — semuanya pindah ke
     bagian riwayat 24 jam di bawah (sama seperti CEX), supaya daftar live bersih
     untuk crypto, forex, saham, dan komoditas. */
  const histBodyT = el('rowsTradfiHist');
  const histBoxT = el('tradfiHist');
  if (histBodyT) histBodyT.textContent = '';
  if (histBoxT) {
    histBoxT.hidden = !gone.length;
    if (!gone.length) histBoxT.open = false;
  }
  if (el('tradfiHistSum')) {
    el('tradfiHistSum').textContent = gone.length
      ? tf('Riwayat 24 jam — {n} instrumen keluar daftar (klik untuk buka)',
        '24-hour history — {n} instruments left the list (click to open)', { n: gone.length })
      : '';
  }

  if (!rows.length && !gone.length) {
    el('tableTradfi').hidden = true;
    el('stateTradfi').hidden = false;
    el('stateTradfi').textContent = sessionClosed
      ? tx('Pasar TradFi sedang tutup (akhir pekan) — tidak ada yang dinilai. Hanya crypto yang aktif 24/7.',
        'TradFi markets are closed (weekend) — nothing is scored. Only crypto trades 24/7.')
      : tf('Belum ada instrumen TradFi yang lolos skor ≥ {min} pada snapshot terakhir.',
        'No TradFi instrument passed a score ≥ {min} in the last snapshot.', { min: snap.thresholds.applied });
    return;
  }
  if (rows.length) {
    el('stateTradfi').hidden = true;
    el('tableTradfi').hidden = false;
  } else {
    el('tableTradfi').hidden = true;
    el('stateTradfi').hidden = false;
    el('stateTradfi').textContent = tf('Belum ada instrumen TradFi yang lolos skor ≥ {min} pada snapshot terakhir.',
      'No TradFi instrument passed a score ≥ {min} in the last snapshot.', { min: snap.thresholds.applied })
      + tf(' {n} instrumen lama ada di riwayat 24 jam di bawah.', ' {n} older instruments are in the 24-hour history below.', { n: gone.length });
  }

  /* Dua kelompok, sama seperti CEX: pair yang sudah RUNNING dipisah dari pair
     baru yang masih pantau level entry. */
  const tradfiShown = screenerVip() ? rows : rows.slice(0, FREE_SCREENER_ROWS);
  const tradfiRun = tradfiShown.filter(isRunningRow);
  const tradfiNew = tradfiShown.filter(r => !isRunningRow(r));
  (tradfiRun.concat(tradfiNew)).forEach((row, i) => {
    if (i === 0 && tradfiRun.length) groupHeaderRow(body, groupHeaderText('running', tradfiRun.length), '#fbbf24');
    if (i === tradfiRun.length && tradfiNew.length) groupHeaderRow(body, groupHeaderText('new', tradfiNew.length), '#38bdf8');
    const tr = document.createElement('tr');
    tr.appendChild(cell(String(i + 1), 'num rank', '#'));

    const tdSym = document.createElement('td');
    tdSym.className = 'sym-cell';
    tdSym.setAttribute('data-l', colLabel('Instrumen', 'Instrument'));
    const sym = document.createElement('span');
    sym.className = 'sym';
    sym.textContent = row.symbol;
    tdSym.appendChild(sym);
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = row.name + ' • ' + (CLASS_LABEL[row.assetClass] || row.assetClass) +
      ' • TF ' + (row.timeframe || snap.timeframe || 'H4');
    tdSym.appendChild(sub);
    tr.appendChild(tdSym);

    /* Baris snapshot = bias TF besar saja. Kata BUY/SELL tanpa penanda ini
       dibaca sebagai perintah order, padahal keputusan ada di terminal. */
    tr.appendChild(dirCell({ direction: row.direction, action: tf('bias {tf} — bukan sinyal', '{tf} bias — not a signal',
      { tf: row.timeframe || snap.timeframe || 'H4' }) }));
    /* Snapshot TradFi hanya satu TF (bias), jadi perlakuannya SAMA dengan crypto
       yang M5-nya belum READY: lencana BIAS, bukan tier PRO/ELITE. */
    tr.appendChild(scoreCell({ score: row.score, tier: row.tier, assetClass: row.assetClass, timeframe: row.timeframe || snap.timeframe || 'H4' }));
    tr.appendChild(cell(fmtPrice(row.price), 'num', colLabel('Harga', 'Price')));
    tr.appendChild(cell(fmtSigned(row.changePct), 'num', 'Δ'));
    /* Baris TradFi kini membawa trigger M5 dari snapshot (scripts/build-screener.mjs),
       jadi kolom ini menyebut PASANG LIMIT atau BELUM ADA ORDER — bukan "bias saja". */
    tr.appendChild(planCell(row));

    body.appendChild(tr);
  });

  /* PANTAU: instrumen yang DIANALISIS snapshot tapi belum lolos gate (mis.
     XAU/USD saat H4 melawan tren, atau indeks AS saat volatilitas tinggi).
     Baris ini tidak menawarkan entry — hanya bias + skor + tautan terminal,
     supaya pembaca tahu alat ini memang menganalisis instrumen favoritnya. */
  const watchRows = (snap.watchlist || []).slice(0, screenerVip() ? 20 : FREE_SCREENER_ROWS).filter(w => w && w.symbol && w.biasOnly === true);
  /* Baris PANTAU punya skor di bawah gate (mis. 55) dan TIDAK punya level
     entry. Diberi judul sendiri supaya tidak terbaca sebagai pair yang lolos. */
  if (watchRows.length) {
    groupHeaderRow(body, '👁 ' + tf('PANTAU — bias saja, belum ada level entry', 'WATCH — bias only, no entry level yet', {}) + ' (' + watchRows.length + ')', '#94a3b8');
  }
  watchRows.forEach(w => {
    const tr = document.createElement('tr');
    tr.style.opacity = '0.85';
    tr.appendChild(cell('—', 'num rank', '#'));
    const tdSymW = document.createElement('td');
    tdSymW.className = 'sym-cell';
    tdSymW.setAttribute('data-l', colLabel('Instrumen', 'Instrument'));
    tdSymW.innerHTML = '<span class="sym">' + escAttr(w.symbol) + '</span><span class="sub">' +
      escAttr(w.name || '') + ' • ' + (CLASS_LABEL[w.assetClass] || escAttr(w.assetClass || '')) + ' • ' +
      tx('pantau', 'watch') + '</span>';
    tr.appendChild(tdSymW);
    tr.appendChild(dirCell({ direction: String(w.direction || 'NEUTRAL').toUpperCase() }));
    tr.appendChild(scoreCell({ score: w.score, tier: w.tier, assetClass: w.assetClass, timeframe: w.timeframe || snap.timeframe || 'H4' }));
    tr.appendChild(cell('—', 'num', colLabel('Harga', 'Price')));
    tr.appendChild(cell('—', 'num', 'Δ'));
    const tdPlanW = document.createElement('td');
    tdPlanW.className = 'plan';
    tdPlanW.setAttribute('data-l', colLabel('Rencana', 'Plan'));
    tdPlanW.innerHTML = '<strong style="color:#fbbf24;">' +
      tx('BIAS SAJA — BELUM SETUP', 'BIAS ONLY — NOT A SETUP YET') + '</strong>' +
      '<span class="sub">' + tf('skor {score}/100, gate {min} — belum lolos, jadi belum ada level entry',
        'score {score}/100, gate {min} — not passed, so there is no entry level yet', { score: w.score, min: snap.thresholds && snap.thresholds.applied }) + '</span>' +
      '<span class="sub">' + tx('periksa M5 di terminal sebelum ambil keputusan', 'check M5 in the terminal before deciding') + '</span>';
    tdPlanW.appendChild(detailLink(w.symbol));
    tr.appendChild(tdPlanW);
    body.appendChild(tr);
  });

  gone.slice(0, 20).forEach(h => {
    const tr = document.createElement('tr');
    tr.style.opacity = '0.62';
    tr.appendChild(cell('—', 'num rank', '#'));

    const tdSym = document.createElement('td');
    tdSym.className = 'sym-cell';
    tdSym.setAttribute('data-l', colLabel('Instrumen', 'Instrument'));
    const sym = document.createElement('span');
    sym.className = 'sym';
    sym.textContent = h.symbol;
    tdSym.appendChild(sym);
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = (h.name || '') + ' • ' + (CLASS_LABEL[h.assetClass] || h.assetClass) + ' • ' + tx('keluar daftar', 'left the list');
    tdSym.appendChild(sub);
    tr.appendChild(tdSym);

    tr.appendChild(dirCell({ direction: h.dir || 'NEUTRAL' }));
    tr.appendChild(scoreCell({ score: h.score, tier: h.tier, assetClass: h.assetClass, timeframe: h.timeframe }));
    tr.appendChild(cell('—', 'num', colLabel('Harga', 'Price')));
    tr.appendChild(cell('—', 'num', 'Δ'));

    const td = document.createElement('td');
    td.className = 'plan';
    td.setAttribute('data-l', colLabel('Rencana', 'Plan'));
    td.innerHTML =
      '<strong style="color:#94a3b8;letter-spacing:.2px;">' + tx('KELUAR DAFTAR — BUKAN SINYAL', 'NO LONGER LISTED — NOT A SIGNAL') + '</strong>' +
      '<span class="sub">' + tf('terakhir lolos {at} UTC', 'last listed {at} UTC', { at: wibTime(h.ts) }) +
      ' · ' + tx('skor', 'score') + ' ' + h.score + '/100</span>' +
      '<span class="sub">' + tx('riwayat 24 jam — tidak lagi memenuhi gate snapshot', '24-hour history — no longer meets the snapshot gate') + '</span>';
    td.appendChild(detailLink(h.symbol));
    tr.appendChild(td);
    if (histBodyT) histBodyT.appendChild(tr);
  });
}

function setLive(label, mode) {
  const dot = el('liveDot');
  const text = el('liveLabel');
  if (!dot || !text) return;
  dot.className = 'dot' + (mode === 'busy' ? ' busy' : mode === 'off' ? ' off' : '');
  /* Teks label sengaja TIDAK berganti tiap siklus (dulu "Live — siklus 15 dtk"
     ↔ "Crypto CEX: memindai…"), karena perubahan lebar teks itu ikut
     menggeser tata letak header di HP. Status memindai cukup dari titik. */
  const base = tf('Live — siklus {sec} dtk', 'Live — {sec}s cycle', { sec: Math.round(CFG.cexCycleMs / 1000) });
  const next = mode === 'off' ? label : base;
  if (text.textContent !== next) text.textContent = next;
}

function padSec(n) {
  return String(Math.max(0, Math.min(999, Math.round(n)))).padStart(3, '0');
}

function tickClock() {
  const pill = el('pillClock');
  if (!pill) return;
  const nextCex = state.lastCexAt ? Math.max(0, CFG.cexCycleMs - (Date.now() - state.lastCexAt)) : 0;
  const nextDex = state.lastDexAt ? Math.max(0, CFG.dexCycleMs - (Date.now() - state.lastDexAt)) : 0;
  /* Detikan tiap detik dulu memakai innerHTML dengan angka yang lebarnya
     berubah-ubah ("14s" → "9s"), sehingga pill menyempit dan tata letak di
     atas ikut bergeser. Sekarang teks berlebar tetap + tabular-nums. */
  const text = `CEX ${padSec(nextCex / 1000)}s • DEX ${padSec(nextDex / 1000)}s`;
  if (pill.textContent !== text) pill.textContent = text;
}

/* ------------------------------- bootstrap -------------------------------- */

function readStoredJwt() {
  try { return localStorage.getItem('xstarzg_jwt') || ''; } catch (error) { return ''; }
}

/* /data/catalog.json dan /data/screener.json di-gate di server. Cookie sesi
   HttpOnly biasanya ikut terkirim, tapi sesi yang hanya tersimpan sebagai
   JWT di localStorage (mis. PWA yang cookie-nya dibersihkan) akan dapat 403 —
   dulu itu membuat katalog kosong sehingga "Crypto CEX" tidak pernah muncul.
   Sekarang 401/403 dicoba ulang dengan header Authorization. */
function loadJson(url) {
  const jwt = readStoredJwt();
  /* v2027.112: token dikirim sejak permintaan PERTAMA. Dulu header baru
     ditambahkan setelah 403, dan bila cookie sesi tidak ikut (PWA / Safari),
     pemilik akun tetap jatuh ke teaser 3 instrumen — pemilik terlihat seperti
     user free. */
  const opts = jwt
    ? { cache: 'no-store', headers: { Authorization: 'Bearer ' + jwt } }
    : { cache: 'no-store' };
  return fetch(url, opts)
    .then(res => {
      if ((res.status === 401 || res.status === 403) && jwt) {
        return fetch(url, { cache: 'no-store', headers: { Authorization: 'Bearer ' + jwt, 'X-Xstarzg-Retry': '1' } });
      }
      return res;
    })
    .then(res => {
      if (!res.ok) throw new Error(url + ' ' + res.status);
      return res.json();
    });
}

/* ---------------------------- TEASER PUBLIK -------------------------------
   Tanpa sesi VIP, katalog & snapshot berbayar ditolak server (403). Halaman
   tetap boleh tampil dengan 3 instrumen mayor yang dihitung di browser dari
   feed publik Binance Vision: skor dan arah saja, tanpa level/trigger. Ini
   materi promosi yang jujur — angka nyata, fitur penuh tetap di balik VIP. */
/* Akun FREE tidak lagi melihat tiga instrumen tetap. Halaman memindai daftar
   mayor ini di browser (feed publik Binance Vision, tanpa endpoint/cron baru),
   mengurutkan skornya, lalu menampilkan TIGA hasil teratas — bukan tiga pair
   yang ditempel. Level entry/SL/TP1 ikut tampil supaya pembaca tahu apakah
   baris itu sudah layak order atau masih pantau. */
const TEASER_SYMBOLS = [
  { symbol: 'BTC/USDT', name: 'Bitcoin', binanceSymbol: 'BTCUSDT' },
  { symbol: 'ETH/USDT', name: 'Ethereum', binanceSymbol: 'ETHUSDT' },
  { symbol: 'SOL/USDT', name: 'Solana', binanceSymbol: 'SOLUSDT' },
  { symbol: 'BNB/USDT', name: 'BNB', binanceSymbol: 'BNBUSDT' },
  { symbol: 'XRP/USDT', name: 'XRP', binanceSymbol: 'XRPUSDT' },
  { symbol: 'ADA/USDT', name: 'Cardano', binanceSymbol: 'ADAUSDT' },
  { symbol: 'DOGE/USDT', name: 'Dogecoin', binanceSymbol: 'DOGEUSDT' },
  { symbol: 'AVAX/USDT', name: 'Avalanche', binanceSymbol: 'AVAXUSDT' },
  { symbol: 'LINK/USDT', name: 'Chainlink', binanceSymbol: 'LINKUSDT' },
  { symbol: 'TON/USDT', name: 'Toncoin', binanceSymbol: 'TONUSDT' }
];
const TEASER_SHOW = 3;

function renderTeaser(rows) {
  const body = el('rowsTeaser');
  if (!body) return;
  body.textContent = '';
  rows.forEach(row => {
    const tr = document.createElement('tr');
    const tdSym = document.createElement('td');
    tdSym.className = 'sym-cell';
    tdSym.setAttribute('data-l', colLabel('Instrumen', 'Instrument'));
    const sym = document.createElement('span');
    sym.className = 'sym';
    sym.textContent = row.symbol;
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = row.name + tx(' • bias H1', ' • H1 bias');
    tdSym.appendChild(sym);
    tdSym.appendChild(sub);
    tr.appendChild(tdSym);
    tr.appendChild(dirCell({ direction: row.direction }));
    tr.appendChild(scoreCell({ score: row.score, tier: row.tier, timeframe: 'H1' }));
    /* Rencana level dan status order: pembaca FREE harus tahu bedanya
       "rencana" dan "sudah boleh order". */
    [['Entry', row.entry], ['SL', row.sl], ['TP1', row.tp1]].forEach(([label, v]) => {
      const td = document.createElement('td');
      td.className = 'num plan';
      td.setAttribute('data-l', label);
      td.textContent = Number(v) > 0 ? fmtPrice(Number(v)) : '—';
      tr.appendChild(td);
    });
    const tdState = document.createElement('td');
    tdState.className = 'num';
    tdState.setAttribute('data-l', tx('Status', 'Status'));
    /* Teaser ini hanya membaca bias H1 tanpa trigger M5. Menulis "SIAP ENTRY"
       di sini membuat baris terlihat seperti izin order padahal terminal di M5
       bisa NEUTRAL. Sebut apa adanya: setup H1, cek M5 di terminal. */
    tdState.innerHTML = row.ready
      ? '<span class="trig ready" title="' + escAttr(tx('Bias H1 searah. Ini belum izin order: buka terminal dan tunggu lencana M5 READY untuk pair ini.',
        'The H1 bias is aligned. This is not permission to order: open the terminal and wait for the M5 READY badge for this pair.')) + '">' +
        tx('SETUP H1 — CEK M5', 'H1 SETUP — CHECK M5') + '</span>'
      : '<span class="trig wait">' + tx('PANTAU', 'WATCH') + '</span>';
    tr.appendChild(tdState);
    body.appendChild(tr);
  });
  /* Info kunci ditaruh DI BAWAH baris ke-3, bukan sebagai spanduk di atas tabel:
     spanduk besar menutupi papan dan membuat label VIP terlihat seperti bagian
     dari hasil scan. Baris ini hanya muncul untuk pembaca FREE. */
  if (rows.length) {
    const trCta = document.createElement('tr');
    trCta.className = 'teaser-unlock';
    const tdCta = document.createElement('td');
    tdCta.colSpan = 7;
    tdCta.innerHTML = '<span class="sub">' +
      tf('{n} dari {total} instrumen (versi FREE). Buka semua 60+ instrumen, trigger M5, level entry/SL/TP, jurnal, dan bot Telegram 24/7. ', '{n} of {total} instruments (FREE tier). Unlock all 60+ instruments, M5 triggers, entry/SL/TP levels, the journal, and the 24/7 Telegram bot. ', { n: rows.length, total: TEASER_SYMBOLS.length }) +
      '<a class="cta" style="display:inline-block;margin-left:6px;padding:4px 10px;font-size:11px;" href="/?gate=instrument">' +
      tx('Aktifkan VIP — $29 USDT / 30 hari ↗', 'Activate VIP — $29 USDT / 30 days ↗') + '</a></span>';
    trCta.appendChild(tdCta);
    body.appendChild(trCta);
  }
  el('tableTeaser').hidden = rows.length === 0;
  el('stateTeaser').hidden = rows.length > 0;
  if (!rows.length) el('stateTeaser').textContent = tx('Teaser tidak bisa dimuat sekarang. Coba muat ulang sebentar lagi.',
    'The teaser could not be loaded right now. Reload in a moment.');
  el('teaserMeta').textContent = rows.length
    ? tf('{n} dari {total} instrumen • ', '{n} of {total} instruments • ', { n: rows.length, total: TEASER_SYMBOLS.length }) + ago(Date.now())
    : '—';
}

function scanTeaserOnce() {
  return Promise.all(TEASER_SYMBOLS.map(inst => binanceKlines(inst.binanceSymbol, '1h', 300)
    .then(candles => {
      const parsed = analyze(inst.symbol, 'H1', candles, null);
      if (!parsed) return null;
      const a = parsed.analysis;
      /* Arah yang dipamerkan = bias analitis (softBias). Sinyal resmi hanya
         terbit bila gerbang lolos; di teaser kita tidak mengklaim sinyal, jadi
         memakai direction=NEUTRAL hanya akan menampilkan "netral" terus. */
      const bias = a.softBias === 'LONG' || a.softBias === 'SHORT' ? a.softBias : a.direction;
      const lv = a.levels || {};
      /* "SIAP ENTRY" hanya bila gerbang engine lolos arah + skor; selain itu
         baris tetap tampil tetapi jujur sebagai PANTAU, bukan ajakan order. */
      const ready = a.signalEligible === true && (a.direction === 'LONG' || a.direction === 'SHORT');
      return {
        symbol: inst.symbol,
        name: inst.name,
        direction: bias === 'LONG' || bias === 'SHORT' ? bias : tx('NETRAL', 'NEUTRAL'),
        score: a.confluenceScore,
        quality: Number(a.rawQualityScore) || Number(a.confluenceScore) || 0,
        tier: tierOf(a.confluenceScore, a.signalTier),
        entry: Number(lv.entry) || 0,
        sl: Number(lv.sl) || 0,
        tp1: Number(lv.tp1) || 0,
        ready: ready
      };
    })
    .catch(() => null))).then(rows => {
    const clean = rows.filter(Boolean).sort((a, b) => b.score - a.score).slice(0, TEASER_SHOW);
    renderTeaser(clean);
    const label = el('liveLabel');
    if (label) label.textContent = tf('Teaser publik — {n} dari {total} hasil scan',
      'Public teaser — {n} of {total} scan results', { n: TEASER_SHOW, total: TEASER_SYMBOLS.length });
  });
}

function startPublicTeaser() {
  document.body.classList.add('teaser-mode');
  el('teaserCard').hidden = false;
  setLive(tx('Teaser publik', 'Public teaser'), 'on');
  scanTeaserOnce();
  setInterval(() => { if (!document.hidden) scanTeaserOnce(); }, 60000);
}

/* ==================== SCALPING VIEW — ruang & otak sendiri ====================
   Screener utama sekarang berlabel SNIPER (entry M15–H1, konfirmasi M5). Tab
   SCALPING memakai trigger M5 engine yang SUDAH dihitung pada siklus yang sama:
   tidak ada endpoint baru, tidak ada cron baru, tidak ada request tambahan —
   jadi kuota Functions/Cloudflare tidak bertambah sama sekali. Selama tab ini
   aktif, semua kartu sniper disembunyikan (lihat body.view-scalping). */
const SCREENER_VIEW_KEY = 'xstarzg_screener_view_v1';
function scalpViewOn() {
  try { return localStorage.getItem(SCREENER_VIEW_KEY) === 'scalping'; } catch (e) { return false; }
}
/* ==================== INGATAN PAPAN SCALPING ====================
   Sebelum ini papan hanya mencerminkan siklus scan TERAKHIR. Begitu sebuah pair
   tidak lagi lolos trigger di siklus baru, barisnya hilang dan pair lain muncul
   — padahal posisinya masih berjalan (harga sudah melewati entry). Pengguna
   kehilangan jejak: "pair saya hilang, ini sinyal palsu atau bukan?".
   Sekarang setiap setup disimpan sampai TP/SL tersentuh atau 24 jam lewat.
   Riwayat di papan ini HANYA berisi TP yang benar-benar tersentuh. */
/* v2: riwayat v1 memuat SL palsu (SL dinilai sebelum entry tersentuh), jadi
   angka "11 closed · 0 TP · -11R" lahir dari bug, bukan dari pasar. Kunci baru
   membuang catatan cacat itu tanpa menyentuh data perangkat lain. */
const SCALP_MEM_KEY = 'xstarzg_scalp_mem_v2';
const SCALP_HIST_KEY = 'xstarzg_scalp_hist_v2';
const SCALP_MAX_AGE_MS = 24 * 3600 * 1000;
function scalpLoad(key, dflt) {
  try {
    const raw = localStorage.getItem(key);
    const val = raw ? JSON.parse(raw) : null;
    return val == null ? dflt : val;
  } catch (e) { return dflt; }
}
function scalpSave(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
}
/* Lock aktif dari terminal (kunci bersama di localStorage, origin yang sama).
   Dibaca supaya angka di papan ini SAMA dengan angka yang dipegang terminal,
   bukan hasil hitung ulang pada candle yang berbeda. */
function scalpTerminalLocks() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || key.indexOf('xstarzg_siglock_v3') !== 0) continue;
      let store = {};
      try { store = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (e) { store = {}; }
      Object.keys(store).forEach(id => {
        const l = store[id];
        if (!l || l.status !== 'ACTIVE') return;
        if (String(l.tf || '').toUpperCase() !== 'M5') return;
        if (!l.symbol || !Number(l.entry) || !Number(l.sl)) return;
        out.push(l);
      });
    }
  } catch (e) {}
  return out;
}
/* Status satu setup terhadap harga terakhir. Hanya harga SEGAR (dari siklus
   scan) yang boleh memindahkan status, jadi tidak ada TP yang dicatat dari
   harga basi. */
/* Tangga TP papan scalping: TP1 0,5R, TP2 1,5R, TP3 2R dari entry & SL yang
   tayang. Level dari sumber lain (snapshot lama / lock terminal) bisa memakai
   tangga berbeda, sehingga kolom TP1/TP2/TP3 tidak berurutan (kasus TSLA: TP3 di
   bawah TP2). Kalau level yang tersimpan tidak cocok dengan tangga ini, hitung
   ulang dari entry & SL supaya yang tampil dan yang dipakai menilai sama. */
function scalpLadder(dir, lv) {
  const entry = Number(lv && lv.entry), sl = Number(lv && lv.sl);
  const risk = Math.abs(entry - sl);
  const sign = dir === 'SHORT' ? -1 : 1;
  const calc = (mult) => (risk > 0 && Number.isFinite(entry) ? entry + sign * mult * risk : 0);
  const stored = [Number(lv && lv.tp1), Number(lv && lv.tp2), Number(lv && lv.tp3)];
  const want = [0.5, 1.5, 2].map(calc);
  const near = (a, b) => Number.isFinite(a) && b > 0 && Math.abs(a - b) <= Math.abs(b) * 0.03;
  const ok = risk > 0 && stored.every((v, i) => near(v, want[i]));
  return { entry, sl, tp1: ok ? stored[0] : want[0], tp2: ok ? stored[1] : want[1], tp3: ok ? stored[2] : want[2] };
}

function scalpStatusOf(dir, lv, px, wasEntered) {
  const ladder = scalpLadder(dir, lv);
  const entry = ladder.entry, sl = ladder.sl;
  const tp1 = ladder.tp1, tp2 = ladder.tp2, tp3 = ladder.tp3;
  if (!Number.isFinite(px) || px <= 0) return { state: 'WAIT_PRICE', entered: !!wasEntered };
  const short = dir === 'SHORT';
  const reached = (level) => Number.isFinite(level) && level > 0 && (short ? px <= level : px >= level);
  /* Harga wajib menyentuh ENTRY lebih dulu. Tanpa syarat ini, setup SELL yang
     harganya justru naik melewati SL (padahal entry belum pernah tersentuh)
     dicatat sebagai SL. Itulah deretan "0% TP, semua SL, -11R": kerugian dari
     posisi yang tidak pernah dibuka. */
  const enteredNow = short ? px <= entry : px >= entry;
  const entered = !!wasEntered || enteredNow;
  if (!entered) return { state: 'WAITING', entered: false };
  /* SL ada di SISI LAIN entry: untuk SELL SL di atas entry, untuk BUY di bawah.
     Dulu SL dinilai dengan rumus TP (SELL: px <= sl), sehingga SELL yang harga
     turun (sedang profit) langsung dicap SL — itulah kenapa papan menulis
     "0% TP, semua SL". */
  const slHit = Number.isFinite(sl) && sl > 0 && (short ? px >= sl : px <= sl);
  if (slHit) return { state: 'SL', entered: true };
  if (reached(tp3)) return { state: 'TP3', entered: true };
  if (reached(tp2)) return { state: 'TP2', entered: true };
  if (reached(tp1)) return { state: 'TP1', entered: true };
  return { state: 'RUNNING', entered: true };
}
function scalpRows() {
  const raw = [];
  const push = (list, assetDefault) => (list || []).forEach(r => {
    if (!r || !r.m5) return;
    if (r.m5.feedProblem) return;
    if (r.m5.snapshotOnly) return;
    const dir = String(r.m5.direction || '').toUpperCase();
    if (dir !== 'LONG' && dir !== 'SHORT') return;
    const score = Number(r.m5.quality) || Number(r.m5.score);
    /* Ambang papan scalping = ambang gate screener (62), bukan 45. Dulu skor 55
       bisa masuk papan padahal gate sniper menolaknya, sehingga angka skor tidak
       lagi berarti "lolos". Sekarang satu ambang untuk kedua papan. */
    if (!Number.isFinite(score) || score < CFG.minScore) return;
    raw.push({
      symbol: r.symbol, asset: r.assetClass || assetDefault, dir, score,
      quality: Number(r.m5.quality) || score,
      ready: !!(r.m5.ready),
      livePrice: (r.m5 && Number(r.m5.livePrice)) || null,
      lv: r.m5.levels || {},
      locked: false, fresh: true
    });
  });
  push([...state.cexRows.values()], 'CRYPTO');
  /* PASAR SAHAM/FOREX TUTUP = TIDAK ADA BARIS SCALPING.
     Kasus nyata: TSLA muncul di papan scalping Sabtu, lalu hilang sendiri saat
     snapshot berikutnya menyebut "pasar tutup" — terlihat seperti sinyal palsu
     yang dicabut. Scalping butuh candle yang hidup; saat bursa tutup tidak ada
     entry yang bisa dijalankan, jadi barisnya tidak ditampilkan sama sekali. */
  const tradfiClosed = !!(state.tradfi && String(state.tradfi.marketSession || '').toUpperCase() === 'CLOSED');
  if (!tradfiClosed) push(state.tradfi && Array.isArray(state.tradfi.instruments) ? state.tradfi.instruments : [], 'TRADFI');

  const now = Date.now();
  const mem = scalpLoad(SCALP_MEM_KEY, {});
  const hist = scalpLoad(SCALP_HIST_KEY, []);
  const locks = scalpTerminalLocks();
  const lockBySymbol = {};
  locks.forEach(l => {
    const sym = String(l.symbol).toUpperCase();
    if (!lockBySymbol[sym]) lockBySymbol[sym] = l;
  });

  const merged = {};
  /* 1) Baris yang dihitung siklus scan ini. Level lock terminal menang atas
        hasil hitung ulang, supaya angka papan = angka terminal. */
  raw.forEach(r => {
    const sym = String(r.symbol).toUpperCase();
    const lock = lockBySymbol[sym];
    if (lock) {
      r.lv = { entry: lock.entry, sl: lock.sl, tp1: lock.tp1, tp2: lock.tp2, tp3: lock.tp3 };
      r.score = Number(lock.confluenceScore) || r.score;
      r.quality = r.score;
      r.dir = String(lock.direction || r.dir).toUpperCase();
      r.locked = true;
    }
    merged[sym] = r;
  });
  /* 2) Lock terminal yang belum muncul di siklus scan ini tetap tampil. */
  locks.forEach(l => {
    const sym = String(l.symbol).toUpperCase();
    if (merged[sym]) return;
    merged[sym] = {
      symbol: l.symbol, asset: assetLabelOf(l.symbol, 'CRYPTO'), dir: String(l.direction || '').toUpperCase(),
      /* Skor dari lock bisa kosong (lock lama/terminal). Pakai skor terakhir
         yang tercatat di ingatan papan, jangan tulis 0 — 0 terbaca "tanpa skor". */
      score: Number(l.confluenceScore) || Number((mem[sym] || {}).score) || 0,
      quality: Number(l.confluenceScore) || Number((mem[sym] || {}).score) || 0,
      ready: true, livePrice: null,
      lv: { entry: l.entry, sl: l.sl, tp1: l.tp1, tp2: l.tp2, tp3: l.tp3 },
      locked: true, fresh: false
    };
  });
  /* 3) Setup lama yang belum selesai tetap dipakai walau siklus ini tidak
        menghitungnya lagi (pair tidak hilang dari papan). Kecuali instrumen
        pasar tutup: setup itu tidak bisa dieksekusi, jadi ikut dibuang. */
  Object.keys(mem).forEach(sym => {
    if (merged[sym]) return;
    const m = mem[sym];
    if (!m || (now - Number(m.seenAt || 0)) > SCALP_MAX_AGE_MS) return;
    if (tradfiClosed && String(m.asset || '').toUpperCase() === 'TRADFI') { delete mem[sym]; return; }
    merged[sym] = {
      symbol: m.symbol, asset: m.asset || assetLabelOf(m.symbol, 'CRYPTO'), dir: m.dir,
      score: Number(m.score) || 0, quality: Number(m.score) || 0,
      ready: true, livePrice: null, lv: m.lv || {},
      locked: !!m.locked, fresh: false, carried: true
    };
  });

  const out = [];
  const newMem = {};
  const priceBySymbol = {};
  raw.forEach(r => { if (r.livePrice > 0) priceBySymbol[String(r.symbol).toUpperCase()] = r.livePrice; });
  Object.keys(merged).forEach(sym => {
    const r = merged[sym];
    const px = Number(r.livePrice) || Number(priceBySymbol[sym]) || null;
    const prev = mem[sym] || {};
    /* entered berasal dari siklus sebelumnya: posisi yang sudah dibuka tetap
       dinilai SL walau harga sempat kembali ke sisi entry. */
    const st = scalpStatusOf(r.dir, r.lv, px, !!prev.entered);
    /* TP yang benar-benar tersentuh dicatat ke riwayat, sekali saja. */
    if (['TP1', 'TP2', 'TP3'].includes(st.state)) {
      const sig = sym + '|' + Number(r.lv.entry).toFixed(8);
      if (!hist.some(h => h.key === sig)) {
        hist.push({
          key: sig, symbol: r.symbol, dir: r.dir, entry: Number(r.lv.entry),
          tp: st.state, tpLevel: Number(r.lv[st.state.toLowerCase()]) || null,
          price: px, at: now, locked: !!r.locked
        });
        scalpSave(SCALP_HIST_KEY, hist.slice(-120));
      }
      delete newMem[sym];
      return; // sudah selesai: hilang dari daftar aktif, masuk riwayat
    }
    if (st.state === 'SL') {
      /* SL juga dicatat, tapi hanya untuk hitungan kinerja. Daftar riwayat yang
         ditampilkan tetap HANYA TP yang benar-benar tersentuh. */
      const sigKey = sym + '|' + Number(r.lv.entry).toFixed(8);
      if (!hist.some(h => h.key === sigKey)) {
        hist.push({
          key: sigKey, symbol: r.symbol, dir: r.dir, entry: Number(r.lv.entry),
          sl: Number(r.lv.sl), price: px, at: now, slHit: true
        });
        scalpSave(SCALP_HIST_KEY, hist.slice(-120));
      }
      delete newMem[sym];
      return;
    }
    newMem[sym] = {
      symbol: r.symbol, asset: r.asset, dir: r.dir, score: r.score, lv: r.lv,
      locked: !!r.locked, seenAt: Number(prev.seenAt || now), state: st.state,
      entered: !!st.entered,
      lastPrice: px || Number(prev.lastPrice || 0) || null
    };
    out.push(Object.assign({}, r, {
      state: st.state, livePrice: px,
      entryPassed: !!st.entered
    }));
  });
  /* Batasi ingatan: 40 setup terbaru. Tanpa batas, pair yang menunggu entry
     berbulan-bulan akan menumpuk dan memperlambat papan. */
  const memKeys = Object.keys(newMem);
  if (memKeys.length > 40) {
    memKeys.sort((a, b) => Number(newMem[b].seenAt || 0) - Number(newMem[a].seenAt || 0));
    memKeys.slice(40).forEach(k => { delete newMem[k]; });
  }
  scalpSave(SCALP_MEM_KEY, newMem);
  const order = { RUNNING: 0, WAITING: 1, WAIT_PRICE: 2 };
  return out.sort((a, b) =>
    (order[a.state] ?? 3) - (order[b.state] ?? 3) ||
    (b.ready ? 1 : 0) - (a.ready ? 1 : 0) || b.quality - a.quality);
}
function renderScalpBoard() {
  const body = el('rowsScalp');
  if (!body) return;
  const allScalp = scalpRows();
  const rows = screenerVip() ? allScalp : allScalp.slice(0, FREE_SCREENER_ROWS);
  const hiddenScalp = allScalp.length - rows.length;
  const hist = scalpLoad(SCALP_HIST_KEY, []);
  const meta = el('scalpMeta');
  if (meta) {
    const running = rows.filter(r => r.state === 'RUNNING').length;
    const waiting = rows.filter(r => r.state === 'WAITING' || r.state === 'WAIT_PRICE').length;
    const part = [];
    if (rows.length || hist.length) {
      part.push(tf('{n} setup dipantau · {run} RUNNING · {wait} menunggu harga', '{n} setups tracked · {run} RUNNING · {wait} waiting for price',
        { n: rows.length, run: running, wait: waiting }));
      part.push(tf('{h} TP nyata di riwayat', '{h} real TPs in history', { h: hist.filter(h => h.tp).length }));
      if (hiddenScalp > 0) part.push(tf('{n} pair lagi untuk VIP', '{n} more pairs for VIP', { n: hiddenScalp }));
    }
    meta.textContent = part.length ? part.join(' · ') : '—';
  }
  const table = el('tableScalp');
  const empty = el('stateScalp');
  body.innerHTML = '';
  if (!rows.length) {
    if (table) table.hidden = hist.length === 0;
    if (empty) {
      /* Placeholder statis di HTML ("Menunggu siklus M5 pertama…") tidak boleh
         tertinggal saat riwayat sudah ada. Dulu teks itu bertahan berjam-jam di
         layar HP padahal hitungan kinerja di bawahnya sudah berjalan, sehingga
         terbaca seolah papan tidak pernah memuat. */
      if (hist.length) {
        empty.hidden = true;
      } else {
        empty.hidden = false;
        const scanned = [...(state.cexRows ? state.cexRows.values() : [])]
          .filter(r => r && r.m5 && r.m5.direction).length;
        const noDirection = tx('Belum ada arah M5 yang layak pada siklus ini: semua instrumen yang sudah punya data M5 masih NEUTRAL. Papan terisi otomatis saat arah dan skor muncul.',
          'No tradeable M5 direction this cycle: every instrument with M5 data is still NEUTRAL. The board fills automatically when direction and score appear.');
        empty.textContent = state.publicTeaser
          ? tx('Papan scalping hanya untuk sesi VIP. Login untuk melihat pair.',
            'The scalping board is for VIP sessions only. Sign in to see the pairs.')
          : scanned
            ? (scanned + ' · ' + noDirection)
            : tx('Belum ada kandidat M5 pada siklus ini. Tunggu siklus berikutnya.',
              'No M5 candidate in this cycle yet. Wait for the next cycle.');
      }
    }
  }
  if (rows.length) {
    if (table) table.hidden = false;
    if (empty) empty.hidden = true;
  }
  const price = (v) => (Number(v) > 0 ? fmtPrice(Number(v)) : '—');
  /* Dua kelompok di papan scalping: RUNNING (harga sudah lewat entry) lalu
     BARU (menunggu harga menyentuh entry). Sebelumnya keduanya satu daftar,
     jadi pair yang sudah berjalan muncul di tengah pair baru dan pembaca
     mengejar entry yang sudah lewat. */
  const scalpRun = rows.filter(r => r.state === 'RUNNING');
  const scalpNew = rows.filter(r => r.state !== 'RUNNING');
  const scalpOrdered = scalpRun.concat(scalpNew);
  scalpOrdered.forEach((r, idx) => {
    if (idx === 0 && scalpRun.length) groupHeaderRow(body, groupHeaderText('running', scalpRun.length), '#34d399');
    if (idx === scalpRun.length && scalpNew.length) groupHeaderRow(body, groupHeaderText('new', scalpNew.length), '#38bdf8');
    const lv = r.lv || {};
    const ladder = scalpLadder(r.dir, lv);
    const entry = ladder.entry;
    const sl = ladder.sl;
    const tp1 = ladder.tp1;
    const tp2 = ladder.tp2;
    const tp3 = ladder.tp3;

    const tr = document.createElement('tr');
    const tdSym = document.createElement('td');
    tdSym.className = 'sym-cell';
    tdSym.innerHTML = '<span class="sym">' + r.symbol + '</span><span class="sub">' +
      assetLabelOf(r.symbol, r.asset) + ' · M5' + (r.locked ? ' · 🔒' : '') + '</span>';
    tr.appendChild(tdSym);

    const tdDir = document.createElement('td');
    tdDir.setAttribute('data-l', 'Arah');
    tdDir.innerHTML = '<span class="' + (r.dir === 'LONG' ? 'bias-long' : 'bias-short') + '">' +
      (r.dir === 'LONG' ? 'BUY' : 'SELL') + '</span>';
    tr.appendChild(tdDir);

    const tdScore = document.createElement('td');
    tdScore.className = 'num';
    tdScore.setAttribute('data-l', 'Skor M5');
    tdScore.textContent = String(Math.round(r.score));
    tr.appendChild(tdScore);

    [['Entry', entry], ['SL', sl], ['TP1 0,5R', tp1], ['TP2 1,5R', tp2], ['TP3 2R', tp3]].forEach(([label, v]) => {
      const td = document.createElement('td');
      td.className = 'num plan';
      td.setAttribute('data-l', label);
      td.textContent = price(v);
      tr.appendChild(td);
    });

    const tdTrig = document.createElement('td');
    tdTrig.setAttribute('data-l', 'Status');
    /* Level entry di papan ini adalah harga LIMIT (BUY LIMIT / SELL LIMIT),
       bukan stop order. Yang dipasang di terminal = ALARM HARGA di level itu.
       Teks ini menjawab pertanyaan "limit atau stop?" langsung di sel status. */
    const limitNote = (r.dir === 'LONG' ? 'BUY LIMIT ' : 'SELL LIMIT ') + price(entry);
    const alarmNote = tx('pakai alarm harga di level ini; order hanya bila terminal M5 siap',
      'use a price alarm at this level; order only when the terminal M5 is ready');
    if (r.state === 'RUNNING') {
      tdTrig.innerHTML = '<span class="trig" style="color:#34d399;">RUNNING · SL+ ' + price(entry) + '</span>';
      tdTrig.title = tx('Harga sudah melewati entry: posisi berjalan. Jangan entry lagi di harga ini.',
        'Price already passed the entry: the position is running. Do not enter again at this price.');
    } else if (r.state === 'WAITING') {
      tdTrig.innerHTML = '<span class="trig wait" style="color:#fbbf24;">' +
        tx('MENUNGGU HARGA SENTUH ENTRY', 'WAITING FOR ENTRY') + '</span>' +
        '<span class="sub">' + escAttr(limitNote) + '</span>';
      tdTrig.title = alarmNote;
    } else if (r.state === 'WAIT_PRICE') {
      tdTrig.innerHTML = '<span class="trig wait" style="color:#94a3b8;">' +
        tx('MENUNGGU HARGA BARU', 'WAITING FOR NEW PRICE') + '</span>' +
        '<span class="sub">' + escAttr(limitNote) + '</span>';
      tdTrig.title = alarmNote;
    } else {
      tdTrig.innerHTML = '<span class="trig wait">' + escAttr(r.state) + '</span>';
    }
    tr.appendChild(tdTrig);

    const tdAct = document.createElement('td');
    tdAct.className = 'act';
    tdAct.setAttribute('data-l', tx('Aksi', 'Action'));
    tdAct.innerHTML = '<a class="enter-btn" href="/?symbol=' + encodeURIComponent(r.symbol) +
      '&tf=M5&mode=scalping" title="' +
      escAttr(tx('Buka terminal M5 pada pair ini dengan horizon scalping — keputusan entry hanya di sana', 'Open the M5 terminal for this pair in scalping horizon — the entry decision is made only there')) +
      '">' + tx('Buka Terminal M5', 'Open M5 Terminal') + ' ↗</a>';
    tr.appendChild(tdAct);
    body.appendChild(tr);
  });
  /* Riwayat: HANYA TP yang benar-benar tersentuh, bukan order kadaluarsa.
     Sumbernya papan ini sendiri (harga nyata), bukan jurnal. */
  /* Kinerja papan: dihitung dari kejadian nyata di papan ini (TP tersentuh
     dan SL tersentuh), bukan dari jurnal. Hanya entri yang sudah punya hasil
     yang dihitung, jadi angka tidak mencampur posisi yang masih berjalan. */
  const done = hist.filter(h => h.tp || h.slHit);
  if (done.length) {
    const wins = done.filter(h => h.tp).length;
    const rOf = (h) => h.tp === 'TP3' ? 3 : h.tp === 'TP2' ? 2 : h.tp === 'TP1' ? 0.5 : -1;
    const totalR = done.reduce((a, h) => a + rOf(h), 0);
    const wr = wins / done.length * 100;
    const statRow = document.createElement('tr');
    statRow.innerHTML = '<td colspan="10" style="padding:10px 8px;font-size:12px;color:#cbd5e1;">' +
      tx('📊 KINERJA SCALPING M5 — dari kejadian nyata di papan ini (bukan jurnal): ',
        '📊 SCALPING M5 PERFORMANCE — from real events on this board (not the journal): ') +
      done.length + ' ' + tx('selesai', 'closed') + ' · ' +
      tx('TP kena', 'TP hit') + ' ' + wins + ' (' + wr.toFixed(0) + '%) · ' +
      'TP1 ' + done.filter(h => h.tp === 'TP1').length + ' · TP2 ' + done.filter(h => h.tp === 'TP2').length +
      ' · TP3 ' + done.filter(h => h.tp === 'TP3').length + ' · SL ' + done.filter(h => h.slHit).length +
      ' · <b>' + (totalR >= 0 ? '+' : '') + totalR.toFixed(1) + ' R</b></td>';
    body.appendChild(statRow);
  }
  /* Kinerja SNIPER (H1) dari riwayat papan 24 jam crypto + TradFi. Tanpa baris
     ini tab scalping hanya menampilkan angka scalping, sehingga pembaca mengira
     seluruh performa alat ini scalping saja. Yang dihitung hanya level yang
     memang sudah punya hasil (TP1 tersentuh / SL), bukan posisi berjalan. */
  try {
    const h1Hist = Object.values(loadHist()).filter(h => h && h.entry && (h.outcome === 'TP1' || h.outcome === 'SL'));
    if (h1Hist.length) {
      const h1Tp = h1Hist.filter(h => h.outcome === 'TP1').length;
      const h1Sl = h1Hist.filter(h => h.outcome === 'SL').length;
      const rowS = document.createElement('tr');
      rowS.innerHTML = '<td colspan="10" style="padding:10px 8px;font-size:12px;color:#cbd5e1;">' +
        tx('📊 KINERJA SNIPER H1 — dari riwayat papan 24 jam (crypto + TradFi): ',
          '📊 SNIPER H1 PERFORMANCE — from the 24-hour board history (crypto + TradFi): ') +
        h1Hist.length + ' ' + tx('selesai', 'closed') + ' · ' +
        tx('TP1 kena', 'TP1 hit') + ' ' + h1Tp + ' (' + Math.round(h1Tp / h1Hist.length * 100) + '%) · ' +
        'SL ' + h1Sl + '</td>';
      body.appendChild(rowS);
    }
  } catch (e) {}
  const tpHist = hist.filter(h => h.tp);
  if (tpHist.length) {
    const head = document.createElement('tr');
    head.innerHTML = '<td colspan="10" style="padding:10px 8px;color:#94a3b8;font-size:12px;">' +
      tx('📜 RIWAYAT TP NYATA — hanya baris yang benar-benar menyentuh TP', '📜 REAL TP HISTORY — only setups that actually reached a TP') + '</td>';
    body.appendChild(head);
    tpHist.slice(-10).reverse().forEach(h => {
      const tr = document.createElement('tr');
      const when = new Date(Number(h.at) || 0).toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
      tr.innerHTML = '<td class="sym-cell"><span class="sym">' + escAttr(h.symbol) + '</span><span class="sub">' + when + '</span></td>' +
        '<td data-l="Arah"><span class="' + (h.dir === 'LONG' ? 'bias-long' : 'bias-short') + '">' + (h.dir === 'LONG' ? 'BUY' : 'SELL') + '</span></td>' +
        '<td class="num" data-l="TP">' + escAttr(h.tp) + '</td>' +
        '<td class="num plan" data-l="Entry">' + price(h.entry) + '</td>' +
        '<td class="num plan" data-l="TP level">' + price(h.tpLevel) + '</td>' +
        '<td colspan="5" class="num" data-l="Harga">' + price(h.price) + '</td>';
      body.appendChild(tr);
    });
  }
}
function applyScreenerView(view) {
  const v = view === 'scalping' ? 'scalping' : 'sniper';
  try { localStorage.setItem(SCREENER_VIEW_KEY, v); } catch (e) {}
  document.body.classList.toggle('view-scalping', v === 'scalping');
  const card = el('scalpCard');
  if (card) card.style.display = v === 'scalping' ? '' : 'none';
  const title = el('screenerTitle');
  const sub = el('screenerSubtitle');
  if (v === 'scalping') {
    if (title) title.textContent = '⚡ XSTARZG SCALPING Screener';
    /* Subjudul ini dulu ditulis langsung dalam Bahasa Indonesia, jadi halaman
       berbahasa Inggris menampilkan satu kalimat Indonesia di kepalanya. */
    if (sub) sub.textContent = tx('Otak M5: VWAP30 · EMA9/21 · RSI7 · tekanan orderflow · target 0,5R / 1,5R / 2R',
      'M5 brain: VWAP30 · EMA9/21 · RSI7 · orderflow pressure · targets 0,5R / 1,5R / 2R');
  } else {
    if (title) title.textContent = '🎯 XSTARZG SNIPER Screener';
    if (sub) sub.textContent = tx('Entry M15–H1 dengan konfirmasi M5 · hanya instrumen yang lolos gate engine',
      'M15–H1 entries with M5 confirmation · only instruments that pass the engine gate');
  }
  Array.prototype.forEach.call(document.querySelectorAll('.view-tab'), b => {
    b.classList.toggle('active', b.getAttribute('data-view') === v);
  });
  if (v === 'scalping') {
    try { renderScalpBoard(); } catch (e) {}
    /* Saat tab scalping dibuka, hitung trigger M5 untuk kandidat tambahan
       (yang belum lolos gate sniper H1) supaya papan tidak menunggu siklus
       sniper berikutnya. */
    try { refreshCexTriggers(); } catch (e) {}
    try { enrichTradFiTriggers([...(state.tradfi && Array.isArray(state.tradfi.instruments) ? state.tradfi.instruments : [])]); } catch (e) {}
  }
}

/* Pemilih bahasa di kepala halaman. Satu kunci dengan terminal, jadi pilihan
   di sini juga dipakai halaman utama. */
function bootLangPicker() {
  const sel = el('screenerLang');
  if (!sel) return;
  sel.innerHTML = '';
  SCREENER_LANGUAGES.forEach(code => {
    const opt = document.createElement('option');
    opt.value = code;
    opt.textContent = SCREENER_LANGUAGE_NAMES[code] || code;
    sel.appendChild(opt);
  });
  sel.value = XS_LANG;
  sel.addEventListener('change', () => {
    try { localStorage.setItem('xstarzg_lang', sel.value); } catch (e) {}
    location.reload();
  });
}

async function boot() {
  bootLangPicker();
  Array.prototype.forEach.call(document.querySelectorAll('.view-tab'), b => {
    b.addEventListener('click', () => applyScreenerView(b.getAttribute('data-view')));
  });
  applyScreenerView(scalpViewOn() ? 'scalping' : 'sniper');
  /* Repaint papan scalping dari state di memori saja (tanpa fetch). */
  setInterval(() => {
    if (document.body.classList.contains('view-scalping')) {
      try { renderScalpBoard(); } catch (e) {}
    }
  }, 5000);
  // Bahasa halaman ditetapkan lebih dulu supaya tidak ada kedipan teks Indonesia
  // pada browser berbahasa lain.
  translateDom();
  // Engine yang sama dengan aplikasi utama. Gagal impor = halaman kosong;
  // tampilkan pesan, jangan menebak angka.
  try {
    const [SE, QC] = await Promise.all([
      import('/js/shared/signal-engine.js?v=' + ENGINE_VERSION),
      import('/js/shared/quant-core.js?v=' + ENGINE_VERSION)
    ]);
    state.engine = SE;
    state.core = QC;
  } catch (error) {
    setLive(tx('Engine gagal dimuat', 'Engine failed to load'), 'off');
    el('stateCex').textContent = tx('Engine analisis gagal dimuat, jadi tidak ada skor yang bisa ditampilkan.',
      'The analysis engine failed to load, so there are no scores to show.');
    return;
  }

  loadJson('/data/catalog.json')
    .then(data => { state.catalog = Array.isArray(data.instruments) ? data.instruments : []; state.catalogError = state.catalog.length === 0; if (state.catalogError) renderCex(); })
    .catch(() => {
      state.catalog = [];
      state.catalogError = true;
      /* 401/403 = belum VIP. Jangan tampilkan error katalog: tampilkan teaser. */
      state.publicTeaser = true;
      startPublicTeaser();
    })
    .then(() => {
      /* Scan berbayar (CEX penuh + DEX GeckoTerminal) HANYA untuk sesi VIP.
         Keputusan ini menunggu hasil katalog, bukan dijalankan sebelum fetch
         selesai — dulu halaman teaser ikut memindai DEX dan memakai jatah
         rate-limit GeckoTerminal tanpa alasan. */
      if (state.publicTeaser) return;
      scanCryptoOnce();
      setInterval(() => { if (!document.hidden) scanCryptoOnce(); }, CFG.cexCycleMs);
      /* Loop trigger M5 terpisah dari scan penuh: inilah yang membuat tabel
         berubah sendiri begitu sebuah setup matang jadi READY (atau gugur),
         tanpa menunggu scan berikutnya selesai dan tanpa muat ulang layar. */
      setInterval(() => {
        if (document.hidden || state.publicTeaser || state.cexScanning) return;
        refreshCexTriggers();
      }, CFG.triggerCycleMs);
      scanDexOnce();
      setInterval(() => { if (!document.hidden) scanDexOnce(); }, CFG.dexCycleMs);
    });

  loadJson('/data/screener.json')
    .then(snap => { state.tradfi = snap && snap.ok ? snap : null; })
    .catch(() => { state.tradfi = null; })
    .then(() => {
      if (state.publicTeaser) return;
      renderTradFi();
      /* Harga benar-benar bergerak setelah snapshot dibuat, jadi trigger M5
         TradFi diperiksa ulang tiap menit dari candle terbaru — bukan sekali
         saat snapshot dibangun. Ini yang membuat kolom rencana forex/logam/
         komoditas bisa menulis level entry nyata, bukan "tunggu" selamanya. */
      const tradFiRows = () => {
        const s = state.tradfi;
        return s && Array.isArray(s.instruments) ? s.instruments : [];
      };
      enrichTradFiTriggers(tradFiRows()).then(() => { if (state.tradfiM5At) renderTradFi(); });
      setInterval(() => {
        if (document.hidden || state.publicTeaser) return;
        enrichTradFiTriggers(tradFiRows()).then(() => { if (state.tradfiM5At) renderTradFi(); });
      }, 60000);
    });



  setInterval(tickClock, 1000);
  tickClock();

  document.addEventListener('visibilitychange', () => {
    if (document.hidden || state.publicTeaser) return;
    if (!state.cexScanning) scanCryptoOnce();
    if (!state.dexScanning) scanDexOnce();
  });
}

boot();
