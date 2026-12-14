/* ==================== PUBLIC TRACK RECORD (SINYAL BOT) ====================
   Menyajikan rekam jejak sinyal yang benar-benar DIPUBLIKASIKAN bot 24/7
   (channel 'sentinel') dan sudah diputuskan: TP, SL, invalidasi, kedaluwarsa,
   dibatalkan. Loss tetap dihitung — tidak ada cherry-picking.
   Tidak memuat data pribadi: hanya simbol, timeframe, arah, status, dan R.
   ======================================================================== */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=300'
};

/* R multiple per hasil akhir, mengikuti manajemen posisi dua tahap yang sekarang
   dijalankan engine: 50% ditutup di TP1 (0,5R), stop sisa pindah ke entry, dan
   runner keluar penuh di TP2 (SCALP, 1,5R) atau TP3 (SNIPER, 2R).
     TP_HIT SCALP  = 0,5×0,5 + 0,5×1,5 = +1,00R
     TP_HIT SNIPER = 0,5×0,5 + 0,5×2,0 = +1,25R
     BE_SAVED      = 0,5×0,5 + 0,5×0   = +0,25R (sisa ditutup di entry)
     SL_HIT        = -1R
   Setup yang tidak pernah terisi (EXPIRED / CANCELLED / MISSED) dan invalidasi
   struktur bernilai 0R: itu bukan trade, jadi tidak mengubah win rate. */
const R_BY_STATUS = {
  BE_SAVED: 0.25,
  SL_HIT: -1,
  STRUCTURE_INVALID: 0,
  EXPIRED: 0,
  CANCELLED: 0,
  MISSED: 0
};

/* TP_HIT bergantung horizon: scalping keluar di TP2 (1,5R pada sisa 50%),
   sniper keluar di TP3 (2R pada sisa 50%). */
function rForStatus(status, tf) {
  if (status === 'TP_HIT') return horizonOfTf(tf) === 'scalping' ? 1.0 : 1.25;
  return Object.prototype.hasOwnProperty.call(R_BY_STATUS, status) ? R_BY_STATUS[status] : 0;
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

/* Rekor direset dari nol; lihat catatan di public-journal.js. */
const STATS_EPOCH_MS = Date.UTC(2026, 11, 10, 0, 0, 0);

/* Pisah rekor per horizon: SNIPER (M30 ke atas) dan SCALPING (M1-M15).
   Keduanya otak berbeda, jadi win rate gabungan menyesatkan. */
export function horizonOfTf(tf) {
  const t = String(tf || '').toUpperCase();
  if (t === 'M1' || t === 'M5' || t === 'M15') return 'scalping';
  if (t === 'M30' || t === 'H1' || t === 'H4') return 'intraday';
  return 'swing';
}

/* Dua kelompok yang dijual ke pengguna: SNIPER = intraday + swing,
   SCALPING = M1-M15. */
export function sniperScalpSplit(rows = []) {
  const buckets = { sniper: [], scalp: [] };
  rows.forEach(row => {
    const horizon = horizonOfTf(row.tf);
    const key = horizon === 'scalping' ? 'scalp' : 'sniper';
    buckets[key].push(row);
  });
  const brief = (list) => {
    const s = aggregatePerformance(list);
    return {
      trades: s.total, filled: s.filled, wins: s.wins, losses: s.losses, be: s.be,
      winRate: s.decided ? s.winRate : null, totalR: s.totalR, avgR: s.avgR,
      profitFactor: s.profitFactor, tp1HitRate: s.tp1HitRate
    };
  };
  return { sniper: brief(buckets.sniper), scalping: brief(buckets.scalp) };
}

export function aggregatePerformance(rows = []) {
  let wins = 0, losses = 0, be = 0, invalid = 0;
  let totalR = 0, grossWin = 0, grossLoss = 0, equity = 0, peak = 0, maxDD = 0;
  const byStatus = {};
  const curve = [{ i: 0, r: 0 }];
  const chronological = [...rows].sort((a, b) =>
    Number(a.at || a.issued_at || 0) - Number(b.at || b.issued_at || 0));
  chronological.forEach((row, index) => {
    const status = String(row.status || row.outcome_status || '').toUpperCase();
    const r = rForStatus(status, row.tf);
    byStatus[status] = (byStatus[status] || 0) + 1;
    if (status === 'TP_HIT') wins++;
    else if (status === 'SL_HIT') losses++;
    else if (status === 'BE_SAVED') be++;
    else if (status === 'STRUCTURE_INVALID') invalid++;
    totalR += r;
    equity += r;
    if (r > 0) grossWin += r;
    else if (r < 0) grossLoss += Math.abs(r);
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDD) maxDD = dd;
    curve.push({ i: index + 1, r: Number(equity.toFixed(2)) });
  });
  const decided = wins + losses;
  /* Metrik yang jujur untuk dipakai sebagai alat analisa:
     - filled  : setup yang benar-benar terisi lalu diputuskan (W/L/BE)
     - tp1HitRate : berapa persen posisi terisi yang menyentuh TP1 (W + BE),
       karena BE_SAVED berarti TP1 tercapai lalu sisa posisi ditutup di entry.
     - expired/cancelled/missed : setup yang tidak pernah jadi trade. */
  const filled = wins + losses + be;
  return {
    total: chronological.length,
    wins,
    losses,
    be,
    invalid,
    byStatus,
    decided,
    filled,
    expired: byStatus.EXPIRED || 0,
    cancelled: byStatus.CANCELLED || 0,
    missed: byStatus.MISSED || 0,
    tp1HitRate: filled ? Math.round(((wins + be) / filled) * 100) : 0,
    winRate: decided ? Math.round((wins / decided) * 100) : 0,
    totalR: Number(totalR.toFixed(2)),
    avgR: chronological.length ? Number((totalR / chronological.length).toFixed(2)) : 0,
    maxDD: Number(maxDD.toFixed(2)),
    profitFactor: grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2))
      : (grossWin > 0 ? null : 0),
    /* Gerbang validasi yang jujur. Sinyal bot TIDAK boleh dipasarkan sebagai
       "win rate tinggi" sebelum lolos ketiga syarat ini. Ambang 200 trade
       dipilih supaya satu rentetan keberuntungan rezim tidak lolos. */
    validation: {
      trades: filled,
      minTrades: 200,
      expectancy: filled ? Number((totalR / filled).toFixed(3)) : 0,
      positiveExpectancy: totalR > 0,
      enoughSample: filled >= 200,
      status: (filled >= 200 && totalR > 0) ? 'verified' : 'under_validation',
      note: (filled >= 200 && totalR > 0)
        ? 'Sampel memadai dan expectancy positif.'
        : 'Masih dalam validasi: belum memenuhi syarat sampel 200 trade dan expectancy positif.'
    },
    curve
  };
}

