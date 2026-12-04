/* ==================== FUNDAMENTAL SAHAM (SUMBER GRATIS) ====================
   Yahoo menolak endpoint fundamental (401 Invalid Crumb), jadi laporan keuangan
   diambil dari SEC EDGAR (resmi, gratis, tanpa kunci) untuk saham AS, dan harga
   dari chart Yahoo (yang masih terbuka). Untuk bursa lain (mis. IDX) data
   fundamental dilaporkan TIDAK TERSEDIA apa adanya — bukan angka karangan.
   ========================================================================= */

const SEC_UA = 'XStarZG-Analysis/1.0 (+https://xstarzganalysis.pages.dev)';
const TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json';

const CONCEPTS = {
  eps: ['EarningsPerShareDiluted', 'EarningsPerShareBasic'],
  revenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'],
  netIncome: ['NetIncomeLoss'],
  equity: ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
  assets: ['Assets'],
  liabilities: ['Liabilities'],
  shares: ['EntityCommonStockSharesOutstanding'],
  /* Dividen per saham (USD/shares) — dipakai menghitung dividend yield, bukan
     ditebak dari harga. Beberapa emiten memakai tag "CashPaid". */
  dividends: ['CommonStockDividendsPerShareDeclared', 'CommonStockDividendsPerShareCashPaid']
};

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': SEC_UA, Accept: 'application/json', ...headers } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/* Ambil daftar ticker→CIK. Disimpan di cache edge agar tidak diambil tiap request. */
export async function loadTickerMap() {
  const data = await getJson(TICKERS_URL);
  const map = new Map();
  Object.values(data || {}).forEach((row) => {
    if (row && row.ticker && row.cik_str) map.set(String(row.ticker).toUpperCase(), Number(row.cik_str));
  });
  return map;
}

function quarters(units) {
  const list = (units && units.USD) || (units && units.shares) || (units && units['USD/shares']) || [];
  return list
    .filter((e) => e && Number.isFinite(Number(e.val)) && e.end)
    .map((e) => ({
      start: e.start || null,
      end: e.end,
      val: Number(e.val),
      form: e.form,
      fy: e.fy,
      fp: e.fp,
      filed: e.filed
    }))
    .sort((a, b) => String(b.end).localeCompare(String(a.end)));
}

function durationDays(entry) {
  if (!entry.start) return null;
  return Math.round((new Date(entry.end) - new Date(entry.start)) / 86400000);
}

/* TTM untuk metrik aliran (pendapatan/laba/EPS): 4 kuartal terakhir.
   Bila yang tersedia hanya laporan tahunan, pakai nilai tahunan terbaru. */
export function trailingTwelveMonths(entries) {
  const flows = entries.filter((e) => durationDays(e) !== null && durationDays(e) >= 60 && durationDays(e) <= 400);
  const quarterly = flows.filter((e) => durationDays(e) <= 120);
  if (quarterly.length >= 4) {
    const seen = new Set();
    const picked = [];
    for (const e of quarterly) {
      const key = e.end;
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push(e);
      if (picked.length === 4) break;
    }
    if (picked.length === 4) {
      return {
        value: picked.reduce((a, e) => a + e.val, 0),
        basis: 'TTM (4 kuartal)',
        periodEnd: picked[0].end
      };
    }
  }
  const annual = flows.filter((e) => durationDays(e) >= 300);
  if (annual.length) return { value: annual[0].val, basis: 'Tahunan terakhir', periodEnd: annual[0].end };
  return null;
}

/* Metrik neraca bersifat stok: ambil nilai terbaru. */
export function latestPoint(entries) {
  const point = entries.find((e) => durationDays(e) === null) || entries[0];
  return point ? { value: point.val, basis: 'Neraca terakhir', periodEnd: point.end } : null;
}

async function concept(cik, taxonomy, tag) {
  try {
    const data = await getJson(`https://data.sec.gov/api/xbrl/companyconcept/CIK${String(cik).padStart(10, '0')}/${taxonomy}/${tag}.json`);
    return quarters(data && data.units);
  } catch (e) {
    return null;
  }
}

/* Beberapa tag bisa hidup berdampingan — sebagian sudah tidak dipakai sejak
   tahun lalu. Pilih tag dengan periode TERBARU, bukan tag pertama yang ada,
   supaya angka TTM tidak diambil dari data usang. */
async function bestConcept(cik, tags, taxonomy = 'us-gaap') {
  const results = await Promise.all(tags.map(async (tag) => {
    const rows = await concept(cik, taxonomy, tag);
    if (!rows || !rows.length) return null;
    return { tag, rows, latestEnd: rows[0].end };
  }));
  const valid = results.filter(Boolean);
  if (!valid.length) return null;
  valid.sort((a, b) => String(b.latestEnd).localeCompare(String(a.latestEnd)));
  return valid[0];
}

