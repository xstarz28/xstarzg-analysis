/* Health check yang bisa dipercaya: memeriksa binding dan konfigurasi yang
   benar-benar dibutuhkan produk, tanpa pernah membocorkan nilainya.
   Dipakai untuk memastikan situs siap dipromosikan (bukan sekadar "ok:true"). */
import { activeTempOwnerCodes } from '../lib/owner-temp.js';

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  const checks = {};
  const missing = [];

  // Basis data: satu query ringan memastikan binding + skema hidup.
  if (!env.DB) {
    checks.db = 'missing';
    missing.push('DB');
  } else {
    try {
      const row = await env.DB.prepare('SELECT 1 AS ok').first();
      checks.db = row && Number(row.ok) === 1 ? 'ok' : 'unexpected';
      if (checks.db !== 'ok') missing.push('DB_QUERY');
    } catch (e) {
      checks.db = 'error';
      missing.push('DB_QUERY');
    }
  }

  checks.telegramBot = env.TELEGRAM_BOT_TOKEN ? 'configured' : 'missing';
  checks.telegramWebhookSecret = env.TELEGRAM_WEBHOOK_SECRET ? 'configured' : 'missing';
  // Bot token & secret webhook juga boleh diatur Owner lewat UI (tersimpan di D1).
  if (env.DB && (!checks.telegramBot || checks.telegramBot === 'missing' || checks.telegramWebhookSecret === 'missing')) {
    try {
      const rows = await env.DB.prepare("SELECT key FROM system_settings WHERE key IN ('telegram_bot_token','telegram_webhook_secret')").all();
      const keys = new Set(((rows && rows.results) || []).map(r => r.key));
      if (keys.has('telegram_bot_token')) checks.telegramBot = 'configured';
      if (keys.has('telegram_webhook_secret')) checks.telegramWebhookSecret = 'configured';
    } catch (e) {}
  }
  /* Login owner: kode dari environment adalah jalur utama. Kode SEMENTARA
     (hash berbatas waktu, lihat functions/lib/owner-temp.js) dilaporkan sebagai
     status tersendiri supaya audit bisa melihat bahwa akses sementara sedang
     hidup dan kapan mati — tanpa pernah menampilkan kodenya. */
  const tempOwner = activeTempOwnerCodes();
  checks.ownerLogin = env.OWNER_ACCESS_CODE ? 'env' : (tempOwner.length ? 'temp' : 'missing');
  checks.ownerTempUntil = tempOwner.length ? new Date(Number(tempOwner[0].expiresAt)).toISOString() : null;

  checks.googleLogin = env.GOOGLE_CLIENT_ID ? 'configured' : 'missing';
  checks.jwt = env.JWT_SECRET ? 'configured' : 'missing';
  checks.sentinelSecret = env.SENTINEL_SECRET ? 'configured' : 'missing';
  /* Web Push punya DUA sisi dan hanya satu yang hidup di Cloudflare:
     kunci PUBLIK (dipakai browser saat berlangganan) ada di sini, sedangkan
     kunci PRIVAT dibaca pengirim di GitHub Actions. Dulu health tidak pernah
     menyebut push sama sekali, jadi "sudah dipasang" tidak bisa dibuktikan. */
  checks.pushPublicKey = env.VAPID_PUBLIC_KEY ? 'configured' : 'missing';
  checks.pushSender = 'github-actions';
  checks.vipPrice = env.VIP_PRICE_USDT ? 'configured' : 'default';

  ['telegramBot', 'telegramWebhookSecret', 'googleLogin', 'jwt', 'sentinelSecret', 'pushPublicKey'].forEach((key) => {
    if (checks[key] === 'missing') missing.push(key);
  });

  const critical = ['db', 'jwt', 'googleLogin'];
  const ready = critical.every((key) => checks[key] === 'ok' || checks[key] === 'configured');

  /* ?probe=feeds — diagnostik konektivitas feed dari egress Cloudflare.
     Dipakai untuk memastikan candle crypto benar-benar berasal dari bursa:
     kalau semua host ditolak dari sini, situs akan menampilkan candle estimasi
     dan itu harus ketahuan, bukan ditebak. Hanya menampilkan status HTTP. */
  let feeds = null;
  try {
    const probe = new URL(context.request.url).searchParams.get('probe');
    if (probe === 'feeds') {
      const targets = {
        binanceVision: 'https://data-api.binance.vision/api/v3/ping',
        binanceCom: 'https://api.binance.com/api/v3/ping',
        okx: 'https://www.okx.com/api/v5/public/time',
        bybit: 'https://api.bybit.com/v5/market/time',
        bitget: 'https://api.bitget.com/api/v2/public/time',
        gate: 'https://api.gateio.ws/api/v4/spot/time',
        yahoo: 'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=1d&interval=5m'
      };
      feeds = {};
      await Promise.all(Object.entries(targets).map(async ([name, url]) => {
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
          feeds[name] = res.status;
        } catch (error) {
          feeds[name] = 'ERR:' + String((error && error.message) || error).slice(0, 60);
        }
      }));
    }
  } catch (error) {
    feeds = { error: String((error && error.message) || error).slice(0, 80) };
  }

  return Response.json({
    ok: true,
    ready,
    missing,
    checks,
    feeds,
    time: new Date().toISOString()
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function onRequest(context) {
  if (context.request.method === 'GET') return onRequestGet(context);
  return Response.json({ ok: false, error: 'Method not allowed' }, { status: 405 });
}
