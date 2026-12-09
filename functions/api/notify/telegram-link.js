import { authenticateRequest, signJwt, isOwnerEmail, isPrivilegedVip } from '../../lib/auth.js';
import { addPair, parsePairs, removePair, serialisePairs } from '../../lib/pair-scope.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

async function getD1VipUntil(env, email) {
  try {
    if (!env || !env.DB || !email) return 0;
    const row = await env.DB.prepare('SELECT vip_until FROM vip_entitlements WHERE email = ?1').bind(email).first();
    return row && row.vip_until ? Number(row.vip_until) : 0;
  } catch (e) {
    return 0;
  }
}

async function getSystemSetting(env, key) {
  try {
    if (!env || !env.DB) return null;
    const row = await env.DB.prepare('SELECT value FROM system_settings WHERE key = ?1').bind(key).first();
    return row && row.value ? String(row.value).trim() : null;
  } catch (e) {
    return null;
  }
}

async function setSystemSetting(env, key, value) {
  try {
    if (!env || !env.DB) return false;
    await env.DB.prepare(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `).run();
    await env.DB.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES (?1, ?2, ?3)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).bind(key, value, Date.now()).run();
    return true;
  } catch (e) {
    return false;
  }
}

/* Telegram melarang bot mengirim pesan pertama ke akun yang belum pernah
   memulai percakapan. Penolakan itu datang sebagai "chat not found" /
   "bot was blocked" / "user is deactivated" — semuanya berarti: penerima harus
   membuka bot dan menekan START dulu. Diterjemahkan ke kode yang bisa dipakai UI. */
function telegramTargetError(description, botUsername) {
  const desc = String(description || '');
  const botLink = botUsername ? `https://t.me/${botUsername}` : null;
  if (/chat not found|peer_id_invalid|bot was blocked|user is deactivated|bot can't initiate|chat_id is empty/i.test(desc)) {
    return {
      errorCode: 'BOT_NOT_STARTED',
      botLink,
      error: 'Telegram refused this chat: the bot has never been started from that account. Open the bot, press START (or send /start), then connect again.'
    };
  }
  return { errorCode: 'TELEGRAM_REJECTED', botLink, error: desc || 'Telegram rejected the message.' };
}

async function sendTelegramHtml(token, chatId, text) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' })
    });
    const data = await res.json().catch(() => null);
    if (data && data.ok) return { ok: true };
    return { ok: false, description: (data && data.description) || ('HTTP ' + res.status) };
  } catch (e) {
    return { ok: false, description: e.message };
  }
}

/* Bahasa pesan bot mengikuti bahasa yang dipilih pengguna di situs — kolom
   telegram_subscribers.lang, atau body.lang saat baru menghubungkan. Dulu semua
   teks bot ditulis Indonesia, jadi pengguna dengan antarmuka Inggris menerima
   pesan Indonesia (bahasa campur). Bahasa situs selain Indonesia dilayani dalam
   Inggris, sama seperti halaman lain. */
function botLang(value) {
  const v = String(value || '').toLowerCase();
  if (!v) return 'id'; // belum ada pilihan tersimpan: perilaku lama (Indonesia)
  return v.startsWith('id') ? 'id' : 'en';
}

