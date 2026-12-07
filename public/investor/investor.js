/* Workspace investor: satu panggilan snapshot, render katalog/rotasi/alokasi. */
(function () {
  'use strict';

  var CACHE_KEY = 'xstarzg_investor_snapshot_v3';
  var CACHE_TTL = 30 * 60 * 1000;

  /* Bahasa halaman berasal dari SATU tempat: /investor/investor-i18n.js
     (20 bahasa; dipilih dari pengaturan terminal atau bahasa sistem). Dulu
     halaman ini hanya mengenal id/en sementara label statis di HTML selalu
     Indonesia — itu sebabnya judul Indonesia bercampur paragraf Inggris. */
  var INV = window.XSINV || null;
  var L = INV ? INV.lang() : 'en';
  function tx(id, en) { return L === 'id' ? id : (INV ? INV.translate(en) : en); }
  /* Server mengirim alasan dalam bahasa Indonesia (mis. "ETF/indeks tidak
     melaporkan laporan keuangan perusahaan…"). Dulu teks itu ditampilkan apa
     adanya di UI berbahasa Inggris sehingga halaman tercampur Indonesia–Inggris.
     Sekarang setiap alasan yang dikenal diterjemahkan ke bahasa antarmuka; alasan
     tak dikenal ditampilkan apa adanya (tanpa mengarang). */
  var REASON_MAP = [
    [/ETF\/indeks/i, 'ETF/indeks tidak melaporkan laporan keuangan perusahaan, jadi valuasi tidak dihitung.', 'ETFs and indexes do not file company financials, so valuation is not computed.'],
    [/histori bursa & Yahoo/i, 'Histori bursa & Yahoo tidak tersedia untuk instrumen ini.', 'Exchange and Yahoo history is unavailable for this instrument.'],
    [/Yahoo tidak mengembalikan histori/i, 'Yahoo tidak mengembalikan histori.', 'Yahoo returned no history.'],
    [/sumber data tidak didefinisikan/i, 'Sumber data tidak didefinisikan.', 'Data source is not defined.'],
    [/kurang dari 60 candle/i, 'Histori kurang dari 60 candle.', 'History is under 60 candles.'],
    [/tidak ada laporan SEC/i, 'Tidak ada laporan SEC.', 'No SEC filing.'],
    [/menunggu laporan SEC/i, 'Menunggu laporan SEC.', 'Waiting for SEC filing.']
  ];
  function reasonText(reason) {
    if (!reason) return '';
    var s = String(reason);
    for (var i = 0; i < REASON_MAP.length; i++) {
      if (REASON_MAP[i][0].test(s)) return L === 'id' ? REASON_MAP[i][1] : (INV ? INV.translate(REASON_MAP[i][2]) : REASON_MAP[i][2]);
    }
    return s;
  }

  var GROUP_LABEL = {
    CORE: tx('Inti Pasar', 'Core Market'),
    SECTOR: tx('Sektor', 'Sectors'),
    DIVIDEND: tx('Dividen & Defensif', 'Dividend & Defensive'),
    BONDS: tx('Obligasi & Suku Bunga', 'Bonds & Rates'),
    REAL: tx('Aset Riil', 'Real Assets'),
    REITS: tx('Properti (REIT)', 'Real Estate (REIT)'),
    COUNTRY: tx('Negara Besar', 'Major Countries'),
    CRYPTO: tx('Kripto Mayor', 'Crypto Majors'),
    MACRO: tx('Dolar & Volatilitas', 'Dollar & Volatility')
  };
  var PROFILE = {
    conservative: { CORE: 30, BONDS: 40, DIVIDEND: 15, REAL: 10, REITS: 5, CRYPTO: 0, SECTOR: 0, MACRO: 0 },
    balanced: { CORE: 30, COUNTRY: 5, BONDS: 20, DIVIDEND: 10, REAL: 10, REITS: 5, CRYPTO: 10, SECTOR: 5, MACRO: 5 },
    aggressive: { CORE: 35, COUNTRY: 5, SECTOR: 15, CRYPTO: 25, REAL: 10, DIVIDEND: 5, BONDS: 0, REITS: 0, MACRO: 5 }
  };

  var FUND_KEY = 'xstarzg_investor_fund_v1';
  var FUND_TTL = 6 * 60 * 60 * 1000;
  var state = { data: null, group: 'ALL', sort: 'score', dir: -1, fund: {} };

  function el(id) { return document.getElementById(id); }
  function pct(v, digits) {
    if (v == null || !isFinite(v)) return '—';
    return (v >= 0 ? '+' : '') + (v * 100).toFixed(digits == null ? 1 : digits) + '%';
  }
  function plainPct(v) {
    if (v == null || !isFinite(v)) return '—';
    return (v * 100).toFixed(1) + '%';
  }
  function clsPct(v) { return v == null ? '' : (v >= 0 ? 'up' : 'down'); }
  function price(v) {
    if (v == null || !isFinite(v)) return '—';
    var d = v >= 1000 ? 0 : v >= 10 ? 2 : v >= 1 ? 3 : 5;
    return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function scoreCls(s) { return s >= 65 ? 's-high' : s >= 45 ? 's-mid' : 's-low'; }
  function sparkSvg(arr) {
    if (!Array.isArray(arr) || arr.length < 2) return '<span style="color:#64748b">—</span>';
    var w = 90, h = 26, min = Infinity, max = -Infinity;
    arr.forEach(function (v) { if (v < min) min = v; if (v > max) max = v; });
    var span = (max - min) || 1;
    var pts = arr.map(function (v, i) {
      var x = (i / (arr.length - 1)) * w;
      var y = h - ((v - min) / span) * h;
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    var up = arr[arr.length - 1] >= arr[0];
    var color = up ? '#22c55e' : '#f43f5e';
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' +
      tx('grafik 60 hari', '60-day chart') + '"><polyline points="' + pts + '" fill="none" stroke="' + color +
      '" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" /></svg>';
  }
  function fundOf(r) {
    if (state.fund[r.symbol]) return state.fund[r.symbol];
    var f = r.fundamentals;
    if (!f) return null;
    if (f.available === false) return f;
    return { available: true, per: f.per, pb: f.pb, divYield: f.divYield, reason: null };
  }
  function fundCell(r, key, suffix) {
    var f = fundOf(r);
    if (!f || !f.available || f[key] == null || !isFinite(f[key])) {
      var why = f && f.reason ? reasonText(f.reason) : tx('menunggu laporan SEC', 'waiting for SEC filing');
      return '<td title="' + String(why).replace(/"/g, '&quot;') + '">—</td>';
    }
    return '<td>' + Number(f[key]).toFixed(1) + (suffix || '') + '</td>';
  }
  function readFundCache() {
    try {
      var raw = JSON.parse(sessionStorage.getItem(FUND_KEY) || 'null');
      if (raw && raw.at && Date.now() - raw.at < FUND_TTL && raw.map) return raw.map;
    } catch (e) {}
    return {};
  }
  function writeFundCache() {
    try { sessionStorage.setItem(FUND_KEY, JSON.stringify({ at: Date.now(), map: state.fund })); } catch (e) {}
  }
  function loadFundamentals() {
    var targets = state.data.rows.filter(function (r) { return r.hasFundamentals && !state.fund[r.symbol]; });
    targets.forEach(function (r) {
      fetch('/api/investor/fundamentals?symbol=' + encodeURIComponent(r.symbol), { cache: 'default' })
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (j) {
          if (!j) return;
          state.fund[r.symbol] = j.available && j.metrics
            ? { available: true, per: j.metrics.per, pb: j.metrics.pb, divYield: j.metrics.divYield, reason: null }
            : { available: false, reason: reasonText(j.reason) || tx('tidak ada laporan SEC', 'no SEC filing') };
          writeFundCache();
          renderCatalog();
        })
        .catch(function () {});
    });
  }
  function trendLabel(t) {
    if (!t) return '—';
    return t === 'UP' ? tx('Naik', 'Up') : t === 'DOWN' ? tx('Turun', 'Down') : t === 'RECOVERING' ? tx('Pulih', 'Recovering') : tx('Melemah', 'Weakening');
  }

  function readCache() {
    try {
      var raw = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
      /* Snapshot lama tanpa grafik/valuasi (skema v1) tidak boleh dipakai: akan
         menampilkan sel kosong padahal data baru sudah tersedia. */
      var rows = raw && raw.data && Array.isArray(raw.data.rows) ? raw.data.rows : null;
      if (raw && raw.at && Date.now() - raw.at < CACHE_TTL && rows && rows.length && Array.isArray(rows[0].spark)) return raw.data;
    } catch (e) {}
    return null;
  }
  function writeCache(data) {
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), data: data })); } catch (e) {}
  }

  function renderStatus() {
    var d = state.data;
    var cov = d.coverage || { ok: 0, total: 0 };
    el('pillCoverage').innerHTML = tx('Cakupan', 'Coverage') + ': <b>' + cov.ok + '/' + cov.total + '</b>';
    var at = d.updatedAt ? new Date(d.updatedAt) : null;
    el('pillUpdated').innerHTML = tx('Snapshot', 'Snapshot') + ' (UTC): <b>' + (at ? at.toLocaleString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) + ' UTC' : '—') + '</b>';
    el('missingBody').innerHTML = (d.failed && d.failed.length)
      ? d.failed.map(function (f) { return '<div><b>' + f.symbol + '</b> — ' + reasonText(f.reason) + '</div>'; }).join('')
      : tx('Semua instrumen berhasil dihitung.', 'All instruments were computed.');
    el('viewMissing').hidden = !(d.failed && d.failed.length);
    el('subtitle').textContent = tx('Alokasi & rotasi aset jangka panjang — bukan sinyal intraday.',
      'Long-horizon allocation & rotation — not intraday signals.');
  }

  function renderChips() {
    var box = el('groupChips');
    var groups = (state.data.groups || []).filter(function (g) {
      return state.data.rows.some(function (r) { return r.group === g.id; });
    });
    var html = '<button class="chip' + (state.group === 'ALL' ? ' active' : '') + '" data-group="ALL">' + tx('Semua', 'All') + '</button>';
    groups.forEach(function (g) {
      html += '<button class="chip' + (state.group === g.id ? ' active' : '') + '" data-group="' + g.id + '">' + (GROUP_LABEL[g.id] || g.id) + '</button>';
    });
    box.innerHTML = html;
    box.querySelectorAll('.chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.group = btn.getAttribute('data-group');
        renderChips();
        renderCatalog();
      });
    });
  }

  function rowsForView() {
    var rows = state.data.rows.slice();
    if (state.group !== 'ALL') rows = rows.filter(function (r) { return r.group === state.group; });
    var key = state.sort;
    rows.sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (key === 'symbol' || key === 'trend') {
        av = String(av || ''); bv = String(bv || '');
        return av.localeCompare(bv) * state.dir;
      }
      av = (av == null || !isFinite(av)) ? -Infinity : av;
      bv = (bv == null || !isFinite(bv)) ? -Infinity : bv;
      return (av - bv) * state.dir;
    });
    return rows;
  }

  function renderCatalog() {
    var rows = rowsForView();
    var tbody = el('catalogTable').querySelector('tbody');
    var locked = !!(state.data && state.data.locked);
    var totalRows = state.data && state.data.totalRows ? state.data.totalRows : rows.length;
    el('catalogCount').textContent = locked
      ? '(' + Math.min(rows.length, 3) + ' ' + tx('dari', 'of') + ' ' + totalRows + ' ' + tx('instrumen — sisanya VIP', 'instruments — the rest is VIP') + ')'
      : '(' + rows.length + ' ' + tx('instrumen', 'instruments') + ')';
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="12"><div class="empty">' + tx('Tidak ada data untuk filter ini.', 'No data for this filter.') + '</div></td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(function (r) {
      var href = r.symbol.indexOf('/') > -1 ? '/?symbol=' + encodeURIComponent(r.symbol) : '/?symbol=' + encodeURIComponent(r.symbol);
      return '<tr>' +
        '<td><a class="sym" href="' + href + '">' + r.symbol + '</a><span class="sub">' + r.name + '</span></td>' +
        '<td>' + sparkSvg(r.spark) + '</td>' +
        '<td>' + price(r.price) + '</td>' +
        '<td class="' + clsPct(r.chg1m) + '">' + pct(r.chg1m) + '</td>' +
        '<td class="' + clsPct(r.chg1y) + '">' + (r.chg1y == null ? '—' : pct(r.chg1y, 0)) + '</td>' +
        '<td>' + trendLabel(r.trend) + '</td>' +
        '<td>' + plainPct(r.vol) + '</td>' +
        '<td class="down">' + (r.maxDD == null ? '—' : (r.maxDD * 100).toFixed(1) + '%') + '</td>' +
        '<td><span class="score ' + scoreCls(r.score) + '">' + r.score + '</span></td>' +
        fundCell(r, 'per') +
        fundCell(r, 'pb') +
        fundCell(r, 'divYield', '%') +
        '</tr>';
    }).join('');
    if (locked) {
      tbody.innerHTML += '<tr><td colspan="12" style="background:rgba(251,191,36,.08);border:1px dashed rgba(251,191,36,.45);text-align:center;">' +
        '<b style="color:#fbbf24;">🔒 ' + (state.data.lockTitle || tx('Katalog lengkap khusus Member VIP', 'Full catalog is VIP-only')) + '</b>' +
        '<span class="sub" style="display:block;margin-top:4px;">' + (state.data.lockMessage || '') + '</span>' +
        '<a href="/?gate=instrument" style="display:inline-block;margin-top:8px;padding:7px 14px;border-radius:8px;background:linear-gradient(135deg,#38bdf8,#6366f1);color:#03111f;font-weight:800;text-decoration:none;font-size:12px;">' + tx('Aktifkan VIP — $29 USDT / 30 hari', 'Activate VIP — $29 USDT / 30 days') + '</a>' +
        '</td></tr>';
    }
    el('catalogNote').innerHTML = tx(
      'Skor 0–100 menggabungkan tren harga terhadap SMA50/200, momentum 12-1, volatilitas 20 hari, drawdown 1 tahun, dan RSI. Volatilitas &amp; drawdown dihitung dari candle harian nyata. Kripto memakai candle bursa atau histori Yahoo; ETF/saham/indeks memakai Yahoo Finance. Grafik mini memakai 60 candle harian terakhir dari snapshot yang sama.',
      'The 0–100 score blends price trend vs SMA50/200, 12-1 momentum, 20-day volatility, 1-year drawdown and RSI. Volatility &amp; drawdown come from real daily candles. Crypto uses exchange candles or Yahoo history; ETFs/stocks/indices use Yahoo Finance. Mini charts use the last 60 daily candles from the same snapshot.');
  }

  function lockCardHtml() {
    return '<div class="empty" style="border:1px dashed rgba(251,191,36,.45);background:rgba(251,191,36,.06);padding:18px;">' +
      '<b style="color:#fbbf24;">🔒 ' + tx('Fitur ini khusus Member VIP', 'This feature is VIP-only') + '</b><br>' +
      '<span class="sub">' + tx('Rotasi sektor dan simulator alokasi menghitung seluruh katalog investor. Free/Guest hanya melihat 3 instrumen di tab katalog, jadi angka rotasi di sini akan menyesatkan bila tetap ditampilkan.',
        'Sector rotation and the allocation simulator cover the whole investor catalog. Free/Guest accounts only see 3 instruments in the catalog tab, so rotation numbers here would be misleading if shown.') + '</span><br>' +
      '<a href="/?gate=instrument" style="display:inline-block;margin-top:10px;padding:8px 16px;border-radius:9px;background:linear-gradient(135deg,#38bdf8,#6366f1);color:#03111f;font-weight:800;text-decoration:none;font-size:12.5px;">' + tx('Aktifkan VIP — $29 USDT / 30 hari', 'Activate VIP — $29 USDT / 30 days') + '</a></div>';
  }

  function renderRotation() {
    if (state.data && state.data.locked) {
      el('rotationGrid').innerHTML = lockCardHtml();
      return;
    }
    var groups = (state.data.groups || []).filter(function (g) {
      return state.data.rows.some(function (r) { return r.group === g.id; });
    });
    var stats = groups.map(function (g) {
      var rows = state.data.rows.filter(function (r) { return r.group === g.id; });
      var avg = rows.reduce(function (s, r) { return s + r.score; }, 0) / rows.length;
      var best = rows.slice().sort(function (a, b) { return b.score - a.score; })[0];
      return { id: g.id, avg: avg, count: rows.length, best: best };
    }).sort(function (a, b) { return b.avg - a.avg; });

    el('rotationGrid').innerHTML = stats.map(function (s) {
      return '<div class="gcard">' +
        '<h3>' + (GROUP_LABEL[s.id] || s.id) + '</h3>' +
        '<div class="bar"><span style="width:' + Math.round(s.avg) + '%"></span></div>' +
        '<small>' + tx('Rata-rata skor', 'Average score') + ': <b>' + s.avg.toFixed(0) + '</b> · ' + s.count + ' ' + tx('instrumen', 'instruments') + '</small>' +
        '<div style="margin-top:6px;font-size:12px;">' + tx('Teratas', 'Top') + ': <b>' + s.best.symbol + '</b> (' + s.best.score + ')</div>' +
        '</div>';
    }).join('');
  }

  function allocationRows(profileId, capital) {
    var weights = PROFILE[profileId] || PROFILE.balanced;
    var byGroup = {};
    state.data.rows.forEach(function (r) { (byGroup[r.group] = byGroup[r.group] || []).push(r); });

    var activeGroups = Object.keys(weights).filter(function (g) { return weights[g] > 0 && byGroup[g] && byGroup[g].length; });
    var totalWeight = activeGroups.reduce(function (s, g) { return s + weights[g]; }, 0) || 1;

    var picks = [];
    activeGroups.forEach(function (g) {
      var groupWeight = weights[g] / totalWeight;
      var rows = byGroup[g].slice().sort(function (a, b) { return b.score - a.score; });
      var take = g === 'CRYPTO' ? Math.min(2, rows.length) : Math.min(3, rows.length);
      var each = groupWeight / take;
      rows.slice(0, take).forEach(function (r) {
        picks.push({ row: r, weight: each, usd: each * capital });
      });
    });
    return picks.sort(function (a, b) { return b.weight - a.weight; });
  }

  function renderAllocation() {
    if (state.data && state.data.locked) {
      var allocBody = el('allocTable').querySelector('tbody');
      if (allocBody) allocBody.innerHTML = '<tr><td colspan="6">' + lockCardHtml() + '</td></tr>';
      return;
    }
    var capital = Number(el('capital').value) || 0;
    var profile = el('profile').value;
    var picks = allocationRows(profile, capital);
    var tbody = el('allocTable').querySelector('tbody');
    if (!picks.length) {
      tbody.innerHTML = '<tr><td colspan="6"><div class="empty">' + tx('Belum ada data untuk dialokasikan.', 'No data to allocate yet.') + '</div></td></tr>';
      return;
    }
    tbody.innerHTML = picks.map(function (p) {
      return '<tr>' +
        '<td><b>' + p.row.symbol + '</b><span class="sub">' + p.row.name + '</span></td>' +
        '<td>' + (GROUP_LABEL[p.row.group] || p.row.group) + '</td>' +
        '<td>' + (p.weight * 100).toFixed(1) + '%</td>' +
        '<td>' + Math.round(p.usd).toLocaleString('en-US') + '</td>' +
        '<td>' + price(p.row.price) + '</td>' +
        '<td><span class="score ' + scoreCls(p.row.score) + '">' + p.row.score + '</span></td>' +
        '</tr>';
    }).join('');
  }

  function switchView(name) {
    ['catalog', 'rotation', 'allocation'].forEach(function (v) {
      var panel = el('view' + v.charAt(0).toUpperCase() + v.slice(1));
      if (panel) panel.hidden = v !== name;
    });
    document.querySelectorAll('.tab[data-view]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === name);
    });
  }

  function bind() {
    document.querySelectorAll('.tab[data-view]').forEach(function (b) {
      b.addEventListener('click', function () { switchView(b.getAttribute('data-view')); });
    });
    document.querySelectorAll('#catalogTable th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var key = th.getAttribute('data-sort');
        if (state.sort === key) state.dir *= -1; else { state.sort = key; state.dir = key === 'symbol' || key === 'trend' ? 1 : -1; }
        renderCatalog();
      });
    });
    el('recalc').addEventListener('click', renderAllocation);
    el('capital').addEventListener('change', renderAllocation);
    el('profile').addEventListener('change', renderAllocation);
  }

  function show(data) {
    state.data = data;
    state.fund = readFundCache();
    renderStatus();
    renderChips();
    renderCatalog();
    renderRotation();
    renderAllocation();
    loadFundamentals();
  }

  function fail(message) {
    el('catalogTable').querySelector('tbody').innerHTML =
      '<tr><td colspan="12"><div class="empty">' + tx('Data investor belum bisa dimuat: ', 'Investor data could not be loaded: ') + message + '</div></td></tr>';
    el('pillCoverage').innerHTML = tx('Cakupan', 'Coverage') + ': <b>0</b>';
  }

  var cached = readCache();
  if (cached) { show(cached); }
  else {
    el('catalogTable').querySelector('tbody').innerHTML =
      '<tr><td colspan="12"><div class="empty">' + tx('Menghitung metrik dari candle harian…', 'Computing metrics from daily candles…') + '</div></td></tr>';
  }
  bind();

  /* Query skema mencegah respons snapshot lama (Cache-Control 6 jam) dipakai
     browser dari HTTP cache setelah bentuk data berubah. */
  fetch('/api/investor/snapshot?schema=4', { cache: 'no-cache' })
    .then(function (r) { return r.ok ? r.json() : r.json().then(function (j) { throw new Error(j && j.error ? j.error : ('HTTP ' + r.status)); }); })
    .then(function (data) {
      if (!data || !data.ok) throw new Error((data && data.error) || 'empty snapshot');
      writeCache(data);
      show(data);
    })
    .catch(function (err) {
      if (!cached) fail(err.message || String(err));
    });
})();
