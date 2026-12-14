import { isTempOwnerSessionAlive } from './owner-temp.js';

export const OWNER_EMAILS = ['sevenfoldarmy2822@gmail.com', 'gilfanputra@gmail.com'];
export const VIP_WALLET_BSC = '0xB2Da154e6619A57A2B839D7845920e55Bc58A12C';
export const USDT_CONTRACT_BSC = '0x55d398326f99059fF775485246999027B3197955';
export const VIP_PRICE_USDT = 29.0;

/* ==================== SESI COOKIE (untuk halaman yang di-gate) ====================
   /instrument/ adalah halaman HTML statis, jadi tidak bisa membaca localStorage
   tempat JWT disimpan. Sesi yang sama juga dikirim sebagai cookie HttpOnly agar
   Functions bisa memutuskan siapa yang boleh melihat halaman itu. */
export const SESSION_COOKIE = 'xs_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;

export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}

export function clearedSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function readSessionToken(request) {
  const auth = request.headers.get('Authorization') || '';
  const bearer = auth.replace(/^Bearer\s+/i, '').trim();
  if (bearer) return bearer;
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(new RegExp('(?:^|;\\s*)' + SESSION_COOKIE + '=([^;]+)'));
  return match ? decodeURIComponent(match[1]) : '';
}

/* Secret untuk otorisasi TIDAK boleh punya nilai default yang tertulis di repo
   publik: siapa pun bisa menandatangani JWT owner palsu. Kalau JWT_SECRET belum
   dipasang, halaman terproteksi menolak akses (fail-closed). */
export function authSecret(env) {
  const secret = String((env && env.JWT_SECRET) || '').trim();
  return secret || null;
}

function b64url(str) {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* Secret WAJIB dikirim eksplisit: tidak ada lagi nilai default yang tertulis di
   repo publik ini (dulu 'xstarzg-2026-quant-secret' dipakai sebagai cadangan,
   sehingga siapa pun bisa menandatangani JWT owner palsu). Pemanggil tanpa secret
   gagal keras, bukan diam-diam memakai kunci publik.
   ttlSeconds opsional: sesi akses sementara memakai sisa umur entrinya. */
export async function signJwt(payload, secret, ttlSeconds) {
  if (!secret) throw new Error('JWT_SECRET is not configured.');
  const ttl = Number(ttlSeconds) > 0 ? Math.floor(Number(ttlSeconds)) : 86400 * 30;
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttl }));
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${body}`));
  const sig = b64url(String.fromCharCode(...new Uint8Array(sigBuf)));
  return `${header}.${body}.${sig}`;
}

export async function verifyJwt(token, secret) {
  if (!secret) return null; // tanpa JWT_SECRET tidak ada yang bisa diverifikasi
  try {
    const parts = (token || '').split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const sigBytes = Uint8Array.from(atob(sig.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(`${header}.${body}`));
    if (!valid) return null;
    const payload = JSON.parse(atob(body.replace(/-/g, '+').replace(/_/g, '/')));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function authenticateRequest(request, env) {
  const token = readSessionToken(request);
  if (!token) return null;
  const secret = authSecret(env);
  if (!secret) return null; // fail-closed: JWT_SECRET belum dipasang
  const payload = await verifyJwt(token, secret);
  if (!payload) return null;
  /* v2026.126: sesi akses sementara mati saat entrinya dicabut, bukan hanya saat
     exp JWT lewat. */
  if (payload.tempCodeId && !isTempOwnerSessionAlive(payload, Date.now(), env)) return null;
  return payload;
}

/* Dipakai /api/auth/me untuk membedakan "token kadaluwarsa/palsu" dari
   "akses sementara sudah dicabut" (klien hanya menurunkan tier saat server
   menjawab tegas, jadi alasan ini penting agar UI tidak salah menyimpan tier). */
export async function tempSessionRevoked(request, env) {
  const token = readSessionToken(request);
  if (!token) return false;
  const secret = authSecret(env);
  if (!secret) return false;
  const payload = await verifyJwt(token, secret);
  if (!payload || !payload.tempCodeId) return false;
  return !isTempOwnerSessionAlive(payload, Date.now(), env);
}

export function isOwnerEmail(email) {
  if (!email) return false;
  return OWNER_EMAILS.includes(String(email).trim().toLowerCase());
}

export function isPrivilegedVip(user, d1Until = 0) {
  if (!user) return false;
  if (user.tier === 'OWNER_VIP' || isOwnerEmail(user.email)) return true;
  if (user.isAffiliate || user.role === 'affiliate') return true;
  if (user.tier === 'VIP') {
    if (user.vipUntil === null || user.vipUntil === undefined) return true;
    const until = Math.max(Number(d1Until) || 0, Number(user.vipUntil) || 0);
    return until > Date.now();
  }
  return false;
}

/* Entitlement VIP dari D1 = sumber kebenaran (lintas perangkat). */
export async function d1VipUntil(env, email) {
  try {
    if (!env || !env.DB || !email) return 0;
    const row = await env.DB.prepare('SELECT vip_until FROM vip_entitlements WHERE email = ?1').bind(email).first();
    return row && row.vip_until ? Number(row.vip_until) : 0;
  } catch (e) {
    return 0;
  }
}

/* Keputusan akses untuk halaman/aset terbatas (Owner, Affiliate, VIP aktif).
   reason: 'unauthenticated' | 'invalid_session' | 'forbidden' | 'server_not_configured' */
export async function resolvePrivilegedAccess(request, env) {
  const secret = authSecret(env);
  if (!secret) return { ok: false, reason: 'server_not_configured' };
  const token = readSessionToken(request);
  if (!token) return { ok: false, reason: 'unauthenticated' };
  const payload = await verifyJwt(token, secret);
  if (!payload || !payload.email) return { ok: false, reason: 'invalid_session' };
  /* v2026.126: sesi akses sementara yang entrinya sudah dicabut/kedaluwarsa TIDAK
     boleh menembus halaman/aset terbatas walau JWT-nya belum kedaluwarsa. */
  if (payload.tempCodeId && !isTempOwnerSessionAlive(payload, Date.now(), env)) {
    return { ok: false, reason: 'revoked' };
  }
  const email = String(payload.email).trim().toLowerCase();
  // Kurangi baca D1: entitlement baru perlu dicek saat sesi VIP kedaluwarsa atau
  // mendekati kedaluwarsa (<=7 hari). Sesi yang masih jauh dari kedaluwarsa
  // memakai nilai token.
  const tokenUntil = Number(payload.vipUntil) || 0;
  const until = (tokenUntil > Date.now() + 7 * 24 * 60 * 60 * 1000)
    ? tokenUntil
    : await d1VipUntil(env, email);
  const user = {
    email,
    name: payload.name,
    tier: payload.tier,
    role: payload.role,
    isAffiliate: payload.isAffiliate,
    vipUntil: payload.vipUntil
  };
  const tier = (until > Date.now() && user.tier !== 'OWNER_VIP') ? 'VIP' : user.tier;
  const privileged = isPrivilegedVip({ ...user, tier }, until);
  if (!privileged) return { ok: false, reason: 'forbidden', user };
  return { ok: true, user: { ...user, tier }, until };
}
