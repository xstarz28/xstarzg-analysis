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
  var FUNDING_PER_DAY = 3;
  var DAYS_PER_YEAR = 365;
  var state = { rows: [], medianApr: 0, bestApr: 0, updatedAt: 0 };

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
    if (diff <= 0) return 'menunggu pembayaran';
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
      body.innerHTML = '<tr><td colspan="6" class="empty">Data bursa tidak dapat dimuat saat ini. Coba muat ulang beberapa saat lagi.</td></tr>';
      setText('lblSummary', 'Tidak ada data');
      return;
    }
    var sorted = rows.slice().sort(function (a, b) {
      return (Number.isFinite(b.apr) ? b.apr : -1e9) - (Number.isFinite(a.apr) ? a.apr : -1e9);
    });
    body.innerHTML = sorted.map(function (row) {
      var tone = row.apr >= 0 ? 'pos' : 'neg';
      return '<tr>' +
        '<td><span class="sym">' + row.symbol + '</span><span class="sub">' + row.inst + '</span>' +
          '<span class="sub only-sm" data-next="' + (Number.isFinite(row.nextAt) ? row.nextAt : '') + '">Funding ' + countdown(row.nextAt) + '</span></td>' +
        '<td class="num ' + tone + '">' + ratePct(row.rate) + '</td>' +
        '<td class="num ' + tone + '">' + pct(row.apr) + '</td>' +
        '<td class="num col-7d ' + (row.avg7dApr >= 0 ? 'pos' : 'neg') + '">' + pct(row.avg7dApr) + '</td>' +
        '<td class="num muted col-next" data-next="' + (Number.isFinite(row.nextAt) ? row.nextAt : '') + '">' + countdown(row.nextAt) + '</td>' +
        '<td>' + sparkline(row.history) + '</td>' +
        '</tr>';
    }).join('');

    state.medianApr = median(sorted.map(function (r) { return r.apr; }));
    state.bestApr = sorted[0] && Number.isFinite(sorted[0].apr) ? sorted[0].apr : 0;
    var positive = sorted.filter(function (r) { return r.apr > 0; }).length;
    setText('lblSummary', positive + ' dari ' + sorted.length + ' instrumen berfunding positif • median ' + pct(state.medianApr));
    applyCalculator();
  }

  function tickCountdowns() {
    var cells = document.querySelectorAll('[data-next]');
    for (var i = 0; i < cells.length; i++) {
      var raw = Number(cells[i].getAttribute('data-next'));
      if (!Number.isFinite(raw) || raw <= 0) continue;
      var prefix = cells[i].classList.contains('only-sm') ? 'Funding ' : '';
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
    setText('lblStatus', 'Memuat funding rate…');
    Promise.all(SWAPS.map(loadSymbol)).then(function (all) {
      var rows = all.filter(Boolean);
      state.rows = rows;
      state.updatedAt = Date.now();
      render(rows);
      if (rows.length) {
        if (dot) dot.className = 'dot';
        setText('lblStatus', rows.length + ' instrumen termuat');
        setText('lblUpdated', new Date(state.updatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
      } else {
        if (dot) dot.className = 'dot off';
        setText('lblStatus', 'Bursa tidak terjangkau — coba muat ulang');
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

  setInterval(tickCountdowns, 30000);
  setInterval(refresh, 180000);
  refresh();
})();
