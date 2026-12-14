// Endpoint login OWNER — daftar email owner & kode rahasia HANYA hidup di server
// (tidak ada di bundle JS publik, sehingga tidak bisa di-intip dari DevTools/View-Source).
import { OWNER_EMAILS, signJwt, authSecret, sessionCookie } from '../../lib/auth.js';
import { matchTempOwnerCode, activeTempOwnerCodes } from '../../lib/owner-temp.js';

// Rate-limit lembut per-IP per-isolate edge (menaikkan biaya brute-force kode).
const attempts = new Map();
const WINDOW_MS = 10 * 60 * 1000; // 10 menit
const MAX_TRIES = 5;              // 5 percobaan / jendela / IP
function tryAttempt(ip) {
  const now = Date.now();
  const rec = attempts.get(ip) || { count: 0, start: now };
  if (now - rec.start > WINDOW_MS) { rec.count = 0; rec.start = now; }
  rec.count++;
  attempts.set(ip, rec);
  if (attempts.size > 5000) { // jaga memori isolate
    for (const [k, v] of attempts) { if (now - v.start > WINDOW_MS) attempts.delete(k); }
  }
  return rec.count > MAX_TRIES;
}

// Perbandingan waktu-konstan: hash SHA-256 kedua sisi → panjang selalu sama,
// residue (^ loop) membuat timing tidak membocorkan awalan kode yang benar.
async function safeEqual(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode('\0' + String(a))),
    crypto.subtle.digest('SHA-256', enc.encode('\0' + String(b)))
  ]);
  const xa = new Uint8Array(ha), xb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < xa.length; i++) diff |= xa[i] ^ xb[i];
  return diff === 0;
}

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

export async function onRequestPost(context) {
  const headers = { 'Content-Type': HEADERS['Content-Type'], 'Cache-Control': 'no-store' };
  const ip = context.request.headers.get('cf-connecting-ip') || 'anon';
  if (tryAttempt(ip)) {
    return new Response(JSON.stringify({ ok: false, error: 'Terlalu banyak percobaan. Tunggu ±10 menit lalu coba lagi.' }), { status: 429, headers });
  }
  let body = {};
  try { body = await context.request.json(); } catch (e) { }
  const email = String(body.email || '').trim().toLowerCase();
  const code = String(body.code || '');
  const name = String(body.name || '').trim().slice(0, 40) || 'Owner';
  /* Kode rahasia utama HANYA dari environment Cloudflare. Satu-satunya tambahan
     adalah kode SEMENTARA berbatas waktu (hash di functions/lib/owner-temp.js)
     untuk menguji pasar sebelum OWNER_ACCESS_CODE dipasang. Kode sementara itu
     tidak pernah berlaku setelah expiresAt dan bisa dicabut dengan menghapus
     entrinya. Tidak ada kode default yang hidup terus. */
  const expectedCode = String((context.env && context.env.OWNER_ACCESS_CODE) || '').trim();
  const tempCodes = activeTempOwnerCodes();
  if (!expectedCode && !tempCodes.length) {
    return new Response(JSON.stringify({ ok: false, error: 'Owner login is not configured on the server (OWNER_ACCESS_CODE is empty).' }), { status: 503, headers });
  }
  // Fail-closed: tanpa JWT_SECRET, sesi owner akan ditandatangani dengan nilai
  // default yang terbaca publik di repo ini — siapa pun bisa memalsukannya.
  const secret = authSecret(context.env);
  if (!secret) {
    return new Response(JSON.stringify({ ok: false, error: 'Server belum mengonfigurasi JWT_SECRET.' }), { status: 503, headers });
  }

  const emailOk = OWNER_EMAILS.includes(email);
  const envOk = expectedCode ? await safeEqual(code, expectedCode) : false;
  const tempMatch = envOk ? null : await matchTempOwnerCode(code);
  const codeOk = envOk || !!tempMatch;
  if (!emailOk || !codeOk) {
    // Pesan seragam: tidak membocorkan apakah email terdaftar atau kode salah
    // -> anti enumeration dari luar.
    return new Response(JSON.stringify({ ok: false, error: 'Invalid credentials.' }), { status: 401, headers });
  }
  /* Sesi sementara membawa penanda entri (tempCodeId) dan umurnya dipotong tepat
     di waktu kedaluwarsa entri. Dengan begitu mencabut akses = hapus entri di
     functions/lib/owner-temp.js; semua pemeriksaan sesi langsung menolak
     (lihat isTempOwnerSessionAlive / authenticateRequest). */
  const tempTtl = tempMatch
    ? Math.max(60, Math.floor((Number(tempMatch.expiresAt) - Date.now()) / 1000))
    : undefined;
  const token = await signJwt({
    email,
    name,
    tier: 'OWNER_VIP',
    role: 'owner',
    tempCodeId: tempMatch ? tempMatch.id : undefined,
    tempUntil: tempMatch ? Number(tempMatch.expiresAt) : undefined
  }, secret, tempTtl);
  return new Response(JSON.stringify({
    ok: true,
    user: { email, name, tier: 'OWNER_VIP' },
    /* `tempAccess` memberi tahu UI bahwa sesi ini memakai kode sementara yang
       akan mati sendiri; bukan rahasia dan tidak membocorkan kode. */
    tempAccess: !!tempMatch,
    tempAccessUntil: tempMatch ? new Date(Number(tempMatch.expiresAt)).toISOString() : null,
    token
  }), { status: 200, headers: { ...headers, 'Set-Cookie': sessionCookie(token) } });
}

export function onRequestGet() {
  return new Response(JSON.stringify({ ok: false, error: 'Method not supported.' }), { status: 405, headers: HEADERS });
}
