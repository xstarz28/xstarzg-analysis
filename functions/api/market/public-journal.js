/* ============================================================================
   JURNAL PUBLIK — rekam jejak level yang SUDAH ditutup, tanpa email pemilik.
   ----------------------------------------------------------------------------
   Tujuan: winrate bisa diperiksa sendiri dari daftar trade nyata (entry, SL,
   TP1, waktu terbit, waktu tutup, alasan tutup), bukan dari satu angka yang
   tidak bisa diaudit. Hanya kanal 'sentinel' (sinyal resmi cloud) yang
   ditampilkan; jurnal manual milik user tetap milik user.

   Aturan hitung:
     • Resolved = TP_HIT atau SL_HIT → hanya ini yang masuk winrate.
     • EXPIRED / MISSED / CANCELLED / INVALID = level tidak jadi posisi, jadi
       TIDAK dihitung sebagai kerugian maupun kemenangan (disebut terpisah).
   ========================================================================== */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

const RESOLVED_TP = new Set(['TP_HIT', 'TP1_HIT', 'TP2_HIT', 'TP3_HIT']);
/* SL_HIT saja yang dihitung kalah. BE_SAVED = posisi keluar di breakeven setelah
   SL digeser ke BE+ (0-risk). Dulu ia ikut dihitung sebagai SL sehingga winrate
   tampak lebih buruk dari kenyataan — itu juga tidak jujur. */
