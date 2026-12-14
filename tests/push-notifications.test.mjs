// tests/push-notifications.test.mjs
// Web Push: langganan hanya untuk VIP yang login, endpoint mati bisa dibuang,
// kunci publik tidak pernah membocorkan kunci privat, dan service worker
// benar-benar menangani event push.

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { onRequestPost, onRequestDelete } from '../functions/api/push/subscribe.js';
import { onRequestGet as listSubs, onRequestDelete as pruneSubs } from '../functions/api/push/subscriptions.js';
import { onRequestGet as publicKey } from '../functions/api/push/public-key.js';
import { onRequestPost as resubscribe } from '../functions/api/push/resubscribe.js';
import { signJwt } from '../functions/lib/auth.js';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}\n`, err);
    failed++;
  }
}

const JWT_SECRET = 'push_test_secret_123';

class MockD1 {
  constructor() {
    this.rows = new Map();
  }
  prepare(query) {
    const self = this;
    let bound = [];
    return {
      bind(...args) {
        bound = args;
        return this;
      },
      async run() {
        if (/INSERT INTO push_subscriptions/i.test(query)) {
          const [endpoint, email, p256dh, auth, lang, created_at, user_agent] = bound;
          self.rows.set(endpoint, { endpoint, owner_email: email, p256dh, auth, lang, created_at, user_agent });
        } else if (/DELETE FROM push_subscriptions/i.test(query)) {
          if (/owner_email/i.test(query)) {
            const [endpoint, email] = bound;
            const row = self.rows.get(endpoint);
            if (row && row.owner_email === email) self.rows.delete(endpoint);
          } else if (/endpoint = \?1/i.test(query) && !/owner_email/i.test(query)) {
            self.rows.delete(bound[0]);
          }
        }
        return { success: true };
      },
      async all() {
        return { results: Array.from(self.rows.values()) };
      },
      async first() {
        if (/SELECT owner_email, lang, user_agent FROM push_subscriptions WHERE endpoint = \?1/i.test(query)) {
          const row = self.rows.get(bound[0]);
          return row ? { owner_email: row.owner_email, lang: row.lang, user_agent: row.user_agent } : null;
        }
        return null;
      }
    };
  }
}

function req(method, body, token, extraHeaders = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request('https://xstarzganalysis.pages.dev/api/push/subscribe', {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
}

const SUB = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc123:def',
  keys: {
    p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
    auth: 'tBHItJI5svbpez7KI4CCXg'
  }
};

console.log('=== WEB PUSH TESTS ===\n');

await test('langganan push ditolak tanpa login (401) dan untuk akun non-VIP (403)', async () => {
  const env = { DB: new MockD1(), JWT_SECRET };
  const anon = await onRequestPost({ request: req('POST', { subscription: SUB }), env });
  assert.strictEqual(anon.status, 401);

  const freeToken = await signJwt({ email: 'free@user.com', tier: 'FREE' }, JWT_SECRET);
  const free = await onRequestPost({ request: req('POST', { subscription: SUB }, freeToken), env });
  assert.strictEqual(free.status, 403);
  const freeBody = await free.json();
  assert.strictEqual(freeBody.error, 'VIP_REQUIRED');
});

await test('langganan VIP tersimpan lengkap dengan bahasa perangkatnya', async () => {
  const db = new MockD1();
  const env = { DB: db, JWT_SECRET };
  const token = await signJwt({ email: 'vip@user.com', tier: 'VIP', vipUntil: Date.now() + 86400000 }, JWT_SECRET);

  const res = await onRequestPost({ request: req('POST', { subscription: SUB, lang: 'en-GB' }, token), env });
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.strictEqual(body.ok, true);
  assert.strictEqual(body.lang, 'en');

  const row = db.rows.get(SUB.endpoint);
  assert.ok(row, 'baris langganan harus tersimpan');
  assert.strictEqual(row.owner_email, 'vip@user.com');
  assert.strictEqual(row.p256dh, SUB.keys.p256dh);
  assert.strictEqual(row.auth, SUB.keys.auth);
});

await test('endpoint push tidak sah ditolak, bukan disimpan asal-asalan', async () => {
  const env = { DB: new MockD1(), JWT_SECRET };
  const token = await signJwt({ email: 'vip@user.com', tier: 'VIP', vipUntil: Date.now() + 86400000 }, JWT_SECRET);

  const badProtocol = await onRequestPost({ request: req('POST', { subscription: { endpoint: 'http://insecure/x', keys: SUB.keys } }, token), env });
  assert.strictEqual(badProtocol.status, 400);

  const noKeys = await onRequestPost({ request: req('POST', { subscription: { endpoint: SUB.endpoint } }, token), env });
  assert.strictEqual(noKeys.status, 400);
});

await test('pengguna bisa mencabut langganan perangkatnya sendiri', async () => {
  const db = new MockD1();
  const env = { DB: db, JWT_SECRET };
  const token = await signJwt({ email: 'vip@user.com', tier: 'VIP', vipUntil: Date.now() + 86400000 }, JWT_SECRET);

  await onRequestPost({ request: req('POST', { subscription: SUB }, token), env });
  assert.strictEqual(db.rows.size, 1);

  const res = await onRequestDelete({ request: req('DELETE', { endpoint: SUB.endpoint }, token), env });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(db.rows.size, 0);
});

await test('daftar perangkat hanya bisa dibaca dengan X-Sentinel-Key', async () => {
  const db = new MockD1();
  const env = { DB: db, JWT_SECRET, SENTINEL_SECRET: 'sentinel-secret' };
  const token = await signJwt({ email: 'vip@user.com', tier: 'VIP', vipUntil: Date.now() + 86400000 }, JWT_SECRET);
  await onRequestPost({ request: req('POST', { subscription: SUB, lang: 'id' }, token), env });

  const denied = await listSubs({ request: new Request('https://x/api/push/subscriptions'), env });
  assert.strictEqual(denied.status, 401);

  const okRes = await listSubs({
    request: new Request('https://x/api/push/subscriptions', { headers: { 'X-Sentinel-Key': 'sentinel-secret' } }),
    env
  });
  assert.strictEqual(okRes.status, 200);
  const data = await okRes.json();
  assert.strictEqual(data.count, 1);
  assert.strictEqual(data.subscriptions[0].lang, 'id');
  assert.ok(!JSON.stringify(data).includes('vip@user.com'), 'daftar push tidak perlu membawa email');

  const pruned = await pruneSubs({
    request: new Request('https://x/api/push/subscriptions', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', 'X-Sentinel-Key': 'sentinel-secret' },
      body: JSON.stringify({ endpoints: [SUB.endpoint] })
    }),
    env
  });
  assert.strictEqual(pruned.status, 200);
  assert.strictEqual(db.rows.size, 0);
});

await test('kunci publik VAPID: 503 saat belum diset, dan hanya kunci publik yang keluar', async () => {
  const missing = await publicKey({ env: {} });
  assert.strictEqual(missing.status, 503);

  const set = await publicKey({ env: { VAPID_PUBLIC_KEY: 'BPublicKeyOnly', VAPID_PRIVATE_KEY: 'SECRET-DO-NOT-LEAK' } });
  assert.strictEqual(set.status, 200);
  const body = await set.json();
  assert.strictEqual(body.key, 'BPublicKeyOnly');
  assert.ok(!JSON.stringify(body).includes('SECRET-DO-NOT-LEAK'));
});

await test('pengiriman push memakai prioritas tinggi dan TTL sehari', async () => {
  const mod = await import('../scripts/push-send.mjs');
  assert.strictEqual(mod.PUSH_OPTIONS.urgency, 'high', 'Android menahan pesan prioritas normal sampai layar dibuka');
  assert.ok(mod.PUSH_OPTIONS.TTL >= 3600, 'pesan yang tertahan karena HP mati tidak boleh cepat dibuang');
  const src = fs.readFileSync(path.join(process.cwd(), 'scripts/push-send.mjs'), 'utf8');
  assert.strictEqual((src.match(/, PUSH_OPTIONS\)/g) || []).length, 2, 'semua jalur kirim (test & massal) wajib memakai PUSH_OPTIONS');
});

await test('service worker menangani push dan klik notifikasi', () => {
  const sw = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
  assert.ok(sw.includes("addEventListener('push'"));
  assert.ok(sw.includes('showNotification'));
  assert.ok(sw.includes("addEventListener('notificationclick'"));
  assert.ok(sw.includes('openWindow'));
});

await test('alamat push yang diputar browser diganti otomatis tanpa menunggu situs dibuka', async () => {
  const db = new MockD1();
  const env = { DB: db, JWT_SECRET, VAPID_PUBLIC_KEY: 'BPublicKeyOnly' };
  const token = await signJwt({ email: 'vip@user.com', tier: 'VIP', vipUntil: Date.now() + 86400000 }, JWT_SECRET);
  await onRequestPost({ request: req('POST', { subscription: SUB, lang: 'id' }, token), env });
  assert.strictEqual(db.rows.size, 1);

  const rotated = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/new-endpoint:456',
    keys: SUB.keys
  };
  const res = await resubscribe({
    request: new Request('https://x/api/push/resubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: SUB.endpoint, subscription: rotated })
    }),
    env
  });
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.strictEqual(body.rotated, true);
  assert.ok(!db.rows.has(SUB.endpoint), 'alamat lama harus dibuang');
  assert.strictEqual(db.rows.get(rotated.endpoint).owner_email, 'vip@user.com');
  assert.strictEqual(db.rows.get(rotated.endpoint).lang, 'id', 'bahasa perangkat tidak boleh hilang saat diputar');

  const unknown = await resubscribe({
    request: new Request('https://x/api/push/resubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/never-seen:1', subscription: rotated })
    }),
    env
  });
  assert.strictEqual(unknown.status, 404, 'alamat lama yang tidak dikenal tidak boleh menebak pemilik');

  const sw = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
  assert.ok(sw.includes("addEventListener('pushsubscriptionchange'"));
  assert.ok(sw.includes("'/api/push/resubscribe'"));
});

await test('tombol notifikasi HP ada di aplikasi dan memakai endpoint langganan', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'public/index.html'), 'utf8');
  const client = fs.readFileSync(path.join(process.cwd(), 'public/js/push-client.js'), 'utf8');
  assert.ok(html.includes('id="btnPushEnable"'));
  assert.ok(html.includes('id="pushNotifyState"'));
  assert.ok(html.includes('/js/push-client.js'));
  assert.ok(client.includes("fetch('/api/push/public-key'"));
  assert.ok(client.includes("fetch('/api/push/subscribe'"));
  assert.ok(client.includes('pushManager.subscribe'));
});

await test('pengirim push jujur: tanpa VAPID ia melewati pengiriman, bukan mengaku sukses', async () => {
  const mod = await import('../scripts/push-send.mjs');
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  const result = await mod.sendPushToAll({ textId: 'halo', textEn: 'hello' });
  assert.strictEqual(result.skipped, 'NO_VAPID');
  assert.strictEqual(result.sent, 0);
  assert.strictEqual(mod.plainPushText('<b>Halo</b> &amp; selamat'), 'Halo & selamat');
});

await test('subject VAPID dirapikan dan kunci GitHub yang beda dari situs ditolak dengan sebab jelas', async () => {
  const mod = await import('../scripts/push-send.mjs');
  assert.strictEqual(mod.normaliseVapidSubject('admin@xstarzg.com'), 'mailto:admin@xstarzg.com');
  assert.strictEqual(mod.normaliseVapidSubject('mailto:a@b.c'), 'mailto:a@b.c');
  assert.strictEqual(mod.normaliseVapidSubject(''), 'mailto:admin@xstarzganalysis.pages.dev');

  const realFetch = globalThis.fetch;
  Object.assign(process.env, {
    VAPID_PUBLIC_KEY: 'BKeyFromGithub',
    VAPID_PRIVATE_KEY: 'PrivateKeyGithub',
    SENTINEL_SECRET: 'sentinel-secret'
  });
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('/api/push/public-key')) {
      return new Response(JSON.stringify({ ok: true, key: 'BKeyFromCloudflare' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
    throw new Error('tidak seharusnya memanggil ' + url);
  };
  try {
    const result = await mod.sendPushToAll({ textId: 'halo', textEn: 'hello' });
    assert.strictEqual(result.skipped, 'VAPID_MISMATCH');
    assert.strictEqual(result.sent, 0);
    assert.ok(!calls.some((u) => u.includes('/api/push/subscriptions')), 'kiriman harus berhenti sebelum mengambil daftar perangkat');
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.SENTINEL_SECRET;
  }
});

await test('alur pengumuman tidak berhenti di Cloudflare: kunci pengirim dibaca dari secrets CI', () => {
  const wf = fs.readFileSync(path.join(process.cwd(), '.github/workflows/market-sentinel.yml'), 'utf8');
  assert.ok(/VAPID_PRIVATE_KEY:\s*\$\{\{\s*secrets\.VAPID_PRIVATE_KEY\s*\}\}/.test(wf), 'workflow wajib meneruskan VAPID_PRIVATE_KEY dari secrets');
  assert.ok(wf.includes('VAPID_PUBLIC_KEY') && wf.includes('VAPID_SUBJECT'), 'workflow wajib meneruskan public key dan subject');
  assert.ok(/Settings → Secrets and variables → Actions/.test(wf), 'workflow wajib menjelaskan letak kunci pengirim');
});

console.log(`\nWEB PUSH SUITE: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
