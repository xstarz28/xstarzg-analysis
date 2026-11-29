// Verifikasi Google ID token (GIS) — satu-satunya jalur login publik.
// `aud` WAJIB cocok dengan GOOGLE_CLIENT_ID milik deployment ini; tanpa itu token
// dari aplikasi Google lain bisa dipakai untuk masuk sebagai email siapa pun.
import { OWNER_EMAILS, signJwt, authSecret, d1VipUntil, sessionCookie } from '../../lib/auth.js';

export async function onRequestPost(context) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  try {
    const clientId = String((context.env && context.env.GOOGLE_CLIENT_ID) || '').trim();
    if (!clientId) {
      return Response.json(
        { ok: false, error: 'Sign in with Google belum dikonfigurasi di server (GOOGLE_CLIENT_ID kosong).' },
        { status: 503, headers }
      );
    }
    const { credential } = await context.request.json();
    if (!credential) return Response.json({ ok: false, error: 'Missing credential' }, { status: 400, headers });

    const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!verifyRes.ok) return Response.json({ ok: false, error: 'Invalid Google token' }, { status: 401, headers });
    const profile = await verifyRes.json();

    const audienceOk = String(profile.aud || '') === clientId;
    const issuerOk = /^(https:\/\/accounts\.google\.com|accounts\.google\.com)$/.test(String(profile.iss || ''));
    const emailVerified = profile.email_verified === true || profile.email_verified === 'true';
    if (!audienceOk || !issuerOk || !emailVerified) {
      return Response.json(
        { ok: false, error: 'Token Google tidak valid untuk aplikasi ini.' },
        { status: 401, headers }
      );
    }

    const email = String(profile.email || '').trim().toLowerCase();
    if (!email) return Response.json({ ok: false, error: 'Google account has no email' }, { status: 400, headers });
    const name = String(profile.name || email.split('@')[0]).slice(0, 60);

    const isOwner = OWNER_EMAILS.includes(email);
    let tier = isOwner ? 'OWNER_VIP' : 'FREE';
    let vipUntil = 0;
    if (!isOwner) {
      const until = await d1VipUntil(context.env, email);
      if (until > Date.now()) { tier = 'VIP'; vipUntil = until; }
    }

    const secret = authSecret(context.env) || 'xstarzg-2026-quant-secret';
    const payload = { email, name, tier };
    if (isOwner) payload.role = 'owner';
    if (vipUntil) payload.vipUntil = vipUntil;
    const token = await signJwt(payload, secret);

    const user = { email, name, tier };
    if (vipUntil) user.vipUntil = vipUntil;
    return new Response(JSON.stringify({ ok: true, token, user }), {
      status: 200,
      headers: { ...headers, 'Set-Cookie': sessionCookie(token) }
    });
  } catch (e) {
    return Response.json({ ok: false, error: e.message || 'Auth error' }, { status: 500, headers });
  }
}

export function onRequestGet() {
  return Response.json({ ok: false, error: 'Method not supported.' }, { status: 405 });
}
