// Middleware ringan untuk seluruh rute /api/* — meneruskan request ke handler
// endpoint yang sebenarnya (context.next) lalu menambahkan header keamanan/no-store.
// SEBELUMNYA: stub `return Response.json({ok:true})` menelan SEMUA request API sehingga
// endpoint market/auth/billing tidak pernah tereksekusi (penyebab harga non-crypto mati).
export async function onRequest(context) {
  try {
    const res = await context.next();
    const headers = new Headers(res.headers);
    if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
    if (!headers.has('X-Content-Type-Options')) headers.set('X-Content-Type-Options', 'nosniff');
    /* Rute API yang tidak ada sebelumnya jatuh ke SPA fallback: status 200 dengan
       HTML index.html. Klien yang memanggil endpoint salah ketik lalu gagal
       JSON.parse tanpa pesan jelas. Semua respons HTML di bawah /api/* sekarang
       dinormalisasi menjadi JSON 404. */
    const contentType = String(headers.get('Content-Type') || '').toLowerCase();
    if (contentType.indexOf('text/html') > -1) {
      return Response.json(
        { ok: false, error: 'Unknown API endpoint' },
        { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } }
      );
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  } catch (e) {
    return Response.json({ ok: false, error: 'API middleware: ' + (e && e.message ? e.message : 'error') }, { status: 500 });
  }
}