async function chartPrice(symbol) {
  try {
    const j = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1y`, { 'User-Agent': 'Mozilla/5.0' });
    const meta = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta;
    if (!meta) return null;
    return {
      price: Number(meta.regularMarketPrice) || null,
      currency: meta.currency || null,
      high52: Number(meta.fiftyTwoWeekHigh) || null,
      low52: Number(meta.fiftyTwoWeekLow) || null
    };
  } catch (e) {
    return null;
  }
}

/* Dividend yield = dividen per saham TTM / harga terakhir. Dipisah sebagai
   fungsi murni agar bisa diuji tanpa jaringan. */
export function dividendYieldPct(divPerShare, price) {
  var d = Number(divPerShare), p = Number(price);
  if (!Number.isFinite(d) || !Number.isFinite(p) || d <= 0 || p <= 0) return null;
  return Number(((d / p) * 100).toFixed(2));
}

function ratio(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) return null;
  return Number((numerator / denominator).toFixed(4));
}

export async function fetchFundamentals(symbolInput) {
  const symbol = String(symbolInput || '').trim().toUpperCase();
  if (!/^[A-Z0-9.\-]{1,12}$/.test(symbol)) throw new Error('INVALID_SYMBOL');
  const isIdx = /\.JK$/.test(symbol);
  const price = await chartPrice(symbol);

  const base = {
    symbol,
    market: isIdx ? 'IDX' : 'US',
    price,
    source: 'SEC EDGAR (laporan keuangan) + Yahoo (harga)',
    generatedAt: new Date().toISOString()
  };

  if (isIdx) {
    return {
      ...base,
      available: false,
      reason: 'Bursa IDX belum punya sumber laporan keuangan gratis yang stabil. Angka fundamental tidak ditampilkan agar tidak menyesatkan; analisis teknikal tetap tersedia di terminal.',
      metrics: null
    };
  }

  let cik = null;
  try {
    const map = await loadTickerMap();
    cik = map.get(symbol.replace(/\./g, '-')) || map.get(symbol) || null;
  } catch (e) { /* laporan tidak bisa dipetakan */ }

  if (!cik) {
    return { ...base, available: false, reason: 'Ticker tidak ditemukan di indeks SEC (mungkin perusahaan asing / bukan pelapor 10-K).', metrics: null };
  }

  const [epsTag, revTag, niTag, eqTag, assetTag, liabTag, sharesTag, divTag] = await Promise.all([
    bestConcept(cik, CONCEPTS.eps),
    bestConcept(cik, CONCEPTS.revenue),
    bestConcept(cik, CONCEPTS.netIncome),
    bestConcept(cik, CONCEPTS.equity),
    bestConcept(cik, CONCEPTS.assets),
    bestConcept(cik, CONCEPTS.liabilities),
    bestConcept(cik, CONCEPTS.shares, 'dei'),
    bestConcept(cik, CONCEPTS.dividends)
  ]);

  const eps = epsTag ? trailingTwelveMonths(epsTag.rows) : null;
  const revenue = revTag ? trailingTwelveMonths(revTag.rows) : null;
  const netIncome = niTag ? trailingTwelveMonths(niTag.rows) : null;
  const equity = eqTag ? latestPoint(eqTag.rows) : null;
  const assets = assetTag ? latestPoint(assetTag.rows) : null;
  const liabilities = liabTag ? latestPoint(liabTag.rows) : null;
  const dividends = divTag ? trailingTwelveMonths(divTag.rows) : null;

  const priceVal = price && price.price;
  const shares = sharesTag ? latestPoint(sharesTag.rows) : null;
  const per = (priceVal && eps && eps.value) ? ratio(priceVal, eps.value) : null;
  const marketCap = (priceVal && shares && shares.value) ? priceVal * shares.value : null;
  const pb = (marketCap && equity && equity.value) ? ratio(marketCap, equity.value) : null;
  const newestPeriod = [eps, revenue, netIncome, equity]
    .filter(Boolean).map(m => m.periodEnd).sort().pop() || null;
  const ageMonths = newestPeriod
    ? Math.round((Date.now() - new Date(newestPeriod)) / (30.44 * 86400000))
    : null;

  const metrics = {
    epsTtm: eps ? { value: eps.value, basis: eps.basis, periodEnd: eps.periodEnd } : null,
    revenueTtm: revenue ? { value: revenue.value, basis: revenue.basis, periodEnd: revenue.periodEnd } : null,
    netIncomeTtm: netIncome ? { value: netIncome.value, basis: netIncome.basis, periodEnd: netIncome.periodEnd } : null,
    equity: equity ? { value: equity.value, periodEnd: equity.periodEnd } : null,
    assets: assets ? { value: assets.value, periodEnd: assets.periodEnd } : null,
    liabilities: liabilities ? { value: liabilities.value, periodEnd: liabilities.periodEnd } : null,
    per: per !== null ? Number(per.toFixed(2)) : null,
    priceToBook: pb !== null ? Number(pb.toFixed(2)) : null,
    netMarginPct: (netIncome && revenue && revenue.value) ? Number(((netIncome.value / revenue.value) * 100).toFixed(2)) : null,
    roePct: (netIncome && equity && equity.value) ? Number(((netIncome.value / equity.value) * 100).toFixed(2)) : null,
    dividendsPerShareTtm: dividends ? { value: dividends.value, basis: dividends.basis, periodEnd: dividends.periodEnd } : null,
    dividendYieldPct: dividends ? dividendYieldPct(dividends.value, priceVal) : null,
    debtToEquity: (liabilities && equity && equity.value) ? Number((liabilities.value / equity.value).toFixed(2)) : null,
    marketCap: marketCap !== null ? Math.round(marketCap) : null,
    sharesOutstanding: shares ? shares.value : null,
    newestPeriodEnd: newestPeriod,
    dataAgeMonths: ageMonths
  };

  const available = !!(metrics.epsTtm || metrics.revenueTtm || metrics.netIncomeTtm);
  return {
    ...base,
    available,
    cik,
    tags: { eps: epsTag && epsTag.tag, revenue: revTag && revTag.tag, netIncome: niTag && niTag.tag },
    reason: available ? null : 'SEC belum mempublikasikan metrik yang dibutuhkan untuk ticker ini.',
    metrics,
    note: 'Angka berasal dari laporan resmi SEC. PER/PB memakai harga terakhir dan EPS/ekuitas terbaru — bisa berbeda dari data vendor karena definisi TTM.'
  };
}
