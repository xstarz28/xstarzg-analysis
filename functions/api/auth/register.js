import { OWNER_EMAILS, signJwt, authSecret, d1VipUntil, sessionCookie } from '../../lib/auth.js';
// Login email publik hanya berlaku saat deployment BELUM punya GOOGLE_CLIENT_ID.
// Begitu Google Sign-In dikonfigurasi, jalur ini menolak (401) supaya tidak ada
// lagi sesi yang dibuat hanya dari teks email tanpa bukti identitas (spam kuota).
// Tier OWNER_VIP tidak pernah diberikan di jalur publik.
export async function onRequestPost(context) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  try {
    const googleClientId = String((context.env && context.env.GOOGLE_CLIENT_ID) || '').trim();
    if (googleClientId) {
      return Response.json(
        { ok: false, code: 'google_required', error: 'Gunakan "Lanjutkan dengan Akun Google" — login email tanpa verifikasi sudah dinonaktifkan.' },
        { status: 401, headers }
      );
    }
    const body = await context.request.json();
    const email = String((body && body.email) || '').trim().toLowerCase();
    const nameRaw = String((body && body.name) || '').trim();
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) {
      return Response.json({ ok: false, error: 'Invalid email address.' }, { status: 400, headers });
    }
    const name = (nameRaw || email.split('@')[0]).slice(0, 60) || email.split('@')[0];
    // Jalur publik selalu FREE (kecuali entitlement VIP aktif di D1) — email owner
    // di jalur publik tetap FREE; OWNER_VIP wajib lewat kode rahasia /api/auth/owner.
    let tier = 'FREE';
    let vipUntil = 0;
    if (!OWNER_EMAILS.includes(email)) {
      const until = await d1VipUntil(context.env, email);
      if (until > Date.now()) { tier = 'VIP'; vipUntil = until; }
    }
    const user = { email, name, tier };
    if (vipUntil) user.vipUntil = vipUntil;
    const token = await signJwt(user, authSecret(context.env) || 'xstarzg-2026-quant-secret');
    return new Response(JSON.stringify({ ok: true, token, user }), {
      status: 200,
      headers: { ...headers, 'Set-Cookie': sessionCookie(token) }
    });
  } catch (e) {
    return Response.json({ ok: false, error: e.message || 'Auth error' }, { status: 500, headers });
  }
}
