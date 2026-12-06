/* Kode akses OWNER SEMENTARA (uji pasar nyata, Senin 7 Des 2026).
   ----------------------------------------------------------------------------
   Yang disimpan di repo HANYA hash SHA-256 + waktu kedaluwarsa; kode aslinya
   tidak pernah ditulis ke file mana pun. Kode ini mati sendiri setelah
   expiresAt, dan entri di bawah WAJIB dihapus setelah pengujian selesai.

   Kenapa ada: OWNER_ACCESS_CODE hanya bisa dipasang lewat dashboard Cloudflare,
   yang tidak bisa dijangkau dari sesi kerja ini. Kode sementara ini memberi
   jalur login owner yang bisa dicabut: cukup hapus satu entri di bawah, atau
   biarkan lewat tanggal kedaluwarsa. Tanpa entri aktif, /api/auth/owner
   kembali fail-closed seperti sebelumnya. */
export const TEMP_OWNER_CODES = [
  {
    id: 'market-open-2026-12-07',
    sha256: '39782cb6ba41cbf76c7763fd5287d56beb4d58b19a90fb6ccf4376f3331abed0',
    expiresAt: Date.parse('2026-12-09T00:00:00Z')
  }
];

const NUL = '\u0000';

// Perbandingan waktu-konstan terhadap hash; kode mentah tidak pernah disimpan.
export async function matchTempOwnerCode(code, now = Date.now(), codes = TEMP_OWNER_CODES) {
  const candidate = String(code || '');
  if (!candidate) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(NUL + candidate));
  const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  for (const entry of codes) {
    if (!entry || !entry.sha256) continue;
    if (Number(entry.expiresAt) && now > Number(entry.expiresAt)) continue;
    if (entry.sha256.length !== hex.length) continue;
    let diff = 0;
    for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ entry.sha256.charCodeAt(i);
    if (diff === 0) return entry;
  }
  return null;
}

// Status untuk health check & audit: kode mana yang masih hidup, tanpa membocorkan nilainya.
export function activeTempOwnerCodes(now = Date.now()) {
  return TEMP_OWNER_CODES.filter((e) => e && (!Number(e.expiresAt) || now <= Number(e.expiresAt)));
}