export async function onRequestGet({ env }) {
  const e = env || {};
  if (!e.DB) {
    return Response.json({ ok: false, error: 'Performance store unavailable' }, { status: 503, headers: CORS });
  }
  try {
    const result = await e.DB.prepare(`
      SELECT symbol, tf, direction, entry, score, status, outcome_status,
             outcome_at, issued_at
      FROM cloud_signal_locks
      WHERE channel = 'sentinel' AND status != 'ACTIVE'
      ORDER BY COALESCE(outcome_at, issued_at) DESC
      LIMIT 500
    `).all();
    /* Rekor direset 10 Des 2026: trade dari mesin versi lama tidak ikut
       dihitung. Disaring di sini (bukan di aggregatePerformance) supaya fungsi
       murni itu tetap bisa diuji dengan data contoh. */
    const rows = ((result && result.results) || []).filter((row) => {
      const at = Number(row.at || row.issued_at || row.outcome_at || 0);
      return !at || at >= STATS_EPOCH_MS;
    });
    const stats = aggregatePerformance(rows.map(row => ({
      ...row,
      status: row.outcome_status || row.status,
      at: row.outcome_at || row.issued_at
    })));
    const recent = rows.slice(0, 40).map(row => ({
      symbol: row.symbol,
      tf: row.tf,
      direction: row.direction,
      status: String(row.outcome_status || row.status || '').toUpperCase(),
      score: row.score,
      horizon: horizonOfTf(row.tf),
      at: Number(row.outcome_at || row.issued_at) || 0
    }));
    const byBrain = sniperScalpSplit(rows.map(row => ({
      ...row,
      status: row.outcome_status || row.status,
      at: row.outcome_at || row.issued_at
    })));
    return Response.json({ ok: true, scope: 'bot', stats, byBrain, recent, generatedAt: Date.now() }, { headers: CORS });
  } catch (err) {
    // Tabel belum ada / D1 belum siap: UI memakai jurnal pribadi saja.
    return Response.json({ ok: false, error: 'Performance store unavailable' }, { headers: CORS });
  }
}

export async function onRequest(context) {
  if (context.request.method === 'OPTIONS') return onRequestOptions(context);
  if (context.request.method === 'GET') return onRequestGet(context);
  return Response.json({ ok: false, error: 'Method not allowed' }, { status: 405, headers: CORS });
}
