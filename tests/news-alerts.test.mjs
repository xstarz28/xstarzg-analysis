// tests/news-alerts.test.mjs
// Pemilihan news untuk notifikasi HP: hanya dampak HIGH, rilis 0-60 menit lagi,
// mata uang yang ada di katalog, dan belum pernah dikirim.

import assert from 'node:assert';
import test from 'node:test';
import { upcomingNewsToAlert } from '../scripts/market-sentinel.mjs';

const now = Date.parse('2026-12-05T10:00:00Z');
const MIN = 60 * 1000;

function ev(over = {}) {
  return { id: 'TV_1', title: 'US Core CPI m/m', ccy: 'USD', impact: 'HIGH', ts: now + 45 * MIN, ...over };
}

test('event HIGH dalam 1 jam dipilih beserta sisa menitnya', () => {
  const due = upcomingNewsToAlert([ev()], now, {});
  assert.strictEqual(due.length, 1);
  assert.strictEqual(due[0].minutes, 45);
  assert.ok(due[0].key.startsWith('news|'));
});

test('event medium/low, sudah lewat, atau masih >1 jam tidak dikirim', () => {
  const events = [
    ev({ id: 'a', impact: 'MEDIUM' }),
    ev({ id: 'b', impact: 'LOW' }),
    ev({ id: 'c', ts: now - 5 * MIN }),
    ev({ id: 'd', ts: now + 61 * MIN })
  ];
  assert.deepStrictEqual(upcomingNewsToAlert(events, now, {}), []);
});

test('event yang sudah pernah dikirim tidak dikirim ulang', () => {
  const due = upcomingNewsToAlert([ev()], now, { newsNotified: { 'news|TV_1': now - MIN } });
  assert.strictEqual(due.length, 0);
});

test('mata uang di luar katalog (mis. cryptocurrency acak) dilewati', () => {
  assert.strictEqual(upcomingNewsToAlert([ev({ ccy: 'XYZ', id: 'x' })], now, {}).length, 0);
});

test('beberapa event berbeda dalam jendela 1 jam dikirim semuanya', () => {
  const events = [ev({ id: 'usd', ts: now + 20 * MIN }), ev({ id: 'eur', ccy: 'EUR', ts: now + 55 * MIN })];
  const due = upcomingNewsToAlert(events, now, {});
  assert.strictEqual(due.length, 2);
  assert.deepStrictEqual(due.map((d) => d.minutes), [20, 55]);
});
