/* Kode akses OWNER SEMENTARA.
   ----------------------------------------------------------------------------
   Yang disimpan di repo HANYA hash SHA-256 + waktu kedaluwarsa; kode aslinya
   tidak pernah ditulis ke file mana pun. Entri aktif saat ini:
     id: chart-audit-2026-12-14 - pemeriksaan kerapatan & kesehatan chart untuk
         SEMUA instrumen (permintaan G, 14 Des 2026), berlaku 30 hari.

   Kode ini mati sendiri setelah expiresAt DAN bisa dicabut kapan saja dengan cara
   menghapus entrinya. Sejak v2026.126 pencabutan benar-benar berlaku: sesi yang
   sudah terbit membawa penanda tempCodeId, dan setiap pemeriksaan sesi
   (/api/auth/me, /api/auth/owner-verify, resolvePrivilegedAccess) mengecek ulang
   entri di file ini - entri hilang atau kedaluwarsa = sesi langsung ditolak,
   tidak menunggu JWT kedaluwarsa (dulu JWT 30 hari tetap sah setelah entri
   dihapus, jadi "revoke" tidak nyata).
   Revoke darurat tanpa deploy: pasang env OWNER_TEMP_REVOKED=<id>[,<id>].
   Tanpa entri aktif, /api/auth/owner kembali fail-closed seperti semula. */
export const TEMP_OWNER_CODES = [
  {
    id: 'chart-audit-2026-12-14',
    sha256: '6e74ca2e9f898744222d658cccae42d7feb1dc857ca53197570b7b4d86d9ac48',
    expiresAt: Date.parse('2027-01-13T07:00:00Z')
  }
];

// Id yang dimatikan lewat environment (kill-switch tanpa perlu deploy ulang).
export function revokedTempOwnerIds(env) {
  const raw = String((env && env.OWNER_TEMP_REVOKED) || '');
  return raw.split(',').map((v) => v.trim()).filter(Boolean);
}

// Cari entri berdasarkan id; entri kedaluwarsa tidak pernah dianggap hidup.
export function tempOwnerCodeById(id, now = Date.now(), codes = TEMP_OWNER_CODES) {
  const wanted = String(id || '');
  if (!wanted) return null;
  for (const entry of codes) {
    if (!entry || !entry.id || String(entry.id) !== wanted) continue;
    if (Number(entry.expiresAt) && now > Number(entry.expiresAt)) return null;
    return entry;
  }
  return null;
}

/* Sesi akses sementara hanya hidup bila entrinya masih ADA dan belum kedaluwarsa.
   Dipakai semua titik pemeriksaan sesi supaya mencabut akses = cukup menghapus
   satu entri di TEMP_OWNER_CODES (atau menambah id ke OWNER_TEMP_REVOKED). */
export function isTempOwnerSessionAlive(payload, now = Date.now(), env = null, codes = TEMP_OWNER_CODES) {
  const id = payload && payload.tempCodeId ? String(payload.tempCodeId) : '';
  if (!id) return false;
  if (revokedTempOwnerIds(env).indexOf(id) !== -1) return false;
  return !!tempOwnerCodeById(id, now, codes);
}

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
