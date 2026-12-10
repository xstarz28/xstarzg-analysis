import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../public/i18n/locales/en.js';
import id from '../public/i18n/locales/id.js';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

function readPath(dict, path) {
  return path.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), dict);
}

const ATTRS = ['data-i18n', 'data-i18n-title', 'data-i18n-ph'];
const keys = new Set();
for (const attr of ATTRS) {
  for (const m of html.matchAll(new RegExp(attr + '="([^"]+)"', 'g'))) keys.add(m[1]);
}

test('setiap kunci terjemahan di index.html ada di kamus Indonesia dan Inggris', () => {
  const missingEn = [...keys].filter((k) => readPath(en, k) === undefined);
  const missingId = [...keys].filter((k) => readPath(id, k) === undefined);
  assert.deepEqual(missingEn, [], 'tanpa entri Inggris: ' + missingEn.join(', '));
  assert.deepEqual(missingId, [], 'tanpa entri Indonesia: ' + missingId.join(', '));
});

test('kalimat pembayaran punya versi Inggris dan Indonesia', () => {
  assert.ok(/By paying, you agree/.test(readPath(en, 'ui.payConsent') || ''), 'persetujuan pembayaran berbahasa Inggris');
  assert.ok(/Dengan membayar/.test(readPath(id, 'ui.payConsent') || ''), 'persetujuan pembayaran berbahasa Indonesia');
});
