import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePrivilegedAccess, signJwt, SESSION_COOKIE, sessionCookie } from '../functions/lib/auth.js';

const OWNER = 'sevenfoldarmy2822@gmail.com';
const SECRET = 'uji-secret-server-2026';

function requestWithToken(token) {
  return new Request('https://xstarzganalysis.pages.dev/instrument/', {
    headers: token ? { Cookie: `${SESSION_COOKIE}=${encodeURIComponent(token)}` } : {}
  });
}

function fakeDb(vipUntilByEmail = {}) {
  return {
    prepare() {
      return {
        bind(email) {
          return { first: async () => ({ vip_until: vipUntilByEmail[email] || 0 }) };
        }
      };
    }
  };
}

test('akses /instrument/: tanpa JWT_SECRET server fail-closed', async () => {
  const res = await resolvePrivilegedAccess(requestWithToken('apa.saja.token'), { DB: fakeDb() });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'server_not_configured');
});

test('akses /instrument/: tanpa sesi ditolak', async () => {
  const res = await resolvePrivilegedAccess(requestWithToken(''), { JWT_SECRET: SECRET, DB: fakeDb() });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'unauthenticated');
});

test('akses /instrument/: token owner yang ditandatangani secret publik lama ditolak', async () => {
  // Token ini dibuat dengan nilai default yang tertulis di repo publik — celah yang
  // ditutup: otorisasi memakai env.JWT_SECRET, bukan default tersebut.
  const forged = await signJwt({ email: OWNER, tier: 'OWNER_VIP', role: 'owner' }, 'xstarzg-2026-quant-secret');
  const res = await resolvePrivilegedAccess(requestWithToken(forged), { JWT_SECRET: SECRET, DB: fakeDb() });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'invalid_session');
});

test('akses /instrument/: akun FREE ditolak', async () => {
  const token = await signJwt({ email: 'gratis@gmail.com', tier: 'FREE' }, SECRET);
  const res = await resolvePrivilegedAccess(requestWithToken(token), { JWT_SECRET: SECRET, DB: fakeDb() });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'forbidden');
});

test('akses /instrument/: owner lolos walau tier di token sudah basi', async () => {
  const token = await signJwt({ email: OWNER, tier: 'FREE' }, SECRET);
  const res = await resolvePrivilegedAccess(requestWithToken(token), { JWT_SECRET: SECRET, DB: fakeDb() });
  assert.equal(res.ok, true);
  assert.equal(res.user.email, OWNER);
});

test('akses /instrument/: VIP aktif dari D1 lolos, VIP kedaluwarsa ditolak', async () => {
  const active = await signJwt({ email: 'vip@gmail.com', tier: 'FREE' }, SECRET);
  const okRes = await resolvePrivilegedAccess(requestWithToken(active), {
    JWT_SECRET: SECRET,
    DB: fakeDb({ 'vip@gmail.com': Date.now() + 86400000 })
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.user.tier, 'VIP');

  const expired = await signJwt({ email: 'lama@gmail.com', tier: 'VIP', vipUntil: Date.now() - 1000 }, SECRET);
  const noRes = await resolvePrivilegedAccess(requestWithToken(expired), {
    JWT_SECRET: SECRET,
    DB: fakeDb({ 'lama@gmail.com': Date.now() - 1000 })
  });
  assert.equal(noRes.ok, false);
  assert.equal(noRes.reason, 'forbidden');
});

test('cookie sesi bersifat HttpOnly, Secure, dan SameSite=Lax', () => {
  const cookie = sessionCookie('abc.def.ghi');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /^xs_session=/);
});
