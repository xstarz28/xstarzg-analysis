// Halaman "Cek Semua Instrumen" hanya untuk Owner, Affiliate, dan Member VIP.
// Keputusan akses di server (cookie sesi / bearer JWT + entitlement D1), bukan
// di browser. Tanpa sesi, halaman ini tidak bisa dipakai untuk memindai katalog.
import { resolvePrivilegedAccess } from '../lib/auth.js';

const HTML_HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function gatePage(reason) {
  const message = reason === 'server_not_configured'
    ? 'Server belum mengonfigurasi JWT_SECRET, jadi halaman terproteksi ditutup sementara.'
    : (reason === 'unauthenticated'
      ? 'Halaman ini khusus Owner dan Member VIP. Silakan masuk terlebih dahulu.'
      : 'Akun Anda belum memiliki lisensi VIP aktif.');
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex,nofollow" />
<title>Akses Terbatas — XStarZG</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#020617;color:#e2e8f0;font:15px/1.6 ui-sans-serif,system-ui,"Segoe UI",Roboto,Arial,sans-serif;padding:24px}
  .card{max-width:520px;width:100%;background:#0b1220;border:1px solid #1e2b45;border-radius:16px;padding:26px;text-align:center}
  h1{font-size:19px;margin:0 0 10px;color:#fbbf24}
  p{color:#93a3bd;font-size:13.5px;margin:0 0 18px}
  a{display:inline-block;padding:11px 20px;border-radius:10px;background:linear-gradient(135deg,#38bdf8,#6366f1);color:#03111f;font-weight:800;text-decoration:none;font-size:13px}
</style></head><body><div class="card">
  <h1>🔒 Cek Semua Instrumen — Akses VIP</h1>
  <p>${message}</p>
  <a href="/?gate=instrument">Masuk / Aktifkan VIP</a>
</div></body></html>`;
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') {
    return Response.json({ ok: false, error: 'Halaman ini hanya bisa dibuka dengan GET' }, { status: 405, headers: { 'Cache-Control': 'no-store' } });
  }
  const access = await resolvePrivilegedAccess(context.request, context.env);
  if (!access.ok) {
    return new Response(gatePage(access.reason), {
      status: access.reason === 'server_not_configured' ? 503 : 403,
      headers: HTML_HEADERS
    });
  }
  const res = await context.next();
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
