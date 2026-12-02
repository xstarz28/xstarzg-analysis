/* Portfolio Risk & Position Sizing — 100% client-side, tanpa request Functions.
   ATR diambil langsung dari endpoint publik bursa (CORS diizinkan untuk origin
   kita). Buku posisi disimpan di localStorage perangkat pengguna. */
(function () {
  'use strict';

  var SLOT_KEY = 'xstarzg_risk_book_v1';
  var TAKE_FEE_PCT = 0.09;   // taker per sisi (persen)
  var MAX_POSITIONS = 3;
  var MAX_R = 6;

  var PAIRS = [
    { sym: 'BTCUSDT', label: 'BTC/USDT' },
    { sym: 'ETHUSDT', label: 'ETH/USDT' },
    { sym: 'SOLUSDT', label: 'SOL/USDT' },
    { sym: 'BNBUSDT', label: 'BNB/USDT' },
    { sym: 'XRPUSDT', label: 'XRP/USDT' },
    { sym: 'DOGEUSDT', label: 'DOGE/USDT' },
    { sym: 'ADAUSDT', label: 'ADA/USDT' },
    { sym: 'LINKUSDT', label: 'LINK/USDT' },
    { sym: 'AVAXUSDT', label: 'AVAX/USDT' },
    { sym: 'SUIUSDT', label: 'SUI/USDT' }
  ];

  var DICT = {
    id: {
      pageTitle: 'Risiko Portofolio & Ukuran Posisi — XStarZG',
      title: 'Risiko Portofolio & Ukuran Posisi',
      subtitle: 'Ukuran posisi dihitung dari risiko, bukan dari perasaan',
      navTerminal: 'Terminal Analisis', navScreener: 'Instrument Screener',
      navFunding: 'Funding & Carry', navRisk: 'Risiko',
      calcTitle: 'Kalkulator Ukuran Posisi',
      calcSub: 'Risiko tetap per trade; ukuran lot yang menyesuaikan.',
      lblEquity: 'Ekuitas akun (USD)', lblRisk: 'Risiko per trade (% ekuitas)',
      lblPair: 'Instrumen', lblEntry: 'Harga entry', lblStop: 'Stop loss', lblTp: 'Target TP1',
      btnAtr: 'Isi stop dari ATR(14) 1H', btnReset: 'Kosongkan',
      outRisk: 'Risiko (uang)', outSize: 'Ukuran posisi', outNotional: 'Nilai posisi',
      outEquityPct: '% ekuitas', outRR: 'Rasio R:R ke TP1', outFeeR: 'Biaya taker (dalam R)',
      calcHint: 'Isi entry dan stop untuk melihat ukuran posisi. Angka terbalik akan ditolak.',
      complement: 'Kalkulator per-trade sudah ada di terminal (modal, risiko %, leverage & likuidasi). Halaman ini menambahkan lapisan portofolio: batas lintas posisi, saran stop dari ATR, dan buku risiko yang tersimpan.',
      openTerminal: 'buka terminal →',
      needEntryStop: 'Isi harga entry dan stop loss terlebih dahulu.',
      badStop: 'Stop loss tidak boleh sama dengan harga entry.',
      long: 'LONG', short: 'SHORT',
      bookTitle: 'Batas Risiko Portofolio', bookSub: 'Maksimal 3 posisi terbuka dan 6R risiko total.',
      btnAdd: 'Tambah posisi dari kalkulator', btnClear: 'Hapus semua',
      thSym: 'Instrumen', thDir: 'Arah', thRiskR: 'Risiko (R)', thNotional: 'Nilai posisi',
      bookEmpty: 'Belum ada posisi tercatat.',
      bookHint: 'Risiko total dihitung dari R tiap posisi (1R = batas risiko per trade).',
      rulesTitle: 'Aturan yang menjaga akun tetap hidup', rulesMeta: 'Diukur, bukan opini',
      rulesBody: '• Risiko per trade 0,25–0,5% ekuitas; jangan pernah melebihi 1%.\n• Maksimal 3 posisi terbuka dan 6R risiko total — tiga kali rugi beruntun tidak boleh menghapus lebih dari 6% akun.\n• Posisi searah pada aset berkorelasi tinggi (BTC/ETH/SOL) dihitung sebagai satu risiko.\n• Jangan memindahkan stop ke titik impas sebelum TP1; pada data engine, BE dini memotong jumlah TP dari 265 menjadi 160.\n• Catat setiap trade (R masuk, R keluar). Tanpa catatan, tidak ada dasar untuk memperbaiki apa pun.',
      footer: 'Alat bantu keputusan, bukan nasihat keuangan. Ukuran posisi dan risiko sepenuhnya tanggung jawab Anda.',
      footerTerminal: 'terminal', footerScreener: 'screener', footerFunding: 'funding', footerLegal: 'terms & risk', footerLegal: 'syarat & risiko',
      atrReady: 'ATR(14) 1H: ', atrFail: 'ATR gagal dimuat',
      bookMetaEmpty: 'Kosong',
      bookR: 'Total R', bookCount: 'Posisi', bookRiskPct: 'Risiko total',
      overCaps: 'Melewati batas: kurangi posisi atau perkecil risiko per trade.',
      corrWarn: 'Peringatan korelasi: posisi searah pada aset kripto besar dihitung satu risiko.',
      added: 'Posisi ditambahkan ke buku risiko.'
    },
    en: {
      pageTitle: 'Portfolio Risk & Position Sizing — XStarZG',
      title: 'Portfolio Risk & Position Sizing',
      subtitle: 'Position size comes from risk, not from feelings',
      navTerminal: 'Analysis Terminal', navScreener: 'Instrument Screener',
      navFunding: 'Funding & Carry', navRisk: 'Risk',
      calcTitle: 'Position Size Calculator',
      calcSub: 'Fixed risk per trade; the lot size adapts.',
      lblEquity: 'Account equity (USD)', lblRisk: 'Risk per trade (% equity)',
      lblPair: 'Instrument', lblEntry: 'Entry price', lblStop: 'Stop loss', lblTp: 'TP1 target',
      btnAtr: 'Fill stop from ATR(14) 1H', btnReset: 'Clear',
      outRisk: 'Risk (money)', outSize: 'Position size', outNotional: 'Position value',
      outEquityPct: '% of equity', outRR: 'R:R to TP1', outFeeR: 'Taker fees (in R)',
      calcHint: 'Enter entry and stop to see position size. Inverted values are rejected.',
      complement: 'Per-trade sizing already exists in the terminal (capital, risk %, leverage & liquidation). This page adds the portfolio layer: cross-position limits, ATR-based stop suggestion, and a saved risk book.',
      openTerminal: 'open terminal →',
      needEntryStop: 'Enter entry price and stop loss first.',
      badStop: 'Stop loss cannot equal the entry price.',
      long: 'LONG', short: 'SHORT',
      bookTitle: 'Portfolio Risk Limits', bookSub: 'Maximum 3 open positions and 6R total risk.',
      btnAdd: 'Add position from calculator', btnClear: 'Remove all',
      thSym: 'Instrument', thDir: 'Direction', thRiskR: 'Risk (R)', thNotional: 'Position value',
      bookEmpty: 'No positions recorded yet.',
      bookHint: 'Total risk is summed from each position’s R (1R = the per-trade risk limit).',
      rulesTitle: 'Rules that keep the account alive', rulesMeta: 'Measured, not opinion',
      rulesBody: '• Risk 0.25–0.5% of equity per trade; never exceed 1%.\n• Maximum 3 open positions and 6R total risk — three losses in a row must not cost more than 6% of the account.\n• Same-direction positions in highly correlated assets (BTC/ETH/SOL) count as a single risk.\n• Do not move the stop to break-even before TP1; in engine data early BE cut TP hits from 265 to 160.\n• Journal every trade (R in, R out). Without records there is no basis for improvement.',
      footer: 'A decision aid, not financial advice. Position sizing and risk remain your responsibility.',
      footerTerminal: 'terminal', footerScreener: 'screener', footerFunding: 'funding',
      atrReady: 'ATR(14) 1H: ', atrFail: 'Failed to load ATR',
      bookMetaEmpty: 'Empty',
      bookR: 'Total R', bookCount: 'Positions', bookRiskPct: 'Total risk',
      overCaps: 'Over the limit: reduce positions or lower risk per trade.',
      corrWarn: 'Correlation warning: same-direction majors count as one risk.',
      added: 'Position added to the risk book.'
    }
  };

  function t(key) { return window.XSZI18N.t(key); }
  function byId(id) { return document.getElementById(id); }
  function val(id) { return Number((byId(id) || {}).value); }
  function money(v) { return '$' + (Math.abs(v) >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : v.toFixed(2)); }
  function fmt(v, d) { var x = Number(v); if (!Number.isFinite(x)) return '—'; return x.toLocaleString('en-US', { maximumFractionDigits: d === undefined ? 4 : d }); }

  var book = loadBook();

  function loadBook() {
    try {
      var raw = JSON.parse(localStorage.getItem(SLOT_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter(function (p) { return p && p.sym && Number.isFinite(Number(p.riskPct)); }) : [];
    } catch (e) { return []; }
  }
  function saveBook() {
    try { localStorage.setItem(SLOT_KEY, JSON.stringify(book)); } catch (e) { /* mode privat */ }
  }

  function fillPairs() {
    var sel = byId('selPair');
    if (!sel) return;
    sel.innerHTML = PAIRS.map(function (p) { return '<option value="' + p.sym + '">' + p.label + '</option>'; }).join('');
  }

  function calc() {
    var equity = val('inpEquity');
    var riskPct = val('inpRisk');
    var entry = val('inpEntry');
    var stop = val('inpStop');
    var tp = val('inpTp');
    var hint = byId('calcHint');

    var riskAmt = equity > 0 && riskPct > 0 ? equity * (riskPct / 100) : NaN;
    var riskPerUnit = (entry > 0 && stop > 0) ? Math.abs(entry - stop) : NaN;
    var size = (riskAmt > 0 && riskPerUnit > 0) ? riskAmt / riskPerUnit : NaN;
    var notional = size > 0 ? size * entry : NaN;
    var rr = (Number.isFinite(tp) && tp > 0 && riskPerUnit > 0) ? Math.abs(tp - entry) / riskPerUnit : NaN;
    var feeR = (notional > 0 && riskAmt > 0) ? (notional * (TAKE_FEE_PCT / 100) * 2) / riskAmt : NaN;

    byId('outRiskAmt').textContent = Number.isFinite(riskAmt) ? money(riskAmt) : '—';
    byId('outSize').textContent = Number.isFinite(size) ? fmt(size, 6) : '—';
    byId('outNotional').textContent = Number.isFinite(notional) ? money(notional) : '—';
    byId('outEquityPct').textContent = Number.isFinite(notional) && equity > 0 ? (notional / equity * 100).toFixed(1) + '%' : '—';
    var rrEl = byId('outRR');
    rrEl.textContent = Number.isFinite(rr) ? rr.toFixed(2) + 'R' : '—';
    rrEl.className = Number.isFinite(rr) && rr >= 1 ? 'pos' : (Number.isFinite(rr) ? 'neg' : '');
    byId('outFeeR').textContent = Number.isFinite(feeR) ? feeR.toFixed(2) + 'R' : '—';

    if (entry > 0 && stop > 0 && entry === stop) {
      hint.textContent = t('badStop');
      hint.className = 'hint neg';
    } else if (!(entry > 0 && stop > 0)) {
      hint.textContent = t('calcHint');
      hint.className = 'hint';
    } else {
      var dir = stop < entry ? t('long') : t('short');
      hint.textContent = dir + ' · ' + t('outRisk') + ' ' + (Number.isFinite(riskAmt) ? money(riskAmt) : '—');
      hint.className = 'hint';
    }
  }

  function atrFromCandles(candles, period) {
    var p = period || 14;
    if (!candles || candles.length <= p) return NaN;
    var sum = 0;
    for (var i = candles.length - p; i < candles.length; i++) {
      var cur = candles[i], prev = candles[i - 1];
      var tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
      sum += tr;
    }
    return sum / p;
  }

  function loadAtr() {
    var sym = (byId('selPair') || {}).value || 'BTCUSDT';
    var meta = byId('atrMeta');
    meta.textContent = 'ATR: …';
    fetch('https://data-api.binance.vision/api/v3/klines?symbol=' + encodeURIComponent(sym) + '&interval=1h&limit=100')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rows) {
        var candles = rows.map(function (d) { return { high: +d[2], low: +d[3], close: +d[4] }; });
        var atr = atrFromCandles(candles, 14);
        var last = candles.length ? candles[candles.length - 1].close : NaN;
        meta.textContent = t('atrReady') + fmt(atr, 4);
        if (!Number.isFinite(atr) || !Number.isFinite(last)) return;
        var entry = val('inpEntry');
        if (!(entry > 0)) { entry = last; byId('inpEntry').value = String(last); }
        var stopLong = entry - 1.5 * atr;
        byId('inpStop').value = String(Number(stopLong.toFixed(6)));
        calc();
      })
      .catch(function () { meta.textContent = t('atrFail'); });
  }

  function renderBook() {
    var body = byId('bookRows');
    var baseRisk = val('inpRisk') > 0 ? val('inpRisk') : 0.5;
    if (!book.length) {
      body.innerHTML = '<tr><td colspan="5" class="empty">' + t('bookEmpty') + '</td></tr>';
    } else {
      body.innerHTML = book.map(function (p, i) {
        var r = Number(p.riskPct) / baseRisk;
        return '<tr>' +
          '<td>' + p.sym.replace('USDT', '/USDT') + '</td>' +
          '<td class="' + (p.dir === 'LONG' ? 'pos' : 'neg') + '">' + p.dir + '</td>' +
          '<td class="num">' + r.toFixed(2) + 'R</td>' +
          '<td class="num muted">' + (Number.isFinite(Number(p.notional)) ? money(Number(p.notional)) : '—') + '</td>' +
          '<td class="num"><button type="button" class="act danger" data-rm="' + i + '" style="padding:4px 9px;font-size:11px;">×</button></td>' +
          '</tr>';
      }).join('');
      var btns = body.querySelectorAll('[data-rm]');
      for (var i = 0; i < btns.length; i++) {
        btns[i].addEventListener('click', function (e) {
          var idx = Number(e.currentTarget.getAttribute('data-rm'));
          book.splice(idx, 1);
          saveBook();
          renderBook();
        });
      }
    }

    var totalRiskPct = book.reduce(function (a, p) { return a + Number(p.riskPct); }, 0);
    var totalNotional = book.reduce(function (a, p) { return a + (Number(p.notional) || 0); }, 0);
    var totalR = baseRisk > 0 ? totalRiskPct / baseRisk : 0;
    var longs = book.filter(function (p) { return p.dir === 'LONG'; }).length;
    var shorts = book.length - longs;

    byId('bookMeta').textContent = book.length
      ? t('bookCount') + ': ' + book.length + '/' + MAX_POSITIONS + ' · ' + t('bookR') + ': ' + totalR.toFixed(2) + 'R · ' + t('bookRiskPct') + ': ' + totalRiskPct.toFixed(2) + '%'
      : t('bookMetaEmpty');

    var bar = byId('bookBar');
    var pct = Math.min(100, (totalR / MAX_R) * 100);
    bar.style.width = pct + '%';
    bar.style.background = totalR > MAX_R ? 'var(--neg)' : (totalR > MAX_R * 0.7 ? 'var(--warn)' : 'var(--pos)');

    var hint = byId('bookHint');
    if (book.length > MAX_POSITIONS || totalR > MAX_R) {
      hint.textContent = t('overCaps');
      hint.className = 'hint neg';
    } else if (longs >= 2 || shorts >= 2) {
      hint.textContent = t('corrWarn');
      hint.className = 'hint warn';
    } else {
      hint.textContent = t('bookHint') + (totalNotional > 0 ? ' · ' + money(totalNotional) : '');
      hint.className = 'hint';
    }
  }

  function addFromCalc() {
    var entry = val('inpEntry');
    var stop = val('inpStop');
    if (!(entry > 0 && stop > 0) || entry === stop) { calc(); return; }
    var equity = val('inpEquity');
    var riskPct = val('inpRisk');
    var riskAmt = equity * (riskPct / 100);
    var size = riskAmt / Math.abs(entry - stop);
    book.push({
      sym: (byId('selPair') || {}).value || 'BTCUSDT',
      dir: stop < entry ? 'LONG' : 'SHORT',
      riskPct: riskPct,
      notional: size * entry
    });
    saveBook();
    renderBook();
  }

  function bind() {
    ['inpEquity', 'inpRisk', 'inpEntry', 'inpStop', 'inpTp'].forEach(function (id) {
      var el = byId(id);
      if (el) { el.addEventListener('input', calc); el.addEventListener('change', calc); }
    });
    var sel = byId('selPair');
    if (sel) sel.addEventListener('change', calc);
    var atrBtn = byId('btnAtr');
    if (atrBtn) atrBtn.addEventListener('click', loadAtr);
    var reset = byId('btnReset');
    if (reset) reset.addEventListener('click', function () {
      byId('inpEntry').value = ''; byId('inpStop').value = ''; byId('inpTp').value = '';
      calc();
    });
    var add = byId('btnAdd');
    if (add) add.addEventListener('click', addFromCalc);
    var clear = byId('btnClear');
    if (clear) clear.addEventListener('click', function () { book = []; saveBook(); renderBook(); });
  }

  function start() {
    window.XSZI18N.load(DICT);
    document.title = t('pageTitle');
    fillPairs();
    bind();
    calc();
    renderBook();
    window.XSZI18N.onChange(function () {
      window.XSZI18N.load(DICT);
      document.title = t('pageTitle');
      renderBook();
      calc();
    });
  }

  if (window.XSZI18N) start();
})();
