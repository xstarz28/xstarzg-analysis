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
  assert.ok(src.includes('function mergeEvents('));
  assert.ok(src.includes('tradingview'));
});

test('panel agenda menampilkan lebih dari 14 kartu dan punya label agenda tanpa bias', () => {
  const app = fs.readFileSync(path.join(process.cwd(), 'public/app.js'), 'utf8');
  assert.ok(app.includes('evs = evs.slice(0, 60);'));
  assert.ok(app.includes("T('ui.newsNoBias'"));
  assert.ok(app.includes('function newsCcyClass('));
  const en = fs.readFileSync(path.join(process.cwd(), 'public/i18n/locales/en.js'), 'utf8');
  const id = fs.readFileSync(path.join(process.cwd(), 'public/i18n/locales/id.js'), 'utf8');
  assert.ok(en.includes('"newsNoBias"'));
  assert.ok(id.includes('"newsNoBias"'));
});

console.log(`\nCALENDAR SUITE: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);

/* --- Sumber kedua (TradingView) + perbaikan zona waktu feed FF --- */
{
  const { parseTv, mergeEvents, ffTimeToUtc, tvUrl } = __testHooks;
  const tvJson = JSON.stringify({ result: [
    { id: '1', title: 'Nonfarm Payrolls', country: 'US', importance: 1, date: '2026-12-04T13:30:00.000Z', forecast: '92', previous: '165', actual: '' },
    { id: '2', title: 'Unemployment Rate', country: 'US', importance: 1, date: '2026-12-04T13:30:00.000Z', forecast: '4.1', previous: '4.1', actual: '' },
    { id: '3', title: 'ECB President Lagarde Speaks', country: 'EU', importance: 0, date: '2026-12-04T15:00:00.000Z', forecast: '', previous: '' }
  ] });
  const tv = parseTv(tvJson);

  test('zona waktu feed FF adalah UTC, bukan ET (NFP "1:30pm" = 13:30 UTC)', () => {
    assert.strictEqual(ffTimeToUtc('12-04-2026', '1:30pm'), Date.UTC(2026, 11, 4, 13, 30));
    assert.strictEqual(ffTimeToUtc('12-04-2026', '8:30am'), Date.UTC(2026, 11, 4, 8, 30));
  });

  test('TradingView diparse: kode negara jadi mata uang, importance jadi impact', () => {
    assert.strictEqual(tv.length, 3);
    const nfp = tv.find((e) => e.title === 'Nonfarm Payrolls');
    assert.strictEqual(nfp.ccy, 'USD');
    assert.strictEqual(nfp.impact, 'HIGH');
    assert.strictEqual(nfp.measurable, true);
    assert.strictEqual(nfp.src, 'TRADINGVIEW');
    assert.ok(nfp.id.startsWith('TV_'));
    const speech = tv.find((e) => /Lagarde/.test(e.title));
    assert.strictEqual(speech.measurable, false, 'tanpa angka -> agenda tanpa arah');
    assert.deepStrictEqual(speech.impacts, []);
  });

  test('dua sumber digabung tanpa menduplikasi rilis yang sama', () => {
    const ffNfp = { id: 'FF_1', title: 'Non-Farm Employment Change', ccy: 'USD', impact: 'HIGH', ts: Date.UTC(2026, 11, 4, 13, 30), forecast: '92K', previous: '165K', actual: '', dirCcy: -1, predDir: -1, measurable: true, impacts: [], src: 'FOREXFACTORY' };
    const merged = mergeEvents([ffNfp, ...tv]);
    const sameTimeUsd = merged.filter((e) => e.ccy === 'USD' && e.ts === Date.UTC(2026, 11, 4, 13, 30));
    assert.strictEqual(sameTimeUsd.length, 2, 'NFP dan Unemployment tetap dua rilis');
    const nfp = sameTimeUsd.find((e) => /payroll|employment/i.test(e.title));
    assert.deepStrictEqual(nfp.sources.sort(), ['FOREXFACTORY', 'TRADINGVIEW']);
  });

  test('URL TradingView memakai rentang hari dan tanpa API key', () => {
    const u = tvUrl(Date.UTC(2026, 11, 4, 12, 0));
    assert.ok(u.startsWith('https://economic-calendar.tradingview.com/events?from=2026-12-03'));
    assert.ok(!/apikey|token/i.test(u));
  });
}

console.log(`\nCALENDAR SUITE (lanjutan): ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);

/* TradingView membalas 403 tanpa Origin/Referer (diverifikasi dengan curl), jadi
   jalur fetch-nya wajib mengirim header tersebut. */
test('permintaan TradingView mengirim Origin/Referer', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'functions/api/news/calendar.js'), 'utf8');
  assert.ok(src.includes('async function fetchTv('));
  assert.ok(src.includes("Origin: 'https://www.tradingview.com'"));
  assert.ok(src.includes("Referer: 'https://www.tradingview.com/'"));
  assert.ok(/fetchFirstOk\(FF_URLS/.test(src), 'FF tetap sumber utama');
});
