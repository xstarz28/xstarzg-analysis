#!/usr/bin/env node
/* ============================================================================
   AUDIT OUTCOME JURNAL — alat kalibrasi, bukan fitur aplikasi.

   Tujuan: menjawab "kenapa winrate rendah?" dengan data, bukan opini. Skrip ini
   membaca export outcome jurnal (lokal atau cloud) dan mengelompokkan hasil
   per status, tier, timeframe, dan alasan, lalu memberi rekomendasi kalibrasi
   yang konkret (PRO_MIN_SCORE / jarak entry / SL).

   Pakai:
     node scripts/audit-outcomes.mjs path/ke/outcomes.json
     cat outcomes.json | node scripts/audit-outcomes.mjs --stdin

   Bentuk input yang diterima (fleksibel):
     • array baris outcome, atau { outcomes: [...] } / { closed: [...] } / { recent: [...] }
     • field yang dibaca: symbol, tf/timeframe, direction, status/outcome_status,
       reason/outcome_reason, score, tier/signal_tier, at/outcome_at/issued_at,
       payload (JSON string berisi lock lengkap — dipakai untuk tier & entry)
   ========================================================================== */

import fs from 'node:fs';

const FILLED = new Set(['TP_HIT', 'SL_HIT', 'BE_SAVED']);
const WIN = new Set(['TP_HIT', 'BE_SAVED']);
const R_BY_STATUS = { TP_HIT: 1.1, BE_SAVED: 0.55, SL_HIT: -1 };

function readInput(argv) {
  const arg = argv.find(a => !a.startsWith('--'));
  if (argv.includes('--stdin') || arg === '-') return fs.readFileSync(0, 'utf8');
  if (!arg) {
    console.error('Pakai: node scripts/audit-outcomes.mjs <file.json> | --stdin');
    process.exit(2);
  }
  return fs.readFileSync(arg, 'utf8');
}

function rowsFrom(raw) {
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed
    : Array.isArray(parsed.outcomes) ? parsed.outcomes
    : Array.isArray(parsed.closed) ? parsed.closed
    : Array.isArray(parsed.recent) ? parsed.recent
    : Array.isArray(parsed.rows) ? parsed.rows
    : [];
  return list.map(normalize).filter(r => r.status);
}

function payloadOf(row) {
  if (row.payload && typeof row.payload === 'object') return row.payload;
  if (typeof row.payload === 'string') {
    try { return JSON.parse(row.payload); } catch (_) { return {}; }
  }
  return {};
}

function normalize(row) {
  const p = payloadOf(row);
  const upper = v => String(v || '').toUpperCase();
  const status = upper(row.status || row.outcome_status || p.status);
  const tier = upper(row.tier || row.signal_tier || (p.analysis && p.analysis.signalTier) || p.tier);
  return {
    symbol: row.symbol || p.symbol || '?',
    tf: upper(row.tf || row.timeframe || p.tf || '?'),
    direction: upper(row.direction || p.direction || '?'),
    status,
    reason: String(row.reason || row.outcome_reason || p.reason || '').slice(0, 120),
    score: Number(row.score || p.score || (p.analysis && p.analysis.confluenceScore) || 0),
    tier: tier || 'UNKNOWN',
    at: Number(row.at || row.outcome_at || row.issued_at || p.issuedAt || 0)
  };
}

function bucket(rows, keyFn) {
  const map = new Map();
  rows.forEach(row => {
    const key = keyFn(row);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  });
  return map;
}

function stats(rows) {
  const filled = rows.filter(r => FILLED.has(r.status));
  const wins = filled.filter(r => r.status === 'TP_HIT').length;
  const be = filled.filter(r => r.status === 'BE_SAVED').length;
  const losses = filled.filter(r => r.status === 'SL_HIT').length;
  const missed = rows.filter(r => r.status === 'MISSED').length;
  const cancelled = rows.filter(r => r.status === 'CANCELLED').length;
  const expired = rows.filter(r => r.status === 'EXPIRED').length;
  const totalR = rows.reduce((sum, r) => sum + (R_BY_STATUS[r.status] || 0), 0);
  const n = filled.length;
  return {
    rows: rows.length,
    filled: n,
    wins, be, losses, missed, cancelled, expired,
    winRate: n ? Math.round((wins / n) * 100) : 0,
    tp1Rate: n ? Math.round(((wins + be) / n) * 100) : 0,
    expectancy: n ? Number((totalR / n).toFixed(3)) : 0,
    noFillRate: rows.length ? Math.round(((missed + cancelled + expired) / rows.length) * 100) : 0
  };
}

function pad(s, w) { return String(s).padEnd(w); }
function padL(s, w) { return String(s).padStart(w); }

function printTable(title, map) {
  console.log('\n' + title);
  console.log(pad('kelompok', 18) + padL('n', 5) + padL('filled', 8) + padL('WR%', 6) + padL('TP1%', 7) + padL('expR', 8) + padL('miss', 6) + padL('batal', 7) + padL('exp', 6));
  [...map.entries()].sort((a, b) => b[1].length - a[1].length).forEach(([key, rows]) => {
    const s = stats(rows);
    console.log(
      pad(key, 18) + padL(s.rows, 5) + padL(s.filled, 8) + padL(s.winRate, 6) +
      padL(s.tp1Rate, 7) + padL(s.expectancy, 8) + padL(s.missed, 6) + padL(s.cancelled, 7) + padL(s.expired, 6)
    );
  });
}

