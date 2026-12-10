import { parsePairs } from '../../lib/pair-scope.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const secret = url.searchParams.get('key') || request.headers.get('X-Sentinel-Key') || '';
  // Proteksi: hanya sentinel berizin yang berhak meminta daftar subscriber VIP.
  // Tidak ada kunci fallback hardcoded — tanpa secret di environment, endpoint
  // ini tertutup total (sebelumnya default repo bisa membocorkan chat ID & token bot).
  const expectedSecret = String((env && (env.SENTINEL_SECRET || env.JWT_SECRET)) || '').trim();
  if (!expectedSecret || secret !== expectedSecret) {
    return Response.json({ ok: false, error: 'Unauthorized sentinel request.' }, { status: 401 });
  }

  try {
    // Sinkronisasi otomatis token bot dari GitHub Actions jika disertakan
    const headerBotToken = request.headers.get('X-Bot-Token');
    if (headerBotToken && env && env.DB) {
      try {
        const cleanTok = String(headerBotToken).trim().replace(/^bot/i, '');
        await env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS system_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at INTEGER NOT NULL
          )
        `).run();
        await env.DB.prepare(`
          INSERT INTO system_settings (key, value, updated_at)
          VALUES ('telegram_bot_token', ?1, ?2)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        `).bind(cleanTok, Date.now()).run();

        const meRes = await fetch(`https://api.telegram.org/bot${cleanTok}/getMe`);
        if (meRes.ok) {
          const meData = await meRes.json();
          if (meData && meData.ok && meData.result && meData.result.username) {
            await env.DB.prepare(`
              INSERT INTO system_settings (key, value, updated_at)
              VALUES ('telegram_bot_username', ?1, ?2)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
            `).bind(meData.result.username, Date.now()).run();
          }
        }
      } catch (e) {}
    }

    let subscribers = [];
    if (env && env.DB) {
      const now = Date.now();
      try {
        await env.DB.prepare("ALTER TABLE telegram_subscribers ADD COLUMN lang TEXT DEFAULT 'en'").run();
      } catch (e) {}
      try {
        await env.DB.prepare("ALTER TABLE telegram_subscribers ADD COLUMN pairs TEXT DEFAULT ''").run();
      } catch (e) {}
      for (const ddl of [
        'CREATE INDEX IF NOT EXISTS idx_tg_vip_until ON telegram_subscribers(vip_until)',
        'CREATE INDEX IF NOT EXISTS idx_tg_email ON telegram_subscribers(email)'
      ]) {
        try { await env.DB.prepare(ddl).run(); } catch (e) {}
      }

      /* `pairs` berisi pair yang dibuka pengguna. Sentinel memakainya supaya
         bot tidak mengumumkan pair yang tidak pernah dibuka. Baris lama tanpa
         kolom ini tetap terbaca lewat percobaan kedua. */
      let res;
      try {
        res = await env.DB.prepare(`
          SELECT chat_id, email, tier, vip_until, is_owner, is_affiliate, lang, pairs
          FROM telegram_subscribers
          WHERE is_owner = 1 OR is_affiliate = 1 OR tier = 'OWNER' OR tier = 'OWNER_VIP' OR LOWER(email) = 'sevenfoldarmy2822@gmail.com' OR LOWER(email) = 'gilfanputra@gmail.com' OR (vip_until IS NOT NULL AND vip_until > ?1)
        `).bind(now).all();
      } catch (e) {
        try {
          res = await env.DB.prepare(`
            SELECT chat_id, email, tier, vip_until, is_owner, is_affiliate, lang
            FROM telegram_subscribers
            WHERE is_owner = 1 OR is_affiliate = 1 OR tier = 'OWNER' OR tier = 'OWNER_VIP' OR LOWER(email) = 'sevenfoldarmy2822@gmail.com' OR LOWER(email) = 'gilfanputra@gmail.com' OR (vip_until IS NOT NULL AND vip_until > ?1)
          `).bind(now).all();
        } catch (e2) {
          res = await env.DB.prepare(`
            SELECT chat_id, email, tier, vip_until, is_owner, is_affiliate
            FROM telegram_subscribers
            WHERE is_owner = 1 OR is_affiliate = 1 OR tier = 'OWNER' OR tier = 'OWNER_VIP' OR LOWER(email) = 'sevenfoldarmy2822@gmail.com' OR LOWER(email) = 'gilfanputra@gmail.com' OR (vip_until IS NOT NULL AND vip_until > ?1)
          `).bind(now).all();
        }
      }

      subscribers = ((res && res.results) || []).map(s => {
        let lang = s.lang ? String(s.lang).toLowerCase().trim() : '';
        const em = String(s.email || '').toLowerCase();
        if (!lang) {
          lang = em.endsWith('.id') ? 'id' : 'en';
        }
        if (lang !== 'id') lang = 'en';
        return { ...s, lang, pairs: parsePairs(s.pairs) };
      });
    }

    let botToken = (env && env.TELEGRAM_BOT_TOKEN ? env.TELEGRAM_BOT_TOKEN : '').trim().replace(/^bot/i, '');
    if (!botToken && env && env.DB) {
      try {
        const row = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'telegram_bot_token'").first();
        if (row && row.value) botToken = String(row.value).trim();
      } catch (e) {}
    }

    return Response.json({
      ok: true,
      botToken: botToken || undefined,
      count: subscribers.length,
      subscribers
    });
  } catch (err) {
    return Response.json({ ok: false, error: err.message }, { status: 500 });
  }
}

export async function onRequest(context) {
  return onRequestGet(context);
}
