/* ==================== NEWS & ECONOMIC CALENDAR (v2026.56+) ====================
   Sumber gratis tanpa API key:
   - Forex Factory weekly calendar XML (rontgen CPI/PMI/FOMC/NFP dll per mata uang)
   - CoinDesk RSS (headline kripto)
   Engine bias: aturan judul (inflasi/suku bunga/lapangan kerja/PMI → dampak ke
   mata uang), lalu dipetakan ke instrumen yang DIMAHARKAN menguat/melemah
   (XAU, perak, EUR/USD, USD/JPY, USD/IDR, BTC/ETH, WTI/BRENT, indeks Asia/Eropa).
   Output JSON siap-render oleh klien + dipakai untuk penanda "news segera". */

// v2026.60: daftar mirror + timeout; Codeploys CF kadang di-rate-limit satu host,
// mirror lain menjaga panel tetap terisi (bug: kalender kadang muncul kadang tidak).
const FF_URLS = [
  'https://nfs.faireconomy.media/ff_calendar_thisweek.xml',
  'https://cdn-nfs.faireconomy.media/ff_calendar_thisweek.xml'
];
const CRYPTO_RSS_URLS = [
  'https://www.coindesk.com/arc/outboundfeeds/rss/',
  'https://cointelegraph.com/rss'
];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
function fetchTextTimeout(url, ms, extraHeaders) {
  const ctrl = new AbortController();
  const t = setTimeout(() => { try { ctrl.abort(); } catch (e) {} }, ms || 8000);
  return fetch(url, { headers: { 'User-Agent': UA, ...(extraHeaders || {}) }, signal: ctrl.signal })
    .then(r => { clearTimeout(t); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); });
}
async function fetchFirstOk(urls, parser) {
  for (const u of urls) {
    try { const txt = await fetchTextTimeout(u, 8000); const rows = parser(txt); if (rows && rows.length) return rows; } catch (e) {}
  }
  return [];
}
/* TradingView menolak (403) permintaan tanpa Origin/Referer, jadi permintaan
   kalender memakai header itu. Kalau tetap gagal, kalender jatuh ke FF saja. */
async function fetchTv(now) {
  try {
    const txt = await fetchTextTimeout(tvUrl(now), 9000, {
      Origin: 'https://www.tradingview.com',
      Referer: 'https://www.tradingview.com/',
      Accept: 'application/json'
    });
    return parseTv(txt);
  } catch (e) { return []; }
}
let cache = { ts: 0, data: null };
const TTL = 10 * 60 * 1000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=600'
};

// Aturan judul -> bagaimana "beat" (forecast/prev lebih tinggi) memengaruhi mata uang
const TITLE_RULES = [
  { keys: ['cpi', 'inflation', 'ppi', 'pce', 'hicp'], kind: 'hawk' },   // inflasi panas -> hawkish -> ccy KUAT
  { keys: ['interest rate', 'rate decision', 'fomc', 'ecb', 'boj', 'boe', 'rbnz', 'rba', 'fed ', 'powell'], kind: 'hawk' },
  { keys: ['unemployment', 'jobless', 'claims'], kind: 'unemp' },       // pengangguran naik -> ccy LEMAH (cek SEBELUM 'jobs': 'unemployment' memuat 'employment')
  { keys: ['non-farm', 'nfp', 'employment change', 'adp', 'payroll', 'initial job'], kind: 'jobs' }, // jobs kuat -> ccy kuat
  { keys: ['pmi', 'ism ', 'manufacturing', 'services'], kind: 'growth' },
  { keys: ['retail sales', 'gdp', 'confidence', 'sentiment', 'consumer'], kind: 'growth' },
  { keys: ['trade balance', 'current account'], kind: 'growth' }
];

function classify(title) {
  const t = String(title || '').toLowerCase();
  for (const r of TITLE_RULES) if (r.keys.some(k => t.includes(k))) return r.kind;
  return 'growth';
}

