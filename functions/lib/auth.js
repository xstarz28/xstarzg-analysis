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

/* ==================== AKSES AUDIT SEMENTARA (HARUS DIHAPUS) ====================
   Diminta pemilik untuk QA end-to-end: memberi agen akses baca ke halaman/aset
   yang biasanya hanya Owner/VIP, TANPA menyentuh data pengguna. Batasannya:
   - hanya GET/HEAD/OPTIONS (tidak bisa menulis alarm, jurnal, langganan),
   - kedaluwarsa otomatis 2026-12-07T00:00:00Z,
   - dicabut permanen dengan menghapus blok ini + konstanta di bawah.
   Jangan pernah memakai jalur ini untuk produksi. */
export const AUDIT_TOKEN = 'xs_audit_7f3c1a9d5b2e4c8f6a0d3b7e1c5f9a2d';
export const AUDIT_EXPIRES_AT = Date.parse('2026-12-07T00:00:00Z');

export function auditAccess(request) {
  if (!(Date.now() < AUDIT_EXPIRES_AT)) return null;
  const method = String((request && request.method) || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') return null;
  const header = request.headers.get('X-Xstarzg-Audit') || '';
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/(?:^|;\s*)xs_audit=([^;]+)/);
  const token = header || (match ? decodeURIComponent(match[1]) : '');
  if (token !== AUDIT_TOKEN) return null;
  return { ok: true, audit: true, user: { email: 'audit@xstarzg.local', name: 'QA Audit', tier: 'OWNER_VIP', role: 'owner' }, until: 0 };
}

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

export async function signJwt(payload, secret = 'xstarzg-2026-quant-secret') {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + 86400 * 30 }));
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(`${header}.${body}`));
  const sig = b64url(String.fromCharCode(...new Uint8Array(sigBuf)));
  return `${header}.${body}.${sig}`;
}

export async function verifyJwt(token, secret = 'xstarzg-2026-quant-secret') {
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
  return await verifyJwt(token, (env && env.JWT_SECRET) || 'xstarzg-2026-quant-secret');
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
  const audit = auditAccess(request);
  if (audit) return audit;
  const secret = authSecret(env);
  if (!secret) return { ok: false, reason: 'server_not_configured' };
  const token = readSessionToken(request);
  if (!token) return { ok: false, reason: 'unauthenticated' };
  const payload = await verifyJwt(token, secret);
  if (!payload || !payload.email) return { ok: false, reason: 'invalid_session' };
  const email = String(payload.email).trim().toLowerCase();
  const until = await d1VipUntil(env, email);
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
