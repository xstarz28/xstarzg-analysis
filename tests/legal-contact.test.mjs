// tests/legal-contact.test.mjs
// Halaman legal memakai kontak publik khusus XStarZG, bukan email login owner.

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

test('email publik di halaman legal memakai alamat khusus XStarZG', () => {
  const legal = read('public', 'legal', 'legal.js');
  assert.ok(legal.includes("email: 'xstarzganalysis@gmail.com'"), 'email kontak resmi');
  assert.ok(legal.includes('https://instagram.com/xstarzganalysis'), 'Instagram resmi');
  assert.ok(!/sevenfold|gilfanputra/i.test(legal), 'email login owner tidak boleh tampil');
});

test('bundle publik tidak membocorkan email login owner', () => {
  for (const file of ['app.js', 'index.html', path.join('js', 'components', 'auth-billing-modal.js')]) {
    const text = read('public', file);
    assert.ok(!/sevenfold|gilfanputra/i.test(text), `${file} bersih dari email owner`);
  }
});

test('label legal tampil di bagian atas dashboard dan tetap ada di footer', () => {
  const html = read('public', 'index.html');
  const topbar = html.slice(html.indexOf('<header class="topbar">'), html.indexOf('</header>'));
  assert.ok(topbar.includes('id="btnTopLegal"') && topbar.includes('href="/legal/"'), 'badge legal di topbar');
  assert.ok(topbar.includes('data-i18n="page.footerLegal"'), 'label legal mengikuti bahasa');
  assert.ok(html.includes('class="risk-disclaimer-bar"'), 'pernyataan risiko tetap di bawah');
});

test('kolom bot resmi hanya diisi untuk Owner, bukan VIP', () => {
  const app = fs.readFileSync('public/app.js', 'utf8');
  assert.ok(app.includes('if (isOwner && d.botUsername && inpOwnerBotUser'), 'prefill bot resmi harus owner-only');
  assert.ok(app.includes("boxOwnerBot.classList.toggle('hidden', !isOwner)"), 'kotak bot resmi tersembunyi untuk non-owner');
});