function recommendations(rows) {
  const out = [];
  const all = stats(rows);
  if (!rows.length) return ['Tidak ada baris outcome yang bisa dianalisis.'];

  if (all.missed / Math.max(1, rows.length) >= 0.2) {
    out.push(`MISSED ${all.missed}/${rows.length} (${Math.round(all.missed / rows.length * 100)}%): zona entry terlalu jauh / trigger datang setelah harga lari. Uji: dekatkan zona entry (pullback 0.10-0.15 ATR) atau terima entry MARKET hanya saat trigger M5 READY + persist 2 candle.`);
  }
  if (all.cancelled / Math.max(1, rows.length) >= 0.15) {
    out.push(`CANCELLED ${all.cancelled} (order kena SL sebelum terjemput): arah entry terlalu agresif. Uji SL struktural lebih lebar 0.15-0.25 ATR atau tunggu penutupan candle konfirmasi sebelum memasang limit.`);
  }
  if (all.expired / Math.max(1, rows.length) >= 0.2) {
    out.push(`EXPIRED ${all.expired}: banyak setup tidak tersentuh TP/SL dalam 24 jam. Uji turunkan TP1 ke struktur terdekat (bukan proyeksi) atau perpendek horizon untuk TF kecil.`);
  }
  if (all.filled >= 5 && all.winRate < 40) {
    out.push(`Win rate ${all.winRate}% dari ${all.filled} trade terisi. Sebelum menaikkan ambang skor, cek dulu apakah SL_HIT terjadi pada <3 candle setelah fill (SL terlalu rapat) — lihat tabel alasan di bawah.`);
  }

  const byTier = bucket(rows.filter(r => FILLED.has(r.status)), r => r.tier);
  const tierRows = [...byTier.entries()].map(([tier, list]) => ({ tier, s: stats(list) }))
    .filter(x => x.s.filled > 0).sort((a, b) => b.s.filled - a.s.filled);
  tierRows.forEach(x => {
    if (x.s.filled >= 5 && x.s.expectancy <= 0 && x.tier !== 'ELITE') {
      out.push(`Tier ${x.tier}: expectancy ${x.s.expectancy}R dari ${x.s.filled} trade. Kandidat utama menaikkan ambang (PRO_MIN_SCORE naik 3-5 poin) sebelum menyentuh logika lain.`);
    }
  });
  if (tierRows.length >= 2) {
    const elite = tierRows.find(x => x.tier === 'ELITE');
    const pro = tierRows.find(x => x.tier === 'PRO');
    if (elite && pro && elite.s.filled >= 5 && pro.s.filled >= 5 && elite.s.expectancy <= pro.s.expectancy) {
      out.push('ELITE tidak lebih baik dari PRO — pembeda tier belum bekerja. Uji naikkan syarat ELITE (recent WR ≥ 75) atau perlakukan ELITE = PRO sampai sampel cukup.');
    }
  }

  const byBucket = bucket(rows.filter(r => FILLED.has(r.status)), r => r.score >= 84 ? 'skor 84+' : r.score >= 75 ? 'skor 75-83' : r.score >= 62 ? 'skor 62-74' : 'skor <62');
  [...byBucket.entries()].sort().forEach(([k, list]) => {
    const s = stats(list);
    if (s.filled >= 5 && s.expectancy < 0) out.push(`Bucket ${k}: expectancy ${s.expectancy}R (${s.filled} trade) — skor di rentang ini belum terbukti; pertimbangkan tidak menerbitkan sinyal di rentang tersebut.`);
  });

  if (!out.length) out.push('Belum ada pola yang cukup kuat untuk mengubah ambang. Kumpulkan minimal 30 outcome tertutup sebelum kalibrasi.');
  out.push('Aturan: ubah SATU parameter per iterasi (ambang skor, jarak entry, atau SL), lalu kumpulkan 20-30 outcome baru sebelum menyimpulkan.');
  return out;
}

const raw = readInput(process.argv.slice(2));
const rows = rowsFrom(raw);
const closed = rows.filter(r => r.status !== 'ACTIVE');
const all = stats(closed);

console.log('AUDIT OUTCOME JURNAL XSTARZG');
console.log(`Total baris: ${rows.length} • tertutup: ${closed.length} • terisi: ${all.filled}`);
console.log(`Win rate (terisi): ${all.winRate}% • TP1 tersentuh: ${all.tp1Rate}% • expectancy: ${all.expectancy}R • tanpa fill: ${all.noFillRate}%`);
console.log(`Status: TP ${all.wins} • BE+ ${all.be} • SL ${all.losses} • MISSED ${all.missed} • CANCELLED ${all.cancelled} • EXPIRED ${all.expired}`);

printTable('PER TIMEFRAME', bucket(closed, r => r.tf));
printTable('PER TIER', bucket(closed, r => r.tier));
printTable('PER ARAH', bucket(closed, r => r.direction));
printTable('PER STATUS', bucket(closed, r => r.status));

const reasons = bucket(closed.filter(r => r.reason), r => r.reason);
console.log('\nALASAN TERBANYAK');
[...reasons.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 8)
  .forEach(([reason, list]) => console.log(`  ${list.length}x  ${reason}`));

console.log('\nREKOMENDASI KALIBRASI');
recommendations(closed).forEach(line => console.log('  • ' + line));
