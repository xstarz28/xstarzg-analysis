// tests/owner-access.test.mjs
// Verifikasi login OWNER tertutup rapat: kode akses utama hanya dari environment.
// Satu-satunya pengecualian adalah kode SEMENTARA berbatas waktu yang disimpan
// sebagai hash (bukan kode mentah) dan mati sendiri — diuji di bawah.

import assert from 'node:assert';
import { createHash } from 'node:crypto';
import { onRequestPost } from '../functions/api/auth/owner.js';
import { verifyJwt, OWNER_EMAILS } from '../functions/lib/auth.js';
import { matchTempOwnerCode, TEMP_OWNER_CODES } from '../functions/lib/owner-temp.js';

let passed = 0;
let failed = 0;

async function chk(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}\n`, err);
    failed++;
  }
}

function ownerRequest(body, ip) {
  return new Request('https://xstarzg.example/api/auth/owner', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify(body)
  });
}

console.log('=== RUNNING OWNER ACCESS SECURITY TESTS ===\n');

await chk('tanpa OWNER_ACCESS_CODE kode sembarang ditolak (fail-closed, bukan kode default)', async () => {
  const res = await onRequestPost({ request: ownerRequest({ email: OWNER_EMAILS[0], code: 'Unbound28a7x' }, '10.0.0.1'), env: {} });
  assert.notStrictEqual(res.status, 200, 'kode lama tidak boleh diterima');
  const data = await res.json();
  assert.strictEqual(data.ok, false);
  // 503 = tidak ada kode aktif / JWT_SECRET belum dipasang; 401 = kode salah.
  assert.ok(res.status === 503 || res.status === 401, 'status tak terduga: ' + res.status);
  assert.ok(data.error && typeof data.error === 'string');
});

await chk('kode sementara hanya tersimpan sebagai hash dan tidak memuat kode mentah', async () => {
  assert.ok(TEMP_OWNER_CODES.length >= 1, 'entri kode sementara harus ada saat pengujian pasar');
  TEMP_OWNER_CODES.forEach((e) => {
    assert.match(e.sha256, /^[a-f0-9]{64}$/);
    assert.ok(Number(e.expiresAt) > Date.parse('2026-12-06T00:00:00Z'), 'harus punya tanggal kedaluwarsa');
  });
  assert.ok(!JSON.stringify(TEMP_OWNER_CODES).includes('XSZG-'), 'kode mentah tidak boleh tertulis di repo');
});

await chk('kode sementara berlaku sebelum kedaluwarsa dan mati sesudahnya', async () => {
  const secret = 'KODE-UJI-SEMENTARA-123';
  const hash = createHash('sha256').update('\u0000' + secret).digest('hex');
  const codes = [{ id: 'test', sha256: hash, expiresAt: Date.parse('2026-12-09T00:00:00Z') }];
  assert.ok(await matchTempOwnerCode(secret, Date.parse('2026-12-07T09:00:00Z'), codes));
  assert.strictEqual(await matchTempOwnerCode(secret, Date.parse('2026-12-09T00:00:01Z'), codes), null);
  assert.strictEqual(await matchTempOwnerCode('KODE-SALAH', Date.parse('2026-12-07T09:00:00Z'), codes), null);
});

await chk('kode default lama tidak lagi diterima saat env terpasang', async () => {
  const env = { OWNER_ACCESS_CODE: 'KodeBaruYangPanjang1234567890', JWT_SECRET: 'jwt_secret_test' };
  const res = await onRequestPost({ request: ownerRequest({ email: OWNER_EMAILS[0], code: 'Unbound28a7x' }, '10.0.0.2'), env });
  assert.strictEqual(res.status, 401);
});

await chk('email non-owner ditolak walau kode benar', async () => {
  const env = { OWNER_ACCESS_CODE: 'KodeBaruYangPanjang1234567890', JWT_SECRET: 'jwt_secret_test' };
  const res = await onRequestPost({ request: ownerRequest({ email: 'bukan.owner@gmail.com', code: env.OWNER_ACCESS_CODE }, '10.0.0.3'), env });
  assert.strictEqual(res.status, 401);
});

await chk('kode benar dari environment menerbitkan token OWNER_VIP yang sah', async () => {
  const env = { OWNER_ACCESS_CODE: 'KodeBaruYangPanjang1234567890', JWT_SECRET: 'jwt_secret_test' };
  const res = await onRequestPost({ request: ownerRequest({ email: OWNER_EMAILS[0].toUpperCase(), code: env.OWNER_ACCESS_CODE }, '10.0.0.4'), env });
  assert.strictEqual(res.status, 200);
  const data = await res.json();
  assert.strictEqual(data.ok, true);
  assert.strictEqual(data.user.tier, 'OWNER_VIP');
  const payload = await verifyJwt(data.token, env.JWT_SECRET);
  assert.ok(payload);
  assert.strictEqual(payload.tier, 'OWNER_VIP');
  assert.strictEqual(payload.email, OWNER_EMAILS[0]);
});

await chk('sumber kode tidak lagi memuat kode default lama', async () => {
  const fs = await import('fs');
  const src = fs.readFileSync(new URL('../functions/api/auth/owner.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('Unbound28a7x'));
  assert.ok(src.includes('env.OWNER_ACCESS_CODE'));
});

console.log(`\nOWNER ACCESS SUITE: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