// Peta dampak ke instrumen catalog kita (arah = arah instrumen berbanding currency)
// usdUp: boolean apakah CUACA beat membuat USD menguat (untuk ccy USD).
function buildImpacts(ccy, dirPct) {
  const up = dirPct.dir === 1;
  const pct = dirPct.pct;
  /* Kalau tidak ada angka dampak yang benar-benar dihitung (mis. berita headline
     yang arahnya hanya ditebak dari kata kunci), jangan tampilkan chip dampak.
     Dulu headline crypto selalu diberi "~58%" seolah probabilitas terukur. */
  if (!Number.isFinite(Number(pct))) return [];
  const L = [];
  const add = (sym, dir, w) => L.push({ sym, dir, pct: Math.max(51, Math.min(80, w)), why: w >= 62 ? 'dampak langsung line utama' : 'dampak spillover' });
  if (ccy === 'USD') {
    const s = up ? 1 : -1; // s = USD menguat
    add('XAU/USD', -s, pct + 4);      // USD kuat menekan logam mulia (instrumen dikutip dalam USD & alternatif yield)
    add('XAG/USD', -s, pct + 2);
    add('EUR/USD', -s, pct + 2);
    add('GBP/USD', -s, pct);
    add('AUD/USD', -s, pct - 2);
    add('NZD/USD', -s, pct - 4);
    add('USD/JPY', s, pct + 2);
    add('USD/IDR', s, pct - 2);
    add('BTC/USDT', -s, pct - 2);     // risk asset: likuiditas mengetat -> crypto tertekan
    add('ETH/USDT', -s, pct - 2);
    add('SOL/USDT', -s, pct - 4);
    add('WTI', -s, pct - 2);
    add('BRENT', -s, pct - 2);
  } else if (ccy === 'JPY') {
    add('USD/JPY', up ? -1 : 1, pct + 4);
    add('JP225', up ? -1 : 1, pct);   // yen kuat menekan eksportir Nikkei
  } else if (ccy === 'EUR') {
    add('EUR/USD', up ? 1 : -1, pct + 4);
    add('DE40', up ? 1 : -1, pct - 2);
  } else if (ccy === 'GBP') {
    add('GBP/USD', up ? 1 : -1, pct + 4);
    add('UK100', up ? -1 : 1, pct - 4);
  } else if (ccy === 'AUD') {
    add('AUD/USD', up ? 1 : -1, pct + 4);
  } else if (ccy === 'NZD') {
    add('NZD/USD', up ? 1 : -1, pct + 4);
  } else if (ccy === 'CAD') {
    add('WTI', up ? 1 : -1, pct);       // CAD & minyak berkolerasi
  } else if (ccy === 'CHF') {
    add('XAU/USD', up ? 1 : -1, pct - 4); // safe-haven kompleks
  } else if (ccy === 'CNY') {
    add('AUD/USD', up ? 1 : -1, pct - 2);
  } else if (ccy === 'CRYPTO') {
    add('BTC/USDT', up ? 1 : -1, pct);
    add('ETH/USDT', up ? 1 : -1, pct);
    add('SOL/USDT', up ? 1 : -1, pct - 2);
  }
  return L;
}

function numOf(x) {
  if (x == null) return null;
  const m = String(x).replace('%', '').replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

// Waktu: FF mengirim MM-DD-YYYY + jam ET ("8:30am" / "All Day")
function etToUtc(dateStr, timeStr) {
  try {
    const [mm, dd, yy] = String(dateStr).trim().split('-').map(Number);
    let h = 12, mi = 0;
    const t = String(timeStr || '').toLowerCase();
    if (/all ?day|tentative/.test(t)) return Date.UTC(yy, mm - 1, dd, 12, 0, 0);
    const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/);
    if (m) { h = Number(m[1]) % 12; if (m[3] === 'pm') h += 12; mi = Number(m[2] || 0); }
    // Cari offset ET via Intl (DST-aman)
    const guess = Date.UTC(yy, mm - 1, dd, h, mi);
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(guess));
    const P = {}; parts.forEach(p => P[p.type] = p.value);
    const asUtc = Date.UTC(+P.year, +P.month - 1, +P.day, +P.hour, +P.minute);
    return guess - (asUtc - guess);
  } catch (e) { return null; }
}

/* Feed faireconomy (ff_calendar_thisweek.xml) mencantumkan jam dalam UTC,
   bukan waktu ET. Contoh nyata: NFP 4 Des 2026 tertulis "1:30pm" dan memang
   rilis 13:30 UTC (8:30 ET) — kalau diperlakukan sebagai ET, semua event
   tampil 5 jam terlambat dan tidak sejajar dengan sumber lain. */
function ffTimeToUtc(dateStr, timeStr) {
  try {
    const [mm, dd, yy] = String(dateStr).trim().split('-').map(Number);
    if (!mm || !dd || !yy) return null;
    const t = String(timeStr || '').toLowerCase();
    if (/all ?day|tentative/.test(t)) return Date.UTC(yy, mm - 1, dd, 12, 0, 0);
    const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/);
    if (!m) return Date.UTC(yy, mm - 1, dd, 12, 0, 0);
    let h = Number(m[1]) % 12; if (m[3] === 'pm') h += 12;
    return Date.UTC(yy, mm - 1, dd, h, Number(m[2] || 0));
  } catch (e) { return null; }
}

