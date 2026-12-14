#!/usr/bin/env node
/* ==================== AUDIT KESEHATAN FEED CHART (v2026.126) ====================
   Tujuan: memeriksa SEMUA instrumen katalog pada satu perintah, supaya klaim
   "semua chart stabil" bisa dibuktikan, bukan sekadar dilihat satu-satu di HP.

   Yang diperiksa untuk tiap instrumen x timeframe:
     naik    - cap waktu benar-benar menaik (chart tidak mundur/menumpuk)
     dup     - tidak ada cap waktu kembar (dua bar di slot yang sama)
     grid    - cap waktu jatuh di grid TF (mis. M5 = kelipatan 300 detik)
     extra   - jumlah slot kosong yang harus disisipkan library di antara candle
               (>=1 berarti deret berjarak tidak seragam -> cikal bakal "patah-patah")
     wknd    - jeda pasar/libur (>= 1 hari) yang wajar, hanya dilaporkan
     ohlc    - high >= max(open,close) dan low <= min(open,close) untuk setiap bar
     harga   - close > 0 dan skala harga masuk akal (tidak ada harga 0/NaN)
     sumber  - feed yang dipakai (BYBIT/OKX/YAHOO/ESTIMASI...). Dengan --repeat=2
               sumber dipanggil dua kali; kalau berubah, itu tanda chart berganti
               sumber antar-refresh (bug XAU/USDT sebelum v2026.126).

   Pemakaian:
     node scripts/audit-chart-feeds.mjs                    # katalog + XAU/USDT (M5)
     node scripts/audit-chart-feeds.mjs --repeat=2         # uji kestabilan sumber
     node scripts/audit-chart-feeds.mjs --tfs=M5,M15,H1    # beberapa timeframe
     node scripts/audit-chart-feeds.mjs --symbols=BTC/USDT,XAU/USDT
     node scripts/audit-chart-feeds.mjs --json=audit.json  # simpan hasil mentah
     node scripts/audit-chart-feeds.mjs --host=http://localhost:8788

   Keluar dengan kode 1 bila ada temuan berat (data rusak), 0 bila hanya catatan
   ringan (mis. bar estimasi atau jeda pasar). Aman dijalankan di CI.

   Pacing bawaan 700 ms/permintaan: /api/market/analyze dibatasi 120 permintaan
   per menit, jadi audit tidak boleh menembak bertubi-tubi. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const TF_SECONDS = {
  M1: 60, M5: 300, M15: 900, M30: 1800,
  H1: 3600, H4: 14400, D1: 86400, W1: 604800, MN: 2592000, '1Y': 7776000
};
const EXTRA_SYMBOLS = ['XAU/USDT', 'XAUT/USDT', 'XAG/USDT']; // instrumen unggulan yang tidak ada di katalog
const MIN_BARS = 60;

function arg(name, def) {
  const hit = process.argv.slice(2).find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.split('=').slice(1).join('=') : def;
}
const HOST = (arg('host', process.env.XSTARZG_API_HOST || 'https://xstarzganalysis.pages.dev')).replace(/\/+$/, '');
const TFS = String(arg('tfs', 'M5')).split(',').map((s) => s.trim().toUpperCase()).filter((s) => TF_SECONDS[s]);
const PACE_MS = Math.max(0, Number(arg('pace', 700)) || 0);
const REPEAT = Math.max(1, Math.min(3, Number(arg('repeat', 1)) || 1));
const JSON_OUT = arg('json', '');
const TIMEOUT_MS = Math.max(3000, Number(arg('timeout', 15000)) || 15000);

function catalogSymbols() {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/catalog.json'), 'utf8'));
    const list = Array.isArray(raw.instruments) ? raw.instruments : [];
    return list.map((i) => (typeof i === 'string' ? i : i && i.symbol)).filter(Boolean);
  } catch (e) {
    console.error('Gagal membaca public/data/catalog.json: ' + e.message);
    return [];
  }
}
const explicit = arg('symbols', '');
const SYMBOLS = explicit
  ? explicit.split(',').map((s) => s.trim()).filter(Boolean)
  : [...catalogSymbols(), ...EXTRA_SYMBOLS];

async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch (e) { body = null; }
    return { status: res.status, body, text };
  } finally {
    clearTimeout(timer);
  }
}

function isEstimated(source) {
  return /EST/i.test(String(source || ''));
}

/* Inti pemeriksaan: semua temuan berat dikumpulkan di issues[], catatan ringan di notes[]. */
function analyseSeries(symbol, tf, source, candles) {
  const step = TF_SECONDS[tf];
  const issues = [];
  const notes = [];
  const bars = Array.isArray(candles) ? candles : [];
  if (!bars.length) { issues.push('candle kosong'); return { issues, notes, extra: 0, n: 0 }; }
  if (bars.length < MIN_BARS) issues.push('bar hanya ' + bars.length + ' (<' + MIN_BARS + ')');

  let dup = 0, offgrid = 0, backwards = 0, badOhlc = 0, badPrice = 0, weekend = 0, extra = 0;
  let prev = null;
  for (const bar of bars) {
    const t = Number(bar && bar.time);
    const o = Number(bar && bar.open), h = Number(bar && bar.high), l = Number(bar && bar.low), c = Number(bar && bar.close);
    if (!Number.isFinite(t)) { issues.push('cap waktu bukan angka'); break; }
    if (t % step !== 0) offgrid++;
    if (prev !== null) {
      if (t === prev) dup++;
      else if (t < prev) backwards++;
      else {
        const delta = t - prev;
        if (delta % step !== 0) { offgrid++; notes.push('jeda ' + delta + 's tidak kelipatan TF'); }
        else if (delta >= 86400) weekend++;
        else if (delta > step) extra += (delta / step) - 1;
      }
    }
    if (!(c > 0) || ![o, h, l, c].every(Number.isFinite)) badPrice++;
    else if (h < Math.max(o, c) - 1e-9 || l > Math.min(o, c) + 1e-9) badOhlc++;
    prev = t;
  }
  if (dup) issues.push('cap waktu kembar x' + dup);
  if (backwards) issues.push('urutan waktu mundur x' + backwards);
  if (offgrid) issues.push('cap waktu di luar grid TF x' + offgrid);
  if (badOhlc) issues.push('OHLC tidak konsisten x' + badOhlc);
  if (badPrice) issues.push('harga tidak wajar x' + badPrice);
  if (extra > 0) notes.push('slot kosong ' + extra + ' (cikal bakal patah-patah)');
  if (weekend) notes.push('jeda pasar x' + weekend);
  if (isEstimated(source)) notes.push('bar estimasi, bukan feed bursa');
  return { issues, notes, extra, n: bars.length, dup, offgrid, weekend, badOhlc, badPrice };
}

