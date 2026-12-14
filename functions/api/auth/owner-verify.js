// Verifikasi ulang sesi owner saat restore pasca-refresh: token JWT owner ditandatangani
// server; kalau tidak valid/basi/dicabut, tier diturunkan ke FREE oleh klien.
import { OWNER_EMAILS, verifyJwt, authSecret } from '../../lib/auth.js';
import { isTempOwnerSessionAlive } from '../../lib/owner-temp.js';

export async function onRequestPost(context) {
  let body = {};
  try { body = await context.request.json(); } catch (e) { }
  const email = String(body.email || '').trim().toLowerCase();
  /* Fail-closed: dulu nilai cadangan 'xstarzg-2026-quant-secret' tertulis di repo
     publik, jadi siapa pun bisa menandatangani token owner palsu dan endpoint ini
     akan menjawab ok:true. Sekarang tanpa JWT_SECRET endpoint menolak tegas. */
  const secret = authSecret(context.env);
  if (!secret) {
    return Response.json({ ok: false, error: 'Server belum mengonfigurasi JWT_SECRET.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const payload = await verifyJwt(String(body.token || ''), secret);
  /* v2026.126: token akses sementara hanya sah selama entrinya masih ada. Tanpa
     cek ini, revoke tidak berpengaruh pada sesi yang sudah terbit (JWT 30 hari). */
  const tempAlive = !payload || !payload.tempCodeId || isTempOwnerSessionAlive(payload, Date.now(), context.env);
  const valid = !!(
    payload &&
    tempAlive &&
    payload.tier === 'OWNER_VIP' &&
    payload.role === 'owner' &&
    payload.email === email &&
    OWNER_EMAILS.includes(payload.email)
  );
  return Response.json(
    valid
      ? { ok: true, tier: 'OWNER_VIP' }
      : { ok: false, error: !tempAlive ? 'Akses sementara sudah dicabut.' : 'Owner session is invalid or expired.' },
    { status: valid ? 200 : 401, headers: { 'Cache-Control': 'no-store' } }
  );
}
export function onRequestGet() {
  return Response.json({ ok: false, error: 'Method not supported.' }, { status: 405 });
}
