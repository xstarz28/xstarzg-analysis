/* Fundamental Saham — memanggil /api/market/fundamentals (SEC EDGAR).
   Satu request per ticker; respons di-cache edge 6 jam sehingga kuota Functions
   tetap kecil. Bila data tidak tersedia, halaman mengatakannya apa adanya. */
(function () {
  'use strict';

  var DICT = {
    id: {
      title: 'Fundamental Saham',
      subtitle: 'Laporan keuangan inti dari SEC — bukan tebakan',
      navTerminal: 'Terminal', navScreener: 'Screener', navFunding: 'Funding',
      navRisk: 'Risiko', navFund: 'Fundamental',
      searchTitle: 'Cari Ticker Saham',
      searchSub: 'Saham AS: laporan resmi SEC. Bursa lain: kami katakan terus terang bila data belum ada.',
      btnLoad: 'Muat fundamental',
      statusIdle: 'Masukkan ticker untuk memuat laporan keuangan.',
      statusLoading: 'Memuat laporan SEC untuk {sym}…',
      statusOk: 'Sumber: {src} · data terbaru {period} · cache {cached}',
      statusNo: 'Data fundamental tidak tersedia untuk {sym}.',
      metricsTitle: 'Metrik Inti',
      mCap: 'Kapitalisasi pasar', mPer: 'PER (harga / EPS TTM)', mPb: 'PB (kapitalisasi / ekuitas)',
      mEps: 'EPS TTM', mRev: 'Pendapatan TTM', mNi: 'Laba bersih TTM',
      mNm: 'Margin bersih', mRoe: 'ROE', mDer: 'Utang / ekuitas', mRange: 'Rentang 52 minggu',
      noteBody: 'Sumber: SEC EDGAR (laporan 10-K/10-Q resmi) untuk angka keuangan, dan harga terakhir Yahoo untuk PER/PB. TTM = empat kuartal terakhir. Angka bisa berbeda dari vendor lain karena definisi periode dan tag akuntansi. Ini bukan rekomendasi beli/jual.',
      footer: 'Alat bantu riset, bukan nasihat keuangan.',
      footerTerminal: 'terminal', footerRisk: 'risiko', footerFunding: 'funding',
      cachedYes: 'ya', cachedNo: 'tidak',
      notAvailable: 'Tidak tersedia'
    },
    en: {
      title: 'Stock Fundamentals',
      subtitle: 'Core financials straight from the SEC — not guesswork',
      navTerminal: 'Terminal', navScreener: 'Screener', navFunding: 'Funding',
      navRisk: 'Risk', navFund: 'Fundamentals',
      searchTitle: 'Look Up a Ticker',
      searchSub: 'US stocks: official SEC filings. Other exchanges: we state plainly when data is missing.',
      btnLoad: 'Load fundamentals',
      statusIdle: 'Enter a ticker to load filings.',
      statusLoading: 'Loading SEC filings for {sym}…',
      statusOk: 'Source: {src} · latest data {period} · cached {cached}',
      statusNo: 'Fundamentals are unavailable for {sym}.',
      metricsTitle: 'Core Metrics',
      mCap: 'Market cap', mPer: 'P/E (price / TTM EPS)', mPb: 'P/B (market cap / equity)',
      mEps: 'TTM EPS', mRev: 'TTM revenue', mNi: 'TTM net income',
      mNm: 'Net margin', mRoe: 'ROE', mDer: 'Debt / equity', mRange: '52-week range',
      noteBody: 'Source: SEC EDGAR (official 10-K/10-Q filings) for financials and the latest Yahoo price for P/E and P/B. TTM = trailing four quarters. Figures can differ from other vendors because of period and accounting-tag definitions. Not a buy/sell recommendation.',
      footer: 'A research aid, not financial advice.',
      footerTerminal: 'terminal', footerRisk: 'risk', footerFunding: 'funding',
      cachedYes: 'yes', cachedNo: 'no',
      notAvailable: 'Unavailable'
    }
  };

  var TICKERS = ['NVDA', 'AAPL', 'MSFT', 'TSLA', 'SPY', 'BBCA.JK'];
  var last = null;

  function t(key) { return window.XSZI18N ? window.XSZI18N.t(key) : key; }
  function byId(id) { return document.getElementById(id); }
  function fill(tpl, map) { return String(tpl).replace(/\{(\w+)\}/g, function (m, k) { return map[k] !== undefined ? map[k] : m; }); }

  function compact(v) {
    var n = Number(v);
    if (!Number.isFinite(n)) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    return '$' + n.toFixed(2);
  }
  function num(v, digits, suffix) {
    var n = Number(v);
    if (!Number.isFinite(n)) return '—';
    return n.toFixed(digits === undefined ? 2 : digits) + (suffix || '');
  }

  function render(data) {
    last = data;
    var metrics = data.metrics || {};
    byId('mCap').textContent = metrics.marketCap ? compact(metrics.marketCap) : '—';
    byId('mPer').textContent = Number.isFinite(Number(metrics.per)) ? num(metrics.per) : '—';
    byId('mPb').textContent = Number.isFinite(Number(metrics.priceToBook)) ? num(metrics.priceToBook) : '—';
    byId('mEps').textContent = metrics.epsTtm ? num(metrics.epsTtm.value, 2) : '—';
    byId('mRev').textContent = metrics.revenueTtm ? compact(metrics.revenueTtm.value) : '—';
    byId('mNi').textContent = metrics.netIncomeTtm ? compact(metrics.netIncomeTtm.value) : '—';
    byId('mNm').textContent = Number.isFinite(Number(metrics.netMarginPct)) ? num(metrics.netMarginPct, 1, '%') : '—';
    byId('mRoe').textContent = Number.isFinite(Number(metrics.roePct)) ? num(metrics.roePct, 1, '%') : '—';
    byId('mDer').textContent = Number.isFinite(Number(metrics.debtToEquity)) ? num(metrics.debtToEquity, 2) : '—';
    var px = data.price || {};
    byId('mRange').textContent = (px.low52 && px.high52)
      ? compact(px.low52) + ' – ' + compact(px.high52)
      : '—';

    var period = (metrics.epsTtm && metrics.epsTtm.periodEnd) || metrics.newestPeriodEnd || '—';
    var status = byId('fundStatus');
    if (data.available) {
      status.textContent = fill(t('statusOk'), { src: data.source || '—', period: period, cached: data.cached ? t('cachedYes') : t('cachedNo') });
      status.className = 'status';
    } else {
      status.textContent = data.reason || fill(t('statusNo'), { sym: data.symbol || '' });
      status.className = 'status warn';
    }
    byId('metricsMeta').textContent = data.symbol + (data.market ? ' · ' + data.market : '') + (data.cached ? ' · cache' : '');
    byId('fundMeta').textContent = data.cik ? 'CIK ' + data.cik : '—';
  }

  function clear() {
    ['mCap', 'mPer', 'mPb', 'mEps', 'mRev', 'mNi', 'mNm', 'mRoe', 'mDer', 'mRange'].forEach(function (id) {
      byId(id).textContent = '—';
    });
  }

  function load() {
    var ticker = String((byId('inpTicker') || {}).value || '').trim().toUpperCase();
    if (!ticker) return;
    var status = byId('fundStatus');
    status.textContent = fill(t('statusLoading'), { sym: ticker });
    status.className = 'status';
    clear();
    fetch('/api/market/fundamentals?symbol=' + encodeURIComponent(ticker), { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (!res.ok || !res.body || res.body.ok !== true) {
          throw new Error((res.body && res.body.error) || 'Gagal memuat');
        }
        render(res.body);
      })
      .catch(function (err) {
        status.textContent = (err && err.message) ? err.message : fill(t('statusNo'), { sym: ticker });
        status.className = 'status warn';
        byId('metricsMeta').textContent = '—';
      });
  }

  function mountChips() {
    var box = byId('chips');
    if (!box) return;
    box.innerHTML = '';
    TICKERS.forEach(function (sym) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = sym;
      b.addEventListener('click', function () {
        byId('inpTicker').value = sym;
        load();
      });
      box.appendChild(b);
    });
  }

  function start() {
    if (window.XSZI18N) window.XSZI18N.load(DICT);
    mountChips();
    var btn = byId('btnLoad');
    if (btn) btn.addEventListener('click', load);
    var input = byId('inpTicker');
    if (input) input.addEventListener('keydown', function (e) { if (e.key === 'Enter') load(); });
    if (window.XSZI18N) {
      window.XSZI18N.onChange(function () {
        window.XSZI18N.load(DICT);
        if (last) render(last); else byId('fundStatus').textContent = t('statusIdle');
      });
    }
    load();
  }

  if (window.XSZI18N) start();
})();
