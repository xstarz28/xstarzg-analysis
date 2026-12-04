// tests/calendar-completeness.test.mjs
// Kalender ekonomi harus LENGKAP seperti feed Forex Factory: event tanpa angka
// prakiraan (pidato, rapat, lelang, hari libur) tetap tampil sebagai agenda —
// tanpa arah yang ditebak — dan agenda hari ini tidak terpotong di panel.

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { __testHooks } from '../functions/api/news/calendar.js';

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}\n`, err);
    failed++;
  }
}

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<weeklyevents>
  <event>
    <title>Non-Farm Employment Change</title>
    <country>USD</country>
    <date><![CDATA[12-04-2026]]></date>
    <time><![CDATA[8:30am]]></time>
    <impact><![CDATA[High]]></impact>
    <forecast><![CDATA[175K]]></forecast>
    <previous><![CDATA[120K]]></previous>
    <actual />
  </event>
  <event>
    <title>OPEC Meetings</title>
    <country>All</country>
    <date><![CDATA[12-04-2026]]></date>
    <time><![CDATA[10:15am]]></time>
    <impact><![CDATA[Medium]]></impact>
    <forecast />
    <previous />
    <actual />
  </event>
  <event>
    <title>German Buba President Nagel Speaks</title>
    <country>EUR</country>
    <date><![CDATA[12-04-2026]]></date>
    <time><![CDATA[All Day]]></time>
    <impact><![CDATA[Low]]></impact>
    <forecast />
    <previous />
    <actual />
  </event>
  <event>
    <title>Non-Farm Employment Change</title>
    <country>USD</country>
    <date><![CDATA[12-04-2026]]></date>
    <time><![CDATA[8:30am]]></time>
    <impact><![CDATA[High]]></impact>
    <forecast><![CDATA[175K]]></forecast>
    <previous><![CDATA[120K]]></previous>
    <actual />
  </event>
</weeklyevents>`;

const events = __testHooks.parseFx(XML);

console.log('=== CALENDAR COMPLETENESS TESTS ===\n');

test('event tanpa angka prakiraan tetap masuk kalender (tidak dibuang)', () => {
  const titles = events.map((e) => e.title);
  assert.ok(titles.includes('OPEC Meetings'), 'rapat OPEC harus ada');
  assert.ok(titles.includes('German Buba President Nagel Speaks'), 'pidato bank sentral harus ada');
  assert.strictEqual(events.length, 4, 'termasuk duplikat mentah sebelum dedupe');
});

test('event tanpa prakiraan tidak diberi arah atau chip dampak karangan', () => {
  for (const ev of events.filter((e) => e.measurable === false)) {
    assert.strictEqual(ev.dirCcy, 0, 'arah tidak boleh ditebak');
    assert.deepStrictEqual(ev.impacts, [], 'tidak boleh ada chip dampak karangan');
    assert.strictEqual(ev.outcomeStatus, 'NO_FORECAST');
  }
});

test('event dengan prakiraan tetap diukur arahnya dan punya dampak', () => {
  const nfp = events.find((e) => e.title === 'Non-Farm Employment Change');
  assert.strictEqual(nfp.measurable, true);
  assert.strictEqual(nfp.dirCcy, 1, 'prakiraan naik vs sebelumnya = arah positif');
  assert.ok(nfp.impacts.length > 0, 'chip dampak instrumen dihitung');
  assert.match(nfp.date, /^2026-12-04T/);
});

test('waktu "All Day" tidak membuat event hilang', () => {
  const nagel = events.find((e) => e.title === 'German Buba President Nagel Speaks');
  assert.ok(Number.isFinite(nagel.ts) && nagel.ts > 0);
});

test('sumber kalender tidak lagi membuang event tanpa prakiraan', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'functions/api/news/calendar.js'), 'utf8');
  assert.ok(!src.includes('if (dir === 0) continue;'));
  assert.ok(src.includes('const measurable = dir !== 0;'));
  assert.ok(src.includes('seenEvent'));
});

test('panel agenda menampilkan lebih dari 14 kartu dan punya label agenda tanpa bias', () => {
  const app = fs.readFileSync(path.join(process.cwd(), 'public/app.js'), 'utf8');
  assert.ok(app.includes('evs = evs.slice(0, 30);'));
  assert.ok(app.includes("T('ui.newsNoBias'"));
  assert.ok(app.includes('function newsCcyClass('));
  const en = fs.readFileSync(path.join(process.cwd(), 'public/i18n/locales/en.js'), 'utf8');
  const id = fs.readFileSync(path.join(process.cwd(), 'public/i18n/locales/id.js'), 'utf8');
  assert.ok(en.includes('"newsNoBias"'));
  assert.ok(id.includes('"newsNoBias"'));
});

console.log(`\nCALENDAR SUITE: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
