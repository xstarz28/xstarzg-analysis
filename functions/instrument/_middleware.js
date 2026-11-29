// Halaman screener TIDAK lagi publik. Semua request ke /instrument/* (HTML, JS
// pemindai, dan aset di dalamnya) diperiksa di server: hanya Owner, Affiliate,
// atau Member VIP yang masih aktif boleh melihatnya. Keputusan memakai cookie
// sesi HttpOnly (JWT bertanda tangan) + entitlement VIP di D1, bukan localStorage.
import { resolvePrivilegedAccess } from '../lib/auth.js';

const HTML_HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function gatePage(reason) {
  const message = reason === 'server_not_configured'
    ? 'Server belum mengonfigurasi JWT_SECRET, jadi halaman terproteksi ditutup sementara.'
    : (reason === 'unauthenticated'
      ? 'Halaman ini khusus Member VIP dan Owner. Silakan masuk terlebih dahulu.'
      : 'Akun Anda belum memiliki lisensi VIP aktif.');
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex,nofollow" />
<title>Akses Terbatas — XStarZG Instrument</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#020617;color:#e2e8f0;font:15px/1.6 ui-sans-serif,system-ui,"Segoe UI",Roboto,Arial,sans-serif;padding:24px}
  .card{max-width:520px;width:100%;background:#0b1220;border:1px solid #1e2b45;border-radius:16px;padding:26px;text-align:center}
  h1{font-size:19px;margin:0 0 10px;color:#fbbf24}
  p{color:#93a3bd;font-size:13.5px;margin:0 0 18px}
  a{display:inline-block;padding:11px 20px;border-radius:10px;background:linear-gradient(135deg,#38bdf8,#6366f1);color:#03111f;font-weight:800;text-decoration:none;font-size:13px}
  .meta{margin-top:16px;font-size:11.5px;color:#475569}
</style></head><body><div class="card">
  <h1>🔒 XStarZG Instrument — Akses VIP</h1>
  <p>${message}</p>
  <a href="/?gate=instrument">Masuk / Aktifkan VIP</a>
  <div class="meta">Screening live hanya tersedia untuk Member VIP ($29 USDT / 30 hari) dan Owner.</div>
</div></body></html>`;
}

export async function onRequest(context) {
  const access = await resolvePrivilegedAccess(context.request, context.env);
  if (!access.ok) {
    const accept = String(context.request.headers.get('Accept') || '');
    const wantsHtml = context.request.method === 'GET' && (accept.includes('text/html') || accept === '' || accept === '*/*');
    if (wantsHtml) {
      return new Response(gatePage(access.reason), {
        status: access.reason === 'server_not_configured' ? 503 : 403,
        headers: HTML_HEADERS
      });
    }
    return Response.json(
      { ok: false, error: access.reason === 'server_not_configured' ? 'Server auth belum dikonfigurasi' : 'Akses khusus Owner & Member VIP' },
      { status: access.reason === 'server_not_configured' ? 503 : 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const res = await context.next();
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