const BOT_TEXT = {
  id: {
    welcome: (p) => `👑 <b>SELAMAT! AKUN TELEGRAM ANDA BERHASIL TERHUBUNG</b>\n\n` +
      `Email: <b>${p.email}</b>\n` +
      `Hak Akses: <b>${p.tier} MEMBER</b>\n` +
      `Status: <b>✅ AKTIF 24/7</b>\n\n` +
      `Notifikasi Sinyal Skor Besar Institusional (≥ 75%) dan Live SL+ 0-Risk Alert akan otomatis berdering di sini tanpa perlu membuka website!`,
    test: (p) => `🔔 <b>[TES KONEKSI BOT TELEGRAM XSTARZG]</b>\n\n` +
      `Status: <b>✅ KONEKSI 100% SUKSES</b>\n` +
      `Chat ID: <b>${p.chatId}</b>\n` +
      `Akun: <b>${p.email}</b>\n\n` +
      `HP Anda berhasil terhubung! Begitu robot mendeteksi Sinyal Baru Skor Tinggi (≥ 75%) atau Proteksi SL+ (0-Risk), notifikasi akan otomatis berdering di sini!`
  },
  en: {
    welcome: (p) => `👑 <b>SUCCESS! YOUR TELEGRAM ACCOUNT IS CONNECTED</b>\n\n` +
      `Email: <b>${p.email}</b>\n` +
      `Access: <b>${p.tier} MEMBER</b>\n` +
      `Status: <b>✅ ACTIVE 24/7</b>\n\n` +
      `Institutional high-score signal alerts (≥ 75%) and Live SL+ 0-Risk alerts will ring here automatically — no need to open the website!`,
    test: (p) => `🔔 <b>[XSTARZG TELEGRAM BOT CONNECTION TEST]</b>\n\n` +
      `Status: <b>✅ CONNECTION SUCCESSFUL</b>\n` +
      `Chat ID: <b>${p.chatId}</b>\n` +
      `Account: <b>${p.email}</b>\n\n` +
      `Your phone is connected. As soon as the robot detects a new high-score signal (≥ 75%) or an SL+ (0-risk) protection, the alert will ring here!`
  }
};

async function secretFingerprint(secret) {
  const value = String(secret || '');
  if (!value) return 'none';
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest)).slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    return 'len' + value.length;
  }
}

/* Secret webhook disimpan sebagai system setting. UI Owner perlu tahu apakah
   secret SUDAH ada, supaya kolomnya tidak terlihat "kosong = wajib diisi ulang"
   setiap kali modal dibuka. Nilainya sendiri tidak pernah dikirim ke browser. */
async function webhookSecretPresent(env) {
  try {
    if (String((env && env.TELEGRAM_WEBHOOK_SECRET) || '').trim()) return true;
    return !!(await getSystemSetting(env, 'telegram_webhook_secret'));
  } catch (e) {
    return false;
  }
}

