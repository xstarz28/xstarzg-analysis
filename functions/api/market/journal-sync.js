import { authenticateRequest, isOwnerEmail, OWNER_EMAILS } from '../../lib/auth.js';
import { parsePairs, pairMatches } from '../../lib/pair-scope.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sentinel-Key',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};
const MAX_ACTIVE_AGE = 24 * 60 * 60 * 1000;
// Per-isolate caches: DDL and maintenance must not run on every request, because
// scanning whole tables each call is what exhausts the D1 rows_read quota.
let _journalTablesReady = false;
let _journalLastMaintenance = 0;
let _journalLastStaleSweep = 0;
const memoryLocks = new Map();
const memoryOutcomes = [];
const memoryTombstones = new Map();

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

async function ensureTable(db) {
  // DDL hanya sekali per isolate — tidak perlu diulang tiap request.
  if (!_journalTablesReady) {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS cloud_signal_locks (
        id TEXT PRIMARY KEY, symbol TEXT NOT NULL, tf TEXT NOT NULL,
        direction TEXT NOT NULL, entry REAL NOT NULL, sl REAL NOT NULL,
        tp1 REAL NOT NULL, tp2 REAL, tp3 REAL, sl_plus REAL,
        be_plus_active INTEGER DEFAULT 0, filled INTEGER DEFAULT 0,
        score INTEGER NOT NULL, status TEXT DEFAULT 'ACTIVE',
        issued_at INTEGER NOT NULL, outcome_status TEXT,
        outcome_reason TEXT, outcome_at INTEGER, payload TEXT,
        owner_email TEXT, channel TEXT DEFAULT 'sentinel'
      )
    `).run();
    for (const column of ['owner_email TEXT', "channel TEXT DEFAULT 'sentinel'"]) {
      try {
        await db.prepare(`ALTER TABLE cloud_signal_locks ADD COLUMN ${column}`).run();
      } catch (error) {
        if (!/duplicate column name/i.test(String(error && error.message || error))) throw error;
      }
    }
    // Satu kali per isolate: baris lama yang channel-nya NULL tidak boleh hilang.
    try { await db.prepare("UPDATE cloud_signal_locks SET channel = 'sentinel' WHERE channel IS NULL").run(); } catch (e) {}
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS cloud_journal_tombstones (
        owner_email TEXT PRIMARY KEY, cleared_at INTEGER NOT NULL
      )
    `).run();
    for (const ddl of [
      'CREATE INDEX IF NOT EXISTS idx_csl_channel_status ON cloud_signal_locks(channel, status, issued_at)',
      'CREATE INDEX IF NOT EXISTS idx_csl_channel_owner ON cloud_signal_locks(channel, owner_email, status)',
      'CREATE INDEX IF NOT EXISTS idx_csl_outcome ON cloud_signal_locks(channel, status, outcome_at)',
      /* Riwayat dibaca "terbaru dulu, LIMIT 60". Tanpa indeks pada outcome_at,
         setiap GET memindai SELURUH baris kanal untuk mengurutkan — inilah yang
         membuat rows_read D1 naik ratusan ribu sehari. */
      'CREATE INDEX IF NOT EXISTS idx_csl_channel_outcome_time ON cloud_signal_locks(channel, outcome_at)'
    ]) {
      try { await db.prepare(ddl).run(); } catch (e) {}
    }
    _journalTablesReady = true;
  }
  // Pemangkasan hanya sesekali (maks 1x per jam per isolate) supaya tidak
  // memindai seluruh tabel tiap request.
  const now = Date.now();
  if (now - _journalLastMaintenance > 60 * 60 * 1000) {
    _journalLastMaintenance = now;
    try { await db.prepare("DELETE FROM cloud_signal_locks WHERE status != 'ACTIVE' AND issued_at < ?1").bind(now - 180 * 24 * 60 * 60 * 1000).run(); } catch (e) {}
    try { await db.prepare("DELETE FROM cloud_signal_locks WHERE status = 'ACTIVE' AND issued_at < ?1").bind(now - 7 * 24 * 60 * 60 * 1000).run(); } catch (e) {}
  }
}

