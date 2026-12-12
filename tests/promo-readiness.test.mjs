import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const R = (p) => fs.readFileSync(path.join(ROOT, '..', p), 'utf8');

test('halaman & skrip screener boleh publik, data berbayar tetap di-gate', () => {
  const mw = R('functions/instrument/_middleware.js');
  assert.ok(mw.includes('const PUBLIC_ASSET = /^\\/instrument'));
  assert.ok(mw.includes('index\\.html$') && mw.includes('screener\\.js$'));
  assert.ok(mw.includes('if (!access.ok && !publicShell)'), 'request non-shell tetap ditolak tanpa VIP');
  assert.ok(mw.includes("headers.set('X-Xstarzg-Access', 'teaser')"));
  const data = R('functions/data/_middleware.js');
  assert.ok(data.includes("new Set(['/data/screener.json', '/data/catalog.json'])"), 'katalog/snapshot tetap berbayar');
});

test('teaser publik hanya 3 instrumen, skor & arah saja', () => {
  const scr = R('public/instrument/screener.js');
  const html = R('public/instrument/index.html');
  assert.ok(scr.includes('TEASER_SYMBOLS'));
  assert.ok(scr.includes("symbol: 'BTC/USDT'") && scr.includes("symbol: 'ETH/USDT'") && scr.includes("symbol: 'SOL/USDT'"));
  assert.ok(scr.includes('function startPublicTeaser()'));
  assert.ok(scr.includes("document.body.classList.add('teaser-mode')"));
  assert.ok(scr.includes('state.publicTeaser = true'));
  assert.ok(!/renderTeaser[\s\S]{0,400}levels/.test(scr), 'teaser tidak membocorkan level entry');
  assert.ok(html.includes('id="teaserCard"') && html.includes('id="tableTeaser"'));
  /* Ajakan VIP tidak lagi berupa spanduk di atas tabel (itu menutupi papan dan
     terlihat seperti bagian hasil scan). Sekarang satu baris di BAWAH baris
     ke-3, hanya untuk pembaca FREE. */
  assert.ok(!html.includes('id="teaserCta"'), 'spanduk VIP besar di atas papan teaser sudah dihapus');
  assert.ok(scr.includes('teaser-unlock') && scr.includes("tx('Aktifkan VIP — $29 USDT / 30 hari ↗'"),
    'info buka semua instrumen tampil di bawah baris ke-3');
  assert.ok(html.includes('class="card vip-only"') && html.includes('class="card dex vip-only"'));
});

test('FAQ publik mencakup login Google, pembayaran manual, dan arti track record', () => {
  const html = R('public/index.html');
  assert.ok(html.includes('Pertanyaan yang Sering Diajukan (FAQ)'));
  assert.ok(html.includes('login hanya lewat Google'), 'menjelaskan tidak ada reset password/verifikasi email');
  assert.ok(html.includes('USDT jaringan BNB Smart Chain (BEP-20)'));
  assert.ok(html.includes('Instrument Screener minta VIP'));
  assert.ok(html.includes('sudah tertutup'), 'performance hanya sinyal tertutup');
});

test('track record publik hanya menghitung sinyal yang sudah ditutup', () => {
  const perf = R('functions/api/market/performance.js');
  assert.ok(perf.includes("channel = 'sentinel' AND status != 'ACTIVE'"));
  assert.ok(perf.includes('under_validation'));
});

test('catatan VWAP/TWAP mengikuti fase pasar dan kelas aset', () => {
  const ga = R('public/js/shared/group-analysis.js');
  assert.ok(ga.includes('vwapPhase'));
  assert.ok(ga.includes("'RALLY'") && ga.includes("'DUMP'"));
  assert.ok(ga.includes('volume sepi'));
  assert.ok(ga.includes("assetClass === 'crypto'") && ga.includes("assetClass === 'forex'") && ga.includes("assetClass === 'stocks'"));
  assert.ok(ga.includes('counted: false'), 'catatan ini tidak mengubah skor');
});

test('skrip audit outcome memberi breakdown dan rekomendasi kalibrasi', () => {
  const fixture = [
    { symbol: 'XAU/USD', tf: 'M5', direction: 'SHORT', status: 'SL_HIT', score: 88, tier: 'PRO', reason: 'SL tersentuh pada candle closed' },
    { symbol: 'BTC/USDT', tf: 'M5', direction: 'LONG', status: 'MISSED', score: 80, tier: 'PRO', reason: 'Target tercapai sebelum order limit terjemput (unfilled)' },
    { symbol: 'EUR/USD', tf: 'M15', direction: 'LONG', status: 'MISSED', score: 76, tier: 'PRO' },
    { symbol: 'ETH/USDT', tf: 'M5', direction: 'SHORT', status: 'TP_HIT', score: 90, tier: 'ELITE' },
    { symbol: 'SOL/USDT', tf: 'M5', direction: 'LONG', status: 'EXPIRED', score: 70, tier: 'PRO' },
    { symbol: 'XAG/USD', tf: 'H1', direction: 'SHORT', status: 'CANCELLED', score: 82, tier: 'PRO' }
  ];
  const file = path.join(os.tmpdir(), 'xs-audit-' + process.pid + '.json');
  fs.writeFileSync(file, JSON.stringify({ outcomes: fixture }));
  const out = execFileSync(process.execPath, [path.join(ROOT, '..', 'scripts', 'audit-outcomes.mjs'), file], { encoding: 'utf8' });
  fs.unlinkSync(file);
  assert.ok(out.includes('AUDIT OUTCOME JURNAL XSTARZG'));
  assert.ok(out.includes('Win rate (terisi)'));
  assert.ok(out.includes('PER TIMEFRAME') && out.includes('PER TIER'));
  assert.ok(out.includes('REKOMENDASI KALIBRASI'));
  assert.ok(out.includes('MISSED'), 'menyorot masalah fill');
});

test('SOP pembayaran tersedia dan memuat langkah verifikasi wajib', () => {
  const sop = R('docs/SOP-PEMBAYARAN-VIP.md');
  assert.ok(sop.includes('BEP-20'));
  assert.ok(sop.includes('BscScan'));
  assert.ok(sop.includes('SLA aktivasi'));
  assert.ok(sop.includes('Jangan pernah meminta seed phrase'));
  assert.ok(sop.includes('Template balasan'));
});
