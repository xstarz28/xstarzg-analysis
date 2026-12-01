/* Health check yang bisa dipercaya: memeriksa binding dan konfigurasi yang
   benar-benar dibutuhkan produk, tanpa pernah membocorkan nilainya.
   Dipakai untuk memastikan situs siap dipromosikan (bukan sekadar "ok:true"). */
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
  checks.googleLogin = env.GOOGLE_CLIENT_ID ? 'configured' : 'missing';
  checks.jwt = env.JWT_SECRET ? 'configured' : 'missing';
  checks.sentinelSecret = env.SENTINEL_SECRET ? 'configured' : 'missing';
  checks.vipPrice = env.VIP_PRICE_USDT ? 'configured' : 'default';

  ['telegramBot', 'telegramWebhookSecret', 'googleLogin', 'jwt', 'sentinelSecret'].forEach((key) => {
    if (checks[key] === 'missing') missing.push(key);
  });

  const critical = ['db', 'jwt', 'googleLogin'];
  const ready = critical.every((key) => checks[key] === 'ok' || checks[key] === 'configured');

  return Response.json({
    ok: true,
    ready,
    missing,
    checks,
    time: new Date().toISOString()
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function onRequest(context) {
  if (context.request.method === 'GET') return onRequestGet(context);
  return Response.json({ ok: false, error: 'Method not allowed' }, { status: 405 });
}