function parseFx(text) {
  const evs = [];
  const items = text.match(/<event>([\s\S]*?)<\/event>/g) || [];
  for (const raw of items) {
    const get = (tag) => { const m = raw.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>')); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() : ''; };
    const title = get('title'), ccy = get('country'), impact = (get('impact') || '').toUpperCase();
    const forecast = get('forecast'), previous = get('previous'), actual = get('actual');
    const ts = ffTimeToUtc(get('date'), get('time'));
    if (!title || !ccy || !ts) continue;
    const kind = classify(title);
    const f = numOf(forecast), pv = numOf(previous), act = numOf(actual);
    // v2026.62: event SELESAI -> arah ditakar dari KEJUTAN aktual vs prakiraan;
    // tanpa aktual -> bias pra-event (prakiraan vs sebelumnya) seperti sebelumnya.
    let dir = 0, spread = 0;
    let predDir = 0;
    if (f != null && pv != null) {
      predDir = f > pv ? 1 : f < pv ? -1 : 0;
      if (kind === 'unemp') predDir = -predDir;
    }

    let outcomeStatus = 'PENDING';
    if (act != null && f != null) {
      dir = act > f ? 1 : act < f ? -1 : 0;
      spread = f !== 0 ? Math.abs((act - f) / f) * 100 : 0;
      if (kind === 'unemp') dir = -dir;
      if (dir === predDir && predDir !== 0) outcomeStatus = 'ACCURATE';
      else if (dir !== 0 && predDir !== 0 && dir !== predDir) outcomeStatus = 'SURPRISE';
      else outcomeStatus = 'IN_LINE';
    } else if (f != null && pv != null) {
      dir = predDir;
      spread = pv !== 0 ? Math.abs((f - pv) / pv) * 100 : 0;
      outcomeStatus = 'PENDING';
    }
    /* KALENDER HARUS LENGKAP.
       Dulu event tanpa angka prakiraan (pidato bank sentral, rapat OPEC, lelang
       obligasi, hari libur bursa) dibuang seluruhnya karena arahnya tidak bisa
       ditakar — akibatnya hari yang penuh agenda penting tampak kosong di panel,
       sementara Forex Factory menampilkannya. Sekarang event tetap masuk sebagai
       agenda dengan bias kosong: arah TIDAK ditebak, chip dampak tidak dibuat. */
    const measurable = dir !== 0;
    const pct = measurable
      ? Math.round(Math.min(78, 56 + Math.min(16, spread * 0.6) + (impact === 'HIGH' ? 6 : impact === 'MEDIUM' ? 2 : 0)))
      : null;
    evs.push({
      id: 'FF_' + ts + '_' + ccy + '_' + String(title).replace(/[^A-Za-z0-9]+/g, '').slice(0, 18),
      title, ccy, impact: impact || 'MEDIUM', ts,
      date: new Date(ts).toISOString(), forecast, previous, actual,
      kind, dirCcy: dir, predDir: predDir || dir,
      outcomeStatus: measurable ? outcomeStatus : 'NO_FORECAST',
      measurable,
      impacts: measurable ? buildImpacts(ccy, { dir: dir === 1 ? 1 : -1, pct }) : [],
      src: 'FOREXFACTORY'
    });
  }
  return evs;
}

/* Sumber kedua: kalender ekonomi TradingView (JSON publik, tanpa API key).
   Feed Forex Factory mingguan hanya memuat sebagian agenda (dan hanya seminggu),
   sehingga hari yang ramai rilis negara lain tampak kosong. TradingView memuat
   ratusan event lintas negara per minggu; keduanya digabung lalu didedupe. */
const TV_URL_BASE = 'https://economic-calendar.tradingview.com/events';
/* TV memakai kode negara; engine kita memakai kode mata uang. */
const TV_CCY = {
  US: 'USD', EU: 'EUR', GB: 'GBP', JP: 'JPY', CA: 'CAD', AU: 'AUD', NZ: 'NZD', CH: 'CHF', CN: 'CNY',
  DE: 'EUR', FR: 'EUR', IT: 'EUR', ES: 'EUR', NL: 'EUR', BE: 'EUR', AT: 'EUR', IE: 'EUR', PT: 'EUR',
  GR: 'EUR', FI: 'EUR', SK: 'EUR', SI: 'EUR', LT: 'EUR', LV: 'EUR', EE: 'EUR', LU: 'EUR', MT: 'EUR', CY: 'EUR'
};
function tvUrl(now) {
  const from = new Date(now - 86400e3).toISOString().slice(0, 10) + 'T00:00:00.000Z';
  const to = new Date(now + 5 * 86400e3).toISOString().slice(0, 10) + 'T23:59:59.000Z';
  return TV_URL_BASE + '?from=' + from + '&to=' + to;
}

function parseTv(payload) {
  let doc = payload;
  if (typeof doc === 'string') { try { doc = JSON.parse(doc); } catch (e) { doc = null; } }
  const rows = (doc && Array.isArray(doc.result)) ? doc.result : [];
  const evs = [];
  for (const row of rows) {
    const ts = Date.parse(row.date);
    const title = String(row.title || row.indicator || '').trim();
    if (!title || !isFinite(ts)) continue;
    const ccy = String(row.country || '').toUpperCase();
    const currency = TV_CCY[ccy] || ccy;
    const imp = Number(row.importance);
    const impact = imp >= 1 ? 'HIGH' : imp === 0 ? 'MEDIUM' : 'LOW';
    const forecast = row.forecast == null ? '' : String(row.forecast);
    const previous = row.previous == null ? '' : String(row.previous);
    const actual = row.actual == null ? '' : String(row.actual);
    const kind = classify(title);
    const f = numOf(forecast), pv = numOf(previous), act = numOf(actual);
    let dir = 0, predDir = 0, spread = 0, outcomeStatus = 'PENDING';
    if (f != null && pv != null) {
      predDir = f > pv ? 1 : f < pv ? -1 : 0;
      if (kind === 'unemp') predDir = -predDir;
    }
    if (act != null && f != null) {
      dir = act > f ? 1 : act < f ? -1 : 0;
      spread = f !== 0 ? Math.abs((act - f) / f) * 100 : 0;
      if (kind === 'unemp') dir = -dir;
      if (dir === predDir && predDir !== 0) outcomeStatus = 'ACCURATE';
      else if (dir !== 0 && predDir !== 0 && dir !== predDir) outcomeStatus = 'SURPRISE';
      else outcomeStatus = 'IN_LINE';
    } else if (f != null && pv != null) {
      dir = predDir;
      spread = pv !== 0 ? Math.abs((f - pv) / pv) * 100 : 0;
    }
    const measurable = dir !== 0;
    const pct = measurable
      ? Math.round(Math.min(78, 56 + Math.min(16, spread * 0.6) + (impact === 'HIGH' ? 6 : impact === 'MEDIUM' ? 2 : 0)))
      : null;
    evs.push({
      id: 'TV_' + (row.id || (ts + '_' + ccy + '_' + title.slice(0, 12))),
      title, ccy: currency, impact, ts,
      date: new Date(ts).toISOString(), forecast, previous, actual,
      period: row.period || '',
      kind, dirCcy: dir, predDir: predDir || dir,
      outcomeStatus: measurable ? outcomeStatus : 'NO_FORECAST',
      measurable,
      impacts: measurable ? buildImpacts(currency, { dir: dir === 1 ? 1 : -1, pct }) : [],
      src: 'TRADINGVIEW'
    });
  }
  return evs;
}

/* Gabungkan sumber. Kunci = mata uang + waktu dibulatkan 5 menit, supaya rilis
   yang sama dari dua sumber (mis. NFP 13:30 UTC) tidak tampil dua kali. Kalau
   bentrok, yang informasinya lebih lengkap dipakai; sumber dicatat di `sources`. */
const MERGE_STOP = new Set([
  'the', 'and', 'for', 'with', 'from', 'index', 'rate', 'change', 'number', 'value', 'data', 'report',
  'mom', 'yoy', 'prelim', 'prel', 'final', 'revised', 'seasonally', 'adjusted', 'unadjusted'
]);
/* Nama rilis berbeda antar sumber untuk hal yang sama ("Non-Farm Employment
   Change" vs "Nonfarm Payrolls"). Samakan hanya padanan yang memang dikenal,
   supaya rilis berbeda pada menit yang sama (NFP vs Manufacturing Payrolls vs
   Unemployment) tidak ikut tergabung. */
const CANON_ALIASES = [
  [/non[\s-]?farm payrolls?|non[\s-]?farm employment change/, 'nfp'],
  [/manufacturing payrolls?/, 'manufacturing payroll'],
  [/average hourly earnings (?:m\/m|mom)/, 'ahe mom'],
  [/average hourly earnings (?:y\/y|yoy)/, 'ahe yoy'],
  [/u6 unemployment rate/, 'u6 unemployment rate']
];
function canonicalTitle(title) {
  const s = String(title || '').toLowerCase().replace(/[^a-z0-9/]+/g, ' ').trim();
  for (const pair of CANON_ALIASES) if (pair[0].test(s)) return pair[1];
  return s.split(' ')
    .filter((w) => w && !MERGE_STOP.has(w) && w !== 'm/m' && w !== 'y/y')
    .map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w))
    .sort()
    .join(' ');
}
/* Gabungkan sumber. Satu bucket = mata uang + waktu ±5 menit. Di dalam bucket,
   dua entri dianggap rilis yang sama hanya jika judulnya berbagi kata kunci
   (mis. "Non Farm Payrolls" vs "Non-Farm Employment Change" -> 'farm').
   Rilis berbeda pada menit yang sama (NFP, Unemployment, AHE) tetap terpisah. */