async function resolveScope(request, env) {
  const sentinelKey = request.headers.get('X-Sentinel-Key') || '';
  if (sentinelKey && env.SENTINEL_SECRET && sentinelKey === env.SENTINEL_SECRET) {
    return { channel: 'sentinel', email: null };
  }
  const user = await authenticateRequest(request, env);
  if (user && typeof user.email === 'string' && user.email.trim()) {
    return { channel: 'user', email: user.email.trim().toLowerCase() };
  }
  return null;
}

function response(data, status = 200) {
  return Response.json(data, { status, headers: CORS });
}

function formatLock(row) {
  try {
    const parsed = row.payload ? JSON.parse(row.payload) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        ...parsed,
        id: row.id,
        ownerEmail: row.owner_email || null,
        created: parsed.created || row.issued_at,
        issuedAt: parsed.issuedAt || row.issued_at,
        bePlusActive: !!(parsed.bePlusActive || row.be_plus_active),
        notifiedSlPlus: !!(parsed.notifiedSlPlus || parsed.slPlusAlerted),
        slPlusAlerted: !!(parsed.notifiedSlPlus || parsed.slPlusAlerted)
      };
    }
  } catch (e) {}
  return {
    id: row.id, symbol: row.symbol, tf: row.tf, direction: row.direction,
    ownerEmail: row.owner_email || null,
    entry: row.entry, sl: row.sl, tp1: row.tp1, tp2: row.tp2, tp3: row.tp3,
    slPlus: row.sl_plus, bePlusActive: !!row.be_plus_active, filled: !!row.filled,
    notifiedSlPlus: !!row.be_plus_active, slPlusAlerted: !!row.be_plus_active,
    score: row.score, status: row.status, issuedAt: row.issued_at, created: row.issued_at
  };
}

function scopeId(scope, symbol, tf) {
  const key = `${String(symbol).toUpperCase()}|${tf}`;
  return scope.channel === 'sentinel' ? key : `user:${scope.email}:${key}`;
}

/* ==================== NOTIFIKASI ENTRY SAAT SETUP DITERBITKAN ====================
   Sebelumnya notifikasi entry hanya dikirim oleh sentinel GitHub Actions yang
   dijadwalkan tiap 5 menit. Antrean cron GitHub sering tertunda berjam-jam, jadi
   entry tidak pernah diumumkan sementara notifikasi SL/TP tetap datang ketika bot
   akhirnya berjalan — persis keluhan "ada notif SL tapi tidak ada notif entry".
   Sekarang pengumuman dikirim langsung dari server saat lock disimpan, dan baru
   menjadi cadangan bila gagal (sentinel tetap mengumumkan lock tanpa flag ini). */
function fmtPrice(value, symbol) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '-';
  const s = String(symbol || '').toUpperCase();
  if (s.includes('JPY')) return n.toFixed(3);
  if (n >= 100) return n.toFixed(2);
  if (n < 1) return n.toFixed(5);
  return n.toFixed(4);
}

async function telegramBotTokenFor(env) {
  let token = String((env && env.TELEGRAM_BOT_TOKEN) || '').trim().replace(/^bot/i, '');
  if (!token && env && env.DB) {
    try {
      const row = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'telegram_bot_token'").first();
      if (row && row.value) token = String(row.value).trim().replace(/^bot/i, '');
    } catch (e) {}
  }
  return token;
}

/* Siapa yang menerima pengumuman entry:
   - ownerEmail terisi -> HANYA akun itu (jurnal pribadi tidak boleh bocor).
   - ownerEmail kosong -> sinyal bot, hanya subscriber yang membuka pair itu.
   Dulu semua VIP menerima semua pair dan semua entri manual orang lain. */
async function telegramTargetsFor(env, symbol, ownerEmail) {
  if (!env || !env.DB) return [];
  const now = Date.now();
  const where = `
      WHERE is_owner = 1 OR is_affiliate = 1 OR tier = 'OWNER' OR tier = 'OWNER_VIP'
        OR (vip_until IS NOT NULL AND vip_until > ?1)
    `;
  let rows = [];
  const owner = String(ownerEmail || '').trim().toLowerCase();
  if (owner) {
    try {
      const res = await env.DB.prepare('SELECT chat_id, email, lang FROM telegram_subscribers WHERE LOWER(email) = ?1')
        .bind(owner).all();
      rows = (res && res.results) || [];
    } catch (e) {
      return [];
    }
    return rows
      .filter(row => row && row.chat_id)
      .map(row => ({
        chatId: String(row.chat_id),
        lang: String(row.lang || '').toLowerCase().trim() === 'id' ? 'id' : 'en'
      }));
  }
  try {
    const res = await env.DB.prepare(`SELECT chat_id, email, lang, pairs FROM telegram_subscribers ${where}`)
      .bind(now).all();
    rows = (res && res.results) || [];
  } catch (e) {
    try {
      const res = await env.DB.prepare(`SELECT chat_id, email, lang FROM telegram_subscribers ${where}`)
        .bind(now).all();
      rows = (res && res.results) || [];
    } catch (e2) {
      return [];
    }
  }
  return rows
    .filter(row => row && row.chat_id)
    .filter(row => pairMatches(parsePairs(row.pairs), symbol))
    .map(row => ({
      chatId: String(row.chat_id),
      lang: String(row.lang || '').toLowerCase().trim() === 'id' ? 'id' : 'en'
    }));
}