// Otomatis daftarkan webhook ke Telegram jika belum terpasang (100% Zero Manual Configuration!)
async function ensureWebhookRegistered(request, env, botToken) {
  const token = botToken || (env && env.TELEGRAM_BOT_TOKEN);
  if (!token) return;
  try {
    const cleanToken = String(token).trim().replace(/^bot/i, '');
    const requestUrl = new URL(request.url);
    const expectedWebhookUrl = `${requestUrl.origin}/api/notify/telegram-webhook`;

    let hookSecret = String((env && env.TELEGRAM_WEBHOOK_SECRET) || '').trim();
    if (!hookSecret) hookSecret = (await getSystemSetting(env, 'telegram_webhook_secret')) || '';
    const fingerprint = await secretFingerprint(hookSecret);
    const registeredFingerprint = (await getSystemSetting(env, 'telegram_webhook_fingerprint')) || '';

    // Cek apakah webhook saat ini sudah sesuai (URL sama DAN secret yang sama).
    // Tanpa pembanding secret, menambahkan TELEGRAM_WEBHOOK_SECRET belakangan tidak
    // pernah benar-benar terpasang karena URL-nya sudah dianggap sinkron.
    const infoRes = await fetch(`https://api.telegram.org/bot${cleanToken}/getWebhookInfo`);
    if (infoRes.ok) {
      const info = await infoRes.json();
      if (info && info.result && info.result.url === expectedWebhookUrl && registeredFingerprint === fingerprint) {
        return; // Sudah sinkron, tidak perlu memanggil setWebhook lagi
      }
    }

    // Setel webhook otomatis ke domain website aktif saat ini. Jika secret webhook
    // tersedia, Telegram menyertakan secret_token sehingga request karangan orang
    // luar ditolak oleh webhook.
    const secretQuery = hookSecret ? `&secret_token=${encodeURIComponent(hookSecret)}` : '';
    const setRes = await fetch(`https://api.telegram.org/bot${cleanToken}/setWebhook?url=${encodeURIComponent(expectedWebhookUrl)}${secretQuery}`);
    try {
      const setBody = await setRes.json();
      if (setBody && setBody.ok) await setSystemSetting(env, 'telegram_webhook_fingerprint', fingerprint);
    } catch (e) {}
  } catch (e) {}
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  const url = new URL(request.url);
  const sentinelKey = request.headers.get('X-Sentinel-Key') || url.searchParams.get('key');
  // Tanpa SENTINEL_SECRET yang benar-benar dipasang, tidak ada jalur sentinel sama
  // sekali — kunci default repo tidak boleh bisa mengirim pesan sebagai bot resmi.
  const isSentinel = !!(sentinelKey && env && env.SENTINEL_SECRET && sentinelKey === env.SENTINEL_SECRET);

  // Jika dipanggil oleh 24/7 Cloud Sentinel via background automation
  if (isSentinel && request.method === 'POST') {
    try {
      const body = await request.clone().json();
      if (body && (body.action === 'send_alert' || body.action === 'send_signal')) {
        let targetChatId = body.chatId;
        const alertText = String(body.text || '').slice(0, 4000);
        let activeBotToken = (env && env.TELEGRAM_BOT_TOKEN) || '';
        if (!activeBotToken && env && env.DB) {
          try {
            const row = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'telegram_bot_token'").first();
            if (row && row.value) activeBotToken = String(row.value).trim();
          } catch (e) {}
        }
        if (!activeBotToken || !targetChatId || !alertText) {
          return Response.json({ ok: false, error: 'botToken, chatId, or text parameter is incomplete' }, { status: 400, headers: CORS });
        }
        const cleanTok = String(activeBotToken).trim().replace(/^bot/i, '');
        const tRes = await fetch(`https://api.telegram.org/bot${cleanTok}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: targetChatId, text: alertText, parse_mode: 'HTML' })
        });
        const tData = await tRes.json();
        return Response.json(tData, { status: tRes.ok ? 200 : 400, headers: CORS });
      }
    } catch (e) {}
  }

  const user = await authenticateRequest(request, env);
  if (!user || !user.email) {
    return Response.json({ ok: false, isVip: false, error: 'Silakan login terlebih dahulu.' }, { status: 401, headers: CORS });
  }

  const d1Until = await getD1VipUntil(env, user.email);
  const isVip = isPrivilegedVip(user, d1Until);
  const isOwner = user.tier === 'OWNER_VIP' || isOwnerEmail(user.email);
  const isAffiliate = !!(user.isAffiliate || user.role === 'affiliate');

  if (!isVip) {
    return Response.json({
      ok: false,
      isVip: false,
      vip: false,
      upgradeRequired: true,
      error: 'VIP_REQUIRED',
      message: 'Notifikasi Telegram 24/7 adalah fitur eksklusif Member VIP, Owner, dan Affiliate.'
    }, { status: 403, headers: CORS });
  }

  // Resolusi bot username & token secara cerdas
  let botUsername = (env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, '');
  let botToken = (env.TELEGRAM_BOT_TOKEN || '').trim().replace(/^bot/i, '');

  if (!botUsername && env && env.DB) {
    botUsername = (await getSystemSetting(env, 'telegram_bot_username')) || '';
  }
  if (!botToken && env && env.DB) {
    botToken = (await getSystemSetting(env, 'telegram_bot_token')) || '';
  }

  if (!botUsername && botToken) {
    try {
      const meRes = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
      if (meRes.ok) {
        const meData = await meRes.json();
        if (meData && meData.ok && meData.result && meData.result.username) {
          botUsername = meData.result.username;
          if (env && env.DB) {
            await setSystemSetting(env, 'telegram_bot_username', botUsername);
          }
        }
      }
    } catch (e) {}
  }

  // Otomatis sinkronkan webhook jika token tersedia
  if (botToken) {
    try { await ensureWebhookRegistered(request, env, botToken); } catch (e) {}
  }

  // Pastikan tabel database siap
  if (env && env.DB) {
    try {
      await env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS telegram_subscribers (
          chat_id       TEXT PRIMARY KEY,
          email         TEXT NOT NULL,
          tier          TEXT NOT NULL,
          vip_until     INTEGER,
          is_owner      INTEGER DEFAULT 0,
          is_affiliate  INTEGER DEFAULT 0,
          registered_at TEXT NOT NULL
        )
      `).run();
      try {
        await env.DB.prepare("ALTER TABLE telegram_subscribers ADD COLUMN lang TEXT DEFAULT 'en'").run();
      } catch (e) {}
      await env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS telegram_activations (
          code          TEXT PRIMARY KEY,
          email         TEXT NOT NULL,
          tier          TEXT NOT NULL,
          vip_until     INTEGER,
          is_owner      INTEGER DEFAULT 0,
          is_affiliate  INTEGER DEFAULT 0,
          expires_at    INTEGER NOT NULL,
          lang          TEXT DEFAULT 'id'
        )
      `).run();
      try { await env.DB.prepare("ALTER TABLE telegram_activations ADD COLUMN lang TEXT DEFAULT 'id'").run(); } catch (e) {}
      await env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS system_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `).run();
    } catch (e) {}
  }

  // GET: Menghasilkan link deep-link terotentikasi & status subscriber saat ini
    if (request.method === 'GET') {
    let linkedChatId = null;
    let pairs = [];
    try {
      if (env && env.DB) {
        let row = null;
        try {
          row = await env.DB.prepare('SELECT chat_id, pairs FROM telegram_subscribers WHERE email = ?1').bind(user.email).first();
        } catch (eCol) {
          row = await env.DB.prepare('SELECT chat_id FROM telegram_subscribers WHERE email = ?1').bind(user.email).first();
        }
        if (row && row.chat_id) linkedChatId = row.chat_id;
        pairs = parsePairs(row && row.pairs);
      }
    } catch (e) {}

    const url = new URL(request.url);
    const paramLang = (url.searchParams.get('lang') || '').slice(0, 5).toLowerCase();
    if (paramLang && env && env.DB && linkedChatId) {
      try {
        await env.DB.prepare('UPDATE telegram_subscribers SET lang = ?1 WHERE email = ?2').bind(paramLang === 'id' ? 'id' : 'en', user.email).run();
      } catch (e) {}
    }

    const tier = isOwner ? 'OWNER' : (isAffiliate ? 'AFFILIATE' : 'VIP');
    const vipUntil = isOwner ? 9999999999999 : (d1Until || user.vipUntil || 0);

    // Buat kode aktivasi ringkas (< 64 karakter, aman untuk parameter ?start= Telegram)
    /* Kode aktivasi disimpan di D1. Dulu INSERT-nya menulis kolom `lang` yang
       belum tentu ada (tabel dibuat versi lama tanpa kolom itu) dan kegagalannya
       ditelan `catch (e) {}`. Akibatnya tautan /start dibuat, tetapi baris kode
       tidak pernah tersimpan — Member VIP baru menekan START dan bot menjawab
       "akses ditolak" seolah dia belum bayar. Sekarang kolom dipastikan ada,
       ada percobaan tanpa `lang`, dan kegagalan sungguhan dilaporkan (503),
       bukan lagi disamarkan. */
    const activationCode = crypto.randomUUID().replace(/-/g, '');
    let activationSaved = false;
    if (env && env.DB) {
      try {
        await env.DB.prepare(`
          CREATE TABLE IF NOT EXISTS telegram_activations (
            code TEXT PRIMARY KEY, email TEXT NOT NULL, tier TEXT NOT NULL,
            vip_until INTEGER, is_owner INTEGER DEFAULT 0, is_affiliate INTEGER DEFAULT 0,
            expires_at INTEGER NOT NULL, lang TEXT DEFAULT 'id'
          )
        `).run();
      } catch (e) {}
      try { await env.DB.prepare("ALTER TABLE telegram_activations ADD COLUMN lang TEXT DEFAULT 'id'").run(); } catch (e) {}
      try {
        await env.DB.prepare(`
          INSERT OR REPLACE INTO telegram_activations (code, email, tier, vip_until, is_owner, is_affiliate, expires_at, lang)
          VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        `).bind(
          activationCode, user.email, tier, vipUntil,
          isOwner ? 1 : 0, isAffiliate ? 1 : 0,
          Date.now() + 86400000, // Berlaku 24 jam
          botLang(paramLang)
        ).run();
        activationSaved = true;
      } catch (e1) {
        try {
          await env.DB.prepare(`
            INSERT OR REPLACE INTO telegram_activations (code, email, tier, vip_until, is_owner, is_affiliate, expires_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
          `).bind(
            activationCode, user.email, tier, vipUntil,
            isOwner ? 1 : 0, isAffiliate ? 1 : 0,
            Date.now() + 86400000
          ).run();
          activationSaved = true;
        } catch (e2) {}
      }
    }
    if (!activationSaved) {
      return Response.json({
        ok: false,
        error: 'ACTIVATION_STORE_FAILED',
        message: 'Kode aktivasi bot tidak bisa disimpan ke database. Hubungi owner XStarZG; jangan menekan START berulang karena kodenya tidak akan dikenali.'
      }, { status: 503, headers: CORS });
    }

    // vipUntil WAJIB ikut ditandatangani: tanpa itu webhook memberi masa aktif
    // default 35 hari sehingga VIP yang sudah habis tetap bisa mengaktifkan bot.
    const activationToken = await signJwt({
      email: user.email,
      tier,
      isOwner: isOwner ? 1 : 0,
      isAffiliate: isAffiliate ? 1 : 0,
      vipUntil: isOwner ? 9999999999999 : vipUntil
    }, env.JWT_SECRET || 'xstarzg-2026-quant-secret');

    // Deep link hanya jika botUsername sah (bukan dummy agar tidak error "Username not found")
    const deepLink = botUsername ? `https://t.me/${botUsername}?start=${activationCode}` : null;

    return Response.json({
      ok: true,
      isVip: true,
      vip: true,
      isOwner,
      email: user.email,
      tier,
      botUsername: botUsername || null,
      botConfigured: !!botUsername,
      deepLink,
      authToken: activationToken,
      activationCode,
      linkedChatId,
      isLinked: !!linkedChatId,
      pairs,
      webhookSecretSet: isOwner ? await webhookSecretPresent(env) : false
    }, { status: 200, headers: CORS });
  }

  // POST: Menghubungkan manual chat_id, set_bot_config (khusus owner), atau putus koneksi
  if (request.method === 'POST') {
    try {
      const body = await request.json();
      const action = body.action || 'link';

      // Jalur khusus Owner: Konfigurasi Bot Resmi langsung dari UI
      if (action === 'set_bot_config') {
        if (!isOwner) {
          return Response.json({ ok: false, error: 'Hanya Owner yang dapat mengatur bot resmi.' }, { status: 403, headers: CORS });
        }
        const newBotUsername = String(body.botUsername || '').trim().replace(/^@/, '');
        const newBotToken = String(body.botToken || '').trim().replace(/^bot/i, '');
        /* Secret webhook opsional: Telegram hanya menerima karakter A-Z a-z 0-9 _ -.
           Disimpan di D1 agar Owner bisa mengaktifkannya tanpa dashboard Cloudflare. */
        const newHookSecret = String(body.webhookSecret || '').trim();
        if (newHookSecret && !/^[A-Za-z0-9_-]{8,256}$/.test(newHookSecret)) {
          return Response.json({ ok: false, error: 'Secret webhook harus 8-256 karakter: huruf, angka, garis bawah, atau strip.' }, { status: 400, headers: CORS });
        }
        if (newHookSecret) {
          await setSystemSetting(env, 'telegram_webhook_secret', newHookSecret);
        }

        /* Secret webhook boleh disimpan SENDIRIAN: token bot sudah tersimpan di
           D1, jadi Owner tidak perlu mengirim username ulang hanya untuk
           mengunci webhook. Sebelumnya permintaan seperti itu ditolak 400. */
        if (!newBotUsername && !newBotToken && !newHookSecret) {
          return Response.json({ ok: false, error: 'Masukkan username bot, bot token, atau webhook secret.' }, { status: 400, headers: CORS });
        }

        let resolvedUsername = newBotUsername;
        if (newBotToken) {
          await setSystemSetting(env, 'telegram_bot_token', newBotToken);
          // Cek username dari getMe
          try {
            const meRes = await fetch(`https://api.telegram.org/bot${newBotToken}/getMe`);
            if (meRes.ok) {
              const meData = await meRes.json();
              if (meData && meData.ok && meData.result && meData.result.username) {
                resolvedUsername = meData.result.username;
              }
            }
          } catch (e) {}
          // Setel webhook otomatis jika token baru disimpan
          await ensureWebhookRegistered(request, env, newBotToken);
        }

        if (resolvedUsername) {
          await setSystemSetting(env, 'telegram_bot_username', resolvedUsername);
        }

        /* Secret baru hanya berlaku setelah webhook didaftarkan ulang dengan
           secret_token yang sama. Kalau tidak didaftarkan ulang, Telegram tetap
           mengirim tanpa header secret dan webhook menolak semua update. */
        if (newHookSecret) {
          const tokenForHook = newBotToken ||
            (env && env.TELEGRAM_BOT_TOKEN) ||
            (await getSystemSetting(env, 'telegram_bot_token')) || '';
          if (tokenForHook) {
            try { await ensureWebhookRegistered(request, env, tokenForHook); } catch (e) {}
          }
        }

        return Response.json({
          ok: true,
          botUsername: resolvedUsername,
          webhookSecretSet: !!newHookSecret,
          message: newHookSecret
            ? 'Pengaturan bot & webhook secret berhasil disimpan!'
            : 'Pengaturan bot resmi berhasil disimpan!'
        }, { status: 200, headers: CORS });
      }

      /* ---- Cakupan pair (item: bot tidak boleh mengirim pair yang tidak dibuka) ----
         Aplikasi memanggil follow_pair setiap kali pengguna membuka pair di
         Terminal, dan set_pair_scope saat pengguna memilih "semua pair".
         Tanpa daftar ini, bot hanya diam untuk sinyal pemindaian pasar. */
      if (action === 'follow_pair' || action === 'set_pair_scope') {
        if (!env || !env.DB) {
          return Response.json({ ok: false, error: 'Database belum siap.' }, { status: 503, headers: CORS });
        }
        try {
          await env.DB.prepare("ALTER TABLE telegram_subscribers ADD COLUMN pairs TEXT DEFAULT ''").run();
        } catch (e) {}
        let current = [];
        try {
          const row = await env.DB.prepare('SELECT pairs FROM telegram_subscribers WHERE email = ?1').bind(user.email).first();
          current = parsePairs(row && row.pairs);
        } catch (e) {}
        let next = current;
        if (action === 'set_pair_scope') {
          next = body.all ? ['*'] : [];
        } else {
          const sym = String(body.symbol || '').trim().toUpperCase();
          next = body.follow === false ? removePair(current, sym) : addPair(current, sym);
        }
        try {
          await env.DB.prepare('UPDATE telegram_subscribers SET pairs = ?1 WHERE LOWER(email) = LOWER(?2)')
            .bind(serialisePairs(next), user.email).run();
        } catch (e) {
          return Response.json({ ok: false, error: 'Gagal menyimpan daftar pair.' }, { status: 500, headers: CORS });
        }
        return Response.json({ ok: true, pairs: parsePairs(next) }, { status: 200, headers: CORS });
      }

      if (action === 'unlink') {
        if (env && env.DB) {
          await env.DB.prepare('DELETE FROM telegram_subscribers WHERE email = ?1').bind(user.email).run();
        }
        return Response.json({ ok: true, isLinked: false }, { status: 200, headers: CORS });
      }

      if (action === 'test_ping') {
        let targetChatId = body.chatId;
        let subLang = body.lang;
        if (env && env.DB) {
          const row = await env.DB.prepare('SELECT chat_id, lang FROM telegram_subscribers WHERE email = ?1').bind(user.email).first();
          if (row) {
            if (!targetChatId && row.chat_id) targetChatId = row.chat_id;
            if (!subLang) subLang = row.lang;
          }
        }
        if (!targetChatId) {
          return Response.json({ ok: false, error: 'Belum ada Chat ID Telegram yang terhubung.' }, { status: 400, headers: CORS });
        }
        const activeBotToken = botToken || (env && env.TELEGRAM_BOT_TOKEN);
        if (!activeBotToken) {
          return Response.json({ ok: false, error: 'Bot token is not configured on the server.' }, { status: 400, headers: CORS });
        }
        const cleanToken = String(activeBotToken).trim().replace(/^bot/i, '');
        try {
          const tRes = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: targetChatId,
              text: BOT_TEXT[botLang(subLang)].test({ chatId: targetChatId, email: user.email }),
              parse_mode: 'HTML'
            })
          });
          const tData = await tRes.json();
          if (tData && tData.ok) {
            return Response.json({ ok: true, message: 'Pesan tes berhasil dikirim ke Telegram Anda!' }, { status: 200, headers: CORS });
          }
          const rejected = telegramTargetError((tData && tData.description) || ('HTTP ' + tRes.status), botUsername);
          return Response.json({ ok: false, ...rejected }, { status: 400, headers: CORS });
        } catch (err) {
          return Response.json({ ok: false, error: err.message }, { status: 500, headers: CORS });
        }
      }

      if (action === 'send_alert' || action === 'send_signal') {
        let targetChatId = body.chatId;
        if (!targetChatId && env && env.DB) {
          const row = await env.DB.prepare('SELECT chat_id FROM telegram_subscribers WHERE email = ?1').bind(user.email).first();
          if (row && row.chat_id) targetChatId = row.chat_id;
        }
        if (!targetChatId) {
          return Response.json({ ok: false, error: 'Belum ada Chat ID Telegram yang terhubung.' }, { status: 400, headers: CORS });
        }
        const activeBotToken = botToken || (env && env.TELEGRAM_BOT_TOKEN);
        if (!activeBotToken) {
          return Response.json({ ok: false, error: 'Bot token is not configured on the server.' }, { status: 400, headers: CORS });
        }
        const cleanToken = String(activeBotToken).trim().replace(/^bot/i, '');
        const alertText = String(body.text || '').slice(0, 4000);
        if (!alertText) {
          return Response.json({ ok: false, error: 'Message text must not be empty.' }, { status: 400, headers: CORS });
        }
        try {
          const tRes = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: targetChatId,
              text: alertText,
              parse_mode: 'HTML'
            })
          });
          const tData = await tRes.json();
          if (tData && tData.ok) {
            return Response.json({ ok: true, message: 'Notifikasi sinyal terkirim ke Telegram!', ...tData }, { status: 200, headers: CORS });
          } else {
            return Response.json({ ok: false, error: (tData && tData.description) || 'Gagal mengirim pesan ke Telegram.' }, { status: 400, headers: CORS });
          }
        } catch (err) {
          return Response.json({ ok: false, error: err.message }, { status: 500, headers: CORS });
        }
      }

      const chatId = String(body.chatId || '').trim().replace(/^(id\s*[:=]\s*)/i, '').replace(/\s+/g, '');
      if (!chatId || !/^-?\d+$/.test(chatId)) {
        return Response.json({ ok: false, error: 'Invalid Chat ID (it must be your numeric Telegram UID).' }, { status: 400, headers: CORS });
      }

      const tier = isOwner ? 'OWNER' : (isAffiliate ? 'AFFILIATE' : 'VIP');
      const vipUntil = isOwner ? 9999999999999 : (d1Until || user.vipUntil || 0);
      const clientLang = (body.lang || '').slice(0, 5).toLowerCase() === 'id' ? 'id' : 'en';

      /* Verifikasi nyata ke Telegram SEBELUM menyimpan apa pun. Dulu baris
         subscriber disimpan dan UI langsung menulis "Connected", padahal
         sendMessage-nya gagal "chat not found" karena akun itu belum pernah
         menekan START di bot resmi — pengguna VIP baru lalu mengira sistemnya
         rusak. Sekarang: kirim dulu, simpan hanya bila Telegram menerimanya. */
      const activeBotToken = botToken || (env && env.TELEGRAM_BOT_TOKEN);
      const cleanToken = activeBotToken ? String(activeBotToken).trim().replace(/^bot/i, '') : '';
      let delivered = false;
      if (cleanToken) {
        const welcomeText = BOT_TEXT[botLang(body.lang)].welcome({ email: user.email, tier });
        const sent = await sendTelegramHtml(cleanToken, chatId, welcomeText);
        if (!sent.ok) {
          const rejected = telegramTargetError(sent.description, botUsername);
          return Response.json({ ok: false, ...rejected }, { status: 400, headers: CORS });
        }
        delivered = true;
      }

      if (env && env.DB) {
        try {
          await env.DB.prepare(`
            INSERT INTO telegram_subscribers (chat_id, email, tier, vip_until, is_owner, is_affiliate, registered_at, lang)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ON CONFLICT(chat_id) DO UPDATE SET
              email = excluded.email,
              tier = excluded.tier,
              vip_until = excluded.vip_until,
              is_owner = excluded.is_owner,
              is_affiliate = excluded.is_affiliate,
              registered_at = excluded.registered_at,
              lang = excluded.lang
          `).bind(
            chatId,
            user.email,
            tier,
            vipUntil,
            isOwner ? 1 : 0,
            isAffiliate ? 1 : 0,
            new Date().toISOString(),
            clientLang
          ).run();
        } catch (e) {
          await env.DB.prepare(`
            INSERT INTO telegram_subscribers (chat_id, email, tier, vip_until, is_owner, is_affiliate, registered_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(chat_id) DO UPDATE SET
              email = excluded.email,
              tier = excluded.tier,
              vip_until = excluded.vip_until,
              is_owner = excluded.is_owner,
              is_affiliate = excluded.is_affiliate,
              registered_at = excluded.registered_at
          `).bind(
            chatId,
            user.email,
            tier,
            vipUntil,
            isOwner ? 1 : 0,
            isAffiliate ? 1 : 0,
            new Date().toISOString()
          ).run();
        }
      }

      return Response.json({
        ok: true,
        isLinked: true,
        chatId,
        delivered,
        verified: delivered,
        message: delivered
          ? 'Akun Telegram VIP berhasil dihubungkan dan sudah menerima pesan sambutan.'
          : 'Akun Telegram VIP tersimpan, tetapi token bot belum terpasang sehingga pengiriman belum bisa diverifikasi.'
      }, { status: 200, headers: CORS });
    } catch (err) {
      return Response.json({ ok: false, error: err.message }, { status: 500, headers: CORS });
    }
  }

  return Response.json({ ok: false, error: 'Method not allowed' }, { status: 405, headers: CORS });
}