function mergeEvents(list) {
  const infoScore = (e) => (e.actual ? 4 : 0) + (e.forecast ? 2 : 0) + (e.previous ? 1 : 0);
  const buckets = new Map();
  for (const e of list) {
    const key = String(e.ccy) + '|' + Math.round(e.ts / (5 * 60e3));
    const arr = buckets.get(key) || [];
    const canon = canonicalTitle(e.title);
    const idx = arr.findIndex((x) => x.__canon === canon);
    if (idx < 0) {
      arr.push({ ...e, sources: [e.src], __canon: canon });
    } else {
      const prev = arr[idx];
      const keep = infoScore(e) > infoScore(prev) ? e : prev;
      const other = keep === e ? prev : e;
      arr[idx] = {
        ...keep,
        sources: Array.from(new Set([...(prev.sources || [prev.src]), e.src])),
        altTitle: other.title,
        __canon: prev.__canon
      };
    }
    buckets.set(key, arr);
  }
  const out = [];
  for (const arr of buckets.values()) {
    for (const v of arr) { const { __canon, ...rest } = v; out.push(rest); }
  }
  return out.sort((a, b) => a.ts - b.ts);
}

const CRYPTO_POS = ['etf', 'approv', 'rally', 'surge', 'record', 'adoption', 'bull', 'inflow', 'partnership', 'legal win'];
const CRYPTO_NEG = ['hack', 'exploit', 'lawsuit', 'crash', 'ban ', 'banning', 'fear', 'selloff', 'sell-off', 'dump', 'outflow', 'fraud'];
function parseCryptoRss(text) {
  const out = [];
  const items = text.match(/<item>([\s\S]*?)<\/item>/g) || [];
  for (const raw of items.slice(0, 8)) {
    const get = (tag) => { const m = raw.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>')); return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() : ''; };
    const title = get('title'), link = get('link'), pub = get('pubDate');
    if (!title) continue;
    const tl = title.toLowerCase();
    let dir = 0;
    for (const k of CRYPTO_POS) if (tl.includes(k)) { dir = 1; break; }
    if (!dir) for (const k of CRYPTO_NEG) if (tl.includes(k)) { dir = -1; break; }
    if (!dir) continue;
    const ts = pub ? Date.parse(pub) : Date.now();
    out.push({
      id: 'CD_' + (ts || out.length) + '_' + out.length,
      title, ccy: 'CRYPTO', impact: 'MEDIUM', ts: isFinite(ts) ? ts : Date.now(),
      date: new Date(isFinite(ts) ? ts : Date.now()).toISOString(),
      forecast: '', previous: '', kind: 'headline', dirCcy: dir,
      impacts: buildImpacts('CRYPTO', { dir, pct: null, why: 'arah dari kata kunci judul (heuristik, bukan probabilitas terukur)' }),
      src: 'COINDESK', link
    });
  }
  return out;
}

export const __testHooks = { parseFx, parseTv, parseCryptoRss, mergeEvents, etToUtc, ffTimeToUtc, buildImpacts, classify, tvUrl };

export function generateInstitutionalEvents(now) {
  const ref = typeof now === 'number' && isFinite(now) ? now : Date.now();
  const d = new Date(ref);
  const curDay = d.getUTCDay();
  const mondayOffset = curDay === 0 ? -6 : 1 - curDay;
  const monday = new Date(ref);
  monday.setUTCDate(d.getUTCDate() + mondayOffset);
  monday.setUTCHours(0, 0, 0, 0);
  const mTs = monday.getTime();
  const dayMs = 86400e3;

  /* JADWAL PERKIRAAN, BUKAN RILIS RESMI.
     Versi lama mengarang prakiraan, angka sebelumnya, bahkan "actual" palsu
     (CPI 3.1%, FOMC 5.25%, PMI 50.4) plus probabilitas dampak 60-78%, lalu
     mengirimkannya ke klien saat ForexFactory tidak terjangkau. Sekarang yang
     tersisa hanya kerangka jadwal (judul + jam) yang ditandai estimated:true;
     klien memberi label ESTIMASI dan tidak menampilkan prakiraan/aktual palsu. */
  const templates = [
    ['US ISM Manufacturing PMI', 'USD', 'HIGH', 0, 14],
    ['RBA Cash Rate Statement', 'AUD', 'HIGH', 1, 3.5],
    ['US JOLTS Job Openings', 'USD', 'MEDIUM', 1, 14],
    ['US Core CPI Inflation m/m & y/y', 'USD', 'HIGH', 2, 13.5],
    ['US EIA Crude Oil Inventories', 'USD', 'HIGH', 2, 15.5],
    ['FOMC Interest Rate Decision & Fed Press Conference', 'USD', 'HIGH', 2, 18],
    ['US Initial Jobless Claims', 'USD', 'HIGH', 3, 13.5],
    ['ECB Monetary Policy Decision & Lagarde Press Conference', 'EUR', 'HIGH', 3, 12.25],
    ['US Non-Farm Payrolls (NFP) & Unemployment Rate', 'USD', 'HIGH', 4, 13.5],
    ['Bank of Japan Policy Rate & Outlook', 'JPY', 'HIGH', 4, 3],
    ['Institutional Crypto ETF Inflow & Liquidity Pulse', 'CRYPTO', 'MEDIUM', 4, 16]
  ];

  return templates.map(t => ({
    id: 'EST_' + String(t[0]).replace(/[^A-Za-z0-9]+/g, '_').slice(0, 22) + '_' + mTs,
    title: t[0],
    ccy: t[1],
    impact: t[2],
    ts: mTs + dayMs * t[3] + t[4] * 3600e3,
    forecast: '', previous: '', actual: '',
    kind: 'schedule',
    impacts: [],
    estimated: true,
    src: 'INSTITUTIONAL_ESTIMATE'
  }));
}

export async function onRequestGet(context) {
  if (context.request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const now = Date.now();
  if (cache.data && now - cache.ts < TTL) return new Response(JSON.stringify(cache.data), { status: 200, headers: CORS });
  const [ff, cd, tv] = await Promise.all([
    fetchFirstOk(FF_URLS, parseFx),
    fetchFirstOk(CRYPTO_RSS_URLS, parseCryptoRss),
    fetchTv(now)
  ]);
  /* Gabung dua sumber kalender lalu dedupe (mata uang + waktu ±5 menit) supaya
     rilis yang sama tidak tampil dua kali, sementara agenda yang hanya dimiliki
     salah satu sumber tetap masuk. */
  const events = mergeEvents([...ff, ...tv, ...cd]);
  if (events.length) {
    const payload = { ok: true, count: events.length, now, events, sources: { forexfactory: ff.length, tradingview: tv.length, crypto: cd.length } };
    cache = { ts: now, data: payload };
    return new Response(JSON.stringify(payload), { status: 200, headers: CORS });
  }
  // v2026.60 STALE-WHILE-ERROR: upstream seret/diblokir -> sajikan cache baik terakhir
  // (meski sudah lewat TTL) daripada panel kosong; tandai stale agar klien tahu.
  if (cache.data && cache.data.count > 0) {
    return new Response(JSON.stringify({ ...cache.data, now, stale: true }), { status: 200, headers: { ...CORS, 'Cache-Control': 'public, max-age=120' } });
  }
  // Fallback ke jadwal kalender ekonomi institusional jika upstream sedang tidak terjangkau
  const fallbackEvents = generateInstitutionalEvents(now);
  const fallbackPayload = { ok: true, count: fallbackEvents.length, now, events: fallbackEvents, fallback: true };
  cache = { ts: now, data: fallbackPayload };
  return new Response(JSON.stringify(fallbackPayload), { status: 200, headers: CORS });
}