export function buildEntryAlert(lock, lang) {
  const sym = String(lock.symbol).toUpperCase();
  const tf = String(lock.tf);
  const isLong = String(lock.direction).toUpperCase() === 'LONG';
  const score = Number(lock.score) || 0;
  const entry = fmtPrice(lock.entry, sym);
  const sl = fmtPrice(lock.sl, sym);
  const tp1 = fmtPrice(lock.tp1, sym);
  const tp2 = Number(lock.tp2) > 0 ? fmtPrice(lock.tp2, sym) : null;
  const tp3 = Number(lock.tp3) > 0 ? fmtPrice(lock.tp3, sym) : null;
  const dirId = isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT';
  const orderType = lock.orderType || (isLong ? 'BUY LIMIT' : 'SELL LIMIT');
  /* Label otak sinyal WAJIB sesuai timeframe. Dulu setiap pesan menulis
     "🎯 SNIPER", sehingga sinyal M5 dari tab SCALPING diumumkan sebagai sniper.
     M1/M5/M15 = scalping; M30 ke atas = sniper. */
  const modeRaw = String((lock.mode || (lock.analysis && lock.analysis.mode) || '')).toLowerCase();
  const isScalp = modeRaw === 'scalping' || ['M1', 'M5', 'M15'].includes(tf);
  const modeTag = isScalp ? '⚡ SCALPING' : '🎯 SNIPER';
  /* R dihitung dari level lock, bukan ditulis mati 1.1R. TP1 yang jauh dari
     entry tidak boleh tampil sebagai "~1.1R". */
  const risk = Math.abs(Number(lock.entry) - Number(lock.sl));
  const rText = (value) => {
    const v = Number(value);
    if (!(risk > 0) || !(v > 0)) return '';
    return ' (~' + (Math.abs(v - Number(lock.entry)) / risk).toFixed(1) + 'R)';
  };
  if (lang === 'id') {
    return '🎯 <b>[XSTARZG — SETUP BARU MASUK JURNAL]</b>\n\n' +
      `Aset: <b>${sym}</b> (${tf} • ${modeTag})\n` +
      `Setup: <b>${dirId}</b>\n` +
      `Skor Konfluensi: <b>${score}%</b>\n\n` +
      `📌 <b>Tipe Order:</b> <code>${orderType}</code>\n` +
      `🎯 <b>Entry:</b> <code>${entry}</code>\n` +
      `🛡️ <b>Stop Loss:</b> <code>${sl}</code>\n` +
      `✅ <b>TP1:</b> <code>${tp1}</code>${rText(lock.tp1)}\n` +
      (tp2 ? `✅ <b>TP2:</b> <code>${tp2}</code>${rText(lock.tp2)}\n` : '') +
      (tp3 ? `🚀 <b>TP3:</b> <code>${tp3}</code>${rText(lock.tp3)}\n` : '') +
      '\n🔒 <i>Saat harga menyentuh TP1, bot mengirim peringatan SL+ supaya stop loss digeser ke entry. Notifikasi SL+/TP/SL dikirim saat level tersentuh, bukan menunggu cron.</i>';
  }
  return '🎯 <b>[XSTARZG — NEW SETUP ADDED TO JOURNAL]</b>\n\n' +
    `Asset: <b>${sym}</b> (${tf} • ${modeTag})\n` +
    `Setup: <b>${isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT'}</b>\n` +
    `Confluence Score: <b>${score}%</b>\n\n` +
    `📌 <b>Order Type:</b> <code>${orderType}</code>\n` +
    `🎯 <b>Entry:</b> <code>${entry}</code>\n` +
    `🛡️ <b>Stop Loss:</b> <code>${sl}</code>\n` +
    `✅ <b>TP1:</b> <code>${tp1}</code>${rText(lock.tp1)}\n` +
    (tp2 ? `✅ <b>TP2:</b> <code>${tp2}</code>${rText(lock.tp2)}\n` : '') +
    (tp3 ? `🚀 <b>TP3:</b> <code>${tp3}</code>${rText(lock.tp3)}\n` : '') +
    '\n🔒 <i>When price touches TP1 the bot sends an SL+ alert so you can move the stop loss to entry. SL+/TP/SL alerts fire when a level is touched, not on a cron schedule.</i>';
}

