import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const app = fs.readFileSync('public/app.js', 'utf8');
const indexHtml = fs.readFileSync('public/index.html', 'utf8');
const screener = fs.readFileSync('public/instrument/screener.js', 'utf8');
const screenerHtml = fs.readFileSync('public/instrument/index.html', 'utf8');
const telegramLink = fs.readFileSync('functions/api/notify/telegram-link.js', 'utf8');

test('mode scalping hanya menampilkan TF M1–M15', () => {
  assert.ok(app.includes('isScalpView'), 'syncTfBarForMode harus mengenali mode scalping');
  assert.ok(/isScalpView && \['M1', 'M5', 'M15'\]\.indexOf\(tf\) === -1/.test(app),
    'TF di luar M1–M15 harus disembunyikan saat scalping aktif');
  assert.ok(app.includes('try { syncTfBarForMode(); }'), 'toggle scalping harus menyegarkan bar TF');
});

test('screener punya ruang scalping terpisah dari sniper', () => {
  assert.ok(screenerHtml.includes('id="tabViewScalping"'), 'tab SCALPING harus ada');
  assert.ok(screenerHtml.includes('id="scalpCard"'), 'kartu scalping harus ada');
  assert.ok(screenerHtml.includes('data-view="sniper"'), 'screener utama ditandai SNIPER');
  assert.ok(screener.includes('renderScalpBoard'), 'papan scalping harus dirender dari state memori');
  assert.ok(screener.includes("SCREENER_VIEW_KEY"), 'pilihan tab harus tersimpan per perangkat');
  assert.ok(screener.includes('state.cexRows'), 'data scalping memakai baris yang sudah dipindai (tanpa fetch baru)');
  assert.ok(!/fetch\(.*scalp/i.test(screener), 'papan scalping tidak boleh menambah request');
});

test('owner bisa menyimpan webhook secret dari UI bot', () => {
  assert.ok(indexHtml.includes('id="inpTgWebhookSecret"'), 'input webhook secret harus ada di UI Owner');
  assert.ok(app.includes("webhookSecret: hookVal"), 'nilai secret harus ikut dikirim ke server');
  assert.ok(telegramLink.includes('webhookSecretSet'), 'server harus mengonfirmasi secret tersimpan');
  assert.ok(telegramLink.includes("if (newHookSecret) {"), 'server harus mendaftarkan ulang webhook setelah secret disimpan');
  assert.ok(!telegramLink.includes('Masukkan username bot atau bot token.'),
    'secret saja harus bisa disimpan tanpa mengirim ulang username');
});

test('modal VIP tidak lagi memaksa teks Indonesia', () => {
  assert.ok(!app.includes("'Tingkatkan akun ke VIP Pro untuk membuka bot notifikasi Telegram 24/7"),
    'alasan upgrade dari modal Telegram harus memakai kunci i18n');
  assert.ok(app.includes("T('ui.payReasonDefault'"), 'alasan upgrade harus mengikuti bahasa situs');
});
