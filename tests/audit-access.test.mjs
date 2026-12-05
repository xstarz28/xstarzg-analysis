import test from 'node:test';
import assert from 'node:assert/strict';

import { auditAccess, AUDIT_TOKEN, AUDIT_EXPIRES_AT } from '../functions/lib/auth.js';

function req(method, headers = {}) {
  return new Request('https://xstarzg.test/data/screener.json', { method, headers });
}

test('token audit memberi akses baca via header dan cookie', () => {
  const viaHeader = auditAccess(req('GET', { 'X-Xstarzg-Audit': AUDIT_TOKEN }));
  assert.equal(viaHeader.ok, true);
  const viaCookie = auditAccess(req('GET', { Cookie: 'a=1; xs_audit=' + AUDIT_TOKEN }));
  assert.equal(viaCookie.ok, true);
  assert.equal(viaCookie.user.tier, 'OWNER_VIP');
});

test('token audit tidak boleh menulis (POST/PUT/DELETE)', () => {
  ['POST', 'PUT', 'DELETE', 'PATCH'].forEach((m) => {
    assert.equal(auditAccess(req(m, { 'X-Xstarzg-Audit': AUDIT_TOKEN })), null, m + ' harus ditolak');
  });
});

test('token salah ditolak', () => {
  assert.equal(auditAccess(req('GET', { 'X-Xstarzg-Audit': 'salah' })), null);
  assert.equal(auditAccess(req('GET')), null);
});

test('akses audit kedaluwarsa setelah batas waktu', () => {
  const realNow = Date.now;
  try {
    Date.now = () => AUDIT_EXPIRES_AT + 1000;
    assert.equal(auditAccess(req('GET', { 'X-Xstarzg-Audit': AUDIT_TOKEN })), null);
  } finally {
    Date.now = realNow;
  }
});