function pad(s, n) { return String(s == null ? '' : s).padEnd(n); }

async function main() {
  if (!SYMBOLS.length) { console.error('Tidak ada instrumen untuk diaudit.'); process.exit(2); }
  if (!TFS.length) { console.error('TF tidak dikenali. Pakai mis. --tfs=M5,M15,H1'); process.exit(2); }
  const total = SYMBOLS.length * TFS.length;
  console.log('=== AUDIT FEED CHART ===');
  console.log('host      : ' + HOST);
  console.log('instrumen : ' + SYMBOLS.length + ' x TF ' + TFS.join(',') + ' = ' + total + ' pemeriksaan' + (REPEAT > 1 ? ' (ulang ' + REPEAT + 'x per instrumen untuk cek kestabilan sumber)' : ''));
  console.log('pace      : ' + PACE_MS + ' ms/permintaan\n');
  console.log(pad('INSTRUMEN', 14) + pad('TF', 5) + pad('BAR', 5) + pad('SUMBER', 26) + pad('EXTRA', 6) + pad('GAP', 5) + pad('STATUS', 8) + 'CATATAN');
  console.log('-'.repeat(110));

  const rows = [];
  let failures = 0, warnings = 0;
  for (const symbol of SYMBOLS) {
    for (const tf of TFS) {
      const sources = [];
      let last = null;
      for (let attempt = 0; attempt < REPEAT; attempt++) {
        const url = HOST + '/api/market/analyze?symbol=' + encodeURIComponent(symbol) + '&tf=' + tf;
        let out;
        try {
          out = await fetchJson(url);
        } catch (e) {
          out = { status: 0, body: null, error: e.message };
        }
        if (!out.body || out.status !== 200 || out.body.ok === false) {
          last = { symbol, tf, source: '-', n: 0, extra: 0, issues: ['HTTP ' + out.status + (out.error ? ' (' + out.error + ')' : '')], notes: [] };
          break;
        }
        const source = String(out.body.source || '-');
        const r = analyseSeries(symbol, tf, source, out.body.candles);
        sources.push(source);
        last = { symbol, tf, source, ...r };
        if (attempt + 1 < REPEAT && PACE_MS) await new Promise((r2) => setTimeout(r2, PACE_MS));
      }
      if (sources.length > 1) {
        const uniq = [...new Set(sources)];
        if (uniq.length > 1) {
          last.issues.push('sumber berganti antar-panggilan: ' + uniq.join(' -> '));
        } else {
          last.notes.push('sumber stabil (' + uniq[0] + ')');
        }
      }
      last.sources = sources;
      rows.push(last);
      const hard = last.issues.length > 0;
      if (hard) failures++; else if (last.notes.length) warnings++;
      const catatan = [...last.issues, ...last.notes].join('; ');
      console.log(
        pad(symbol, 14) + pad(tf, 5) + pad(last.n, 5) + pad(last.source, 26) +
        pad(last.extra, 6) + pad(last.weekend ?? '-', 5) + pad(hard ? 'RUSAK' : (last.notes.length ? 'CATATAN' : 'OK'), 8) + catatan
      );
      if (PACE_MS) await new Promise((r2) => setTimeout(r2, PACE_MS));
    }
  }

  const ranking = rows.filter((r) => r.extra > 0).sort((a, b) => b.extra - a.extra).slice(0, 8);
  console.log('\n=== RINGKASAN ===');
  console.log('diperiksa : ' + rows.length);
  console.log('rusak     : ' + failures);
  console.log('catatan   : ' + warnings);
  console.log('bersih    : ' + (rows.length - failures - warnings));
  if (ranking.length) {
    console.log('\nSlot kosong terbanyak (indeks patah-patah, makin kecil makin rata):');
    for (const r of ranking) console.log('  ' + pad(r.symbol, 14) + pad(r.tf, 5) + 'extra=' + r.extra + (r.weekend ? ' (jeda pasar ' + r.weekend + ')' : ''));
  }
  if (JSON_OUT) {
    fs.writeFileSync(JSON_OUT, JSON.stringify({ host: HOST, tfs: TFS, rows }, null, 2));
    console.log('\nHasil mentah ditulis ke ' + JSON_OUT);
  }
  if (failures) {
    console.log('\nAda ' + failures + ' pemeriksaan RUSAK. Perbaiki sebelum merilis.');
    process.exit(1);
  }
  console.log('\nTidak ada data rusak. Aman.');
}

main().catch((e) => { console.error('Audit gagal: ' + (e && e.stack ? e.stack : e)); process.exit(2); });
