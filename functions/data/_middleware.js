// Data screener (katalog instrumen + snapshot TradFi) adalah bagian dari fitur
// berbayar. Gate di server supaya tidak bisa diambil langsung lewat URL,
// walau halaman /instrument/ sudah dilindungi.
import { resolvePrivilegedAccess } from '../lib/auth.js';

const PROTECTED = new Set(['/data/screener.json', '/data/catalog.json']);

export async function onRequest(context) {
  const path = new URL(context.request.url).pathname;
  if (!PROTECTED.has(path)) return context.next();
  const access = await resolvePrivilegedAccess(context.request, context.env);
  if (!access.ok) {
    return Response.json(
      { ok: false, error: access.reason === 'server_not_configured' ? 'Server auth belum dikonfigurasi' : 'Akses khusus Owner & Member VIP' },
      { status: access.reason === 'server_not_configured' ? 503 : 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const res = await context.next();
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
