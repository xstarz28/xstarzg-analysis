// tests/news-alerts.test.mjs
// Pemilihan news untuk notifikasi HP: SEMUA tingkat dampak (HIGH/MEDIUM/LOW),
// rilis 0-90 menit lagi, mata uang yang ada di katalog, dan belum pernah dikirim.
// Jendela 90 menit (bukan 60) memastikan agenda yang tampil di panel bertuliskan
// "1 jam lagi" sudah lebih dulu punya notifikasi di HP, bukan sunyi sampai lewat.
// Filter HIGH-only dulu membuat agenda LOW/MEDIUM yang tampil di panel (mis.
// Foreign Exchange Reserves, Consumer Confidence) lewat tanpa notifikasi apa pun.

import assert from 'node:assert';
import fs from 'node:fs';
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

test('event MEDIUM dan LOW dalam 1 jam tetap dikirim, lengkap dengan dampaknya', () => {
  const due = upcomingNewsToAlert([ev({ id: 'a', impact: 'MEDIUM' }), ev({ id: 'b', impact: 'LOW' })], now, {});
  assert.deepStrictEqual(due.map((d) => d.impact), ['MEDIUM', 'LOW']);
});

test('event yang sudah lewat atau masih >90 menit tidak dikirim', () => {
  const events = [ev({ id: 'c', ts: now - 5 * MIN }), ev({ id: 'd', ts: now + 91 * MIN })];
  assert.deepStrictEqual(upcomingNewsToAlert(events, now, {}), []);
});

test('event "1 jam lagi" sudah masuk jendela pengingat', () => {
  const due = upcomingNewsToAlert([ev({ ts: now + 75 * MIN })], now, {});
  assert.strictEqual(due.length, 1);
  assert.strictEqual(due[0].minutes, 75);
});

test('event yang sudah pernah dikirim tidak dikirim ulang', () => {
  const due = upcomingNewsToAlert([ev()], now, { newsNotified: { 'news|TV_1': now - MIN } });
  assert.strictEqual(due.length, 0);
});

test('mata uang di luar katalog tetap dikirim (panel dan HP harus sama)', () => {
  /* Kasus nyata: event MY Industrial Production tampil di panel 47 menit lagi,
     tetapi tidak pernah masuk notifikasi karena filternya hanya mata uang katalog. */
  const due = upcomingNewsToAlert([ev({ ccy: 'MY', id: 'x', title: 'Industrial Production YoY' })], now, {});
  assert.strictEqual(due.length, 1);
  assert.strictEqual(due[0].event.ccy, 'MY');
});

test('klik notifikasi membuka panel terkait, bukan selalu dashboard trader', () => {
  const app = fs.readFileSync('public/app.js', 'utf8');
  assert.ok(app.includes("deepMode === 'news'"), 'mode news dari URL harus diterapkan');
  assert.ok(app.includes("deepMode === 'journal'"), 'mode jurnal dari URL harus diterapkan');
  const sentinel = fs.readFileSync('scripts/market-sentinel.mjs', 'utf8');
  assert.ok(sentinel.includes("url: '/?mode=news'"), 'notifikasi news menuju kalender');
  assert.ok(sentinel.includes("url: '/?symbol=' + encodeURIComponent(sym)"), 'notifikasi sinyal menuju instrumen');
  /* News HANYA lewat Web Push (APK/HP). Telegram tidak dipakai untuk news. */
  assert.ok(sentinel.includes('const delivered = !!(result && result.ok);'),
    'news dianggap terkirim hanya bila push berhasil');
  assert.ok(!sentinel.includes("scope: 'news'"),
    'news tidak dikirim ke Telegram');
  assert.ok(!sentinel.includes('payload.skipPush !== true'),
    'pesan Telegram tidak boleh menyalin dirinya ke Web Push');
});

test('beberapa event berbeda dalam jendela pengingat dikirim semuanya', () => {
  const events = [ev({ id: 'usd', ts: now + 20 * MIN }), ev({ id: 'eur', ccy: 'EUR', ts: now + 55 * MIN })];
  const due = upcomingNewsToAlert(events, now, {});
  assert.strictEqual(due.length, 2);
  assert.deepStrictEqual(due.map((d) => d.minutes), [20, 55]);
});
