// Tes alarm harga (level) yang dipantau bot cloud 24/7.
// Fokus: id alarm level tidak bertabrakan, sentinel hanya berbunyi saat level
// BENAR-BENAR dilewati, dan pembacaan pertama tidak memicu notifikasi retroaktif
// (penyebab "notif baru muncul saat xstarzg dibuka").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { __testHooks } from '../functions/api/market/price-alarms.js';
import { processAlarm } from '../scripts/market-sentinel.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const appSrc = readFileSync(resolve(HERE, '../public/app.js'), 'utf8');

function candlesAt(price) {
  return [{ time: Math.floor(Date.now() / 1000), open: price, high: price, low: price, close: price, volume: 1 }];
}

test('id alarm level memuat harganya dan tidak menabrak alarm lonceng lama', () => {
  const base = __testHooks.alarmId('a@b.c', 'gbp/usd', 'H1');
  const l1 = __testHooks.alarmId('a@b.c', 'GBP/USD', 'H1', 'level', 1.2655);
  const l2 = __testHooks.alarmId('a@b.c', 'GBP/USD', 'H1', 'level', 1.27);
  assert.equal(base, 'alarm:a@b.c:GBP/USD|H1');
  assert.equal(l1, 'alarm:a@b.c:GBP/USD|H1|L1.2655');
  assert.notEqual(l1, l2);
  // Alarm sentuh entry punya id sendiri agar bisa hidup bersama alarm sinyal.
  assert.equal(__testHooks.alarmId('a@b.c', 'GBP/USD', 'H1', 'touch'), 'alarm:a@b.c:GBP/USD|H1|T');
});

test('sentinel: pembacaan pertama hanya jadi patokan, tidak berbunyi', async () => {
  const sent = [];
  const cache = { alarms: { 'alarm:a@b.c:GBP/USD|H1|L1.2655': { kind: 'level', price: 1.2655 } } };
  const inst = { sym: 'GBP/USD', tf: 'H1' };
  await processAlarm(inst, candlesAt(1.27), null, cache, 'alarm:a@b.c:GBP/USD|H1|L1.2655', cache.alarms['alarm:a@b.c:GBP/USD|H1|L1.2655'], async (msg) => { sent.push(msg); return true; });
  assert.equal(sent.length, 0);
  assert.equal(cache.alarmRefs['alarm:a@b.c:GBP/USD|H1|L1.2655'], 1.27);
});

test('sentinel: notifikasi hanya saat harga melewati level, sekali saja', async () => {
  const sent = [];
  const key = 'alarm:a@b.c:GBP/USD|H1|L1.2655';
  const alarm = { kind: 'level', price: 1.2655 };
  const cache = { alarms: { [key]: alarm }, alarmRefs: { [key]: 1.28 } };
  const inst = { sym: 'GBP/USD', tf: 'H1' };
  const send = async (msg, variants) => { sent.push({ msg, variants }); return true; };

  // Masih di atas level: belum ada lintasan.
  await processAlarm(inst, candlesAt(1.2750), null, cache, key, alarm, send);
  assert.equal(sent.length, 0);

  // Turun menembus level: satu notifikasi, dua bahasa.
  await processAlarm(inst, candlesAt(1.2600), null, cache, key, alarm, send);
  assert.equal(sent.length, 1);
  assert.match(sent[0].msg, /ALARM HARGA 24\/7/);
  assert.match(sent[0].msg, /GBP\/USD/);
  assert.match(sent[0].variants.en, /24\/7 PRICE ALARM/);
  assert.equal(cache.alarms[key], undefined, 'alarm yang sudah berbunyi dilepas dari cache');

  // Panggilan berikutnya tidak mengulang notifikasi.
  await processAlarm(inst, candlesAt(1.2500), null, cache, key, alarm, send);
  assert.equal(sent.length, 1);
});

test('sentinel: alarm level tidak butuh analisis sinyal untuk berbunyi', async () => {
  const sent = [];
  const key = 'alarm:a@b.c:BTC/USDT|M5|L43000';
  const alarm = { kind: 'level', price: 43000 };
  const cache = { alarms: { [key]: alarm }, alarmRefs: { [key]: 44000 } };
  await processAlarm({ sym: 'BTC/USDT', tf: 'M5' }, candlesAt(42900), { error: 'engine down' }, cache, key, alarm, async (m) => { sent.push(m); return true; });
  assert.equal(sent.length, 1);
});

test('sentinel: sentuhan entry terdeteksi dari range bar, bukan hanya harga close', async () => {
  const sent = [];
  const key = 'alarm:a@b.c:BTC/USDT|M5|T';
  const alarm = { kind: 'touch', entry: 43000 };
  const cache = { alarms: { [key]: alarm } };
  const candles = [{ time: 1, open: 44000, high: 44500, low: 42800, close: 44100, volume: 1 }];
  await processAlarm({ sym: 'BTC/USDT', tf: 'M5' }, candles, { levels: { entry: 43000 } }, cache, key, alarm, async (m) => { sent.push(m); return true; });
  assert.equal(sent.length, 1, 'bar yang menyentuh entry harus memicu notifikasi walau close jauh');
  assert.match(sent[0], /ALARM ENTRY TERSENTUH/);
});

test('klien: alarm level disinkronkan ke cloud dan tidak mengirim Telegram ganda', () => {
  assert.match(appSrc, /function paCloudSync\(alarm, action\)/);
  assert.match(appSrc, /kind: 'level'/);
  assert.match(appSrc, /paCloudSync\(alarm, 'save'\)/);
  assert.match(appSrc, /paCloudSync\(target, 'remove'\)/);
  assert.match(appSrc, /if \(!alarm\.cloud\) \{ try \{ sendTelegramAlert\(tg\); \} catch \(e\) \{\} \}/);
  // Alarm lonceng menyimpan 'touch' ke cloud supaya sentuhan entry juga terkirim
  // tanpa dashboard terbuka.
  assert.match(appSrc, /send\('touch'\)/);
  // Saat halaman dibuka, patokan harga lama dibuang agar tidak ada trigger retroaktif.
  assert.match(appSrc, /if \(a\.status === 'ACTIVE'\) a\.refPrice = null;/);
});
