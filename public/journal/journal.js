/* ============================================================================
   JURNAL PUBLIK — daftar level yang sudah ditutup, bisa diperiksa sendiri.
   ----------------------------------------------------------------------------
   Seluruh teks diisi dari sini (bukan dari HTML) supaya halaman tidak pernah
   tampil setengah Indonesia saat bahasa situs Inggris. Bahasa: pilihan tersimpan
   (xstarzg_lang) -> bahasa sistem -> Inggris.
   ========================================================================== */

const XS_LANG = (() => {
  try {
    const saved = localStorage.getItem('xstarzg_lang');
    if (saved) return String(saved).toLowerCase().startsWith('id') ? 'id' : 'en';
  } catch (e) {}
  const nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
  return String(nav).toLowerCase().startsWith('id') ? 'id' : 'en';
})();
const IS_ID = XS_LANG === 'id';
const tx = (id, en) => (IS_ID ? id : en);
const NUM_LOCALE = IS_ID ? 'id-ID' : 'en-US';

const TP_SET = new Set(['TP_HIT', 'TP1_HIT', 'TP2_HIT', 'TP3_HIT']);
const SL_SET = new Set(['SL_HIT', 'SL_PLUS', 'BE_SAVED']);

function el(id) { return document.getElementById(id); }

function fmtNum(n, digits) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString(NUM_LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtPrice(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '—';
  if (v >= 100) return fmtNum(v, 2);
  if (v < 1) return fmtNum(v, 5);
  return fmtNum(v, 4);
}

function fmtTime(ts) {
  const v = Number(ts);
  if (!Number.isFinite(v) || v <= 0) return '—';
  try {
    return new Intl.DateTimeFormat(NUM_LOCALE, {
      timeZone: 'UTC', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date(v)) + ' UTC';
  } catch (e) {
    return new Date(v).toISOString().slice(5, 16).replace('T', ' ') + ' UTC';
  }
}

function statusBadge(status) {
  const s = String(status || '').toUpperCase();
  const span = document.createElement('span');
  span.className = 'badge ' + (TP_SET.has(s) ? 'b-tp' : SL_SET.has(s) ? 'b-sl' : 'b-neutral');
  span.textContent = s || '—';
  return span;
}

const COLS = ['closed', 'symbol', 'tf', 'dir', 'entry', 'sl', 'tp1', 'status'];

function labels() {
  return {
    closed: tx('Tutup', 'Closed'),
    symbol: tx('Pair', 'Pair'),
    tf: 'TF',
    dir: tx('Arah', 'Side'),
    entry: 'Entry',
    sl: 'SL',
    tp1: 'TP1',
    status: tx('Status', 'Status')
  };
}

function paintShell() {
  document.documentElement.setAttribute('lang', IS_ID ? 'id' : 'en');
  el('pgTitle').textContent = tx('Jurnal Publik — Trade Tertutup', 'Public Journal — Closed Trades');
  el('pgSub').textContent = tx(
    'Setiap sinyal resmi cloud yang sudah ditutup, dengan entry, SL, TP1, waktu terbit, dan waktu tutup. EXPIRED, MISSED, dan CANCELLED tetap tampil tetapi tidak dihitung sebagai menang atau kalah.',
    'Every official cloud signal that has been closed, with entry, SL, TP1, open time and close time. EXPIRED, MISSED and CANCELLED are listed but never counted as wins or losses.'
  );
  el('pgCta').textContent = tx('Buka XStarZG Analysis ↗', 'Open XStarZG Analysis ↗');
  el('tblTitle').textContent = tx('Rekam jejak trade tertutup', 'Closed-trade record');
  el('note').textContent = tx(
    'Winrate dihitung hanya dari TP_HIT dan SL_HIT. Keluar di breakeven (BE_SAVED) tidak dihitung sebagai kalah, dan level yang tidak jadi posisi (EXPIRED, MISSED, CANCELLED, STRUCTURE_INVALID) dilaporkan terpisah supaya tidak bisa dipakai membesarkan angka. Waktu ditampilkan UTC; data diambil dari jurnal cloud XStarZG.',
    'Win rate counts TP_HIT and SL_HIT only. A breakeven exit (BE_SAVED) is not counted as a loss, and levels that never became positions (EXPIRED, MISSED, CANCELLED, STRUCTURE_INVALID) are reported separately so they cannot inflate the number. Times are shown in UTC; data comes from the XStarZG cloud journal.'
  );
  const tr = el('theadRow');
  tr.textContent = '';
  const L = labels();
  COLS.forEach((key) => {
    const th = document.createElement('th');
    th.textContent = L[key];
    if (key === 'entry' || key === 'sl' || key === 'tp1') th.className = 'num';
    tr.appendChild(th);
  });
}

function paintStats(stats) {
  const box = el('stats');
  box.textContent = '';
  const cards = [
    { value: String(stats.closed || 0), label: tx('Trade tertutup', 'Closed trades'), note: '' },
    { value: String(stats.tp || 0), label: 'TP', note: tx('target tercapai', 'target reached') },
    { value: String(stats.sl || 0), label: 'SL', note: tx('stop kena', 'stop hit') },
    { value: String(stats.be || 0), label: 'BE', note: tx('keluar di breakeven', 'breakeven exit') },
    {
      value: stats.winRatePct == null ? '—' : fmtNum(stats.winRatePct, 1) + '%',
      label: tx('Winrate (TP vs SL)', 'Win rate (TP vs SL)'),
      note: tx('tanpa EXPIRED/CANCELLED', 'EXPIRED/CANCELLED excluded')
    },
    { value: stats.avgHoldHours == null ? '—' : fmtNum(stats.avgHoldHours, 1) + ' j', label: tx('Rata-rata pegang', 'Average hold'), note: tx('hanya trade TP/SL', 'TP/SL trades only') }
  ];
  cards.forEach((c) => {
    const div = document.createElement('div');
    div.className = 'stat';
    const b = document.createElement('b');
    b.textContent = c.value;
    const span = document.createElement('span');
    span.textContent = c.label;
    div.appendChild(b);
    div.appendChild(span);
    if (c.note) {
      const small = document.createElement('small');
      small.textContent = c.note;
      div.appendChild(small);
    }
    box.appendChild(div);
  });
}

function rowCell(text, label, cls) {
  const td = document.createElement('td');
  if (cls) td.className = cls;
  if (label) td.setAttribute('data-l', label);
  td.textContent = text;
  return td;
}

function paintTrades(trades) {
  const body = el('rows');
  body.textContent = '';
  const L = labels();
  el('tbl').hidden = !trades.length;
  el('empty').textContent = trades.length
    ? ''
    : tx('Belum ada trade tertutup di jurnal cloud. Halaman ini terisi otomatis begitu sinyal pertama ditutup.',
      'No closed trade in the cloud journal yet. This page fills in automatically once the first signal is closed.');
  el('meta').textContent = trades.length
    ? tx(`${trades.length} trade terakhir`, `last ${trades.length} trades`)
    : '';

  trades.forEach((t) => {
    const tr = document.createElement('tr');
    tr.appendChild(rowCell(fmtTime(t.closedAt), L.closed, 'num'));
    tr.appendChild(rowCell(t.symbol, L.symbol));
    tr.appendChild(rowCell(t.tf || '—', L.tf));
    const dir = document.createElement('td');
    dir.setAttribute('data-l', L.dir);
    dir.className = String(t.direction).toUpperCase() === 'SHORT' ? 'dir-short' : 'dir-long';
    dir.textContent = String(t.direction).toUpperCase() === 'SHORT' ? tx('SELL', 'SELL') : 'BUY';
    tr.appendChild(dir);
    tr.appendChild(rowCell(fmtPrice(t.entry), L.entry, 'num'));
    tr.appendChild(rowCell(fmtPrice(t.sl), L.sl, 'num'));
    tr.appendChild(rowCell(fmtPrice(t.tp1), L.tp1, 'num'));
    const st = document.createElement('td');
    st.setAttribute('data-l', L.status);
    st.appendChild(statusBadge(t.status));
    if (t.reason) {
      const span = document.createElement('span');
      span.className = 'sub';
      span.textContent = t.reason;
      st.appendChild(span);
    }
    tr.appendChild(st);
    body.appendChild(tr);
  });
}

async function boot() {
  paintShell();
  try {
    const res = await fetch('/api/market/public-journal', { cache: 'no-store' });
    const data = await res.json();
    if (!res.ok || !data || !data.ok) throw new Error((data && data.error) || 'fetch failed');
    paintStats(data.stats || {});
    paintTrades(Array.isArray(data.trades) ? data.trades : []);
    if (data.integrity && data.integrity.excluded > 0) {
      el('note').textContent += ' ' + tx(
        `${data.integrity.excluded} catatan artefak uji (TP dalam <5 detik) dikeluarkan dari daftar dan statistik.`,
        `${data.integrity.excluded} test-artifact record (TP within <5 seconds) is excluded from the list and stats.`
      );
    }
  } catch (err) {
    paintStats({});
    el('tbl').hidden = true;
    el('empty').textContent = tx('Jurnal cloud tidak bisa dimuat sekarang. Coba muat ulang halaman ini.',
      'The cloud journal could not be loaded right now. Try reloading this page.');
  }
}

boot();