async function announceEntryLock(env, lock) {
  try {
    const token = await telegramBotTokenFor(env);
    if (!token) return false;
    const targets = await telegramTargetsFor(env, lock && lock.symbol, lock && lock.ownerEmail);
    if (!targets.length) return false;
    const idText = buildEntryAlert(lock, 'id');
    const enText = buildEntryAlert(lock, 'en');
    let sent = 0;
    for (const target of targets) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: target.chatId,
            text: target.lang === 'id' ? idText : enText,
            parse_mode: 'HTML'
          })
        });
        const data = await res.json();
        if (data && data.ok) sent++;
      } catch (e) {}
      await new Promise(r => setTimeout(r, 40));
    }
    return sent > 0;
  } catch (e) {
    return false;
  }
}

/* Tandai lock sudah diumumkan agar sentinel (cadangan) tidak mengirim ulang
   pesan entry yang sama pada siklus berikutnya. */
async function markEntryAnnounced(env, id) {
  try {
    await env.DB.prepare("UPDATE cloud_signal_locks SET payload = json_set(payload, '$.announcedHighScoreAt', ?1) WHERE id = ?2")
      .bind(Date.now(), String(id)).run();
    return true;
  } catch (e) {
    return false;
  }
}

export async function onRequestGet(context) {
  const req = context.request;
  const env = context.env || {};
  const scope = await resolveScope(req, env);
  const sentinelAuthorized = !!req.headers.get('X-Sentinel-Key') &&
    !!env.SENTINEL_SECRET && req.headers.get('X-Sentinel-Key') === env.SENTINEL_SECRET;
  // Sentinel's existing unauthenticated GET remains isolated to its own channel.
  const access = scope || { channel: 'sentinel', email: null };
  const ownerEmails = OWNER_EMAILS.map(email => email.toLowerCase());
  const now = Date.now();
  const staleThreshold = now - MAX_ACTIVE_AGE;
  /* Riwayat dibatasi 30 hari. Tanpa batas ini kueri harus memindai seluruh
     arsip untuk menemukan 60 baris terbaru — mahal di rows_read D1. */
  const outcomeSince = now - 30 * 24 * 60 * 60 * 1000;

  if (!env.DB) {
    const locks = Array.from(memoryLocks.entries()).filter(([, lock]) =>
      sentinelAuthorized
        ? lock.channel === 'user' && isOwnerEmail(lock.email)
        : lock.channel === access.channel && lock.email === access.email
    );
    const activeLocks = locks.map(([, lock]) => lock).filter(lock =>
      lock.status === 'ACTIVE' && (lock.issuedAt || lock.created || 0) >= staleThreshold
    ).map(lock => {
      const { channel, email, ...publicLock } = lock;
      return { ...publicLock, ownerEmail: isOwnerEmail(email) ? email : null };
    });
    const outcomes = memoryOutcomes.filter(item =>
      sentinelAuthorized
        ? item.channel === 'user' && isOwnerEmail(item.email)
        : item.channel === access.channel && item.email === access.email
    ).slice(-60).map(item => {
      const { channel, email, ...publicOutcome } = item;
      return { ...publicOutcome, ownerEmail: isOwnerEmail(email) ? email : null };
    });
    return response({ ok: true, activeLocks, recentOutcomes: outcomes, outcomes });
  }

  try {
    await ensureTable(env.DB);
    const where = sentinelAuthorized
      ? `channel = 'user' AND owner_email IN (${ownerEmails.map((_, i) => `?${i + 1}`).join(', ')})`
      : access.channel === 'sentinel' ? "channel = 'sentinel'" : 'channel = ?1 AND owner_email = ?2';
    const stale = sentinelAuthorized
      ? env.DB.prepare(`UPDATE cloud_signal_locks SET status = 'EXPIRED', outcome_status = 'EXPIRED', outcome_reason = 'Stale lock auto-expired (>24h)', outcome_at = ?${ownerEmails.length + 1} WHERE ${where} AND status = 'ACTIVE' AND issued_at < ?${ownerEmails.length + 2}`)
        .bind(...ownerEmails, now, staleThreshold)
      : access.channel === 'sentinel'
      ? env.DB.prepare("UPDATE cloud_signal_locks SET status = 'EXPIRED', outcome_status = 'EXPIRED', outcome_reason = 'Stale lock auto-expired (>24h)', outcome_at = ?1 WHERE channel = 'sentinel' AND status = 'ACTIVE' AND issued_at < ?2").bind(now, staleThreshold)
      : env.DB.prepare("UPDATE cloud_signal_locks SET status = 'EXPIRED', outcome_status = 'EXPIRED', outcome_reason = 'Stale lock auto-expired (>24h)', outcome_at = ?1 WHERE channel = ?2 AND owner_email = ?3 AND status = 'ACTIVE' AND issued_at < ?4").bind(now, access.channel, access.email, staleThreshold);
    // Penyapuan stale (ACTIVE -> EXPIRED) memindai baris; batasi agar tidak
    // berjalan pada setiap GET. Hasil aktif tetap disaring issued_at >= threshold.
    if (Date.now() - _journalLastStaleSweep > 5 * 60 * 1000) {
      _journalLastStaleSweep = Date.now();
      await stale.run();
    }
    const activeQuery = sentinelAuthorized
      ? env.DB.prepare(`SELECT * FROM cloud_signal_locks WHERE ${where} AND status = 'ACTIVE' AND issued_at >= ?${ownerEmails.length + 1} ORDER BY issued_at DESC LIMIT 60`)
        .bind(...ownerEmails, staleThreshold)
      : access.channel === 'sentinel'
      ? env.DB.prepare(`SELECT * FROM cloud_signal_locks WHERE ${where} AND status = 'ACTIVE' AND issued_at >= ?1 ORDER BY issued_at DESC LIMIT 60`).bind(staleThreshold)
      : env.DB.prepare(`SELECT * FROM cloud_signal_locks WHERE ${where} AND status = 'ACTIVE' AND issued_at >= ?3 ORDER BY issued_at DESC LIMIT 60`).bind(access.channel, access.email, staleThreshold);
    const outcomeQuery = sentinelAuthorized
      ? env.DB.prepare(`SELECT * FROM cloud_signal_locks WHERE ${where} AND status != 'ACTIVE' AND outcome_at >= ?${ownerEmails.length + 1} ORDER BY outcome_at DESC LIMIT 60`)
        .bind(...ownerEmails, outcomeSince)
      : access.channel === 'sentinel'
      ? env.DB.prepare(`SELECT * FROM cloud_signal_locks WHERE ${where} AND status != 'ACTIVE' AND outcome_at >= ?1 ORDER BY outcome_at DESC LIMIT 60`).bind(outcomeSince)
      : env.DB.prepare(`SELECT * FROM cloud_signal_locks WHERE ${where} AND status != 'ACTIVE' AND outcome_at >= ?3 ORDER BY outcome_at DESC LIMIT 60`).bind(access.channel, access.email, outcomeSince);
    const [activeRes, outcomeRes] = await Promise.all([activeQuery.all(), outcomeQuery.all()]);
    const activeLocks = (activeRes.results || []).map(formatLock);
    const outcomes = (outcomeRes.results || []).map(row => ({
      id: row.id, symbol: row.symbol, tf: row.tf, direction: row.direction,
      status: row.outcome_status || row.status, reason: row.outcome_reason || '',
      at: row.outcome_at || row.issued_at, entry: row.entry, score: row.score,
      /* Level risiko wajib ikut: tanpa ini baris terminal di jurnal tampil
         "SL -- • TP1 --" walau lock aslinya punya level lengkap. */
      sl: row.sl, tp1: row.tp1, tp2: row.tp2, slPlus: row.sl_plus,
      bePlusActive: !!row.be_plus_active, filled: !!row.filled
    }));
    return response({ ok: true, activeLocks, recentOutcomes: outcomes, outcomes });
  } catch (err) {
    return response({ ok: false, error: err.message }, 500);
  }
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const req = context.request;
  try {
    const body = await req.json();
    const { action, lock, outcome } = body || {};
    const scope = await resolveScope(req, env);
    if (!scope) return response({ ok: false, error: 'Authentication required' }, 401);
    const ownerEmails = OWNER_EMAILS.map(email => email.toLowerCase());

    if (action === 'clear_user_journal') {
      if (scope.channel !== 'user') return response({ ok: false, error: 'User authentication required' }, 403);
      const clearedAt = Date.now();
      memoryTombstones.set(scope.email, clearedAt);
      for (const [id, item] of memoryLocks) {
        if (item.channel === 'user' && item.email === scope.email) memoryLocks.delete(id);
      }
      for (let i = memoryOutcomes.length - 1; i >= 0; i--) {
        if (memoryOutcomes[i].channel === 'user' && memoryOutcomes[i].email === scope.email) memoryOutcomes.splice(i, 1);
      }
      if (env.DB) {
        await ensureTable(env.DB);
        await env.DB.prepare(`
          INSERT INTO cloud_journal_tombstones (owner_email, cleared_at) VALUES (?1, ?2)
          ON CONFLICT(owner_email) DO UPDATE SET cleared_at = excluded.cleared_at
        `).bind(scope.email, clearedAt).run();
        await env.DB.prepare('DELETE FROM cloud_signal_locks WHERE channel = ?1 AND owner_email = ?2')
          .bind('user', scope.email).run();
      }
      return response({ ok: true, clearedAt });
    }

    if (action !== 'save_lock' && action !== 'record_outcome') {
      return response({ ok: false, error: 'Invalid action or parameters' }, 400);
    }
    if (scope.channel === 'user' && action === 'save_lock') {
      const analysis = lock && lock.analysis;
      const score = Number((analysis && (analysis.confluenceScore || analysis.convictionScore)) || (lock && lock.score));
      const alignment = analysis && analysis.topDown && analysis.topDown.alignmentStatus;
      const aligned = analysis && analysis.htfLtfAligned === true &&
        ((analysis.direction === 'LONG' && alignment === 'ALIGNED_BULLISH') ||
         (analysis.direction === 'SHORT' && alignment === 'ALIGNED_BEARISH'));
      const actionLabel = String((analysis && (analysis.action || analysis.label)) || '').trim().toUpperCase();
      const isBlockedAction = ['WAIT', 'WAIT_ZONE', 'WAIT ZONE', 'TUNGGU', 'NEUTRAL', 'UNALIGNED', 'HOLD'].includes(actionLabel) ||
        /\b(WAIT|TUNGGU|NO-TRADE|NEUTRAL|UNALIGNED|HOLD)\b/.test(actionLabel);
      const source = String((analysis && (analysis.feedSource || analysis.source)) || '').trim().toUpperCase();
      const spotOnlyMode = !!(analysis && (
        analysis.mode === 'investor' || (lock && lock.mode === 'investor') ||
        analysis.spotOnly === true || analysis.subMode === 'spot' || (lock && lock.subMode === 'spot')
      ));
      const symbolMatches = !analysis || !analysis.symbol ||
        String(analysis.symbol).toUpperCase() === String((lock && lock.symbol) || '').toUpperCase();
      const tfMatches = !analysis || !analysis.timeframe ||
        String(analysis.timeframe) === String((lock && lock.tf) || '');
      const directionMatches = !lock || !lock.direction || lock.direction === (analysis && analysis.direction);
      if (!lock || !lock.symbol || !lock.tf || !analysis || score < 78 ||
          !aligned || analysis.signalEligible !== true ||
          !['LONG', 'SHORT'].includes(analysis.direction) ||
          !symbolMatches || !tfMatches || !directionMatches ||
          isBlockedAction ||
          analysis.feedUnverified === true || analysis.__estFeed === true ||
          analysis.manualSelection !== true || !source || source === '-' ||
          /LOCAL|SEED|ESTIMATE|SYNTHETIC|FALLBACK|CALIBRATED|DEFAULT|ANCHOR/.test(source) ||
          (spotOnlyMode && analysis.direction !== 'LONG')) {
        return response({ ok: false, error: 'Signal does not meet journal admission requirements' }, 422);
      }
    }
    const item = action === 'save_lock' ? lock : outcome;
    if (!item || !item.symbol || !item.tf) return response({ ok: false, error: 'Invalid action or parameters' }, 400);
    /* ID TIDAK WAJIB. Sebelumnya lock yang diterbitkan bot (tanpa id) ditolak 400,
       sehingga jurnal cloud tidak pernah menerima posisi berjalan bot — dashboard
       menampilkan angka tapi instrumennya tidak ada. ID deterministik
       SIMBOL|TIMEFRAME dipakai untuk upsert channel sentinel. */
    const issuedAt = Number(item.issuedAt || item.at) || Date.now();
    const id = item.id ? String(item.id) : scopeId(scope, item.symbol, item.tf);

    if (!env.DB) {
      if (scope.channel === 'user' && action === 'save_lock' && issuedAt <= (memoryTombstones.get(scope.email) || 0)) {
        return response({ ok: false, error: 'Journal was cleared after this entry was created' }, 409);
      }
      if (action === 'save_lock') {
        if (scope.channel === 'sentinel' && item.id) {
          const existing = memoryLocks.get(String(item.id));
          if (existing && existing.channel === 'user' && isOwnerEmail(existing.email)) {
            const updatedLock = { ...lock, status: 'ACTIVE' };
            memoryLocks.set(existing.id, {
              ...existing, ...updatedLock, id: existing.id, channel: existing.channel, email: existing.email,
              status: 'ACTIVE', issuedAt
            });
            return response({ ok: true, id: existing.id });
          }
        }
        memoryLocks.set(id, { ...lock, id, status: 'ACTIVE', issuedAt, channel: scope.channel, email: scope.email });
      } else {
        if (scope.channel === 'sentinel' && outcome.id) {
          const existing = memoryLocks.get(String(outcome.id));
          if (existing) {
            existing.status = outcome.status || 'EXPIRED';
            memoryOutcomes.unshift({
              ...outcome, id: existing.id, at: Number(outcome.at) || Date.now(),
              channel: existing.channel, email: existing.email
            });
            return response({ ok: true, id: existing.id });
          }
        }
        const existing = memoryLocks.get(id);
        if (existing) existing.status = outcome.status || 'EXPIRED';
        memoryOutcomes.unshift({ ...outcome, id, at: Number(outcome.at) || Date.now(), channel: scope.channel, email: scope.email });
      }
      return response({ ok: true, id });
    }

    await ensureTable(env.DB);
    if (action === 'save_lock') {
      if (scope.channel === 'sentinel' && item.id) {
        const updated = await env.DB.prepare(`
          UPDATE cloud_signal_locks SET direction = ?1, entry = ?2, sl = ?3,
            tp1 = ?4, tp2 = ?5, tp3 = ?6, sl_plus = ?7, be_plus_active = ?8,
            filled = ?9, score = ?10, status = 'ACTIVE', issued_at = ?11, payload = ?12
          WHERE id = ?13 AND channel = 'user' AND owner_email IN (${ownerEmails.map((_, i) => `?${i + 14}`).join(', ')})
        `).bind(
          item.direction || 'LONG', Number(item.entry) || 0, Number(item.sl) || 0,
          Number(item.tp1) || 0, Number(item.tp2) || null, Number(item.tp3) || null,
          Number(item.slPlus) || null, item.bePlusActive ? 1 : 0, item.filled ? 1 : 0,
          Number(item.score) || 75, issuedAt, JSON.stringify({ ...item, status: 'ACTIVE' }), String(item.id), ...ownerEmails
        ).run();
        // Entri manual owner ditemukan -> selesai. Bila tidak, lock milik bot
        // tetap boleh di-upsert ke channel sentinel di bawah (jurnal bot nyata).
        if (updated.meta && updated.meta.changes) return response({ ok: true, id: String(item.id) });
      }
      if (scope.channel === 'user') {
        const tombstone = await env.DB.prepare('SELECT cleared_at FROM cloud_journal_tombstones WHERE owner_email = ?1').bind(scope.email).first();
        if (tombstone && issuedAt <= Number(tombstone.cleared_at)) {
          return response({ ok: false, error: 'Journal was cleared after this entry was created' }, 409);
        }
      }
      /* Deteksi entri BARU (bukan update posisi yang sudah berjalan): hanya entri
         baru yang diumumkan, supaya Telegram tidak menerima entry berulang setiap
         kali bot memperbarui filled/SL+ pada lock yang sama. */
      let firstInsert = false;
      if (scope.channel === 'user') {
        try {
          const existing = await env.DB.prepare('SELECT id FROM cloud_signal_locks WHERE id = ?1').bind(id).first();
          firstInsert = !existing;
        } catch (e) {}
      }
      await env.DB.prepare(`
        INSERT INTO cloud_signal_locks (
          id, symbol, tf, direction, entry, sl, tp1, tp2, tp3, sl_plus,
          be_plus_active, filled, score, status, issued_at, payload, owner_email, channel
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'ACTIVE', ?14, ?15, ?16, ?17)
        ON CONFLICT(id) DO UPDATE SET
          direction = excluded.direction, entry = excluded.entry, sl = excluded.sl,
          tp1 = excluded.tp1, tp2 = excluded.tp2, tp3 = excluded.tp3,
          sl_plus = excluded.sl_plus, be_plus_active = excluded.be_plus_active,
          filled = excluded.filled, score = excluded.score, status = 'ACTIVE',
          issued_at = excluded.issued_at, payload = excluded.payload
      `).bind(
        id, String(item.symbol).toUpperCase(), item.tf, item.direction || 'LONG',
        Number(item.entry) || 0, Number(item.sl) || 0, Number(item.tp1) || 0,
        Number(item.tp2) || null, Number(item.tp3) || null, Number(item.slPlus) || null,
        item.bePlusActive ? 1 : 0, item.filled ? 1 : 0, Number(item.score) || 75,
        issuedAt, JSON.stringify(item), scope.channel === 'sentinel' ? null : scope.email, scope.channel
      ).run();

      if (firstInsert) {
        const alertLock = {
          ...item,
          id,
          /* Pemilik entri ikut dikirim: jurnal manual hanya diumumkan ke akunnya
             sendiri, bukan ke semua subscriber VIP. */
          ownerEmail: scope.channel === 'user' ? scope.email : '',
          score: Number(item.score) || Number(item.analysis && (item.analysis.confluenceScore || item.analysis.convictionScore)) || 0
        };
        const announce = (async () => {
          const delivered = await announceEntryLock(env, alertLock);
          if (delivered) await markEntryAnnounced(env, id);
        })();
        if (context && typeof context.waitUntil === 'function') context.waitUntil(announce);
        else await announce;
      }
    } else {
      // Sentinel boleh menutup lock miliknya sendiri (channel sentinel) sekaligus
      // entri manual owner — tanpa itu, jurnal bot tidak pernah punya hasil akhir.
      const update = scope.channel === 'sentinel'
        ? env.DB.prepare(`
        UPDATE cloud_signal_locks SET status = ?1, outcome_status = ?2,
          outcome_reason = ?3, outcome_at = ?4
        WHERE id = ?5 AND (channel = 'sentinel' OR (channel = 'user' AND owner_email IN (${ownerEmails.map((_, i) => `?${i + 6}`).join(', ')})))
      `).bind(outcome.status || 'EXPIRED', outcome.status || 'EXPIRED', outcome.reason || '',
          Number(outcome.at) || Date.now(), String(outcome.id || id), ...ownerEmails)
        : env.DB.prepare(`
        UPDATE cloud_signal_locks SET status = ?1, outcome_status = ?2,
          outcome_reason = ?3, outcome_at = ?4
        WHERE id = ?5 AND channel = ?6 AND (owner_email = ?7 OR (?7 IS NULL AND owner_email IS NULL))
      `).bind(outcome.status || 'EXPIRED', outcome.status || 'EXPIRED', outcome.reason || '',
          Number(outcome.at) || Date.now(), id, scope.channel, scope.email);
      const updated = await update.run();
      if (scope.channel === 'sentinel' && outcome.id && (!updated.meta || !updated.meta.changes)) {
        return response({ ok: false, error: 'Manual owner journal entry not found' }, 404);
      }
    }
    return response({ ok: true, id });
  } catch (err) {
    return response({ ok: false, error: err.message }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method === 'OPTIONS') return onRequestOptions(context);
  if (context.request.method === 'POST') return onRequestPost(context);
  if (context.request.method === 'GET') return onRequestGet(context);
  return response({ ok: false, error: 'Method not allowed' }, 405);
}
