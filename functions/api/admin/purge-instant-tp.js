// Endpoint maintenance SEMENTARA (dihapus lagi setelah dipakai sekali).
// Menghapus baris jurnal yang TP-nya tercatat < 5 detik setelah level terbit:
// artefak uji/replay yang tidak mungkin terjadi di pasar sebenarnya.
// Hanya POST + token audit; tidak pernah dipanggil dari browser pengguna.

import { AUDIT_TOKEN, AUDIT_EXPIRES_AT } from '../../lib/auth.js';

const PURGE_SQL = `DELETE FROM cloud_signal_locks
WHERE UPPER(outcome_status) = 'TP_HIT'
  AND filled = 1
  AND issued_at IS NOT NULL
  AND outcome_at IS NOT NULL
  AND (outcome_at - issued_at) < 5000`;

export async function onRequestPost({ request, env }) {
  if (!(Date.now() < AUDIT_EXPIRES_AT)) {
    return Response.json({ ok: false, error: 'maintenance_expired' }, { status: 410 });
  }
  const token = request.headers.get('X-Xstarzg-Audit') || '';
  if (token !== AUDIT_TOKEN) {
    return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }
  if (!env || !env.DB) {
    return Response.json({ ok: false, error: 'db_unavailable' }, { status: 503 });
  }
  try {
    const result = await env.DB.prepare(PURGE_SQL).run();
    return Response.json({
      ok: true,
      deleted: (result && result.meta && result.meta.changes) || 0,
      rule: 'TP_HIT < 5 detik setelah terbit',
      at: new Date().toISOString()
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return Response.json({ ok: false, error: String((err && err.message) || err) }, { status: 500 });
  }
}
