/* Funding & Carry Monitor — 100% client-side.
   Data diambil langsung dari API publik bursa (CORS diizinkan untuk origin kita),
   sehingga TIDAK memakai satu pun request Cloudflare Functions dan tidak
   membutuhkan cron tambahan. Bila bursa tidak terjangkau, halaman menampilkan
   pesan gagal dengan jelas, bukan angka palsu. */
(function () {
  'use strict';

  var SWAPS = [
    { inst: 'BTC-USDT-SWAP', label: 'BTC/USDT' },
    { inst: 'ETH-USDT-SWAP', label: 'ETH/USDT' },
    { inst: 'SOL-USDT-SWAP', label: 'SOL/USDT' },
    { inst: 'BNB-USDT-SWAP', label: 'BNB/USDT' },
    { inst: 'XRP-USDT-SWAP', label: 'XRP/USDT' },
    { inst: 'DOGE-USDT-SWAP', label: 'DOGE/USDT' },
    { inst: 'ADA-USDT-SWAP', label: 'ADA/USDT' },
    { inst: 'LINK-USDT-SWAP', label: 'LINK/USDT' },
    { inst: 'AVAX-USDT-SWAP', label: 'AVAX/USDT' },
    { inst: 'SUI-USDT-SWAP', label: 'SUI/USDT' }
  ];

  var DICT = {
    id: {
      subtitle: 'Panen funding rate tanpa menebak arah harga — delta-neutral',
      navTerminal: 'Terminal Analisis', navScreener: 'Instrument Screener',
      loading: 'Memuat funding rate…', statusLoaded: '{n} instrumen termuat',
      statusFail: 'Bursa tidak terjangkau — coba muat ulang',
      summary: '{pos} dari {total} instrumen berfunding positif • median {med}',
      noData: 'Data bursa tidak dapat dimuat saat ini. Coba muat ulang beberapa saat lagi.',
      noDataShort: 'Tidak ada data',
      sourceLbl: 'Sumber', intervalLbl: 'Interval funding', intervalVal: '8 jam', updatedLbl: 'Pembaruan',
      cardTitle: 'Funding Rate Perpetual',
      cardSub: 'Rate positif = posisi short perp dibayar. Inilah yang dipanen oleh carry netral.',
      thInst: 'Instrumen', thRate: 'Funding 8 jam', thApr: 'Estimasi APR',
      thAvg: 'Rata-rata 7 hari', thNext: 'Feedback berikutnya', thHist: 'Riwayat 7 hari',
      rateNote: 'APR dihitung dari funding terakhir × 3 pembayaran/hari × 365 hari. Angka ini bruto, sebelum biaya masuk-keluar, slippage, dan risiko likuidasi.',
      calcTitle: 'Kalkulator Carry (Delta-Neutral)',
      calcSub: 'Beli spot + short perp dengan nominal sama. Hasil bergantung pada funding yang bertahan.',
      calcMeta: 'Estimasi, bukan jaminan',
      lblCapital: 'Modal per sisi (USD)', lblBaseApr: 'Dasar APR',
      optMedian: 'Median pasar saat ini', optBest: 'Terbaik saat ini', optCustom: 'Manual',
      lblApr: 'APR (%)', lblDays: 'Lama menahan (hari)', lblFee: 'Biaya masuk+keluar per sisi (%)',
      outGrossLbl: 'Bruto carry', outFeeLbl: 'Total biaya', outNetLbl: 'Hasil bersih', outAprLbl: 'APR bersih (estimasi)',
      formula: 'Rumus: bruto = modal × APR × (hari/365) × 2 sisi; biaya = modal × 2 sisi × fee%; bersih = bruto − biaya. Carry hanya menguntungkan bila funding tetap positif selama posisi dibuka.',
      riskTitle: 'Risiko yang wajib dikelola', riskMeta: 'Baca sebelum memakai',
      riskBody: '• Funding berbalik negatif — carry berubah menjadi biaya. Keluar bila rata-rata 3 periode negatif.\n• Risiko likuidasi pada leg perp bila margin tipis; jaga rasio margin ≥ 3× dan tambahkan margin saat volatil.\n• Risiko bursa (penarikan dibekukan, hack) — pecah dana ke minimal dua bursa.\n• Biaya & slippage — masuk-keluar dua leg menggerus hasil, terutama untuk modal kecil.\n• Basis risk — spot dan perp tidak selalu bergerak identik; hedge harus dinominalkan sama (delta ≈ 0).',
      footer: 'Data publik bursa, disajikan tanpa perantara. Bukan nasihat keuangan — keputusan dan risiko sepenuhnya milik Anda.',
      navRisk: 'Risiko', footerTerminal: 'buka terminal', footerScreener: 'screener instrumen', footerRisk: 'risiko', footerLegal: 'syarat & risiko',
      waitPay: 'menunggu pembayaran', hUnit: 'j', mUnit: 'm', fundingWord: 'Funding',
      vipLockTitle: 'Daftar penuh khusus Member VIP',
      vipLockBody: 'Menampilkan {shown} dari {total} instrumen. {hidden} instrumen lainnya (BNB, XRP, DOGE, ADA, LINK, AVAX, SUI) terbuka untuk Member VIP ($29 USDT / 30 hari) — kalkulator carry tetap bisa Anda pakai dengan angka pasar yang tampil di atas.',
      vipLockCta: 'Aktifkan VIP — $29 USDT / 30 hari'
    },
    en: {
      subtitle: 'Harvest funding rates without guessing direction — delta-neutral',
      navTerminal: 'Analysis Terminal', navScreener: 'Instrument Screener',
      loading: 'Loading funding rates…', statusLoaded: '{n} instruments loaded',
      statusFail: 'Exchange unreachable — try reloading',
      summary: '{pos} of {total} instruments have positive funding • median {med}',
      noData: 'Exchange data cannot be loaded right now. Please reload in a moment.',
      noDataShort: 'No data',
      sourceLbl: 'Source', intervalLbl: 'Funding interval', intervalVal: '8 hours', updatedLbl: 'Updated',
      cardTitle: 'Perpetual Funding Rate',
      cardSub: 'Positive rate = perp shorts get paid. That is what a neutral carry harvests.',
      thInst: 'Instrument', thRate: 'Funding 8h', thApr: 'Est. APR',
      thAvg: '7-day average', thNext: 'Next payout', thHist: '7-day history',
      rateNote: 'APR is the latest funding × 3 payouts/day × 365 days. This is gross, before entry/exit fees, slippage and liquidation risk.',
      calcTitle: 'Carry Calculator (Delta-Neutral)',
      calcSub: 'Buy spot + short perp with equal notional. Results depend on funding holding up.',
      calcMeta: 'Estimate, not a guarantee',
      lblCapital: 'Capital per leg (USD)', lblBaseApr: 'APR basis',
      optMedian: 'Current market median', optBest: 'Current best', optCustom: 'Manual',
      lblApr: 'APR (%)', lblDays: 'Holding period (days)', lblFee: 'Entry+exit fees per leg (%)',
      outGrossLbl: 'Gross carry', outFeeLbl: 'Total fees', outNetLbl: 'Net result', outAprLbl: 'Net APR (estimate)',
      formula: 'Formula: gross = capital × APR × (days/365) × 2 legs; fees = capital × 2 legs × fee%; net = gross − fees. Carry only pays while funding stays positive for the life of the position.',
      riskTitle: 'Risks you must manage', riskMeta: 'Read before using',
      riskBody: '• Funding turns negative — carry becomes a cost. Exit when the 3-period average is negative.\n• Liquidation risk on the perp leg if margin is thin; keep a margin ratio ≥ 3× and add margin during volatility.\n• Exchange risk (withdrawals frozen, hack) — split funds across at least two exchanges.\n• Fees & slippage — entering and exiting two legs erodes returns, especially on small capital.\n• Basis risk — spot and perp do not always move identically; hedge with equal notional (delta ≈ 0).',
      footer: 'Public exchange data, served without intermediaries. Not financial advice — the decision and the risk are entirely yours.',
      navRisk: 'Risk', footerTerminal: 'open terminal', footerScreener: 'instrument screener', footerRisk: 'risk', footerLegal: 'terms & risk',
      waitPay: 'awaiting payout', hUnit: 'h', mUnit: 'm', fundingWord: 'Funding',
      vipLockTitle: 'Full list is VIP-only',
      vipLockBody: 'Showing {shown} of {total} instruments. The other {hidden} (BNB, XRP, DOGE, ADA, LINK, AVAX, SUI) unlock with a VIP membership ($29 USDT / 30 days) — the carry calculator above still works with the market numbers shown.',
      vipLockCta: 'Activate VIP — $29 USDT / 30 days'
    }
  };

  function t(key) {
    return (window.XSZI18N && window.XSZI18N.t) ? window.XSZI18N.t(key) : key;
  }
  function fill(template, map) {
    return String(template).replace(/\{(\w+)\}/g, function (m, key) { return map[key] !== undefined ? map[key] : m; });
  }

  var FUNDING_PER_DAY = 3;
  var DAYS_PER_YEAR = 365;
  /* Free/Guest mendapat 3 instrumen pertama (data benar-benar diambil hanya
     untuk 3 itu), daftar penuh 10 instrumen untuk Member VIP. Gate dilakukan
     sebelum fetch, bukan sekadar menutupi baris yang sudah dimuat. */
  var FREE_ROWS = 3;
  var state = { rows: [], medianApr: 0, bestApr: 0, updatedAt: 0, vip: false };

  function gateTier() {
    return fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var u = j && j.user;
        state.vip = !!(u && (u.tier === 'VIP' || u.tier === 'OWNER_VIP'));
      })
      .catch(function () { state.vip = false; });
  }

  function byId(id) { return document.getElementById(id); }
  function setText(id, text) { var el = byId(id); if (el) el.textContent = text; }
  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : NaN; }

  function aprOf(rate) {
    if (!Number.isFinite(rate)) return NaN;
    return rate * FUNDING_PER_DAY * DAYS_PER_YEAR * 100;
  }

  function pct(v, digits) {
    if (!Number.isFinite(v)) return '—';
    var d = digits === undefined ? 2 : digits;
    return (v >= 0 ? '+' : '') + v.toFixed(d) + '%';
  }

  function ratePct(rate) {
    if (!Number.isFinite(rate)) return '—';
    return (rate >= 0 ? '+' : '') + (rate * 100).toFixed(4) + '%';
  }

  function median(list) {
    var arr = list.filter(function (v) { return Number.isFinite(v); }).sort(function (a, b) { return a - b; });
    if (!arr.length) return 0;
    var mid = Math.floor(arr.length / 2);
    return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
  }

  function sparkline(history) {
    if (!history || !history.length) return '<span class="muted">—</span>';
    var max = Math.max.apply(null, history.map(function (r) { return Math.abs(r); }).concat([0.000001]));
    var html = '<span class="bars" aria-hidden="true">';
    history.slice(-21).forEach(function (r) {
      var h = Math.max(3, Math.round((Math.abs(r) / max) * 22));
      html += '<i class="' + (r >= 0 ? 'up' : 'dn') + '" style="height:' + h + 'px"></i>';
    });
    return html + '</span>';
  }

  function countdown(targetMs) {
    if (!Number.isFinite(targetMs) || targetMs <= 0) return '—';
    var diff = targetMs - Date.now();
    if (diff <= 0) return t('waitPay');
    var h = Math.floor(diff / 3600000);
    var m = Math.floor((diff % 3600000) / 60000);
    return h + 'j ' + m + 'm';
  }

  function fetchJson(url) {
    return fetch(url, { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { if (!j || j.code !== '0' || !Array.isArray(j.data)) throw new Error('payload'); return j.data; });
  }

  function loadSymbol(swap) {
    var base = 'https://www.okx.com/api/v5/public/funding-rate?instId=' + encodeURIComponent(swap.inst);
    var hist = 'https://www.okx.com/api/v5/public/funding-rate-history?instId=' + encodeURIComponent(swap.inst) + '&limit=21';
    return Promise.all([fetchJson(base), fetchJson(hist)])
      .then(function (res) {
        var cur = res[0] && res[0][0] ? res[0][0] : null;
        if (!cur) throw new Error('kosong');
        var history = (res[1] || []).map(function (item) {
          return num(item.realizedRate !== undefined ? item.realizedRate : item.fundingRate);
        }).filter(function (v) { return Number.isFinite(v); }).reverse();
        var rate = num(cur.fundingRate);
        var nextTime = num(cur.nextFundingTime) || num(cur.fundingTime);
        return {
          symbol: swap.label,
          inst: swap.inst,
          rate: rate,
          apr: aprOf(rate),
          avg7dApr: history.length ? aprOf(history.reduce(function (a, b) { return a + b; }, 0) / history.length) : NaN,
          nextAt: nextTime,
          history: history
        };
      })
      .catch(function () { return null; });
  }

  function render(rows) {
    var body = byId('fundingRows');
    if (!body) return;
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="6" class="empty">' + t('noData') + '</td></tr>';
      setText('lblSummary', t('noDataShort'));
      return;
    }
    var sorted = rows.slice().sort(function (a, b) {
      return (Number.isFinite(b.apr) ? b.apr : -1e9) - (Number.isFinite(a.apr) ? a.apr : -1e9);
    });
    body.innerHTML = sorted.map(function (row) {
      var tone = row.apr >= 0 ? 'pos' : 'neg';
      return '<tr>' +
        '<td><span class="sym">' + row.symbol + '</span><span class="sub">' + row.inst + '</span>' +
          '<span class="sub only-sm" data-next="' + (Number.isFinite(row.nextAt) ? row.nextAt : '') + '">' + t('fundingWord') + ' ' + countdown(row.nextAt) + '</span></td>' +
        '<td class="num ' + tone + '">' + ratePct(row.rate) + '</td>' +
        '<td class="num ' + tone + '">' + pct(row.apr) + '</td>' +
        '<td class="num col-7d ' + (row.avg7dApr >= 0 ? 'pos' : 'neg') + '">' + pct(row.avg7dApr) + '</td>' +
        '<td class="num muted col-next" data-next="' + (Number.isFinite(row.nextAt) ? row.nextAt : '') + '">' + countdown(row.nextAt) + '</td>' +
        '<td>' + sparkline(row.history) + '</td>' +
        '</tr>';
    }).join('');

    if (!state.vip) {
      var hidden = Math.max(0, SWAPS.length - sorted.length);
      body.innerHTML += '<tr><td colspan="6" class="empty" style="background:rgba(251,191,36,.08);border:1px dashed rgba(251,191,36,.45);">' +
        '<b style="color:#fbbf24;">🔒 ' + t('vipLockTitle') + '</b><br>' +
        '<span class="sub">' + fill(t('vipLockBody'), { shown: sorted.length, total: SWAPS.length, hidden: hidden }) + '</span><br>' +
        '<a href="/?gate=instrument" style="display:inline-block;margin-top:8px;padding:7px 14px;border-radius:8px;background:linear-gradient(135deg,#38bdf8,#6366f1);color:#03111f;font-weight:800;text-decoration:none;font-size:12px;">' + t('vipLockCta') + '</a>' +
        '</td></tr>';
    }

    state.medianApr = median(sorted.map(function (r) { return r.apr; }));
    state.bestApr = sorted[0] && Number.isFinite(sorted[0].apr) ? sorted[0].apr : 0;
    var positive = sorted.filter(function (r) { return r.apr > 0; }).length;
    setText('lblSummary', fill(t('summary'), { pos: positive, total: sorted.length, med: pct(state.medianApr) }));
    setText('lblStatus', fill(t('statusLoaded'), { n: sorted.length }));
    applyCalculator();
  }

  function tickCountdowns() {
    var cells = document.querySelectorAll('[data-next]');
    for (var i = 0; i < cells.length; i++) {
      var raw = Number(cells[i].getAttribute('data-next'));
      if (!Number.isFinite(raw) || raw <= 0) continue;
      var prefix = cells[i].classList.contains('only-sm') ? t('fundingWord') + ' ' : '';
      cells[i].textContent = prefix + countdown(raw);
    }
  }

  function applyCalculator() {
    var capital = num((byId('inpCapital') || {}).value) || 0;
    var days = num((byId('inpDays') || {}).value) || 0;
    var feePct = num((byId('inpFee') || {}).value) || 0;
    var mode = (byId('selApr') || {}).value || 'median';
    var aprInput = byId('inpApr');
    if (mode === 'median') aprInput.value = state.medianApr.toFixed(2);
    else if (mode === 'best') aprInput.value = state.bestApr.toFixed(2);
    var apr = num(aprInput.value) || 0;

    var gross = capital * 2 * (apr / 100) * (days / DAYS_PER_YEAR);
    var fees = capital * 2 * (feePct / 100);
    var net = gross - fees;
    var netApr = (capital * 2) > 0 && days > 0 ? (net / (capital * 2)) * (DAYS_PER_YEAR / days) * 100 : 0;

    setText('outGross', (gross >= 0 ? '+' : '-') + '$' + Math.abs(gross).toFixed(2));
    setText('outFee', '-$' + Math.abs(fees).toFixed(2));
    var netEl = byId('outNet');
    if (netEl) {
      netEl.textContent = (net >= 0 ? '+$' : '-$') + Math.abs(net).toFixed(2);
      netEl.className = net >= 0 ? 'pos' : 'neg';
    }
    var aprEl = byId('outApr');
    if (aprEl) {
      aprEl.textContent = pct(netApr);
      aprEl.className = netApr >= 0 ? 'pos' : 'neg';
    }
  }

  function refresh() {
    var dot = byId('dotStatus');
    if (dot) dot.className = 'dot busy';
    setText('lblStatus', t('loading'));
    var universe = state.vip ? SWAPS : SWAPS.slice(0, FREE_ROWS);
    Promise.all(universe.map(loadSymbol)).then(function (all) {
      var rows = all.filter(Boolean);
      state.rows = rows;
      state.updatedAt = Date.now();
      render(rows);
      if (rows.length) {
        if (dot) dot.className = 'dot';
        setText('lblStatus', fill(t('statusLoaded'), { n: rows.length }));
        setText('lblUpdated', new Date(state.updatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
      } else {
        if (dot) dot.className = 'dot off';
        setText('lblStatus', t('statusFail'));
      }
    });
  }

  var refs = ['inpCapital', 'inpDays', 'inpFee', 'inpApr', 'selApr'];
  refs.forEach(function (id) {
    var el = byId(id);
    if (el) {
      el.addEventListener('input', applyCalculator);
      el.addEventListener('change', applyCalculator);
    }
  });

  if (window.XSZI18N) {
    window.XSZI18N.load(DICT);
    window.XSZI18N.onChange(function () {
      window.XSZI18N.load(DICT);
      render(state.rows);
    });
  }

  setInterval(tickCountdowns, 30000);
  setInterval(refresh, 180000);
  gateTier().then(refresh);
})();