const RESOLVED_SL = new Set(['SL_HIT']);
const BREAKEVEN = new Set(['BE_SAVED']);

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function plannedR(row) {
  const entry = num(row.entry);
  const sl = num(row.sl);
  const tp1 = num(row.tp1);
  if (entry == null || sl == null || tp1 == null) return null;
  const risk = Math.abs(entry - sl);
  if (!risk) return null;
  return Math.round((Math.abs(tp1 - entry) / risk) * 100) / 100;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function toTrade(row) {
  const issuedAt = num(row.issued_at);
  const closedAt = num(row.outcome_at);
  /* Payload lock menyimpan snapshot keputusan mesin (tier, daftar gerbang,
     bukti backtest). Ikut ditampilkan supaya setiap trade bisa diaudit: lolos
     gerbang apa, atau ditahan karena apa. */
  let gates = [];
  if (typeof row.gates_json === 'string') {
    try {
      const parsed = JSON.parse(row.gates_json);
      if (Array.isArray(parsed)) gates = parsed.filter(g => typeof g === 'string').slice(0, 12);
    } catch (e) { gates = []; }
  }
  return {
    tier: row.tier || null,
    gates,
    evidenceWinRate: num(row.evidence_wr),
    evidenceSample: num(row.evidence_n),
    symbol: row.symbol,
    tf: row.tf,
    direction: row.direction,
    entry: num(row.entry),
    sl: num(row.sl),
    tp1: num(row.tp1),
    tp2: num(row.tp2),
    tp3: num(row.tp3),
    score: num(row.score),
    filled: !!row.filled,
    plannedR: plannedR(row),
    openedAt: issuedAt,
    closedAt,
    holdHours: issuedAt && closedAt ? round2(Math.max(0, closedAt - issuedAt) / 3600000) : null,
    status: row.outcome_status,
    reason: row.outcome_reason || ''
  };
}

/* Rekor direset dari nol. Data sebelum 10 Des 2026 berasal dari masa ketika
   mesin masih memberi skor tanpa keunggulan (WR 7%) dan sebagian levelnya
   cacat (mis. SL 47% dari entry), jadi angka itu tidak boleh dicampur dengan
   performa sinyal yang sekarang. Trade lama tetap tampil di daftar, tapi
   tidak dihitung dalam statistik. */
export const STATS_EPOCH_MS = Date.UTC(2026, 11, 10, 0, 0, 0);

function summarise(trades) {
  const counts = {};
  let considered = 0;
  let tp = 0;
  let sl = 0;
  let be = 0;
  let neutral = 0;
  let holdSum = 0;
  let holdCount = 0;
  for (const t of trades) {
    const opened = Number(t.openedAt || 0);
    if (opened && opened < STATS_EPOCH_MS) continue;
    considered++;
    const status = String(t.status || '').toUpperCase();
    counts[status] = (counts[status] || 0) + 1;
    if (RESOLVED_TP.has(status)) tp++;
    else if (RESOLVED_SL.has(status)) sl++;
    else if (BREAKEVEN.has(status)) be++;
    else neutral++;
    if (RESOLVED_TP.has(status) || RESOLVED_SL.has(status)) {
      if (t.holdHours != null) {
        holdSum += t.holdHours;
        holdCount++;
      }
    }
  }
  const decided = tp + sl;
  return {
    closed: considered,
    statsSince: new Date(STATS_EPOCH_MS).toISOString(),
    tp,
    sl,
    be,
    neutral,
    decided,
    winRatePct: decided ? round2((tp / decided) * 100) : null,
    avgHoldHours: holdCount ? round2(holdSum / holdCount) : null,
    byStatus: counts
  };
}

export async function onRequest({ request, env }) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET') {
    return Response.json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, { status: 405, headers: CORS });
  }
  if (!env || !env.DB) {
    return Response.json({ ok: false, error: 'DB_NOT_BOUND' }, { status: 500, headers: CORS });
  }

  let rows = [];
  try {
    const res = await env.DB.prepare(`
      SELECT symbol, tf, direction, entry, sl, tp1, tp2, tp3, score,
             issued_at, filled, outcome_status, outcome_reason, outcome_at,
             COALESCE(json_extract(payload, '$.signalTier'), json_extract(payload, '$.tier')) AS tier,
             json_extract(payload, '$.gates') AS gates_json,
             json_extract(payload, '$.evidenceWinRate') AS evidence_wr,
             json_extract(payload, '$.evidenceSample') AS evidence_n
      FROM cloud_signal_locks
      WHERE outcome_status IS NOT NULL AND outcome_at IS NOT NULL AND channel = 'sentinel'
      ORDER BY outcome_at DESC
      LIMIT 200
    `).all();
    rows = (res && res.results) || [];
  } catch (error) {
    return Response.json({ ok: false, error: 'JOURNAL_UNAVAILABLE' }, { status: 503, headers: CORS });
  }

  /* Integritas: TP yang tercatat < 5 detik setelah level terbit adalah artefak
     uji/replay (harga entry tidak mungkin bergerak >=1R dalam 5 detik). Dulu satu
     record XAU entry 2650 (emas saat itu ~3800) ikut dihitung sebagai TP dan
     membesarkan winrate. Record seperti itu dikeluarkan dari daftar & statistik,
     dan jumlahnya tetap dilaporkan supaya tidak ada yang disembunyikan. */
  const integrityExcluded = [];
  const trades = rows.map(toTrade).filter((t) => {
    const instant = RESOLVED_TP.has(String(t.status || '').toUpperCase()) && t.filled &&
      t.openedAt && t.closedAt && (t.closedAt - t.openedAt) < 5000;
    if (instant) { integrityExcluded.push({ symbol: t.symbol, status: t.status, at: t.closedAt }); return false; }
    return true;
  });
  return Response.json({
    ok: true,
    generatedAt: Date.now(),
    rules: {
      winRateBasis: 'TP_HIT vs SL_HIT only',
      excludedFromWinRate: ['EXPIRED', 'MISSED', 'CANCELLED', 'STRUCTURE_INVALID', 'BE_SAVED'],
      integrityRule: 'TP_HIT yang tercatat < 5 detik setelah terbit dianggap artefak uji dan dikeluarkan dari daftar serta statistik',
      note: 'Only official cloud (sentinel) signals that have been closed are listed. No owner email is exposed.'
    },
    integrity: { excluded: integrityExcluded.length, items: integrityExcluded },
    stats: summarise(trades),
    trades
  }, {
    status: 200,
    headers: { ...CORS, 'Cache-Control': 'public, max-age=60' }
  });
}
