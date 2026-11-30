import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

test('halaman legal lengkap dan bisa diakses dari seluruh situs', () => {
  const html = read('public/legal/index.html');
  const js = read('public/legal/legal.js');
  ['terms', 'privacy', 'refund', 'risk', 'contact'].forEach((id) => {
    assert.match(html, new RegExp(`id="legal-${id}"`), `bagian ${id} harus ada`);
  });
  // Dua bahasa harus berisi kelima bagian yang sama.
  ['id', 'en'].forEach((lang) => {
    const block = js.split(`    ${lang}: {`)[1] || '';
    ['terms', 'privacy', 'refund', 'risk', 'contact', 'note'].forEach((key) => {
      assert.match(block, new RegExp(`${key}: \\[`), `bagian ${key} pada bahasa ${lang} harus ada`);
    });
  });
  assert.match(html, /noindex|canonical/);
  assert.match(read('public/sitemap.xml'), /\/legal\//);
  ['public/funding/index.html', 'public/risk/index.html', 'public/fundamentals/index.html'].forEach((page) => {
    assert.match(read(page), /href="\/legal\//, `${page} harus menautkan halaman legal`);
  });
});

test('alur pembayaran menampilkan syarat, pengembalian dana, dan risiko', () => {
  const html = read('public/index.html');
  assert.match(html, /href="\/legal\/#terms"/);
  assert.match(html, /href="\/legal\/#refund"/);
  assert.match(html, /href="\/legal\/#risk"/);
  assert.match(html, /3 hari sejak pembayaran terverifikasi/);
  // Harga di markup dan di server harus sama.
  const markupPrice = Number((html.match(/id="vipPriceLabel"[^>]*>\$([0-9.]+)/) || [])[1]);
  const serverPrice = Number((read('functions/lib/auth.js').match(/VIP_PRICE_USDT\s*=\s*([0-9.]+)/) || [])[1]);
  assert.equal(markupPrice, serverPrice, 'harga di UI harus sama dengan harga faktur server');
});

test('health check melaporkan kesiapan tanpa membocorkan rahasia', async () => {
  const mod = await import('../functions/api/health.js');
  const env = {
    DB: null,
    JWT_SECRET: 'super-rahasia-jwt',
    GOOGLE_CLIENT_ID: 'client-id-public',
    TELEGRAM_BOT_TOKEN: '123:token-rahasia'
  };
  const res = await mod.onRequestGet({ env });
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.ready, false, 'tanpa DB situs belum siap');
  assert.ok(body.missing.includes('DB'));
  assert.equal(body.checks.db, 'missing');
  assert.equal(body.checks.jwt, 'configured');
  const raw = JSON.stringify(body);
  assert.doesNotMatch(raw, /super-rahasia-jwt/);
  assert.doesNotMatch(raw, /token-rahasia/);
});

test('pembatas laju membagi endpoint mahal dengan kuota ketat', async () => {
  const mod = await import('../functions/api/_middleware.js');
  const dex = mod.limitFor('/api/dex/analysis');
  const fund = mod.limitFor('/api/market/fundamentals');
  const bg = mod.limitFor('/api/market/ohlcv');
  const other = mod.limitFor('/api/news');
  assert.ok(dex.max <= 30, 'endpoint DEX harus dibatasi ketat');
  assert.ok(fund.max <= 30, 'fundamental memanggil SEC, batas harus ketat');
  assert.ok(bg.max > fund.max, 'OHLCV cache-friendly boleh lebih longgar');
  assert.equal(other.label, 'default');
  assert.ok(other.max >= 300, 'default harus cukup longgar untuk satu pengguna aktif');
  assert.equal(mod.limitFor('/api/billing/verify').max, 10);
});

test('pembatas laju benar-benar menolak setelah batas tercapai', async () => {
  const mod = await import('../functions/api/_middleware.js');
  const mem = new Map();
  const cache = {
    async match(req) {
      const hit = mem.get(req.url);
      return hit === undefined ? undefined : new Response(String(hit));
    },
    async put(req, res) {
      mem.set(req.url, Number(await res.text()));
    }
  };
  const opts = { cache, keyUrl: 'https://example.com/__ratelimit/test/', max: 3, nowMs: 1700000000000 };
  assert.equal(await mod.checkRateLimit(opts), null); // 1
  assert.equal(await mod.checkRateLimit(opts), null); // 2
  assert.equal(await mod.checkRateLimit(opts), null); // 3
  const blocked = await mod.checkRateLimit(opts);     // 4
  assert.ok(blocked, 'permintaan ke-4 harus ditolak');
  assert.equal(blocked.limit, 3);
  assert.ok(blocked.retryAfter >= 1 && blocked.retryAfter <= 60);
  // Jendela berikutnya kembali diizinkan.
  assert.equal(await mod.checkRateLimit({ ...opts, nowMs: 1700000000000 + 61000 }), null);
});

test('pembatas laju berbasis D1 menolak permintaan ke-(max+1)', async () => {
  const mod = await import('../functions/api/_middleware.js');
  const rows = new Map();
  const fakeDb = {
    prepare(sql) {
      return {
        args: [],
        bind(...args) { this.args = args; return this; },
        async run() {
          if (/^CREATE/i.test(sql)) return { success: true };
          if (/^UPDATE/i.test(sql)) {
            const [key, slot] = this.args;
            const prev = rows.get(key);
            if (prev && prev.slot === slot) {
              prev.count += 1;
              rows.set(key, prev);
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 0 } };
          }
          if (/^INSERT/i.test(sql)) {
            const [key, slot] = this.args;
            rows.set(key, { slot, count: 1 });
            return { success: true };
          }
          if (/^DELETE/i.test(sql)) {
            const [cut] = this.args;
            for (const [k, v] of rows) if (v.slot < cut) rows.delete(k);
            return { success: true };
          }
          return { success: true };
        },
        async first() {
          const [key] = this.args;
          const row = rows.get(key);
          return row ? { slot: row.slot, count: row.count } : null;
        }
      };
    }
  };
  const t = 1700000000000;
  assert.equal((await mod.d1Limit(fakeDb, 'dex:1.2.3.4', 3, t)).blocked, false);
  assert.equal((await mod.d1Limit(fakeDb, 'dex:1.2.3.4', 3, t)).blocked, false);
  assert.equal((await mod.d1Limit(fakeDb, 'dex:1.2.3.4', 3, t)).blocked, false);
  const blocked = await mod.d1Limit(fakeDb, 'dex:1.2.3.4', 3, t);
  assert.equal(blocked.blocked, true, 'permintaan ke-4 harus diblokir');
  assert.equal(blocked.limit, 3);
  assert.equal(blocked.count, 4);
  // IP lain tidak terkena.
  assert.equal((await mod.d1Limit(fakeDb, 'dex:5.6.7.8', 3, t)).blocked, false);
  // Jendela menit berikutnya direset.
  assert.equal((await mod.d1Limit(fakeDb, 'dex:1.2.3.4', 3, t + 61000)).blocked, false);
});

test('request di bawah batas tidak boleh diblokir', async () => {
  const mod = await import('../functions/api/_middleware.js');
  const rows = new Map();
  const fakeDb = {
    prepare(sql) {
      return {
        args: [],
        bind(...args) { this.args = args; return this; },
        async run() {
          if (/^CREATE/i.test(sql)) return { success: true };
          if (/^UPDATE/i.test(sql)) {
            const [key, slot] = this.args;
            const prev = rows.get(key);
            if (prev && prev.slot === slot) { prev.count += 1; return { success: true, meta: { changes: 1 } }; }
            return { success: true, meta: { changes: 0 } };
          }
          if (/^INSERT/i.test(sql)) { rows.set(this.args[0], { slot: this.args[1], count: 1 }); return { success: true }; }
          return { success: true };
        },
        async first() { const row = rows.get(this.args[0]); return row ? { slot: row.slot, count: row.count } : null; }
      };
    }
  };
  const r = await mod.d1Limit(fakeDb, 'default:9.9.9.9', 600, 1700000000000);
  assert.equal(r.blocked, false, 'satu request jauh di bawah batas tidak boleh diblokir');
  assert.equal(r.count, 1);
});
