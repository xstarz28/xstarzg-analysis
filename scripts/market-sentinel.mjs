#!/usr/bin/env node
// ========================================================================
// XSTARZG 24/7 BACKGROUND SENTINEL ENGINE (GITHUB ACTIONS / SERVER CRON)
// ========================================================================
// Menjalankan analisis kuantitatif 28-Pilar mandiri di cloud (GitHub Actions),
// memindai setup skor besar (ELITE/PRO >= 75%) dan pemantauan level SL+ (0-Risk),
// lalu mengirimkan notifikasi instan langsung ke Telegram trader.
// 100% BEBAS BROWSER — Berjalan di latar belakang tanpa perlu buka laptop/HP.
// 0 KUOTA CLOUDFLARE — Mengambil data pasar langsung dari public exchange feed.
//
// CATATAN PENTING (dulu sumber keluhan "notif cuma muncul kalau web dibuka"):
// sentinel ini dulu HANYA memantau posisi jurnal & alarm lonceng yang sudah
// dibuat pengguna dari dashboard — tidak pernah mencari peluang baru sendiri.
// Sejak blok PEMINDAI PASAR OTONOM di bawah, katalog dipindai di cloud sehingga
// peluang skor besar tetap diumumkan walau HP tidak membuka web sama sekali.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runFullAnalysis, confirmExecutionTimeframes } from '../public/js/shared/signal-engine.js';
import { calcEMA, calcSMA } from '../public/js/shared/quant-core.js';
import { evaluateDoctrine } from '../public/js/shared/trading-doctrine.js';
import { parsePairs, pairMatches } from '../functions/lib/pair-scope.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_FILE = path.join(__dirname, '../.sentinel-cache.json');

// Ambil token & chatId dari environment variable (GitHub Secrets)
const BOT_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || process.env.TG_BOT_TOKEN || process.env.BOT_TOKEN || '').trim().replace(/^bot/i, '');
const CHAT_ID = (process.env.TELEGRAM_CHAT_ID || process.env.TG_CHAT_ID || process.env.CHAT_ID || '').trim().replace(/^(id\s*[:=]\s*)/i, '').replace(/\s+/g, '');
const MIN_SCORE = parseInt(process.env.SENTINEL_MIN_SCORE || '78', 10) || 78;

function getSentinelSecret() {
  return String(process.env.SENTINEL_SECRET || '').trim();
}

console.log('⚡ [XSTARZG SENTINEL] Memulai pemindaian pasar 24/7...');
console.log(`📌 Konfigurasi: Min Score: ${MIN_SCORE}% | Bot Token Terpasang: ${BOT_TOKEN ? 'YA' : 'TIDAK'} | Chat ID: ${CHAT_ID ? 'YA' : 'TIDAK'}`);

// Load / save sentinel cache to prevent duplicate alerts
function loadCache() {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    }
  } catch (e) {}
  return { notified: {}, slPlusLocks: {} };
}

function saveCache(cache) {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf8');
  } catch (e) {}
}

/* ==================== PENGINGAT NEWS 90 MENIT SEBELUM RILIS ====================
   Kalender ekonomi resmi (/api/news/calendar) dibaca sekali per putaran
   sentinel. Semua event dampak untuk mata uang yang punya pair di katalog,
   dan hanya yang rilisnya 0-90 menit lagi. Setiap event dikirim sekali saja
   (cache.newsNotified) supaya tidak membanjiri HP tiap 5 menit.
   Pengiriman memakai Web Push; Telegram tidak dipakai agar tidak dobel dengan
   alert posisi. Kuota Cloudflare: 1 request kalender + 1 request daftar
   perangkat per putaran (288/hari), jauh di bawah batas gratis. */
/* Jendela pengingat 90 menit, bukan 60.
   Dengan 60 menit, agenda yang baru tampil di panel saat usianya tepat "1 jam
   lagi" belum masuk jendela pada putaran sentinel berikutnya, sehingga pemilik
   akun melihat berita 1 jam ke depan tanpa satu pun notifikasi. Pada 90 menit,
   pengingat selalu sudah berbunyi sebelum jamnya tersisa 1 jam. Dikirim sekali
   per event (cache.newsNotified), jadi tidak ada pesan berulang. */
const NEWS_WINDOW_MS = 90 * 60 * 1000;

export function upcomingNewsToAlert(events, now = Date.now(), cache = {}, windowMs = NEWS_WINDOW_MS) {
  const out = [];
  const seen = (cache && cache.newsNotified) || {};
  for (const event of Array.isArray(events) ? events : []) {
    if (!event) continue;
    /* SEMUA tingkat dampak dikirim, bukan hanya HIGH.
       Dulu filter `impact === 'HIGH'` membuat agenda yang benar-benar tampil di
       panel (Foreign Exchange Reserves, Consumer Confidence, berita OCC) lewat
       tanpa satu pun notifikasi — pemilik akun melihatnya sudah berstatus DONE
       tanpa pernah diberi tahu. Dampaknya ditulis di judul/pesan supaya trader
       bisa menilai sendiri; yang tetap disaring hanya mata uang di luar katalog. */
    const impact = String(event.impact || '').toUpperCase() || 'MEDIUM';
    const ccy = String(event.ccy || '').toUpperCase();
    /* SEMUA mata uang dikirim, bukan hanya mata uang katalog.
       Dulu event MY/CN/BR yang TAMPIL di panel kalender tidak pernah memicu
       notifikasi karena filternya hanya USD/EUR/GBP/JPY/AUD/NZD/CAD/CHF/CNY/XAU/XAG.
       Pemilik akun melihat agenda 47 menit lagi di panel, HP tetap sunyi. Aturan
       sekarang satu: apa pun yang tampil di panel dalam 90 menit = notifikasi. */
    const ts = Number(event.ts);
    if (!Number.isFinite(ts) || ts <= now || ts - now > windowMs) continue;
    const key = 'news|' + (event.id || (ts + '|' + ccy + '|' + String(event.title || '').slice(0, 30)));
    if (seen[key]) continue;
    out.push({ key, event, impact, minutes: Math.max(1, Math.round((ts - now) / 60000)) });
  }
  return out;
}

export async function alertUpcomingNews(cache) {
  const hosts = [
    process.env.XSTARZG_API_HOST,
    'https://xstarzganalysis.pages.dev',
    'https://xstarzg-analysis.pages.dev'
  ].filter(Boolean);

  let events = null;
  for (const host of hosts) {
    try {
      const res = await fetch(`${host}/api/news/calendar`, {
        headers: { 'User-Agent': 'XStarZG-Sentinel/1.0' },
        cache: 'no-store'
      });
      if (!res.ok) continue;
      const data = await res.json();
      if (data && Array.isArray(data.events)) { events = data.events; break; }
    } catch (e) {}
  }
  if (!events) {
    console.log('[news] kalender ekonomi tidak terbaca; pengingat news dilewati.');
    return 0;
  }

  const now = Date.now();
  /* Cache lama (sebelum live-monitor mengirim news) bisa berisi penanda
     "sudah dikirim" yang sebenarnya gagal. Sekali ini saja, buang penanda lama
     agar event dicoba ulang. */
  if (cache.newsCacheVersion !== 2) {
    cache.newsNotified = {};
    cache.newsCacheVersion = 2;
  } else {
    cache.newsNotified = cache.newsNotified || {};
  }
  for (const [key, at] of Object.entries(cache.newsNotified)) {
    if (now - Number(at) > 24 * 3600 * 1000) delete cache.newsNotified[key];
  }

  const due = upcomingNewsToAlert(events, now, cache);
  if (!due.length) {
    /* DENYUT PENGIRIM: catatan kosong tidak bisa membedakan "tidak ada event"
       dari "job tidak jalan" atau "kunci pengirim ditolak". Setiap putaran
       tanpa event menulis satu baris news_ping, jadi panel bisa menunjukkan
       pengirim terakhir benar-benar jalan dan kuncinya diterima server. */
    const sentinel = String(process.env.SENTINEL_SECRET || '').trim();
    const host = process.env.XSTARZG_API_HOST || 'https://xstarzganalysis.pages.dev';
    if (sentinel) {
      try {
        const ping = await fetch(`${host}/api/push/delivery`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Sentinel-Key': sentinel },
          body: JSON.stringify({ kind: 'news_ping', sent: 0, total: 0, skipped: 'NO_EVENTS_DUE' })
        });
        if (!ping.ok) console.log('[news] denyut pengirim DITOLAK server: HTTP ' + ping.status + ' — periksa SENTINEL_SECRET di GitHub Secrets.');
      } catch (e) {
        console.log('[news] denyut pengirim gagal dikirim:', e && e.message);
      }
    } else {
      console.log('[news] SENTINEL_SECRET belum diset — denyut pengirim tidak dicatat.');
    }
    return 0;
  }

  const { sendPushToAll } = await import('./push-send.mjs');
  let sent = 0;
  let pushOk = 0;

  for (const item of due) {
    const event = item.event;
    const ccy = String(event.ccy).toUpperCase();
    const impact = String(item.impact || event.impact || 'MEDIUM').toUpperCase();
    const timeUtc = new Date(Number(event.ts)).toISOString().slice(11, 16);
    const textId = `📅 NEWS ${item.minutes} MENIT LAGI — ${ccy} (${impact})\n${event.title}\nRilis ${timeUtc} UTC. Siapkan pair/aset terkait; hindari entry tepat saat rilis.`;
    const textEn = `📅 NEWS IN ${item.minutes} MIN — ${ccy} (${impact})\n${event.title}\nRelease ${timeUtc} UTC. Prepare related pairs/assets; avoid entry right at release.`;
    const result = await sendPushToAll({
      title: `📅 News ${item.minutes}m: ${ccy} • ${impact}`,
      textId,
      textEn,
      url: '/?mode=news',
      tag: 'xstarzg-news-' + String(event.id || event.ts)
    });
    /* PEMBAGIAN TUGAS KANAL: news HANYA lewat Web Push (aplikasi/HP).
       Telegram hanya untuk entry, SL+, TP, alarm harga, dan harga instrumen.
       Dulu news dikirim ke dua kanal sehingga Telegram penuh kabar yang sama
       sementara push hanya sampai ke sebagian perangkat. */
    /* v2027.108: news juga dikirim ke Telegram.
       Dulu news hanya lewat Web Push. Bila perangkat belum berlangganan push
       (atau kunci VAPID belum diisi), pengingat rilis seperti FOMC tidak pernah
       sampai ke HP — pengguna hanya melihat acaranya sudah "done". Telegram
       sudah terbukti sampai, jadi dipakai sebagai kanal kedua dengan teks yang
       sama. Event tetap ditandai terkirim hanya sekali (cache.newsNotified). */
    /* NEWS HANYA LEWAT WEB PUSH (APK/HP). Telegram tidak dipakai untuk news. */
    const delivered = !!(result && result.ok);
    /* BARU ditandai terkirim kalau benar-benar ada kanal yang sampai. Dulu
       penandaan dilakukan tanpa syarat, sehingga satu kegagalan (kunci sentinel
       tidak cocok, tidak ada perangkat) membuat agenda itu dianggap sudah
       diberitahukan selamanya — pengguna baru sadar setelah melihat statusnya
       "done" di dalam aplikasi. Sekarang yang gagal dicoba lagi pada putaran
       berikutnya sampai jam rilisnya lewat. */
    if (delivered) cache.newsNotified[item.key] = now;
    if (result && result.ok) { sent++; pushOk++; }
    if (!delivered) {
      console.log(`[news] ❌ ${ccy} ${event.title}: Web Push gagal (${(result && (result.skipped || 'gagal')) || 'gagal'}) — dicoba lagi putaran berikutnya.`);
      console.log(`::warning title=News ${ccy} belum terkirim::${event.title.slice(0, 80)} — push: ${(result && (result.skipped || 'gagal')) || 'gagal'}.`);
    }
  }
  console.log(`[news] ${sent}/${due.length} pengingat news dikirim ke perangkat.`);
  /* Bukti pengiriman yang bisa dibaca tanpa log job (log butuh hak admin).
     Satu anotasi per putaran: berapa event jatuh tempo, berapa masuk lewat
     Web Push, dan berapa lewat Telegram. Tanpa ini, "sudah dikirim atau belum"
     hanya bisa ditebak. */
  console.log(`::notice title=News alert ${due.length} due::push ${pushOk} ok, gagal ${due.length - sent}`);
  return sent;
}

export async function syncJournalToCloud(payload) {
  const apiHosts = [
    process.env.XSTARZG_API_HOST,
    'https://xstarzganalysis.pages.dev',
    'https://xstarzg-analysis.pages.dev'
  ].filter(Boolean);
  const secret = getSentinelSecret();
  if (!secret) {
    console.error('SENTINEL_SECRET is required for cloud journal access.');
    return null;
  }

  for (const host of apiHosts) {
    try {
      if (typeof fetch !== 'function') break;
      const res = await fetch(`${host}/api/market/journal-sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sentinel-Key': secret,
          'User-Agent': 'XStarZG-Sentinel/1.0'
        },
        body: JSON.stringify(payload)
      });
      if (res && res.ok) return await res.json();
    } catch (e) {}
  }
  return null;
}

export async function syncActiveLocksFromCloud(cache) {
  if (!cache || typeof cache !== 'object') return false;
  const secret = getSentinelSecret();
  if (!secret) {
    console.error('SENTINEL_SECRET is required for cloud journal access.');
    return false;
  }
  const apiHosts = [
    process.env.XSTARZG_API_HOST,
    'https://xstarzganalysis.pages.dev',
    'https://xstarzg-analysis.pages.dev'
  ].filter(Boolean);

  const now = Date.now();
  for (const host of apiHosts) {
    try {
      if (typeof fetch !== 'function') break;
      const res = await fetch(`${host}/api/market/journal-sync`, {
        headers: { 'X-Sentinel-Key': secret }
      });
      if (!res || !res.ok) continue;
      const data = await res.json();
      if (!data || !Array.isArray(data.activeLocks)) continue;

      // Cloud menjadi satu-satunya sumber kebenaran agar reset akun tidak pulih dari cache lama.
      const current = {};
      for (const lock of data.activeLocks) {
        // Cloud API has already filtered rows by resetAt; older in-memory test or
        // pre-migration payloads may omit timestamps, so treat those as just received.
        const lockTime = Number(lock && (lock.created || lock.issuedAt)) || now;
        const ageMs = Math.max(0, now - lockTime);
        // Pantauan seragam 24 jam untuk semua timeframe (tanpa pengecualian M5/M15).
        const maxMs = 24 * 3600 * 1000;
        if (!lock || !lock.symbol || !lock.tf || ageMs > maxMs) continue;
        current[lock.id || lock.symbol] = {
          ...lock,
          created: lock.created || lock.issuedAt || now,
          issuedAt: lock.issuedAt || lock.created || now
        };
      }
      cache.slPlusLocks = current;
      return true;
    } catch (e) {}
  }
  // Jangan memindai cache lama ketika endpoint cloud tidak dapat diverifikasi.
  return false;
}

let RESOLVED_BOT_TOKEN = '';

async function getActiveSubscribers() {
  const recipients = new Map();
  const defaultLang = process.env.TELEGRAM_LANG || 'id';
  if (CHAT_ID) recipients.set(CHAT_ID, { chatId: CHAT_ID, lang: defaultLang });

  const apiHosts = [
    process.env.XSTARZG_API_HOST,
    'https://xstarzganalysis.pages.dev',
    'https://xstarzg-analysis.pages.dev'
  ].filter(Boolean);
  const secret = getSentinelSecret();
  if (!secret) {
    console.error('SENTINEL_SECRET is required to fetch authorized Telegram subscribers.');
    return [];
  }

  for (const apiHost of apiHosts) {
    try {
      const res = await fetch(`${apiHost}/api/notify/telegram-subscribers?key=${encodeURIComponent(secret)}`, {
        headers: {
          'X-Sentinel-Key': secret,
          'X-Bot-Token': (BOT_TOKEN || ''),
          'User-Agent': 'XStarZG-Sentinel/1.0'
        }
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.botToken && !RESOLVED_BOT_TOKEN) {
          RESOLVED_BOT_TOKEN = String(data.botToken).trim().replace(/^bot/i, '');
        }
        if (data && Array.isArray(data.subscribers)) {
          for (const sub of data.subscribers) {
            if (sub && sub.chat_id) {
              const cid = String(sub.chat_id);
              let lang = sub.lang;
              if (!lang) {
                const em = String(sub.email || '').toLowerCase();
                if (sub.is_owner === 1 || em.includes('.id') || em.includes('sevenfoldarmy')) {
                  lang = 'id';
                } else {
                  lang = 'en';
                }
              }
              recipients.set(cid, { chatId: cid, lang, email: sub.email, pairs: parsePairs(sub.pairs) });
            }
          }
          if (recipients.size > 0) break;
        }
      }
    } catch (e) {}
  }

  return Array.from(recipients.values());
}

async function sendTelegramMessage(text, payload = {}) {
  /* Telegram TIDAK lagi menyalin pesannya ke Web Push. Pembagian tugas:
     Telegram = entry, SL+, TP, alarm harga, harga instrumen.
     Web Push (aplikasi/HP) = news saja. Salinan ganda membuat HP menerima
     kabar yang sama dua kali dan isi push tertimpa pesan terakhir. */

  const activeBotToken = BOT_TOKEN || RESOLVED_BOT_TOKEN;
  const secret = getSentinelSecret();
  const allRecipients = await getActiveSubscribers();

  /* CAKUPAN PAIR: sinyal pemindaian pasar hanya untuk penerima yang benar-benar
     membuka pair itu (atau memilih semua pair). Dulu bot mengirim SOL/BTC/ETH
     ke semua subscriber VIP, termasuk yang hanya memantau emas. Alarm pribadi
     pengguna dipanggil dari processAlarm dengan scope 'alarm' dan tidak ikut
     disaring, karena pair-nya memang dia sendiri yang memasang. */
  const scope = String(payload.scope || '').toLowerCase();
  const symbol = String(payload.symbol || '').trim().toUpperCase();
  /* POSISI PRIBADI = PRIVAT. Entry yang dicatat satu akun hanya boleh masuk ke
     akun itu. Dulu notifikasi jurnal dikirim ke semua subscriber, sehingga
     entry manual pemilik A muncul di Telegram pemilik B — data trading bocor. */
  const toEmail = String(payload.toEmail || '').trim().toLowerCase();
  let recipients = allRecipients;
  if (toEmail) {
    recipients = allRecipients.filter(rec => rec.email && String(rec.email).toLowerCase() === toEmail);
    if (!recipients.length) {
      console.log(`🔒 [${symbol || 'posisi'}] Pemilik ${toEmail} belum menghubungkan Telegram — notifikasi tidak dikirim ke akun lain.`);
      return false;
    }
  } else if (scope === 'scan') {
    recipients = allRecipients.filter(rec => pairMatches(rec.pairs, symbol));
    if (allRecipients.length && !recipients.length) {
      console.log(`🌙 [${symbol || 'pair'}] Tidak ada penerima yang membuka pair ini — sinyal tidak dikirim (bot diam untuk pair yang tidak diikuti).`);
      return false;
    }
  }

  if (!recipients.length) {
    console.log('⚠️ [Telegram] Tidak ada penerima aktif terdaftar (Owner / VIP). Pesan dicetak ke console:');
    console.log(text.replace(/<[^>]+>/g, ''));
    return false;
  }

  if (activeBotToken) {
    console.log(`📤 Mengirim notifikasi ke ${recipients.length} penerima VIP/Owner...`);
    let successCount = 0;

    for (const rec of recipients) {
      const cid = typeof rec === 'object' ? rec.chatId : rec;
      // Tanpa bahasa tersimpan -> English (fallback universal), bukan dipaksa Indonesia.
      const lang = typeof rec === 'object' ? (rec.lang || 'en') : 'en';
      const msgText = (lang === 'id') ? (payload.id || text) : (payload.en || text);

      try {
        const url = `https://api.telegram.org/bot${activeBotToken}/sendMessage`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: cid,
            text: msgText,
            parse_mode: 'HTML'
          })
        });
        const json = await res.json();
        if (json && json.ok) {
          successCount++;
        } else {
          console.error(`  ❌ [Telegram Error CID ${cid}]:`, json && json.description);
        }
      } catch (err) {
        console.error(`  ❌ [Telegram Network Error CID ${cid}]:`, err.message);
      }
      // Jeda 40ms antar pesan untuk menjaga kepatuhan rate-limit Telegram
      await new Promise(r => setTimeout(r, 40));
    }

    console.log(`✅ [Telegram] Notifikasi sukses terkirim ke ${successCount}/${recipients.length} penerima.`);
    return successCount > 0;
  }

  // Fallback jika token bot belum ada di env GitHub: kirim via endpoint Cloudflare
  const apiHosts = [
    process.env.XSTARZG_API_HOST,
    'https://xstarzganalysis.pages.dev',
    'https://xstarzg-analysis.pages.dev'
  ].filter(Boolean);

  let successCount = 0;
  for (const rec of recipients) {
    const cid = typeof rec === 'object' ? rec.chatId : rec;
    const lang = typeof rec === 'object' ? (rec.lang || 'en') : 'en';
    const msgText = (lang === 'id') ? (payload.id || text) : (payload.en || text);
    let sentThisRec = false;

    for (const host of apiHosts) {
      if (sentThisRec) break;
      // 1. Coba endpoint relay /api/notify/telegram
      try {
        const res = await fetch(`${host}/api/notify/telegram`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Sentinel-Key': secret
          },
          body: JSON.stringify({ chatId: cid, text: msgText })
        });
        const json = await res.json();
        if (json && json.ok) {
          sentThisRec = true;
          successCount++;
          break;
        }
      } catch (e) {}

      // 2. Coba endpoint /api/notify/telegram-link dengan X-Sentinel-Key
      try {
        const res = await fetch(`${host}/api/notify/telegram-link`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Sentinel-Key': secret
          },
          body: JSON.stringify({ action: 'send_alert', chatId: cid, text: msgText })
        });
        const json = await res.json();
        if (json && json.ok) {
          sentThisRec = true;
          successCount++;
          break;
        }
      } catch (e) {}
    }
    await new Promise(r => setTimeout(r, 40));
  }

  if (successCount > 0) {
    console.log(`✅ [Telegram Relay] Notifikasi sukses terkirim ke ${successCount}/${recipients.length} penerima via Cloudflare.`);
    return true;
  }
  return false;

  console.log('⚠️ [Telegram] Token belum disetel di GitHub Secrets. Pesan hanya dicetak ke console:');
  console.log(text.replace(/<[^>]+>/g, ''));
  return false;
}

// Fetch crypto candles from Binance public API
async function fetchBinanceCandles(pair, interval = '1h', limit = 150) {
  const sym = pair.replace('/', '').toUpperCase();
  const hosts = ['https://data-api.binance.vision', 'https://api.binance.com'];
  for (const host of hosts) {
    try {
      const url = `${host}/api/v3/klines?symbol=${sym}&interval=${interval}&limit=${limit}`;
      const res = await fetch(url, { headers: { 'User-Agent': 'XStarZG-Sentinel/1.0' } });
      if (!res.ok) continue;
      const data = await res.json();
      if (!Array.isArray(data) || !data.length) continue;
      return data.map(d => ({
        time: Math.floor(Number(d[0]) / 1000),
        open: Number(d[1]),
        high: Number(d[2]),
        low: Number(d[3]),
        close: Number(d[4]),
        volume: Number(d[5])
      }));
    } catch (e) {}
  }
  return [];
}

let CACHED_BTC_TREND = null;

export async function resolveBtcMacroTrend() {
  if (CACHED_BTC_TREND) return CACHED_BTC_TREND;
  try {
    const btcCandles = await fetchBinanceCandles('BTC/USDT', '1h', 100);
    if (btcCandles && btcCandles.length >= 35) {
      const closes = btcCandles.map(c => c.close);
      const last = closes[closes.length - 1];
      const ema20 = calcEMA(closes, 20).pop() || last;
      const ema50 = calcEMA(closes, 50).pop() || last;
      const sma100 = calcSMA(closes, 100).pop() || ema50;
      if (last > ema50 && ema20 > ema50 && last >= sma100) {
        CACHED_BTC_TREND = 'BULLISH';
      } else if (last < ema50 && ema20 < ema50 && last <= sma100) {
        CACHED_BTC_TREND = 'BEARISH';
      } else {
        CACHED_BTC_TREND = 'NEUTRAL';
      }
    } else {
      CACHED_BTC_TREND = 'NEUTRAL';
    }
  } catch (e) {
    CACHED_BTC_TREND = 'NEUTRAL';
  }
  return CACHED_BTC_TREND;
}

// Fetch forex / commodities candles from Yahoo Finance
const YAHOO_SYMBOLS = {
  // Metals (Spot London & COMEX Futures)
  'XAU/USD': ['XAUUSD=X', 'GC=F'],
  'GOLD': ['XAUUSD=X', 'GC=F'],
  'XAG/USD': ['XAGUSD=X', 'SI=F'],
  'SILVER': ['XAGUSD=X', 'SI=F'],
  'XPT/USD': ['XPTUSD=X', 'PL=F'],
  'PLATINUM': ['XPTUSD=X', 'PL=F'],
  'XPD/USD': ['PA=F'],
  'PALLADIUM': ['PA=F'],
  'HG/USD': ['HG=F'],
  'COPPER': ['HG=F'],
  // Commodities
  'WTI/OIL': 'CL=F',
  'WTI': 'CL=F',
  'BRENT': 'BZ=F',
  'NATGAS': 'NG=F',
  'CPO': 'FCPO=F',
  'COAL': 'NCF=F',
  // Forex Majors & Crosses
  'EUR/USD': ['EURUSD=X', 'EUR=X'],
  'GBP/USD': ['GBPUSD=X', 'GBP=X'],
  'USD/JPY': ['USDJPY=X', 'JPY=X'],
  'AUD/USD': 'AUDUSD=X',
  'USD/CAD': 'USDCAD=X',
  'USD/CHF': 'USDCHF=X',
  'NZD/USD': 'NZDUSD=X',
  'USD/IDR': 'USDIDR=X',
  'EUR/JPY': 'EURJPY=X',
  'GBP/JPY': 'GBPJPY=X',
  'AUD/JPY': 'AUDJPY=X',
  'CAD/JPY': 'CADJPY=X',
  'CHF/JPY': 'CHFJPY=X',
  'NZD/JPY': 'NZDJPY=X',
  'EUR/GBP': 'EURGBP=X',
  'EUR/AUD': 'EURAUD=X',
  'GBP/AUD': 'GBPAUD=X',
  'EUR/CAD': 'EURCAD=X',
  'GBP/CAD': 'GBPCAD=X',
  'AUD/CAD': 'AUDCAD=X',
  'AUD/NZD': 'AUDNZD=X',
  // Index & Equities
  'IHSG': '^JKSE',
  'SPY': 'SPY',
  'QQQ': 'QQQ',
  'NVDA': 'NVDA',
  'AAPL': 'AAPL',
  'MSFT': 'MSFT',
  'TSLA': 'TSLA',
  'AMD': 'AMD',
  'AMZN': 'AMZN',
  'META': 'META',
  'GOOGL': 'GOOGL'
};

async function fetchYahooCandles(symbol, tf = 'H1') {
  let symConfig = YAHOO_SYMBOLS[symbol];
  let candidates = [];
  if (Array.isArray(symConfig)) {
    candidates = symConfig;
  } else if (symConfig) {
    candidates = [symConfig];
  } else if (symbol.includes('/')) {
    candidates = [symbol.replace('/', '') + '=X'];
  } else {
    candidates = [symbol];
  }

  const tfMap = {
    'M5': { i: '5m', r: '1d' },
    'M15': { i: '15m', r: '5d' },
    'H1': { i: '60m', r: '1mo' },
    'H4': { i: '60m', r: '3mo', resample: 4 },
    'D1': { i: '1d', r: '1y' }
  };
  const cfg = tfMap[tf] || tfMap['H1'];

  for (const ySym of candidates) {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?interval=${cfg.i}&range=${cfg.r}`;
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } });
      if (!res.ok) continue;
      const json = await res.json();
      const node = json && json.chart && json.chart.result && json.chart.result[0];
      const ts = node && Array.isArray(node.timestamp) ? node.timestamp : [];
      const q = node && node.indicators && node.indicators.quote && node.indicators.quote[0];
      if (!ts.length || !q || !Array.isArray(q.close)) continue;

      let candles = [];
      for (let k = 0; k < ts.length; k++) {
        const c = Number(q.close[k]), o = Number(q.open[k]), h = Number(q.high[k]), l = Number(q.low[k]);
        if (!Number.isFinite(c) || !Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || c <= 0) continue;
        candles.push({ time: ts[k], open: o, high: Math.max(h, o, c), low: Math.min(l, o, c), close: c, volume: Number(q.volume && q.volume[k]) || 100 });
      }

      if (cfg.resample && cfg.resample > 1) {
        const bucketSec = cfg.resample * 3600;
        const m = new Map();
        for (const c of candles) {
          const b = Math.floor(c.time / bucketSec) * bucketSec;
          const g = m.get(b);
          if (!g) m.set(b, { time: b, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });
          else { g.high = Math.max(g.high, c.high); g.low = Math.min(g.low, c.low); g.close = c.close; g.volume += c.volume; }
        }
        candles = [...m.values()].sort((a, b) => a.time - b.time);
      }
      if (candles.length >= 35) {
        return candles.slice(-200);
      }
    } catch (e) {}
  }
  return [];
}

export async function fetchFromXstarzgApi(symbol, tf = 'H1') {
  const apiHosts = [
    process.env.XSTARZG_API_HOST,
    'https://xstarzganalysis.pages.dev',
    'https://xstarzg-analysis.pages.dev'
  ].filter(Boolean);

  for (const host of apiHosts) {
    try {
      const url = `${host}/api/market/analyze?symbol=${encodeURIComponent(symbol)}&tf=${encodeURIComponent(tf)}&_t=${Date.now()}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'XStarZG-Sentinel/1.0' },
        signal: AbortSignal.timeout(12000)
      });
      if (!res.ok) continue;
      const json = await res.json();
      if (json && Array.isArray(json.candles) && json.candles.length >= 35) {
        return json.candles;
      }
    } catch (e) {}
  }
  return [];
}

// Format price helper
export function formatP(val, sym) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '-';
  if ((sym || '').includes('JPY')) return n.toFixed(3);
  if ((sym || '').includes('XAU') || (sym || '').includes('BTC') || n > 500) return n.toFixed(2);
  if (n < 1) return n.toFixed(5);
  return n.toFixed(4);
}

export function isAssetMarketOpen(symbol) {
  const s = String(symbol || '').toUpperCase().trim();
  // 1. Kripto selalu buka 24/7/365 nonstop
  if (s.includes('/USDT') || s.includes('BTC') || s.includes('ETH') || s.includes('SOL') || s.includes('/USDC') || s.includes('/BNB')) return true;

  const now = new Date();
  const dayUtc = now.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const hourUtc = now.getUTCHours();
  const minuteUtc = now.getUTCMinutes();
  const timeUtc = hourUtc + minuteUtc / 60;

  // 2. Akhir Pekan Global (Sabtu & Minggu sebelum sesi Asia buka jam 21:00 UTC)
  if (dayUtc === 6) return false;
  if (dayUtc === 0 && hourUtc < 21) return false;
  if (dayUtc === 5 && hourUtc >= 22) return false;

  // 3. Saham Indonesia (IDX / .JK / IHSG):
  // Jam bursa: Senin - Jumat, 09:00 - 16:00 WIB (02:00 - 09:00 UTC)
  const isIdx = s.endsWith('.JK') || s === 'IHSG';
  if (isIdx) {
    if (dayUtc === 0 || dayUtc === 6) return false;
    if (timeUtc < 2.0 || timeUtc >= 9.0) return false;
    return true;
  }

  // 4. Saham Wall Street US (NVDA, AAPL, MSFT, TSLA, SPY, QQQ, dll.):
  // Jam bursa reguler: Senin - Jumat, 09:30 - 16:00 EST (14:30 - 21:00 UTC)
  const isUsStock = ['NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMD', 'AMZN', 'META', 'GOOGL', 'SPY', 'QQQ', 'COIN', 'MSTR'].includes(s);
  if (isUsStock) {
    if (dayUtc === 0 || dayUtc === 6) return false;
    if (timeUtc < 14.5 || timeUtc >= 21.0) return false;
    return true;
  }

  // 5. Forex & Komoditas/Metals (XAU/USD, EUR/USD, WTI, dll.):
  // Buka 24 jam nonstop dari Minggu 21:00 UTC s/d Jumat 22:00 UTC
  return true;
}

// 75 Koin Kripto Likuiditas Teratas (M5 scalping, M15 scalping, H1 intraday)
const TOP_CRYPTO_SYMBOLS = [
  'BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT', 'XRP/USDT', 'ADA/USDT', 'DOGE/USDT', 'AVAX/USDT',
  'LINK/USDT', 'TON/USDT', 'SUI/USDT', 'DOT/USDT', 'NEAR/USDT', 'APT/USDT', 'ARB/USDT', 'OP/USDT',
  'MATIC/USDT', 'POL/USDT', 'LDO/USDT', 'TIA/USDT', 'SEI/USDT', 'INJ/USDT', 'SATS/USDT', 'ORDI/USDT',
  'RUNE/USDT', 'ICP/USDT', 'HBAR/USDT', 'STX/USDT', 'FIL/USDT', 'KAS/USDT', 'RENDER/USDT', 'FET/USDT',
  'TAO/USDT', 'GRT/USDT', 'WIF/USDT', 'PEPE/USDT', 'BONK/USDT', 'FLOKI/USDT', 'SHIB/USDT', 'BCH/USDT',
  'LTC/USDT', 'ETC/USDT', 'UNI/USDT', 'AAVE/USDT', 'MKR/USDT', 'CRV/USDT', 'PENDLE/USDT', 'ENA/USDT',
  'JUP/USDT', 'PYTH/USDT', 'WLD/USDT', 'STRK/USDT', 'BLUR/USDT', 'DYDX/USDT', 'GALA/USDT', 'SAND/USDT',
  'MANA/USDT', 'AXS/USDT', 'ALGO/USDT', 'ATOM/USDT', 'FTM/USDT', 'KCS/USDT', 'AR/USDT', 'CHZ/USDT',
  'ENJ/USDT', 'ZIL/USDT', 'THETA/USDT', 'FLOW/USDT', 'SNX/USDT', 'COMP/USDT', 'AGIX/USDT', 'MEME/USDT',
  'JTO/USDT', 'ONDO/USDT', '1INCH/USDT', 'ENS/USDT', 'SUSHI/USDT'
];

// Logam Mulia & Komoditas Energi (M15 scalping & H1 intraday)
const COMMODITY_WATCHLIST = [
  'XAU/USD', 'XAG/USD', 'WTI/OIL', 'BRENT', 'NATGAS', 'HG/USD', 'XPT/USD'
];

// Pasangan Forex Major & Crosses Lengkap (M15 scalping & H1 intraday)
const FOREX_WATCHLIST = [
  'EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD', 'USD/CAD', 'USD/CHF', 'NZD/USD',
  'EUR/JPY', 'GBP/JPY', 'AUD/JPY', 'CAD/JPY', 'CHF/JPY', 'NZD/JPY', 'EUR/GBP',
  'EUR/AUD', 'GBP/AUD', 'EUR/CAD', 'GBP/CAD', 'AUD/CAD', 'AUD/NZD', 'USD/IDR'
];

// Saham Bluechip Unggulan IHSG Indonesia (H1 intraday)
const IDX_STOCKS_WATCHLIST = [
  'BBCA.JK', 'BBRI.JK', 'BMRI.JK', 'BBNI.JK', 'TLKM.JK', 'ASII.JK', 'ANTM.JK',
  'BRIS.JK', 'ICBP.JK', 'INDF.JK', 'KLBF.JK', 'UNVR.JK', 'PGAS.JK', 'ADRO.JK',
  'PTBA.JK', 'MDKA.JK', 'CPIN.JK', 'AMRT.JK', 'GOTO.JK', 'IHSG'
];

// Saham Raksasa Wall Street & Indeks AS (H1 intraday & M15 scalping)
const US_STOCKS_WATCHLIST = [
  'NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMD', 'AMZN', 'META', 'GOOGL', 'SPY', 'QQQ'
];

// Watchlist instrumen institusional utama adaptif lintas kelas aset
export const WATCHLIST = [
  // Prioritas Utama: Emas Dunia (XAU/USD) untuk Kompetisi Trading 7 Hari (M5 Scalping, M15 Scalping, H1 Intraday)
  { sym: 'XAU/USD', tf: 'M5', type: 'commodity', hz: 'scalping' },
  { sym: 'XAU/USD', tf: 'M15', type: 'commodity', hz: 'scalping' },
  { sym: 'XAU/USD', tf: 'H1', type: 'commodity', hz: 'intraday' },
  // Logam Mulia & Komoditas Lainnya (H1 & M15)
  ...COMMODITY_WATCHLIST.filter(s => s !== 'XAU/USD').flatMap(sym => [
    { sym, tf: 'H1', type: 'commodity', hz: 'intraday' },
    { sym, tf: 'M15', type: 'commodity', hz: 'scalping' }
  ]),
  // Forex Majors & Crosses (H1 & M15)
  ...FOREX_WATCHLIST.flatMap(sym => [
    { sym, tf: 'H1', type: 'forex', hz: 'intraday' },
    { sym, tf: 'M15', type: 'forex', hz: 'scalping' }
  ]),
  // Saham Bluechip IDX Indonesia (H1 Intraday saat jam bursa BEI)
  ...IDX_STOCKS_WATCHLIST.flatMap(sym => [
    { sym, tf: 'H1', type: 'stock_id', hz: 'intraday' }
  ]),
  // Saham Wall Street US & ETF Indeks (H1 & M15 saat sesi US)
  ...US_STOCKS_WATCHLIST.flatMap(sym => [
    { sym, tf: 'H1', type: 'stock_us', hz: 'intraday' },
    { sym, tf: 'M15', type: 'stock_us', hz: 'scalping' }
  ]),
  // Seluruh Koin Kripto Likuiditas Teratas (24/7/365: H1, M15, M5)
  ...TOP_CRYPTO_SYMBOLS.flatMap(sym => [
    { sym, tf: 'H1', type: 'crypto', hz: 'intraday' },
    { sym, tf: 'M15', type: 'crypto', hz: 'scalping' },
    { sym, tf: 'M5', type: 'crypto', hz: 'scalping' }
  ])
];


/* ==================== NOTIFIKASI JURNAL MANUAL & ALARM LONCENG ==================== */

export function hzOfTf(tf) {
  const t = String(tf || '');
  if (t === 'M1' || t === 'M5' || t === 'M15') return 'scalping';
  if (t === 'M30' || t === 'H1') return 'intraday';
  return 'swing';
}

// Instrumen jurnal manual bisa berupa simbol apa pun (bukan hanya WATCHLIST).
// Tebak kelas aset agar feed candle yang tepat dipakai saat pemantauan.
export function inferInstrument(symbol, tf = 'H1') {
  const sym = String(symbol || '').toUpperCase().trim();
  if (!sym) return null;
  const quote = sym.includes('/') ? sym.split('/')[1] : '';
  let type = 'forex';
  if (['USDT', 'USDC', 'BUSD', 'FDUSD', 'TUSD'].includes(quote)) type = 'crypto';
  else if (sym === 'XAU/USD' || sym === 'XAG/USD' || sym === 'GOLD' || sym === 'SILVER' ||
    sym.includes('OIL') || sym.includes('BRENT') || sym.includes('NATGAS') || sym.includes('COPPER')) type = 'commodity';
  else if (sym.endsWith('.JK') || sym === 'IHSG') type = 'stock_id';
  else if (['NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMD', 'AMZN', 'META', 'GOOGL', 'SPY', 'QQQ', 'COIN', 'MSTR'].includes(sym)) type = 'stock_us';
  return { sym, tf: tf || 'H1', type, hz: hzOfTf(tf) };
}

// Pesan "peluang skor besar" untuk entri jurnal manual yang sedang di-entry.
/* ==================== PENUTUP SIKLUS HIDUP ====================
   Dulu lock yang kedaluwarsa ditutup senyap di jurnal: pengguna melihat sinyal,
   lalu tidak pernah tahu nasibnya dan menyimpulkan bot mati. Setiap level yang
   berakhir tanpa TP/SL sekarang mengirim satu pesan penutup yang menyebut level,
   alasannya, dan menegaskan tidak ada order menggantung yang perlu dibatalkan. */
export async function announceLevelClosed({ symbol, tf, direction, entry, filled, reasonId, reasonEn, sendFn = sendTelegramMessage, toEmail = '' }) {
  const dir = String(direction || '').toUpperCase() === 'SHORT' ? 'SELL' : 'BUY';
  const lvl = formatP(entry, symbol);
  const closeId = filled
    ? 'Tidak ada TP1/SL yang tersentuh dalam jendela pantau. Posisi dianggap selesai dan dicatat di jurnal sebagai penutupan — bukan kerugian, bukan kemenangan.'
    : 'Tidak ada posisi terbuka dan tidak ada order menggantung — tidak ada yang perlu dibatalkan.';
  const closeEn = filled
    ? 'Neither TP1 nor SL was touched inside the monitoring window. The position is treated as finished and recorded in the journal as a closure — neither a loss nor a win.'
    : 'No open position and no resting order — nothing to cancel.';
  const msgId = `🔚 <b>[XSTARZG 24/7 CLOUD — LEVEL DITUTUP]</b>\n\n` +
    `Aset: <b>${symbol}</b> (${tf})\n` +
    `Setup: <b>${dir} LIMIT @ ${lvl}</b>\n` +
    `Alasan: ${reasonId}\n\n${closeId}`;
  const closeUrl = '/?symbol=' + encodeURIComponent(symbol) + '&tf=' + encodeURIComponent(tf);
  const msgEn = `🔚 <b>[XSTARZG 24/7 CLOUD — LEVEL CLOSED]</b>\n\n` +
    `Asset: <b>${symbol}</b> (${tf})\n` +
    `Setup: <b>${dir} LIMIT @ ${lvl}</b>\n` +
    `Reason: ${reasonEn}\n\n${closeEn}`;
  try {
    await sendFn(msgId, { id: msgId, en: msgEn, url: closeUrl, scope: 'scan', symbol, toEmail: toEmail || '' });
  } catch (e) {
    console.error(`  ⚠️ [${symbol} ${tf}] Gagal mengirim pesan penutup:`, e && e.message);
  }
  return true;
}

// Dikirim sekali per entri oleh bot GitHub (bukan menunggu dashboard dibuka).
export async function announceJournalEntry(lock, sendFn = sendTelegramMessage) {
  if (!lock || !lock.symbol || !lock.tf) return false;
  const sym = String(lock.symbol).toUpperCase();
  const tf = String(lock.tf);
  const dir = String(lock.direction || '').toUpperCase();
  if (dir !== 'LONG' && dir !== 'SHORT') return false;
  const score = Number(lock.score) || 0;
  const isLong = dir === 'LONG';
  const analysis = (lock.analysis && typeof lock.analysis === 'object') ? lock.analysis : {};
  const tierTxt = /ELITE/i.test(String(lock.tier || analysis.signalTier || '')) ? 'ELITE ★' : 'PRO';
  const hz = hzOfTf(tf);
  /* Satu metode: SNIPER (entry di TF kecil). Label horizon SCALPING/INTRADAY
     dihapus dari semua pesan Telegram agar tidak ada dua istilah yang saling
     bertentangan dengan doktrin sniper. */
  const hzLabel = '🎯 SNIPER';
  const orderType = lock.orderType || (isLong ? 'BUY LIMIT' : 'SELL LIMIT');
  const entry = Number(lock.entry);
  const sl = Number(lock.sl);
  const tp1 = Number(lock.tp1);
  const tp2 = Number(lock.tp2);
  const tp3 = Number(lock.tp3);
  const regime = analysis.regime || lock.regime || 'Institutional Flow';
  const td = analysis.topDown || lock.topDown || null;
  const sess = analysis.sessionInfo || lock.sessionInfo || null;
  const dirEmoji = isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT';
  const isCrypto = (sym || '').includes('/USDT') || (sym || '').includes('BTC') || (sym || '').includes('ETH') || (sym || '').includes('SOL');
  const isStock = (sym || '').includes('.JK') || ['NVDA', 'AAPL', 'MSFT', 'TSLA', 'SPY', 'QQQ'].includes(sym);
  const platformName = isCrypto ? 'exchange kripto pilihan Anda (Binance/Bybit/Tokocrypto/OKX)' : isStock ? 'aplikasi sekuritas/broker saham Anda' : 'broker/aplikasi trading Anda';
  const platformNameEn = isCrypto ? 'your preferred crypto exchange' : isStock ? 'your stock brokerage app' : 'your trading platform / broker';

  let topDownBlock = '';
  let topDownBlockEn = '';
  if (td) {
    topDownBlock =
      '📊 <b>KESELARASAN PASAR (TOP-DOWN ALIGNED):</b>\n' +
      `• 1D–4H Makro: <b>${td.macroBias || '-'}</b> (Arah & Likuiditas)\n` +
      `• 1H–15m Struktur: <b>${td.structBias || '-'}</b> (Order Block & FVG)\n` +
      `• 5m–1m Eksekusi: <b>${dir}</b> (${td.execConfirmed === true ? '✓ terkonfirmasi 2 candle' : '⏳ menunggu pemicu M5/M1'})\n` +
      (td.timeframes ? `🧭 Bukti Multi-TF: <code>${tfEvidenceLine(td)}</code> (keselarasan ${td.agreementPct || 0}%)\n` : '') +
      (td.sessionFlow && td.sessionFlow.story ? `⚡ Order Flow: <i>${td.sessionFlow.story}</i>\n` : '');
    topDownBlockEn =
      '📊 <b>MARKET ALIGNMENT (TOP-DOWN ALIGNED):</b>\n' +
      `• 1D–4H Macro: <b>${td.macroBias || '-'}</b> (Direction & Liquidity)\n` +
      `• 1H–15m Structure: <b>${td.structBias || '-'}</b> (OB & FVG)\n` +
      `• 5m–1m Execution: <b>${dir}</b> (${td.execConfirmed === true ? '✓ confirmed on 2 candles' : '⏳ waiting for the M5/M1 trigger'})\n` +
      (td.timeframes ? `🧭 Multi-TF evidence: <code>${tfEvidenceLine(td)}</code> (${td.agreementPct || 0}% agreement)\n` : '') +
      (td.sessionFlow && td.sessionFlow.story ? `⚡ Order Flow: <i>${td.sessionFlow.story}</i>\n` : '');
  }

  let sessionBlock = '';
  let sessionBlockEn = '';
  if (sess) {
    sessionBlock = `🏛️ <b>Sesi Optimal:</b> <code>${sess.bestSession || '-'}</code> (${sess.isOptimal ? 'Puncak Likuiditas 🔥' : 'Sesi Reguler'})\n`;
    sessionBlockEn = `🏛️ <b>Optimal Session:</b> <code>${sess.bestSession || '-'}</code> (${sess.isOptimal ? 'Peak Liquidity 🔥' : 'Regular Hours'})\n`;
  }

  const msgId =
    `🚀 <b>[XSTARZG 24/7 CLOUD — PELUANG BARU SKOR BESAR (${tierTxt})]</b>\n\n` +
    `Aset: <b>${sym}</b> (${tf} • ${hzLabel})\n` +
    `Setup: <b>${dirEmoji} (${tierTxt} SETUP)</b>\n` +
    `Confidence Score: <b>${score}%</b>\n` +
    `Regime Pasar: <i>${regime}</i>\n` +
    (sessionBlock ? sessionBlock : '') +
    (topDownBlock ? `\n${topDownBlock}\n` : '\n') +
    `📌 <b>Tipe Order:</b> <code>${orderType}</code>\n` +
    `🎯 <b>Titik Entry:</b> <code>${formatP(entry, sym)}</code>\n` +
    `🛡️ <b>Stop Loss:</b> <code>${formatP(sl, sym)}</code>\n` +
    `✅ <b>Take Profit 1:</b> <code>${formatP(tp1, sym)}</code>\n` +
    (Number.isFinite(tp2) && tp2 ? `✅ <b>Take Profit 2:</b> <code>${formatP(tp2, sym)}</code>\n` : '') +
    (Number.isFinite(tp3) && tp3 ? `🚀 <b>Target TP3:</b> <code>${formatP(tp3, sym)}</code>\n` : '') +
    `\n📱 <i>Pasang ${orderType} di ${formatP(entry, sym)} pada zona Order Block / FVG mitigasi (jangan kejar harga pasar!). Buka ${platformName}. Bot memantau posisi 24/7 dan akan mengirim SL+ (0-Risk) begitu terisi dan bergerak profit.</i>`;

  const msgEn =
    `🚀 <b>[XSTARZG 24/7 CLOUD — NEW HIGH-SCORE OPPORTUNITY (${tierTxt})]</b>\n\n` +
    `Asset: <b>${sym}</b> (${tf} • ${hzLabel})\n` +
    `Setup: <b>${dirEmoji} (${tierTxt} SETUP)</b>\n` +
    `Confidence Score: <b>${score}%</b>\n` +
    `Market Regime: <i>${regime}</i>\n` +
    (sessionBlockEn ? sessionBlockEn : '') +
    (topDownBlockEn ? `\n${topDownBlockEn}\n` : '\n') +
    `📌 <b>Order Type:</b> <code>${orderType}</code>\n` +
    `🎯 <b>Entry Level:</b> <code>${formatP(entry, sym)}</code>\n` +
    `🛡️ <b>Stop Loss:</b> <code>${formatP(sl, sym)}</code>\n` +
    `✅ <b>Take Profit 1:</b> <code>${formatP(tp1, sym)}</code>\n` +
    (Number.isFinite(tp2) && tp2 ? `✅ <b>Take Profit 2:</b> <code>${formatP(tp2, sym)}</code>\n` : '') +
    (Number.isFinite(tp3) && tp3 ? `🚀 <b>Target TP3:</b> <code>${formatP(tp3, sym)}</code>\n` : '') +
    `\n📱 <i>Place a ${orderType} at ${formatP(entry, sym)} in the premium Order Block / FVG mitigation zone (never chase market price!). Open ${platformNameEn}. Cloud bot monitors this position 24/7 and will send an SL+ (0-Risk) alert once filled and moving into profit!</i>`;

  return await sendFn(msgId, {
    id: msgId,
    en: msgEn,
    url: '/?symbol=' + encodeURIComponent(sym) + '&tf=' + encodeURIComponent(tf),
    scope: 'scan',
    symbol: sym,
    /* Entri jurnal milik pengguna (ownerEmail terisi) hanya untuk pemiliknya. */
    toEmail: lock.ownerEmail || ''
  });
}

async function apiHostsList() {
  return [
    process.env.XSTARZG_API_HOST,
    'https://xstarzganalysis.pages.dev',
    'https://xstarzg-analysis.pages.dev'
  ].filter(Boolean);
}

// Ambil alarm lonceng aktif dari cloud (dipasang user dari dashboard).
export async function syncActiveAlarmsFromCloud(cache) {
  if (!cache || typeof cache !== 'object') return false;
  const secret = getSentinelSecret();
  if (!secret) return false;
  const now = Date.now();
  for (const host of await apiHostsList()) {
    try {
      const res = await fetch(`${host}/api/market/price-alarms?key=${encodeURIComponent(secret)}`, {
        headers: { 'X-Sentinel-Key': secret, 'User-Agent': 'XStarZG-Sentinel/1.0' }
      });
      if (!res || !res.ok) continue;
      const data = await res.json();
      if (!data || !Array.isArray(data.alarms)) continue;
      const next = {};
      for (const alarm of data.alarms) {
        if (!alarm || !alarm.id || !alarm.symbol || !alarm.tf) continue;
        if (alarm.created && (now - Number(alarm.created)) > 7 * 24 * 3600 * 1000) continue;
        next[alarm.id] = alarm;
      }
      cache.alarms = next;
      return true;
    } catch (e) {}
  }
  return false;
}

async function markAlarmFired(alarmId, cache) {
  if (cache && cache.alarms) delete cache.alarms[alarmId];
  const secret = getSentinelSecret();
  if (!secret) return false;
  for (const host of await apiHostsList()) {
    try {
      const res = await fetch(`${host}/api/market/price-alarms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sentinel-Key': secret, 'User-Agent': 'XStarZG-Sentinel/1.0' },
        body: JSON.stringify({ action: 'fire', alarm: { id: alarmId } })
      });
      if (res && res.ok) return true;
    } catch (e) {}
  }
  return false;
}

export async function processInstrumentAnalysis({ inst, candles, a, cache, sendFn = sendTelegramMessage, minScore = MIN_SCORE, monitorOnly = false, journalLockKey, toEmail = '' }) {
  const { sym, tf, hz } = inst;
  const lockKey = journalLockKey || sym;
  if (!candles || candles.length < 35 || !a || a.error) return;

  /* Setiap pesan dari fungsi ini adalah kabar tentang SATU simbol (entry, SL+,
     TP, batal). Tandai scope+symbol supaya pengirim hanya mengirimkannya ke
     penerima yang membuka pair tersebut. */
  const innerSend = sendFn;
  sendFn = (text, payload = {}) => innerSend(text, {
    ...payload,
    scope: payload.scope || 'scan',
    symbol: payload.symbol || sym,
    toEmail: payload.toEmail || toEmail || ''
  });

  const score = Number(a.confluenceScore || a.confidence || 0);
  const dir = a.direction;
  const lastBar = candles[candles.length - 1];
  const livePrice = lastBar.close;

  console.log(`  [${sym} ${tf}] Harga: ${formatP(livePrice, sym)} | Setup: ${dir || 'NEUTRAL'} | Skor: ${score}% | Tier: ${a.signalTier || '—'}`);

  // 1. Cek Sinyal Skor Tinggi Baru (>= MIN_SCORE) dengan verifikasi Top-Down Alignment
  const isTopDownAligned = !a.topDown || a.topDown.isAligned;
  if (!isTopDownAligned && a.topDown && a.topDown.alignmentStatus === 'WAITING_ALIGNMENT') {
    console.log(`  [${sym} ${tf}] 🟡 Menunggu keselarasan pasar Top-Down (1D/4H vs 1H/15m) — anti counter-trend noise.`);
  }

  /* GERBANG EKSEKUSI M5/M1 (lintas TF). TF besar hanya memberi arah; pemicu entry
     wajib datang dari M5/M1. Bila pemicu sudah berbalik arah, sinyal dibatalkan. */
  /* Dulu, kalau feed M5/M1 tidak tersedia, sinyal DITERUSKAN tanpa konfirmasi.
     Itulah sumber sinyal palsu: skor TF besar (mis. 88 dari snapshot H4) lolos ke
     Telegram sebagai "peluang baru", lalu beberapa detik kemudian terminal
     menghitung M5 sungguhan = 57 WATCH. Sekarang tanpa konfirmasi eksekusi M5/M1
     yang terbaca, TIDAK ADA pengumuman sinyal — titik. */
  let execUnverified = false;
  if (!monitorOnly && inst.type && a.topDown && a.signalEligible
      && (dir === 'LONG' || dir === 'SHORT') && a.topDown.execConfirmed !== true) {
    const lower = await confirmLowerTimeframes(inst, dir);
    if (lower.available) {
      a.topDown.lowerTimeframe = lower.timeframe;
      a.topDown.execBias = lower.bias;
      a.topDown.execConfirmed = lower.confirmed;
      if (!lower.confirmed) {
        console.log(`  [${sym} ${tf}] ⏳ [${lower.timeframe || 'M5/M1'}] Eksekusi BELUM searah (${lower.bias}) — sinyal ditahan sampai pemicu M5/M1 searah ${dir}.`);
        return;
      }
      console.log(`  [${sym} ${tf}] ✅ [${lower.timeframe || 'M5/M1'}] Eksekusi terkonfirmasi ${lower.bias} — setup boleh dieksekusi.`);
    } else {
      execUnverified = true;
      console.log(`  [${sym} ${tf}] ⛔ [M5/M1] Feed eksekusi tidak terbaca — sinyal TIDAK diumumkan (skor TF besar bukan izin entry).`);
    }
  }
  /* Sinyal harus berasal dari feed nyata; data estimasi/seed tidak boleh menjadi
     "peluang skor besar" karena angkanya tidak bisa dipertanggungjawabkan. */
  if (a.fallback === true || a.feedUnverified === true) {
    execUnverified = true;
    console.log(`  [${sym} ${tf}] ⛔ Feed estimasi/tidak terverifikasi — sinyal tidak diumumkan.`);
  }

  /* DOKTRIN INTERNAL (tidak pernah dirender di dashboard).
     Sebelum sinyal skor tinggi dikirim, bukti harus lengkap menurut 4 pilar:
     Market Analysis (struktur + key levels + price action M5/M1), Risk Management
     (R:R & sizing), Trading Psychology (anti-FOMO) dan Trading Process (rencana
     terkunci). Skor tinggi tanpa konfirmasi eksekusi = fake signal -> ditahan. */
  const doctrine = (!monitorOnly && a.signalEligible && (dir === 'LONG' || dir === 'SHORT'))
    ? evaluateDoctrine({ analysis: a }) : null;
  const doctrineBlocked = !!(doctrine && doctrine.verdict !== 'PASS');
  if (doctrineBlocked) {
    console.log(`  [${sym} ${tf}] 🎯 [DOKTRIN] Sinyal ditahan — bukti belum lengkap (integritas ${doctrine.integrity}/100): ${doctrine.blockers.join(', ')}`);
  }

  // Anti-Countertrend Crypto Beta Guard:
  // DILARANG membuka SHORT pada altcoin jika BTC makro sedang BULLISH kuat
  // DILARANG membuka LONG pada altcoin jika BTC makro sedang BEARISH kuat
  const btcTrend = inst.btcTrend || null;
  const isAltcoin = inst.type === 'crypto' && sym !== 'BTC/USDT';
  if (!monitorOnly && isAltcoin && btcTrend) {
    if (btcTrend === 'BULLISH' && dir === 'SHORT') {
      console.log(`  [${sym} ${tf}] 🛡️ [CRYPTO BETA GUARD] SHORT dibatalkan: BTC makro sedang BULLISH kuat. Dilarang melawan arus utama kripto!`);
      return;
    }
    if (btcTrend === 'BEARISH' && dir === 'LONG') {
      console.log(`  [${sym} ${tf}] 🛡️ [CRYPTO BETA GUARD] LONG dibatalkan: BTC makro sedang BEARISH kuat. Dilarang menangkap pisau jatuh!`);
      return;
    }
  }

  // Anti-Correlation Basket Guard untuk Kripto:
  // Maksimal 2 posisi crypto dengan arah yang sama (LONG atau SHORT) yang boleh aktif bersamaan!
  // Mencegah kerugian beruntun (basket wipeout) saat seluruh altcoin bergerak serempak mengikuti BTC!
  if (!monitorOnly && inst.type === 'crypto' && dir) {
    const activeCryptoSameDir = Object.values(cache.slPlusLocks || {}).filter(l =>
      l && l.symbol && (l.symbol.includes('/USDT') || l.symbol.includes('BTC') || l.symbol.includes('ETH')) &&
      l.direction === dir && (l.status === 'PENDING_FILL' || l.status === 'FILLED' || l.status === 'ACTIVE')
    ).length;

    if (activeCryptoSameDir >= 2) {
      console.log(`  [${sym} ${tf}] 🛡️ [CRYPTO BASKET GUARD] Sinyal ${dir} ditahan: Sudah ada ${activeCryptoSameDir} posisi crypto ${dir} aktif. Batas risiko keranjang terpenuhi.`);
      return;
    }
  }

  // Filter Khusus Emas (XAU/USD) untuk Keakuratan Kompetisi 7 Hari
  const isGold = sym === 'XAU/USD';
  if (!monitorOnly && isGold) {
    if (a.sessionInfo && !a.sessionInfo.isOptimal && score < 80) {
      console.log(`  [XAU/USD ${tf}] 🟡 Emas di luar sesi likuiditas puncak London/NY — hanya sinyal skor ≥ 80% yang diizinkan.`);
      return;
    }
  }

  /* SATU POSISI PER PASANGAN+TF (anti entry telat). Anchor candle berganti tiap
     bar, sehingga dulu setup yang SAMA diumumkan ulang tiap siklus dengan level
     baru — Telegram menerima "peluang" yang harganya sudah separuh jalan ke TP.
     Selama lock pasangan ini masih berjalan, sinyal baru tidak diumumkan. */
  const runningLock = cache.slPlusLocks ? cache.slPlusLocks[lockKey] : null;
  const runningAgeMs = runningLock ? (Date.now() - Number(runningLock.created || runningLock.issuedAt || 0)) : Infinity;
  const runningLive = !!runningLock && runningAgeMs < 24 * 3600 * 1000;
  if (!monitorOnly && runningLive && a.signalEligible) {
    console.log(`  [${sym} ${tf}] 🔒 Posisi masih berjalan — sinyal baru tidak diumumkan ulang (anti entry telat).`);
  }

  /* Cooldown per pasangan: satu sinyal per 4 jam. Dulu anchor candle berganti
     tiap bar M5, jadi setup yang sama dipancarkan berulang dengan entry baru
     (user menerima 4 pesan dengan angka berbeda) — itu bukan sinyal baru. */
  cache.signalCooldown = cache.signalCooldown || {};
  const cooldownAt = Number(cache.signalCooldown[sym] || 0);
  const coolingDown = cooldownAt && (Date.now() - cooldownAt) < 4 * 3600 * 1000;
  if (!monitorOnly && coolingDown && !runningLive) {
    console.log(`  [${sym} ${tf}] ⏳ Cooldown sinyal 4 jam untuk pasangan ini — kandidat baru tidak diumumkan.`);
  }

  /* Scalping (M1-M15) memakai kelayakan otaknya sendiri. Dulu sentinel hanya
     menerima a.signalEligible (gerbang sniper), sehingga sinyal M5/M15 tidak
     pernah terbit walaupun mesin menyatakan scalpEligible. */
  const scalpTf = tf === 'M1' || tf === 'M5' || tf === 'M15';
  const engineOk = a.signalEligible === true || (scalpTf && a.scalpEligible === true);
  const officialGate = !doctrineBlocked && !monitorOnly && !runningLive && engineOk &&
    (dir === 'LONG' || dir === 'SHORT') && score >= minScore && (scalpTf || isTopDownAligned);
  if (officialGate && !execUnverified && !coolingDown) {
    /* GERBANG ENTRY TELAT (kualitas sinyal, bukan pelonggaran ambang):
       setup yang harganya sudah berjalan lebih dari 0,5R menuju TP1 tidak
       diumumkan. Order limit di harga yang sudah lewat hanya menghasilkan
       entry telat, lalu SL kena karena harga berbalik dari target.
       Skor, veto, dan konsensus TIDAK diubah oleh pemeriksaan ini. */
    const plannedEntry = Number((a.levels && a.levels.entry) || 0);
    const plannedSl = Number((a.levels && a.levels.sl) || 0);
    const plannedTp1 = Number((a.levels && a.levels.tp1) || 0);
    const plannedRisk = Math.abs(plannedEntry - plannedSl);
    const priceRun = dir === 'LONG' ? (livePrice - plannedEntry) : (plannedEntry - livePrice);
    /* GERBANG JARAK KE TP1, bukan kelipatan R.
       Dulu batasnya 0,5R. Sejak TP1 dipendekkan ke 0,5R, batas itu SAMA dengan
       TP1: setup yang harganya sudah di TP1 tetap lolos dan HP menerima sinyal
       yang sudah berjalan (kasus GBP/USD skor 88 dekat TP1). Sekarang sinyal
       ditahan bila harga sudah menempuh 60% jarak entry -> TP1. */
    const tp1Dist = Math.abs(plannedTp1 - plannedEntry);
    const lateRatio = tp1Dist > 0 ? (priceRun / tp1Dist) : (plannedRisk > 0 ? (priceRun / plannedRisk) : 0);
    if (plannedEntry > 0 && lateRatio > 0.6) {
      console.log(`  [${sym} ${tf}] ⏱️ Harga sudah ${Math.round(lateRatio * 100)}% jalan ke TP1 — sinyal tidak diumumkan (setup sudah berjalan, entry telat).`);
      return;
    }

    const L = a.levels || {};
    const anchorTime = a.anchorClosedTime || lastBar.time;
    const setupKey = `${sym}|${tf}|${dir}|${anchorTime}`;

    /* Kandidat harus BERTAHAN: level yang sama lolos gerbang dua putaran
       berturut-turut (±10 menit). Skor 88 yang muncul satu siklus lalu hilang
       (M5 57) tidak akan pernah terkirim. */
    const pendingKey = `${sym}|${tf}|${dir}|${Math.round(Number(L.entry || livePrice) * 1000)}`;
    cache.pendingSetups = cache.pendingSetups || {};
    const pending = cache.pendingSetups[pendingKey] || { seen: 0, firstAt: Date.now() };
    pending.seen += 1;
    cache.pendingSetups[pendingKey] = pending;
    for (const key of Object.keys(cache.pendingSetups)) {
      if (Date.now() - Number(cache.pendingSetups[key].firstAt || 0) > 30 * 60 * 1000) delete cache.pendingSetups[key];
    }
    if (!cache.notified[setupKey] && pending.seen < 2) {
      console.log(`  [${sym} ${tf}] 🕰️ Kandidat ${score}% menunggu konfirmasi putaran kedua (1/2) — belum dikirim ke Telegram.`);
      return;
    }

    if (!cache.notified[setupKey]) {
      const isGoldSetup = sym === 'XAU/USD';
      if (!isGoldSetup && (cache.newAlertsThisRun || 0) >= 2) {
        console.log(`  [${sym} ${tf}] 🛡️ [ANTI-SPAM] Sinyal skor tinggi (${score}%) ditahan karena batas 2 sinyal terbaik per siklus telah terpenuhi.`);
        return;
      }
      cache.notified[setupKey] = Date.now();
      cache.signalCooldown[sym] = Date.now();
      delete cache.pendingSetups[pendingKey];
      cache.newAlertsThisRun = (cache.newAlertsThisRun || 0) + 1;

      /* Satu metode: SNIPER (entry di TF kecil). Label horizon SCALPING/INTRADAY
     dihapus dari semua pesan Telegram agar tidak ada dua istilah yang saling
     bertentangan dengan doktrin sniper. */
  const hzLabel = '🎯 SNIPER';
      const dirEmoji = dir === 'LONG' ? '🟢 BUY / LONG' : '🔴 SELL / SHORT';
      const tierTxt = a.signalTier === 'ELITE' ? 'ELITE ★' : 'PRO';
      const atr = a.atr || (livePrice * 0.005);

      const isCrypto = (sym || '').includes('/USDT') || (sym || '').includes('BTC') || (sym || '').includes('ETH') || (sym || '').includes('SOL');
      const isStock = (sym || '').includes('.JK') || ['NVDA', 'AAPL', 'MSFT', 'TSLA', 'SPY', 'QQQ'].includes(sym);
      const platformName = isCrypto ? 'exchange kripto pilihan Anda (Binance/Bybit/Tokocrypto/OKX)' : isStock ? 'aplikasi sekuritas/broker saham Anda' : 'broker/aplikasi trading Anda';
      const platformNameEn = isCrypto ? 'your preferred crypto exchange' : isStock ? 'your stock brokerage app' : 'your trading platform / broker';

      // Sniper Entry: Wajib Limit Order di zona mitigasi diskon/premium
      // Dilarang mengejar harga pasar di pucuk atau lembah!
      const isLong = dir === 'LONG';
      const entryPrice = L.entry || (isLong ? livePrice - 0.20 * atr : livePrice + 0.20 * atr);
      const orderType = isLong ? 'BUY LIMIT' : 'SELL LIMIT';
      const orderInstruction = isLong
        ? `Pasang antrian <b>BUY LIMIT</b> di <code>${formatP(entryPrice, sym)}</code> pada zona diskon Order Block / FVG mitigasi (jangan kejar harga di pucuk!).`
        : `Pasang antrian <b>SELL LIMIT</b> di <code>${formatP(entryPrice, sym)}</code> pada zona premium Order Block / FVG mitigasi (jangan kejar harga di lembah!).`;
      const orderInstructionEn = isLong
        ? `Place a <b>BUY LIMIT</b> order at <code>${formatP(entryPrice, sym)}</code> in the discount Order Block / FVG mitigation zone (never chase market price at peaks!).`
        : `Place a <b>SELL LIMIT</b> order at <code>${formatP(entryPrice, sym)}</code> in the premium Order Block / FVG mitigation zone (never chase market price at lows!).`;

      let topDownBlock = '';
      if (a.topDown) {
        const td = a.topDown;
        topDownBlock =
          `📊 <b>KESELARASAN PASAR (TOP-DOWN ALIGNED):</b>\n` +
          `• 1D–4H Makro: <b>${td.macroBias}</b> (Arah & Likuiditas)\n` +
          `• 1H–15m Struktur: <b>${td.structBias}</b> (Order Block & FVG)\n` +
          `• 5m–1m Eksekusi: <b>${dir}</b> (${td.execConfirmed === true ? '✓ terkonfirmasi 2 candle' : '⏳ menunggu pemicu M5/M1'})\n` +
          (td.timeframes ? `🧭 Bukti Multi-TF: <code>${tfEvidenceLine(td)}</code> (keselarasan ${td.agreementPct || 0}%)\n` : '') +
          (td.sessionFlow && td.sessionFlow.story ? `⚡ Order Flow: <i>${td.sessionFlow.story}</i>\n` : '');
      }

      let sessionBlock = '';
      if (a.sessionInfo) {
        const sess = a.sessionInfo;
        sessionBlock = `🏛️ <b>Sesi Optimal:</b> <code>${sess.bestSession}</code> (${sess.isOptimal ? 'Puncak Likuiditas 🔥' : 'Sesi Reguler'})\n`;
      }

      /* Selisih harga live vs entry, ditampilkan di pesan supaya user tahu posisi
         harga saat alert diterima (bukan mengira sinyal sudah separuh jalan). */
      const gapPct = livePrice > 0 ? ((entryPrice - livePrice) / livePrice) * 100 : 0;
      const priceGapTxt = (gapPct >= 0 ? '+' : '') + gapPct.toFixed(2) + '% dari harga';
      const priceGapTxtEn = (gapPct >= 0 ? '+' : '') + gapPct.toFixed(2) + '% vs price';

      const alertMsg =
        `🚀 <b>[XSTARZG 24/7 CLOUD — PELUANG SKOR BESAR (${tierTxt})]</b>\n\n` +
        `Aset: <b>${sym}</b> (${tf} • ${hzLabel})\n` +
        `Setup: <b>${dirEmoji} (${tierTxt} SETUP)</b>\n` +
        `Confidence Score: <b>${score}%</b>\n` +
        `Regime: <i>${a.regime || 'Institutional Flow'}</i>\n` +
        (sessionBlock ? `${sessionBlock}` : '') +
        (topDownBlock ? `\n${topDownBlock}\n` : '\n') +
        `📌 <b>Tipe Order:</b> <code>${orderType}</code>\n` +
        `🎯 <b>Titik Entry:</b> <code>${formatP(entryPrice, sym)}</code>\n` +
        `💹 <b>Harga saat alert:</b> <code>${formatP(livePrice, sym)}</code> (entry ${priceGapTxt})\n` +
        `🛡️ <b>Stop Loss:</b> <code>${formatP(L.sl, sym)}</code>\n` +
        `✅ <b>Take Profit 1:</b> <code>${formatP(L.tp1, sym)}</code>\n` +
        (L.tp2 ? `✅ <b>Take Profit 2:</b> <code>${formatP(L.tp2, sym)}</code>\n` : '') +
        (L.tp3 ? `🚀 <b>Target TP3:</b> <code>${formatP(L.tp3, sym)}</code>\n` : '') +
        `\n📱 <i>${orderInstruction} Buka ${platformName}. Bot memantau posisi dan akan mengirim peringatan SL+ (0-Risk) setelah order terisi dan meluncur menuju profit!</i>\n` +
        `⏱️ <i>Setup ini hanya berlaku untuk entry di zona. Kalau harga sudah berjalan melewati zona sebelum order terpasang, batalkan dan tunggu setup baru — jangan kejar harga.</i>`;

      const hzLabelEn = '🎯 SNIPER';

      let topDownBlockEn = '';
      if (a.topDown) {
        const td = a.topDown;
        topDownBlockEn =
          `📊 <b>MARKET ALIGNMENT (TOP-DOWN ALIGNED):</b>\n` +
          `• 1D–4H Macro: <b>${td.macroBias}</b> (Direction & Liquidity)\n` +
          `• 1H–15m Structure: <b>${td.structBias}</b> (OB & FVG)\n` +
          `• 5m–1m Execution: <b>${dir}</b> (${td.execConfirmed === true ? '✓ confirmed on 2 candles' : '⏳ waiting for the M5/M1 trigger'})\n` +
          (td.timeframes ? `🧭 Multi-TF evidence: <code>${tfEvidenceLine(td)}</code> (${td.agreementPct || 0}% agreement)\n` : '') +
          (td.sessionFlow && td.sessionFlow.story ? `⚡ Order Flow: <i>${td.sessionFlow.story}</i>\n` : '');
      }

      let sessionBlockEn = '';
      if (a.sessionInfo) {
        const sess = a.sessionInfo;
        sessionBlockEn = `🏛️ <b>Optimal Session:</b> <code>${sess.bestSession}</code> (${sess.isOptimal ? 'Peak Liquidity 🔥' : 'Regular Hours'})\n`;
      }

      const alertMsgEn =
        `🚀 <b>[XSTARZG 24/7 CLOUD — NEW HIGH-SCORE OPPORTUNITY (${tierTxt})]</b>\n\n` +
        `Asset: <b>${sym}</b> (${tf} • ${hzLabelEn})\n` +
        `Setup: <b>${dirEmoji} (${tierTxt} SETUP)</b>\n` +
        `Confidence Score: <b>${score}%</b>\n` +
        `Market Regime: <i>${a.regime || 'Institutional Flow'}</i>\n` +
        (sessionBlockEn ? `${sessionBlockEn}` : '') +
        (topDownBlockEn ? `\n${topDownBlockEn}\n` : '\n') +
        `📌 <b>Order Type:</b> <code>${orderType}</code>\n` +
        `🎯 <b>Entry Level:</b> <code>${formatP(entryPrice, sym)}</code>\n` +
        `💹 <b>Price at alert:</b> <code>${formatP(livePrice, sym)}</code> (entry ${priceGapTxtEn})\n` +
        `🛡️ <b>Stop Loss:</b> <code>${formatP(L.sl, sym)}</code>\n` +
        `✅ <b>Take Profit 1:</b> <code>${formatP(L.tp1, sym)}</code>\n` +
        (L.tp2 ? `✅ <b>Take Profit 2:</b> <code>${formatP(L.tp2, sym)}</code>\n` : '') +
        (L.tp3 ? `🚀 <b>Target TP3:</b> <code>${formatP(L.tp3, sym)}</code>\n` : '') +
        `\n📱 <i>${orderInstructionEn} Open ${platformNameEn}. Cloud bot monitors this position 24/7 and will send an SL+ (0-Risk) alert once filled and moving into profit!</i>\n` +
        `⏱️ <i>This setup is valid only at the entry zone. If price has already run past the zone before your order is placed, cancel it and wait for a new setup — never chase price.</i>`;

      await sendFn(alertMsg, { id: alertMsg, en: alertMsgEn });

      // Daftarkan ke pengawasan order
      // PENTING: flag `justCreated = true` MENJAMIN step 2 tidak mengevaluasi SL+ pada cycle yang sama!
      const anchorClosedTime = lastBar ? lastBar.time : (a.anchorClosedTime || Date.now());
      const lockObj = {
        symbol: sym,
        tf: tf,
        direction: dir,
        orderType: orderType,
        entry: entryPrice,
        sl: L.sl,
        tp1: L.tp1,
        tp2: L.tp2,
        tp3: L.tp3,
        atr: atr,
        status: 'PENDING_FILL',
        filled: false,
        filledAt: null,
        notifiedSlPlus: false,
        notifiedTp1: false,
        created: Date.now(),
        issuedAt: Date.now(),
        anchorClosedTime: anchorClosedTime,
        /* Jejak keputusan ikut disimpan supaya rekor bisa diaudit per otak:
           sniper (M30+) atau scalping (M1-M15). */
        score: score,
        tier: a.signalTier || null,
        brain: scalpTf ? 'SCALP' : 'SNIPER',
        horizon: scalpTf ? 'scalping' : 'sniper',
        gates: (a.gating && Array.isArray(a.gating.active)) ? a.gating.active : [],
        evidenceWinRate: a.gating && Number.isFinite(Number(a.gating.winRate)) ? Number(a.gating.winRate) : null,
        justCreated: true
      };
      cache.slPlusLocks[lockKey] = lockObj;
      await syncJournalToCloud({ action: 'save_lock', lock: lockObj });
    }
  }

  // 2. Pemantauan Posisi & SL+ (0-Risk Break-Even Plus Trigger)
  const activeLock = cache.slPlusLocks[lockKey];
  if (!activeLock) return;
  if (activeLock.tf && activeLock.tf !== tf) return;

  // 2a. Guard anti double-ping: jika order baru saja diterbitkan di tick ini, lewati
  if (activeLock.justCreated) {
    delete activeLock.justCreated;
    return;
  }

  const isLong = activeLock.direction === 'LONG';
  const entry = Number(activeLock.entry);
  const sl = Number(activeLock.sl);
  const tp1 = Number(activeLock.tp1);
  const targetDist = Math.abs(tp1 - entry);

  // 2a-1. Skala Harga & Kontaminasi Simbol / Zombie Lock Guard:
  // Jika harga entry menyimpang ekstrem dari harga candle live (>5x atau <0.2x),
  // lock ini berasal dari arsip zombie / masa lampau / beda simbol -> gugurkan segera!
  if (livePrice > 0 && entry > 0) {
    const scaleRatio = entry / livePrice;
    if (scaleRatio < 0.2 || scaleRatio > 5.0) {
      console.log(`  [${sym} ${tf}] 🛡️ [ZOMBIE/SCALE GUARD] Lock diabaikan: entry ${entry} vs live ${livePrice} menyimpang ekstrem (ratio ${scaleRatio.toFixed(2)}). Menghapus lock.`);
      delete cache.slPlusLocks[lockKey];
      await syncJournalToCloud({
        action: 'record_outcome',
        outcome: {
          id: activeLock.id,
          symbol: sym,
          tf: activeLock.tf,
          status: 'STRUCTURE_INVALID',
          reason: 'Skala harga menyimpang ekstrem dari pasar live saat ini',
          at: Date.now()
        }
      });
      return;
    }
  }

  // 2a-2. Masa hidup lock = 24 jam, sama dengan sweep jurnal cloud. Setup yang
  // sudah kedaluwarsa di jurnal DILARANG masih memicu alert SL+/TP/SL.
  const lockIssuedAt = Number(activeLock.issuedAt || activeLock.created || 0);
  if (lockIssuedAt > 0 && (Date.now() - lockIssuedAt) > 24 * 3600 * 1000) {
    console.log(`  [${sym} ${tf}] ⏳ Lock melewati masa hidup 24 jam — ditutup dan dikabarkan ke penerima.`);
    await announceLevelClosed({
      symbol: sym,
      tf: activeLock.tf,
      direction: activeLock.direction,
      entry: activeLock.entry,
      filled: !!activeLock.filled,
      reasonId: 'Masa pantau 24 jam berakhir tanpa TP1/SL',
      reasonEn: '24-hour monitoring window ended without TP1/SL',
      sendFn,
      toEmail: activeLock.ownerEmail || toEmail || ''
    });
    await syncJournalToCloud({
      action: 'record_outcome',
      outcome: {
        id: activeLock.id,
        symbol: sym,
        tf: activeLock.tf,
        status: 'EXPIRED',
        reason: 'Stale lock auto-expired (>24h)',
        at: Date.now()
      }
    });
    delete cache.slPlusLocks[lockKey];
    return;
  }

  // 2b. Verifikasi Keterisian Limit Order (hanya jika belum terisi)
  if (!activeLock.filled) {
    const lockTime = activeLock.created || activeLock.issuedAt || activeLock.anchorClosedTime || 0;
    const ageMs = lockTime ? (Date.now() - lockTime) : 0;
    // Semua timeframe dipantau penuh 24 jam (M5/M15 tidak lagi dibuang setelah
    // 1-2 jam) agar antrian limit yang terjemput belakangan tidak terlewat.
    const maxPendingMs = 24 * 3600 * 1000;

    // 1. Batalkan order jika kedaluwarsa (24 jam belum terjemput)
    if (ageMs > maxPendingMs) {
      console.log(`  [${sym} ${tf}] ⏳ Setup kedaluwarsa (24 jam belum terjemput) — ditutup dan dikabarkan ke penerima.`);
      /* Bukan perintah "cancel limit order" (tidak ada order menggantung), tetapi
         tetap satu pesan penutup: tanpa pesan ini sinyal terasa hilang tanpa kabar. */
      await announceLevelClosed({
        symbol: sym,
        tf: activeLock.tf,
        direction: activeLock.direction,
        entry: activeLock.entry,
        filled: false,
        reasonId: 'Limit tidak terjemput dalam 24 jam',
        reasonEn: 'Limit was not filled within 24 hours',
        sendFn,
        toEmail: activeLock.ownerEmail || toEmail || ''
      });
      await syncJournalToCloud({
        action: 'record_outcome',
        outcome: {
          id: activeLock.id,
          symbol: sym,
          tf: activeLock.tf,
          status: 'EXPIRED',
          reason: 'Waktu tunggu limit order habis tanpa terisi',
          at: Date.now()
        }
      });
      delete cache.slPlusLocks[lockKey];
      return;
    }

    const isNewBar = lastBar && activeLock.anchorClosedTime && (lastBar.time > activeLock.anchorClosedTime);

    // 2. Cek apakah level Stop Loss sudah tertembus SEBELUM order sempat terisi secara wajar (INVALIDATED)
    // PENTING: Jika harga pasar saat ini atau low/high candle sudah menembus Stop Loss,
    // order limit TIDAK BOLEH dianggap terisi! Setup ini batal/invalid, BUKAN Stop Loss Hit!
    const slBreachedBeforeFill = isLong
      ? (livePrice <= sl || (isNewBar && lastBar.low <= sl))
      : (livePrice >= sl || (isNewBar && lastBar.high >= sl));

    if (slBreachedBeforeFill) {
      console.log(`  [${sym} ${tf}] 🚫 Setup batal — harga menembus level SL (${formatP(sl, sym)}) sebelum limit order terjemput.`);
      if (ageMs <= 24 * 3600 * 1000) {
        const invMsg =
          `🚫 <b>[XSTARZG 24/7 CLOUD — SETUP BATAL / INVALIDASI]</b>\n\n` +
          `Aset: <b>${sym}</b> (${activeLock.tf})\n` +
          `Setup: <b>${isLong ? '🟢 BUY' : '🔴 SELL'} LIMIT @ ${formatP(entry, sym)}</b>\n` +
          `Status: <b>INVALIDATED (Struktur Berubah Sebelum Terisi)</b>\n\n` +
          `⚠️ <b>AKSI WAJIB BAGI TRADER:</b>\n` +
          `<i>Batalkan (cancel) antrian limit order ini pada exchange/broker Anda sekarang! Harga telah melampaui level proteksi tanpa menjemput antrian secara wajar. Setup tidak lagi valid!</i>`;
        const invMsgEn =
          `🚫 <b>[XSTARZG 24/7 CLOUD — SETUP CANCELLED / INVALIDATED]</b>\n\n` +
          `Asset: <b>${sym}</b> (${activeLock.tf})\n` +
          `Setup: <b>${isLong ? '🟢 BUY' : '🔴 SELL'} LIMIT @ ${formatP(entry, sym)}</b>\n` +
          `Status: <b>INVALIDATED (Structure Shifted Before Fill)</b>\n\n` +
          `⚠️ <b>REQUIRED ACTION:</b>\n` +
          `<i>Cancel this pending limit order on your broker/exchange now! Price breached protection level without orderly fill. Setup is no longer valid!</i>`;
        await sendFn(invMsg, { id: invMsg, en: invMsgEn });
      }
      await syncJournalToCloud({
        action: 'record_outcome',
        outcome: {
          id: activeLock.id,
          symbol: sym,
          tf: activeLock.tf,
          status: 'CANCELLED',
          reason: 'Harga menembus batas proteksi sebelum order terisi',
          at: Date.now()
        }
      });
      delete cache.slPlusLocks[lockKey];
      return;
    }

    // 3. Cek apakah target sudah tercapai sebelum order sempat dijemput (MISSED)
    const missed = isLong ? (livePrice >= tp1 || (isNewBar && lastBar.high >= tp1)) : (livePrice <= tp1 || (isNewBar && lastBar.low <= tp1));
    if (missed) {
      console.log(`  [${sym} ${tf}] ↗️ Order terlewat (MISSED) — target tercapai sebelum terjemput.`);
      if (ageMs <= 24 * 3600 * 1000) {
        const cancelMsg =
          `⌛ <b>[XSTARZG 24/7 CLOUD — ORDER TERLEWAT / BATALKAN]</b>\n\n` +
          `Aset: <b>${sym}</b> (${activeLock.tf})\n` +
          `Setup: <b>${isLong ? '🟢 BUY' : '🔴 SELL'} LIMIT @ ${formatP(entry, sym)}</b>\n` +
          `Status: <b>TARGET TERCAPAI SEBELUM TERISI (MISSED)</b>\n\n` +
          `⚠️ <b>AKSI WAJIB:</b>\n` +
          `<i>Segera batalkan (cancel) antrian limit order Anda pada exchange/broker sekarang! Target sudah tersentuh duluan tanpa menjemput antrian. Jangan biarkan order menggantung!</i>`;
        const cancelMsgEn =
          `⌛ <b>[XSTARZG 24/7 CLOUD — ORDER MISSED / CANCEL PENDING]</b>\n\n` +
          `Asset: <b>${sym}</b> (${activeLock.tf})\n` +
          `Setup: <b>${isLong ? '🟢 BUY' : '🔴 SELL'} LIMIT @ ${formatP(entry, sym)}</b>\n` +
          `Status: <b>TARGET REACHED BEFORE FILL (MISSED)</b>\n\n` +
          `⚠️ <b>REQUIRED ACTION:</b>\n` +
          `<i>Cancel your pending limit order on your broker/exchange now! Target was reached before tagging entry. Do not leave unfilled orders hanging!</i>`;
        await sendFn(cancelMsg, { id: cancelMsg, en: cancelMsgEn });
      }
      await syncJournalToCloud({
        action: 'record_outcome',
        outcome: {
          id: activeLock.id,
          symbol: sym,
          tf: activeLock.tf,
          status: 'MISSED',
          reason: 'Target tercapai sebelum limit order terisi',
          at: Date.now()
        }
      });
      delete cache.slPlusLocks[lockKey];
      return;
    }

    // 4. Batalkan jika harga pasar saat ini sudah terlalu jauh (> 3x ATR) dari titik antri entry
    const entryDist = Math.abs(livePrice - entry);
    const maxPendingAtr = 3.0 * (activeLock.atr || (entry * 0.015));
    if (entryDist > maxPendingAtr) {
      console.log(`  [${sym} ${tf}] ↗️ Harga pasar (${formatP(livePrice, sym)}) sudah terlalu jauh dari entry (${formatP(entry, sym)}). Order dibatalkan.`);
      if (ageMs <= 24 * 3600 * 1000) {
        const cancelMsg =
          `🚫 <b>[XSTARZG 24/7 CLOUD — HARGA MENJAUH / BATALKAN ORDER]</b>\n\n` +
          `Aset: <b>${sym}</b> (${activeLock.tf})\n` +
          `Setup: <b>${isLong ? '🟢 BUY' : '🔴 SELL'} LIMIT @ ${formatP(entry, sym)}</b>\n` +
          `Status: <b>DIBATALKAN (Harga Lari > 3x ATR dari Entry)</b>\n\n` +
          `⚠️ <b>AKSI WAJIB:</b>\n` +
          `<i>Batalkan (cancel) antrian limit order ini sekarang! Harga pasar sudah melaju terlalu jauh tanpa menjemput antrian. Jangan mengejar harga (anti-chasing)!</i>`;
        const cancelMsgEn =
          `🚫 <b>[XSTARZG 24/7 CLOUD — PRICE MOVED AWAY / CANCEL ORDER]</b>\n\n` +
          `Asset: <b>${sym}</b> (${activeLock.tf})\n` +
          `Setup: <b>${isLong ? '🟢 BUY' : '🔴 SELL'} LIMIT @ ${formatP(entry, sym)}</b>\n` +
          `Status: <b>CANCELLED (Price ran > 3x ATR away without fill)</b>\n\n` +
          `⚠️ <b>REQUIRED ACTION:</b>\n` +
          `<i>Cancel your pending limit order on your broker/exchange now! Price has moved too far away without tagging entry. Avoid chasing price!</i>`;
        await sendFn(cancelMsg, { id: cancelMsg, en: cancelMsgEn });
      }
      await syncJournalToCloud({
        action: 'record_outcome',
        outcome: {
          id: activeLock.id,
          symbol: sym,
          tf: activeLock.tf,
          status: 'CANCELLED',
          reason: 'Harga pasar melaju terlalu jauh tanpa menjemput antrian limit order',
          at: Date.now()
        }
      });
      delete cache.slPlusLocks[lockKey];
      return;
    }

    // 5. Cek keterisian limit order yang sah
    let gotFilled = false;
    if (isLong) {
      if ((livePrice <= entry && livePrice > sl) || (isNewBar && lastBar.low <= entry && lastBar.low > sl)) {
        gotFilled = true;
      }
    } else {
      if ((livePrice >= entry && livePrice < sl) || (isNewBar && lastBar.high >= entry && lastBar.high < sl)) {
        gotFilled = true;
      }
    }

    if (gotFilled) {
      activeLock.filled = true;
      activeLock.status = 'FILLED';
      activeLock.filledAt = Date.now();
      activeLock.fillBarTime = lastBar ? lastBar.time : Date.now();
      console.log(`  [${sym} ${tf}] 🔔 Limit Order TERJEMPUT pada ${formatP(entry, sym)}! Posisi aktif dipantau.`);
      await syncJournalToCloud({ action: 'save_lock', lock: activeLock });
      // PENTING: Langsung keluar agar tidak memicu evaluasi Stop Loss instan pada tick penjemputan!
      return;
    } else {
      // Order belum terisi dan masih valid menunggu di buku order
      return;
    }
  }

  // 2c. SL+ (0-Risk BE+) TIDAK lagi dipicu sebelum TP1.
  // Diukur pada 1.240 trade engine: memindahkan SL ke BE saat profit baru ~38%
  // jarak TP menurunkan jumlah TP dari 265 menjadi 160 dan expectancy dari
  // -0,018R menjadi -0,088R. Posisi dibiarkan bernapas dengan SL awal; BE baru
  // disarankan di pesan TP1 (50% posisi ditutup, sisa digeser ke BE+).

  // 2d. Take Profit bertahap: TP1 -> TP2 -> TP3
  // Setiap target yang tersentuh dikabari; posisi tetap dipantau sampai target akhir.
  const tpPlan = [
    { n: 1, level: Number(activeLock.tp1), flag: 'notifiedTp1' },
    { n: 2, level: Number(activeLock.tp2), flag: 'notifiedTp2' },
    { n: 3, level: Number(activeLock.tp3), flag: 'notifiedTp3' }
  ].filter(tp => Number.isFinite(tp.level) && tp.level > 0);

  for (const tp of tpPlan) {
    if (activeLock[tp.flag]) continue;
    const reached = isLong
      ? (livePrice >= tp.level || (lastBar && lastBar.high >= tp.level))
      : (livePrice <= tp.level || (lastBar && lastBar.low <= tp.level));
    if (!reached) continue;

    activeLock[tp.flag] = true;
    activeLock[`tp${tp.n}HitAt`] = Date.now();
    console.log(`  [${sym} ${tf}] Take Profit ${tp.n} tersentuh di ${formatP(tp.level, sym)}.`);

    const closePct = tp.n === 1 ? 50 : tp.n === 2 ? 30 : 100;
    const dirTxt = isLong ? 'BUY / LONG' : 'SELL / SHORT';

    let tpMsg;
    let tpMsgEn;
    if (tp.n === 1) {
      tpMsg =
        `🎉 <b>[XSTARZG 24/7 CLOUD — TAKE PROFIT 1 TERCAPAI!]</b>\n\n` +
        `Aset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Arah: <b>${isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT'}</b>\n` +
        `Titik Entry: <b>${formatP(entry, sym)}</b>\n` +
        `Target TP1: <b>${formatP(tp.level, sym)} TERPENUHI!</b>\n\n` +
        `💰 <i>Tutup ${closePct}% lot untuk mengunci profit! Geser Stop Loss ke BE+ untuk sisa posisi yang mengincar TP2/TP3.</i>`;
      tpMsgEn =
        `🎉 <b>[XSTARZG 24/7 CLOUD — TAKE PROFIT 1 REACHED!]</b>\n\n` +
        `Asset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Direction: <b>${isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT'}</b>\n` +
        `Entry Level: <b>${formatP(entry, sym)}</b>\n` +
        `Target TP1: <b>${formatP(tp.level, sym)} HIT!</b>\n\n` +
        `💰 <i>Close ${closePct}% position to lock in profit! Move Stop Loss to BE+ for the remainder targeting TP2/TP3.</i>`;
    } else if (tp.n === 2) {
      tpMsg =
        `🎉 <b>[XSTARZG 24/7 CLOUD — TAKE PROFIT 2 TERCAPAI!]</b>\n\n` +
        `Aset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Arah: <b>${dirTxt}</b>\n` +
        `Titik Entry: <b>${formatP(entry, sym)}</b>\n` +
        `Target TP2: <b>${formatP(tp.level, sym)} TERPENUHI!</b>\n` +
        `Harga Saat Ini: <b>${formatP(livePrice, sym)}</b>\n\n` +
        `💰 <i>Tutup ${closePct}% lot lagi! Geser Stop Loss ke TP1 (${formatP(Number(activeLock.tp1), sym)}) agar profit terkunci, biarkan sisa posisi mengejar TP3.</i>`;
      tpMsgEn =
        `🎉 <b>[XSTARZG 24/7 CLOUD — TAKE PROFIT 2 REACHED!]</b>\n\n` +
        `Asset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Direction: <b>${dirTxt}</b>\n` +
        `Entry Level: <b>${formatP(entry, sym)}</b>\n` +
        `Target TP2: <b>${formatP(tp.level, sym)} HIT!</b>\n` +
        `Current Price: <b>${formatP(livePrice, sym)}</b>\n\n` +
        `💰 <i>Close another ${closePct}%! Move Stop Loss to TP1 (${formatP(Number(activeLock.tp1), sym)}) to lock profit, let the remainder run to TP3.</i>`;
    } else {
      tpMsg =
        `🏆 <b>[XSTARZG 24/7 CLOUD — TARGET TP3 TERCAPAI!]</b>\n\n` +
        `Aset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Arah: <b>${dirTxt}</b>\n` +
        `Titik Entry: <b>${formatP(entry, sym)}</b>\n` +
        `Target TP3: <b>${formatP(tp.level, sym)} TERPENUHI!</b>\n\n` +
        `💰 <i>Tutup seluruh posisi. Siklus trading selesai — modal dan profit aman. Siap menunggu setup berikutnya!</i>`;
      tpMsgEn =
        `🏆 <b>[XSTARZG 24/7 CLOUD — TARGET TP3 REACHED!]</b>\n\n` +
        `Asset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Direction: <b>${dirTxt}</b>\n` +
        `Entry Level: <b>${formatP(entry, sym)}</b>\n` +
        `Target TP3: <b>${formatP(tp.level, sym)} HIT!</b>\n\n` +
        `💰 <i>Close the full position. Trade cycle complete — capital and profit secured. Waiting for the next setup!</i>`;
    }

    await sendFn(tpMsg, { id: tpMsg, en: tpMsgEn });

    /* Dua tahap: TP1 = kunci 50% + stop ke entry, posisi TETAP hidup dan
       mengejar target akhir. Exit penuh baru di TP2 (SCALP) atau TP3 (SNIPER). */
    const isScalpLock = String(activeLock.brain || '').toUpperCase() === 'SCALP' || /^M(5|15)$/i.test(String(activeLock.tf || ''));
    const finalTp = isScalpLock ? 2 : 3;

    if (tp.n === 1) {
      const currentPlus = Number(activeLock.slPlus);
      activeLock.slPlus = Number.isFinite(currentPlus)
        ? (isLong ? Math.max(entry, currentPlus) : Math.min(entry, currentPlus))
        : entry;
      activeLock.bePlusActive = true;
      activeLock.notifiedSlPlus = true;
      activeLock.slPlusAlerted = true;
      activeLock.slPlusBarTime = lastBar ? lastBar.time : Date.now();
      activeLock.tp1Done = true;
      activeLock.tp1DoneAt = lastBar ? lastBar.time : Date.now();
      await syncJournalToCloud({ action: 'save_lock', lock: activeLock });
      return;
    }

    if (tp.n < finalTp) {
      await syncJournalToCloud({ action: 'save_lock', lock: activeLock });
      return;
    }

    activeLock.status = 'CLOSED';
    activeLock.finalTargetAt = Date.now();
    await syncJournalToCloud({
      action: 'record_outcome',
      outcome: {
        id: activeLock.id, symbol: sym, tf: activeLock.tf, status: 'TP_HIT',
        reason: `Target Take Profit ${tp.n} (target akhir ${isScalpLock ? 'scalping' : 'sniper'}) tercapai`,
        exitPrice: tp.level, beProtected: true, at: Date.now()
      }
    });
    delete cache.slPlusLocks[lockKey];
    return;
  }

  // 2e. Cek eksekusi Stop Loss atau BE+ Exit
  // HANYA dianggap BE_SAVED jika trader MEMANG TELAH DIBERI TAHU untuk memasang SL+ sebelumnya!
  const wasAlertedSlPlus = !!(activeLock.notifiedSlPlus || activeLock.slPlusAlerted);
  /* Level 0-Risk tidak pernah lebih buruk dari harga entry. Lock lama bisa
     menyimpan SL+ di bawah entry untuk SELL — itu bukan stop yang sah dan
     membuat posisi yang belum bergerak dianggap sudah tersentuh. */
  const effectiveSl = (wasAlertedSlPlus && activeLock.slPlus)
    ? Math.max(Number(activeLock.slPlus), Number(entry))
    : sl;
  const sameBarAsSlPlus = wasAlertedSlPlus && activeLock.slPlusBarTime === lastBar.time;
  const sameBarAsFill = activeLock.fillBarTime && activeLock.fillBarTime === lastBar.time;

  const slHit = isLong
    ? (livePrice <= effectiveSl || (!sameBarAsSlPlus && !sameBarAsFill && lastBar.low <= effectiveSl))
    : (livePrice >= effectiveSl || (!sameBarAsSlPlus && !sameBarAsFill && lastBar.high >= effectiveSl));

  if (slHit) {
    /* Koreksi bias rekam jejak: cron sering terlambat berjam-jam, sehingga TP1
       bisa tersentuh di antara dua run dan yang terlihat hanya SL pada candle
       terakhir. Sebelum mencatat SL, putar ulang candle sejak posisi terisi;
       bila TP1 terjadi lebih dulu, hasil yang dicatat adalah TP_HIT (jujur),
       bukan SL yang menyesatkan calon pembeli alat ini. */
    const replayPrior = replayFilledLockOutcome(activeLock, candles);
    if (replayPrior && replayPrior.status === 'TP_HIT' &&
        replayPrior.barTime < (lastBar ? lastBar.time : Infinity)) {
      console.log(`  [${sym} ${tf}] 🧾 Replay: TP1 tercapai lebih dulu pada ${formatP(replayPrior.price, sym)} — dicatat TP_HIT, bukan SL.`);
      const replayMsg =
        `🎉 <b>[XSTARZG 24/7 CLOUD — TAKE PROFIT 1 TERCAPAI!]</b>\n\n` +
        `Aset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Arah: <b>${isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT'}</b>\n` +
        `Titik Entry: <b>${formatP(entry, sym)}</b>\n` +
        `Target TP1: <b>${formatP(Number(activeLock.tp1), sym)} TERPENUHI!</b>\n\n` +
        `💰 <i>Tutup 50% lot di TP1 dan geser Stop Loss ke BE+ untuk sisa posisi.</i>`;
      await sendFn(replayMsg);
      await syncJournalToCloud({
        action: 'record_outcome',
        outcome: {
          id: activeLock.id,
          symbol: sym,
          tf: activeLock.tf,
          status: 'BE_SAVED',
          reason: 'TP1 tercapai lebih dulu, lalu stop BE di entry (terverifikasi replay candle)',
          exitPrice: Number(activeLock.slPlus) || Number(activeLock.entry),
          beProtected: true,
          at: Number(replayPrior.at) * 1000
        }
      });
      delete cache.slPlusLocks[lockKey];
      return;
    }
    const isBeExit = wasAlertedSlPlus;
    console.log(`  [${sym} ${tf}] ${isBeExit ? '🛡️ Posisi terselamatkan SL+ BE+ (0-Risk)' : '❌ Posisi menyentuh Stop Loss'} (${formatP(effectiveSl, sym)}). Pengawasan selesai.`);

    if (!isBeExit) {
      cache.slHitsThisRun = (cache.slHitsThisRun || 0) + 1;
    }

    let shouldAlert = true;
    if (!isBeExit && (cache.slHitsThisRun || 0) > 2) {
      shouldAlert = false;
      if (cache.slHitsThisRun === 3) {
        const breakerMsg =
          `🛡️ <b>[XSTARZG 24/7 CLOUD — PORTFOLIO RISK GUARD (COOLDOWN)]</b>\n\n` +
          `⚠️ <b>DETEKSI VOLATILITAS TINGGI SERENTAK:</b>\n` +
          `Terdeteksi ≥ 3 posisi menyentuh Stop Loss dalam siklus yang sama pada pasar terkini.\n\n` +
          `🔒 <b>TINDAKAN OTOMATIS BOT:</b>\n` +
          `• Menghentikan notifikasi beruntun ke HP Anda untuk menjaga ketenangan trader.\n` +
          `• Mengaktifkan jeda protektif (circuit breaker) pada sinyal baru demi mencegah overtrading.\n` +
          `• Modal & batas risiko portofolio tetap terjaga sesuai kaidah Money Management ketat.`;
        const breakerMsgEn =
          `🛡️ <b>[XSTARZG 24/7 CLOUD — PORTFOLIO RISK GUARD (COOLDOWN)]</b>\n\n` +
          `⚠️ <b>HIGH MARKET VOLATILITY DETECTED:</b>\n` +
          `≥ 3 positions hit Stop Loss in the current cycle due to correlated market movements.\n\n` +
          `🔒 <b>AUTOMATIC BOT ACTION:</b>\n` +
          `• Throttling consecutive alerts to preserve trader psychology.\n` +
          `• Engaging protective cooldown on new signals to prevent overtrading.\n` +
          `• Portfolio risk remains strictly capped according to Institutional Money Management.`;
        await sendFn(breakerMsg, { id: breakerMsg, en: breakerMsgEn });
      }
    }

    if (shouldAlert) {
      const slMsg = isBeExit ?
        `🛡️ <b>[XSTARZG 24/7 CLOUD — TERSELAMATKAN SL+ (0-RISK)]</b>\n\n` +
        `Aset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Arah: <b>${isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT'}</b>\n` +
        `Level Keluar: <b>${formatP(effectiveSl, sym)} (BE+ EXIT)</b>\n\n` +
        `🛡️ <i>Posisi keluar pada proteksi SL+ 0-Risk! Modal trading Anda terlindungi 100% tanpa kerugian.</i>`
        :
        `🛡️ <b>[XSTARZG 24/7 CLOUD — STOP LOSS TERSENTUH]</b>\n\n` +
        `Aset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Arah: <b>${isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT'}</b>\n` +
        `Level SL: <b>${formatP(sl, sym)} TERSENTUH</b>\n\n` +
        `🛡️ <i>Disiplin cut loss menjaga modal trading Anda terlindungi sesuai kaidah Money Management. Posisi ditutup.</i>`;
      const slMsgEn = isBeExit ?
        `🛡️ <b>[XSTARZG 24/7 CLOUD — SAVED BY SL+ (0-RISK)]</b>\n\n` +
        `Asset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Direction: <b>${isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT'}</b>\n` +
        `Exit Level: <b>${formatP(effectiveSl, sym)} (BE+ EXIT)</b>\n\n` +
        `🛡️ <i>Position closed at SL+ 0-Risk safety lock! 100% of your trading capital preserved with zero loss.</i>`
        :
        `🛡️ <b>[XSTARZG 24/7 CLOUD — STOP LOSS HIT]</b>\n\n` +
        `Asset: <b>${sym}</b> (${activeLock.tf})\n` +
        `Direction: <b>${isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT'}</b>\n` +
        `Stop Loss Level: <b>${formatP(sl, sym)} HIT</b>\n\n` +
        `🛡️ <i>Disciplined cut loss protects your trading capital according to Money Management rules. Position closed.</i>`;
      await sendFn(slMsg, { id: slMsg, en: slMsgEn });
    }

    await syncJournalToCloud({
      action: 'record_outcome',
      outcome: {
        id: activeLock.id,
        symbol: sym,
        tf: activeLock.tf,
        status: isBeExit ? 'BE_SAVED' : 'SL_HIT',
        reason: isBeExit ? 'Proteksi SL+ mengamankan modal (0-Risk)' : 'Stop Loss tersentuh pasar',
        at: Date.now()
      }
    });
    delete cache.slPlusLocks[lockKey];
    return;
  }
}

// Strip bukti semua timeframe untuk notifikasi Telegram (D1 → M1).
function tfEvidenceLine(td) {
  const rows = td && td.timeframes && Array.isArray(td.timeframes.rows) ? td.timeframes.rows : [];
  if (!rows.length) return '';
  return rows.map(r => {
    const mark = !r.available ? '—' : r.bias === 'BULLISH' ? '▲' : r.bias === 'BEARISH' ? '▼' : '◆';
    return r.id + ' ' + mark;
  }).join(' • ');
}

/* ==================== REPLAY CANDLE SEJAK TERISI ====================
   Sentinel GitHub hanya berjalan ketika cron diizinkan GitHub (nyatanya tiap
   4-8 jam). Dulu setiap run hanya memeriksa candle TERAKHIR, sehingga:
     • TP1 yang tersentuh lalu harga kembali -> tidak pernah terlihat,
     • harga yang sudah jauh di bawah SL -> langsung dicatat SL_HIT,
   dan rekam jejak jadi bias ke arah SL (win rate tampak jauh lebih buruk dari
   mekanika sebenarnya). Fungsi ini memutar ulang SEMUA candle sejak posisi
   terisi secara kronologis dan melaporkan kejadian pertama yang benar-benar
   terjadi. SL+ (BE) dihormati bila sudah pernah diaktifkan. */
export function replayFilledLockOutcome(lock, candles) {
  if (!lock || !lock.filled) return null;
  const isLong = String(lock.direction).toUpperCase() === 'LONG';
  const entry = Number(lock.entry);
  const sl = Number(lock.sl);
  const tp1 = Number(lock.tp1);
  if (!Number.isFinite(entry) || !Number.isFinite(sl) || !Number.isFinite(tp1)) return null;
  const effectiveSl = (Number.isFinite(Number(lock.slPlus)) && (lock.notifiedSlPlus || lock.bePlusActive || lock.slPlusAlerted))
    ? Math.max(Number(lock.slPlus), Number(lock.entry))
    : sl;
  const startTime = Number(lock.fillBarTime || lock.anchorClosedTime || lock.created || 0);
  const bars = (Array.isArray(candles) ? candles : [])
    .filter(c => c && Number.isFinite(Number(c.time)) && c.time >= startTime)
    .sort((a, b) => a.time - b.time);
  for (const bar of bars) {
    const high = Number(bar.high), low = Number(bar.low);
    if (!Number.isFinite(high) || !Number.isFinite(low)) continue;
    const tpTouched = isLong ? high >= tp1 : low <= tp1;
    const slTouched = isLong ? low <= effectiveSl : high >= effectiveSl;
    // Urutan sama dengan pemantauan live: TP dievaluasi lebih dulu pada bar yang sama.
    if (tpTouched) return { status: 'TP_HIT', at: bar.time, price: tp1, barTime: bar.time };
    if (slTouched) {
      const beExit = effectiveSl !== sl;
      return {
        status: beExit ? 'BE_SAVED' : 'SL_HIT',
        at: bar.time,
        price: effectiveSl,
        barTime: bar.time
      };
    }
  }
  return null;
}

export async function loadCandles(inst) {
  const { sym, tf, type } = inst;
  let candles = [];
  if (type === 'crypto') {
    const interval = tf === 'M1' ? '1m' : (tf === 'M5' ? '5m' : (tf === 'M15' ? '15m' : (tf === 'M30' ? '30m' : (tf === 'H4' ? '4h' : '1h'))));
    candles = await fetchBinanceCandles(sym, interval);
  } else {
    try {
      candles = await fetchYahooCandles(sym, tf);
    } catch (yErr) {
      candles = [];
    }
    if (!candles || candles.length < 35) {
      candles = await fetchFromXstarzgApi(sym, tf);
    }
    // Backup 1:1 Spot London Gold PAXGUSDT langsung dari Binance (24/7 nonstop, 0 rate limit)
    if ((!candles || candles.length < 35) && (sym === 'XAU/USD' || sym === 'GOLD')) {
      const binTf = tf === 'M1' ? '1m' : (tf === 'M5' ? '5m' : (tf === 'M15' ? '15m' : (tf === 'M30' ? '30m' : (tf === 'H4' ? '4h' : '1h'))));
      candles = await fetchBinanceCandles('PAXG/USDT', binTf);
    }
  }
  return candles || [];
}

/* ==================== KONFIRMASI EKSEKUSI M5/M1 LINTAS TIMEFRAME ====================
   Sinyal dari H1/H4/M15 tidak boleh dieksekusi sebelum feed M5 (dan M1 untuk kripto
   24/7) searah. Ini gerbang yang mencegah limit order di zona diskon terisi saat
   harga masih jatuh ("menangkap pisau jatuh") — penyebab loss terbesar rekam jejak.
   Data yang tidak tersedia BUKAN kegagalan: gerbang dilewati dan dicatat apa adanya. */
async function confirmLowerTimeframes(inst, direction) {
  const { sym, type } = inst;
  try {
    const wantsM1 = type === 'crypto';
    const [m5, m1] = await Promise.all([
      loadCandles({ sym, tf: 'M5', type }),
      wantsM1 ? loadCandles({ sym, tf: 'M1', type }) : Promise.resolve(null)
    ]);
    const exec = confirmExecutionTimeframes({ M5: m5, M1: m1 }, direction || null);
    if (!exec.available) return { available: false };
    exec.timeframe = (Array.isArray(m1) && m1.length >= 20) ? 'M5/M1' : 'M5';
    delete exec.rows;
    return exec;
  } catch (e) {
    return { available: false };
  }
}

async function scanInstrument(inst, cache, { monitorOnly = false, journalLockKey, toEmail = '' } = {}) {
  const { sym, tf } = inst;
  if (!isAssetMarketOpen(sym)) {
    console.log(`  [${sym} ${tf}] Sesi bursa tutup (akhir pekan). Pemindaian dilewati.`);
    return;
  }
  try {
    const candles = await loadCandles(inst);
    if (!candles || candles.length < 35) {
      console.log(`  [${sym} ${tf}] Data candle tidak cukup (${candles ? candles.length : 0} bar).`);
      return;
    }
    const a = runFullAnalysis({ symbol: sym, timeframe: tf, candles });
    await processInstrumentAnalysis({ inst, candles, a, cache, monitorOnly, journalLockKey, toEmail });
  } catch (err) {
    console.log(`  [${sym} ${tf}] Fetch/analisis dilewati: ${err.message}`);
  }
}

/* ==================== PEMINDAI PASAR OTONOM (NOTIF TANPA MEMBUKA WEB) ====================
   Tanpa blok ini, bot "24/7" hanya bereaksi pada apa yang sudah dibuat pengguna
   di dashboard (posisi jurnal, alarm lonceng, pengingat news). Kalau web ditutup
   dan tidak ada posisi tersimpan, tidak ada satu pun pesan yang keluar — itulah
   sebabnya notifikasi terasa hanya muncul saat web dibuka.

   Pemindai ini memakai gerbang yang SAMA PERSIS dengan dashboard, tanpa
   pelonggaran ambang: skor ≥ MIN_SCORE, sinyal FRESH/signalEligible, top-down
   selaras, doktrin PASS, dan pemicu M5/M1 searah. Yang ditambahkan hanya
   jadwal pemindaian, bukan kelonggaran mutu.

   Katalog penuh (300+ kombinasi simbol×TF) tidak mungkin dipindai tiap 5 menit
   dalam batas 10 menit workflow, jadi tiap putaran memindai potongan yang
   berputar (SCAN_BASKET selesai dalam beberapa putaran). Sinyal untuk
   pasangan+TF yang sama tidak dikirim ulang selama SCAN_COOLDOWN_MS supaya
   tidak terjadi "entry telat" — harga sudah separuh jalan ke TP. */
export const SCAN_BASKET = [
  // Kripto paling likuid: pemicu entry M5 (doktrin: M5 yang mengeksekusi)
  { sym: 'BTC/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' },
  { sym: 'ETH/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' },
  { sym: 'SOL/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' },
  { sym: 'BNB/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' },
  { sym: 'XRP/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' },
  { sym: 'DOGE/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' },
  { sym: 'LINK/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' },
  { sym: 'AVAX/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' },
  { sym: 'SUI/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' },
  { sym: 'TON/USDT', tf: 'M5', type: 'crypto', hz: 'scalping' },
  // Kripto besar: bias H1, eksekusi tetap digerbang M5/M1
  { sym: 'BTC/USDT', tf: 'H1', type: 'crypto', hz: 'intraday' },
  { sym: 'ETH/USDT', tf: 'H1', type: 'crypto', hz: 'intraday' },
  { sym: 'SOL/USDT', tf: 'H1', type: 'crypto', hz: 'intraday' },
  // Emas (instrumen utama kompetisi): M5 & H1
  { sym: 'XAU/USD', tf: 'M5', type: 'commodity', hz: 'scalping' },
  { sym: 'XAU/USD', tf: 'H1', type: 'commodity', hz: 'intraday' },
  // Forex major: M15 & H1 (katalog resmi memakai M15 untuk scalping forex;
  // pemicu eksekusi tetap digerbang M5/M1 di processInstrumentAnalysis).
  { sym: 'EUR/USD', tf: 'M15', type: 'forex', hz: 'scalping' },
  { sym: 'GBP/USD', tf: 'M15', type: 'forex', hz: 'scalping' },
  { sym: 'USD/JPY', tf: 'M15', type: 'forex', hz: 'scalping' },
  { sym: 'EUR/USD', tf: 'H1', type: 'forex', hz: 'intraday' },
  { sym: 'GBP/USD', tf: 'H1', type: 'forex', hz: 'intraday' },
  { sym: 'USD/JPY', tf: 'H1', type: 'forex', hz: 'intraday' }
];
const SCAN_SLICE = 10;
const SCAN_COOLDOWN_MS = 4 * 3600 * 1000;

/* Memindai satu potongan katalog yang berputar. Mengembalikan jumlah sinyal
   baru yang benar-benar terkirim (0 kalau tidak ada setup matang). Opsi
   injeksi (basket/size/loadCandlesFn/analyzeFn/sendFn) hanya dipakai tes. */
export async function scanWatchlistSlice(cache, options = {}) {
  if (!cache || typeof cache !== 'object') return 0;
  const basket = (Array.isArray(options.basket) && options.basket.length) ? options.basket : SCAN_BASKET;
  if (!basket.length) return 0;
  const size = Math.max(1, Number(options.size) || SCAN_SLICE);
  const loadFn = options.loadCandlesFn || loadCandles;
  const analyzeFn = options.analyzeFn || runFullAnalysis;
  const baseSend = options.sendFn || sendTelegramMessage;
  const btcTrend = options.btcTrend !== undefined ? options.btcTrend : await resolveBtcMacroTrend();
  const now = Date.now();

  cache.scanRuns = (Number(cache.scanRuns) || 0) + 1;
  cache.scanCooldown = (cache.scanCooldown && typeof cache.scanCooldown === 'object') ? cache.scanCooldown : {};
  for (const [key, at] of Object.entries(cache.scanCooldown)) {
    if (!(now - Number(at) < 24 * 3600 * 1000)) delete cache.scanCooldown[key];
  }

  const start = ((cache.scanRuns - 1) * size) % basket.length;
  const slice = [];
  for (let i = 0; i < Math.min(size, basket.length); i++) slice.push(basket[(start + i) % basket.length]);

  let scanned = 0;
  let sent = 0;
  const concurrency = 4;

  for (let i = 0; i < slice.length; i += concurrency) {
    await Promise.all(slice.slice(i, i + concurrency).map(async (base) => {
      const sym = base.sym;
      const tf = base.tf;
      const cooldownKey = `${sym}|${tf}`;
      const lastSentAt = Number(cache.scanCooldown[cooldownKey]) || 0;
      if (lastSentAt && (now - lastSentAt) < SCAN_COOLDOWN_MS) {
        console.log(`  [${sym} ${tf}] Sinyal terakhir ${Math.round((now - lastSentAt) / 60000)} mnt lalu — belum dipindai ulang (anti entry telat).`);
        return;
      }
      if (!isAssetMarketOpen(sym)) return;

      const inst = { ...base, btcTrend };
      let fired = false;
      const sendFn = async (text, payload) => {
        const result = await baseSend(text, payload);
        if (result) fired = true;
        return result;
      };

      try {
        const candles = await loadFn(inst);
        if (!candles || candles.length < 35) return;
        const a = analyzeFn({ symbol: sym, timeframe: tf, candles });
        if (!a || a.error) return;
        await processInstrumentAnalysis({ inst, candles, a, cache, sendFn, minScore: MIN_SCORE, monitorOnly: false });
        scanned++;
        if (fired) {
          cache.scanCooldown[cooldownKey] = Date.now();
          sent++;
        }
      } catch (err) {
        console.log(`  [${sym} ${tf}] Pemindaian dilewati: ${err && err.message}`);
      }
    }));
  }

  console.log(`🔎 [SCAN] ${scanned}/${slice.length} instrumen dipindai (putaran ${cache.scanRuns}, basket ${basket.length}); ${sent} sinyal baru dikirim.`);
  return sent;
}

// Alarm lonceng yang dipasang dari dashboard: kirim notifikasi saat setup baru
// terbuka (kind 'signal') atau saat harga menyentuh zona entry (kind 'touch').
export async function processAlarm(inst, candles, a, cache, alarmId, alarm, sendFn = sendTelegramMessage) {
  const { sym, tf } = inst;
  if (!candles || !candles.length) return;
  const lastBar = candles[candles.length - 1];
  const livePrice = Number(lastBar && lastBar.close);
  if (!Number.isFinite(livePrice) || livePrice <= 0) return;

  cache.alarmNotified = cache.alarmNotified || {};
  const kind = alarm.kind === 'level' ? 'level' : (alarm.kind === 'touch' ? 'touch' : 'signal');

  /* ALARM LEVEL HARGA ("bangunkan saya kalau menyentuh X") — dipasang dari
     terminal, disimpan di D1, dan dievaluasi di sini supaya berbunyi walau
     dashboard sudah ditutup. Perilakunya harus sama dengan alarm sisi-browser:
     hanya MELEWATI level (bukan sekadar dekat), dan pembacaan pertama hanya
     menjadi patokan agar tidak ada notifikasi retroaktif setelah lama offline. */
  if (kind === 'level') {
    const level = Number(alarm.price || alarm.entry || alarm.level);
    if (!(level > 0)) return;
    cache.alarmRefs = cache.alarmRefs || {};
    const ref = Number(cache.alarmRefs[alarmId]);
    cache.alarmRefs[alarmId] = livePrice;
    if (!(ref > 0)) return; // patokan pertama: belum ada lintasan yang bisa dinilai
    const crossed = (ref > level && livePrice <= level) || (ref < level && livePrice >= level) || (ref === level && livePrice !== level);
    if (!crossed) return;
    const key = `${alarmId}|level|${Math.round(level * 1000)}`;
    if (cache.alarmNotified[key]) return;
    cache.alarmNotified[key] = Date.now();
    /* Alarm level adalah pengingat harga, bukan tiket entry. Saat level tersentuh
       kita WAJIB menilai ulang setup pada candle M5 yang sudah tutup: kalau skor
       sudah turun di bawah ambang / arah NETRAL, katakan terus terang supaya
       trader tidak mengira level lama masih sah sebagai order. */
    const aScore = a && !a.error ? Number(a.confluenceScore || a.confidence || 0) : null;
    const aDir = a && !a.error && (a.direction === 'LONG' || a.direction === 'SHORT') ? a.direction : null;
    const setupLive = aScore != null && aDir != null && aScore >= MIN_SCORE &&
      a.signalEligible === true &&
      (!a.topDown || a.topDown.isAligned !== false) &&
      evaluateDoctrine({ analysis: a }).verdict === 'PASS';
    const setupLineId = aScore == null
      ? '⚠️ Putusan M5 saat ini tidak tersedia. Jangan entry dari alarm ini.'
      : setupLive
        ? `✅ Setup M5 masih sah saat level tersentuh: <b>${aDir} · skor ${aScore}%</b>. Tetap Anda yang memutuskan setelah melihat chart.`
        : `⚠️ <b>Setup M5 sudah GUGUR</b> saat level tersentuh — sekarang ${aDir ? aDir + ' · ' : ''}skor <b>${aScore}%</b> (ambang ${MIN_SCORE}%). Level ini hanya pengingat harga: <b>JANGAN entry</b> dari alarm ini.`;
    const setupLineEn = aScore == null
      ? '⚠️ The M5 verdict is unavailable right now. Do not enter from this alarm.'
      : setupLive
        ? `✅ The M5 setup is still valid at this touch: <b>${aDir} · score ${aScore}%</b>. The decision remains yours after reading the chart.`
        : `⚠️ <b>The M5 setup is already INVALID</b> at this touch — now ${aDir ? aDir + ' · ' : ''}score <b>${aScore}%</b> (gate ${MIN_SCORE}%). This level is only a price reminder: <b>do NOT enter</b> from this alarm.`;
    const msgId =
      `🔔 <b>[ALARM HARGA 24/7 — ${sym}]</b>\n\n` +
      `Level ditunggu: <b>${formatP(level, sym)}</b>\n` +
      `Harga terakhir: <b>${formatP(livePrice, sym)}</b>\n\n` +
      `${setupLineId}\n\n` +
      `⚡ <i>Alarm ini bukan perintah order.</i>`;
    const msgEn =
      `🔔 <b>[24/7 PRICE ALARM — ${sym}]</b>\n\n` +
      `Watched level: <b>${formatP(level, sym)}</b>\n` +
      `Last price: <b>${formatP(livePrice, sym)}</b>\n\n` +
      `${setupLineEn}\n\n` +
      `⚡ <i>This alarm is not an order instruction.</i>`;
    await sendFn(msgId, {
      id: msgId,
      en: msgEn,
      url: '/?symbol=' + encodeURIComponent(sym) + '&tf=' + encodeURIComponent(alarm.tf || inst.tf || ''),
      /* Alarm harga dipasang satu akun; hanya akun itu yang boleh menerimanya. */
      toEmail: alarm.ownerEmail || ''
    });
    delete cache.alarmRefs[alarmId];
    await markAlarmFired(alarmId, cache);
    return;
  }

  if (!a || a.error) return;
  const hasActiveLock = Object.values(cache.slPlusLocks || {}).some(lock => lock && lock.symbol === sym && lock.tf === tf);

  if (kind === 'signal') {
    if (hasActiveLock) return;
    if (a.signalEligible !== true || (a.direction !== 'LONG' && a.direction !== 'SHORT')) return;
    if (a.topDown && a.topDown.isAligned === false) return;
    const score = Number(a.confluenceScore || a.confidence || 0);
    if (score < MIN_SCORE) return;
    // Alarm khusus tetap tunduk pada doktrin internal yang sama dengan sinyal biasa.
    if (evaluateDoctrine({ analysis: a }).verdict !== 'PASS') return;

    const key = `${alarmId}|${a.direction}|${a.anchorClosedTime || lastBar.time}`;
    if (cache.alarmNotified[key]) return;
    cache.alarmNotified[key] = Date.now();

    const L = a.levels || {};
    const isLong = a.direction === 'LONG';
    const dirEmoji = isLong ? '🟢 BUY / LONG' : '🔴 SELL / SHORT';
    const msgId =
      `🚨 <b>[ALARM PANTAUAN KHUSUS BERBUNYI — ${sym}]</b>\n\n` +
      `Aset Pantauan: <b>${sym}</b> (${tf})\n` +
      `Setup: <b>${dirEmoji} (${a.signalTier || 'PRO'})</b>\n` +
      `Skor Konfluensi: <b>${score}%</b>\n` +
      `Harga Live Saat Alarm: <b>${formatP(livePrice, sym)}</b>\n` +
      (Number(alarm.entry) > 0 ? `Referensi Saat Alarm Dipasang: ${formatP(alarm.entry, sym)}\n` : '') +
      `\n🎯 <b>Entry (level sinyal terbaru):</b> ${formatP(L.entry, sym)}\n` +
      `📌 <b>Aksi Order:</b> <code>${isLong ? 'BUY LIMIT' : 'SELL LIMIT'}</code> @ ${formatP(L.entry, sym)}\n` +
      `🛡️ <b>Stop Loss:</b> ${formatP(L.sl, sym)}\n` +
      `✅ <b>Target TP1:</b> ${formatP(L.tp1, sym)}\n\n` +
      `ℹ️ <i>Level di atas dihitung dari candle terbaru ketika alarm berbunyi — bukan harga sinyal sebelumnya. Pasang order HANYA pada level ini.</i>\n` +
      `⚡ <i>Pair yang Anda pasang alarm khusus baru saja memicu sinyal! Buka aplikasi trading Anda sekarang!</i>`;
    const msgEn =
      `🚨 <b>[SPECIAL WATCHLIST ALARM — ${sym}]</b>\n\n` +
      `Monitored Asset: <b>${sym}</b> (${tf})\n` +
      `Setup: <b>${dirEmoji} (${a.signalTier || 'PRO'})</b>\n` +
      `Confidence Score: <b>${score}%</b>\n` +
      `Live Price At Trigger: <b>${formatP(livePrice, sym)}</b>\n` +
      (Number(alarm.entry) > 0 ? `Reference When Alarm Was Set: ${formatP(alarm.entry, sym)}\n` : '') +
      `\n🎯 <b>Entry (latest signal level):</b> ${formatP(L.entry, sym)}\n` +
      `📌 <b>Order Action:</b> <code>${isLong ? 'BUY LIMIT' : 'SELL LIMIT'}</code> @ ${formatP(L.entry, sym)}\n` +
      `🛡️ <b>Stop Loss:</b> ${formatP(L.sl, sym)}\n` +
      `✅ <b>Target TP1:</b> ${formatP(L.tp1, sym)}\n\n` +
      `ℹ️ <i>The levels above come from the latest candle when the alarm fired — not from an older signal. Place your order ONLY at these levels.</i>\n` +
      `⚡ <i>Your monitored pair has just triggered a signal! Check your trading app now!</i>`;
    await sendFn(msgId, { id: msgId, en: msgEn, toEmail: alarm.ownerEmail || '' });
    await markAlarmFired(alarmId, cache);
    return;
  }

  const entry = Number(alarm.entry) || Number(a.levels && a.levels.entry) || 0;
  if (!entry) return;
  /* Cek sentuhan memakai range bar terakhir, bukan hanya harga close: pada M5
     harga bisa menyentuh entry lalu berbalik sebelum candle ditutup, dan dengan
     jadwal 5 menit pengecekan close saja akan melewatkannya. */
  const barHigh = Number(lastBar && lastBar.high);
  const barLow = Number(lastBar && lastBar.low);
  const barTouched = Number.isFinite(barHigh) && Number.isFinite(barLow) && barLow <= entry && barHigh >= entry;
  if (!barTouched && Math.abs(livePrice - entry) / entry > 0.002) return;

  const key = `${alarmId}|touch|${Math.round(entry * 1000)}`;
  if (cache.alarmNotified[key]) return;
  cache.alarmNotified[key] = Date.now();

  const msgId =
    `🎯 <b>[ALARM ENTRY TERSENTUH — ${sym}]</b>\n\n` +
    `Aset Pantauan: <b>${sym}</b>\n` +
    `Harga Terkini: <b>${formatP(livePrice, sym)}</b>\n` +
    `Titik Entry: <b>${formatP(entry, sym)}</b> (${tf})\n\n` +
    `⚡ <i>Harga pasar baru saja menyentuh zona Entry! Segera eksekusi order Anda di aplikasi broker/exchange!</i>`;
  const msgEn =
    `🎯 <b>[ENTRY TOUCH ALARM — ${sym}]</b>\n\n` +
    `Monitored Asset: <b>${sym}</b>\n` +
    `Live Price: <b>${formatP(livePrice, sym)}</b>\n` +
    `Entry Zone: <b>${formatP(entry, sym)}</b> (${tf})\n\n` +
    `⚡ <i>Price has just hit your entry zone! Place or check your order now!</i>`;
  await sendFn(msgId, { id: msgId, en: msgEn, toEmail: alarm.ownerEmail || '' });
  await markAlarmFired(alarmId, cache);
}

async function runSentinel() {
  const isTest = process.argv.includes('--test');
  if (isTest) {
    console.log('🧪 Mengirim pesan uji coba koneksi Telegram...');
    const testMsg =
      `✈️ <b>[XSTARZG 24/7 CLOUD SENTINEL — TERHUBUNG!]</b>\n\n` +
      `Halo Trader! Mesin pemantau 24/7 di cloud (GitHub Actions) telah aktif.\n` +
      `Peluang Skor Besar (≥ ${MIN_SCORE}%), peringatan <b>SL+ (0-Risk)</b>, notifikasi <b>TP1/TP2/TP3</b>, dan <b>alarm lonceng</b> akan otomatis dikirim ke HP Anda tanpa perlu membuka web atau laptop lagi!\n\n` +
      `<i>Waktu Server: ${new Date().toUTCString()}</i>`;
    /* Uji juga kanal Web Push secara terpisah supaya hasil test_mode menyebut
       kanal mana yang benar-benar sampai ke HP, bukan hanya "selesai". */
    const { sendPushToAll } = await import('./push-send.mjs');
    const push = await sendPushToAll({
      title: '🧪 XStarZG test',
      textId: 'Tes notifikasi XStarZG: Web Push aktif. Kalau pesan ini muncul, notifikasi news & sinyal akan sampai walau web ditutup.',
      textEn: 'XStarZG notification test: Web Push is active. If you see this, news and signal alerts will reach you even with the site closed.',
      url: '/',
      tag: 'xstarzg-test-' + Date.now()
    }).catch((pushErr) => ({ ok: false, sent: 0, error: pushErr && pushErr.message }));
    console.log('[test] Web Push:', JSON.stringify(push));
    let tgOk = false;
    try {
      tgOk = await sendTelegramMessage(testMsg, { skipPush: true });
    } catch (tgErr) {
      console.log('[test] Telegram error:', tgErr && tgErr.message);
    }
    console.log('[test] Telegram:', tgOk ? 'terkirim' : 'TIDAK terkirim (lihat log di atas)');
    /* Ringkasan per kanal. Dulu kesimpulan hanya "minimal satu kanal berhasil",
       sehingga Telegram yang hidup menutupi Web Push yang mati dan hasil tes
       terbaca seolah semuanya beres. Sekarang sebab push yang dilewati (
       NO_VAPID / VAPID_MISMATCH / NO_SENTINEL_SECRET / tidak ada perangkat)
       disebut di baris kesimpulan. */
    const pushWhy = push && push.ok
      ? `terkirim ke ${push.sent} perangkat`
      : `TIDAK terkirim (${(push && (push.skipped || (push.error && 'error'))) || 'gagal'}` +
        `${push && push.total === 0 ? ', tidak ada perangkat terdaftar' : ''})`;
    console.log(`[test] Ringkasan kanal — Telegram: ${tgOk ? 'OK' : 'GAGAL'} | Web Push: ${pushWhy}`);
    if (!(push && push.ok) && !tgOk) {
      console.log('❌ [test] Tidak ada kanal notifikasi yang berhasil. Web Push membaca VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY dari GitHub Secrets repo ini (bukan dari Cloudflare — Cloudflare hanya menyajikan kunci publik untuk langganan), plus SENTINEL_SECRET yang sama dengan situs. Telegram membaca TELEGRAM_BOT_TOKEN. Perbaiki lalu jalankan test_mode lagi.');
      process.exitCode = 1;
    } else if (!(push && push.ok)) {
      console.log('⚠️ [test] Telegram OK, Web Push TIDAK. Notifikasi HP tetap sunyi walau situs menampilkan "aktif". Lihat sebab di baris ringkasan di atas.');
      process.exitCode = 1;
    } else {
      console.log('✅ [test] Kedua kanal berhasil. Notifikasi siap diterima di HP.');
    }
    return;
  }

  const cache = loadCache();
  const cloudSynced = await syncActiveLocksFromCloud(cache);
  const alarmsSynced = await syncActiveAlarmsFromCloud(cache);
  cache.newAlertsThisRun = 0;
  cache.slHitsThisRun = 0;

  /* 0a. Pemindaian pasar otonom — SENGAJA dijalankan sebelum gerbang cloud.
     Peluang baru tidak boleh ikut mati hanya karena endpoint jurnal/alarm tidak
     terjangkau; sinyal ini dihitung dari feed publik, bukan dari data pengguna. */
  try {
    await scanWatchlistSlice(cache);
    saveCache(cache);
  } catch (scanErr) {
    console.log('⚠️ [XSTARZG SENTINEL] Pemindaian pasar otonom gagal:', scanErr && scanErr.message);
  }

  /* 0b. Pengingat news sebelum rilis (jendela 90 menit) — JUGA dijalankan sebelum gerbang
     cloud. Dulu blok ini berada setelah `return` ketika jurnal/alarm cloud tidak
     terjangkau, sehingga kalender ekonomi tidak pernah dibaca sama sekali dan
     HP sunyi sampai event berstatus DONE. Kalender berasal dari feed publik,
     jadi tidak boleh bergantung pada data pengguna. */
  try { await alertUpcomingNews(cache); saveCache(cache); } catch (e) {
    console.log('[news] gagal menyiapkan pengingat:', e && e.message);
  }

  if (!cloudSynced && !alarmsSynced) {
    console.log('⚠️ [XSTARZG SENTINEL] Cloud journal/alarm tidak terjangkau; pemantauan posisi dilewati agar cache lama tidak dipakai. Pemindaian pasar & pengingat news di atas tetap berjalan.');
    return;
  }

  const activeLocks = Object.entries(cache.slPlusLocks || {});

  // 1. Umumkan entri jurnal manual skor tinggi yang belum pernah dikirim.
  let announced = 0;
  // Server sudah mengumumkan entry begitu lock disimpan; ini hanya cadangan bila
  // pengiriman langsung gagal. Jendela 24 jam = masa hidup lock, supaya cron yang
  // terlambat berjam-jam tidak lagi melewatkan pengumuman.
  const announceWindowMs = 24 * 3600 * 1000;
  for (const [, lock] of activeLocks) {
    if (!lock || lock.announcedHighScoreAt) continue;
    if (Number(lock.score) < MIN_SCORE) continue;
    // Hanya entri yang benar-benar baru yang diumumkan; entri lama pada
    // deployment pertama ditandai agar tidak membanjiri Telegram sekaligus.
    const issuedAt = Number(lock.issuedAt || lock.created || 0);
    if (!issuedAt || (Date.now() - issuedAt) > announceWindowMs) {
      lock.announcedHighScoreAt = issuedAt || Date.now();
      continue;
    }
    const sent = await announceJournalEntry(lock);
    if (sent) {
      lock.announcedHighScoreAt = Date.now();
      announced++;
      await syncJournalToCloud({ action: 'save_lock', lock });
    }
  }
  if (announced) console.log(`📣 [XSTARZG SENTINEL] ${announced} peluang skor besar dari jurnal manual telah diumumkan.`);

  // 2. Pantau SEMUA posisi jurnal manual (bukan hanya simbol di WATCHLIST).
  const monitorTargets = activeLocks.map(([journalLockKey, lock]) => {
    const watch = WATCHLIST.find(inst => inst.sym === lock.symbol && inst.tf === lock.tf);
    /* ownerEmail terisi = posisi pribadi. Alert SL+/TP-nya hanya untuk akun itu. */
    return { journalLockKey, toEmail: lock.ownerEmail || '', inst: watch || inferInstrument(lock.symbol, lock.tf) };
  }).filter(target => target.inst);

  const concurrency = 6;
  for (let i = 0; i < monitorTargets.length; i += concurrency) {
    const chunk = monitorTargets.slice(i, i + concurrency);
    await Promise.all(chunk.map(target =>
      scanInstrument(target.inst, cache, { monitorOnly: true, journalLockKey: target.journalLockKey, toEmail: target.toEmail })
    ));
  }

  // 3. Pantau alarm lonceng walau dashboard sudah ditutup.
  const alarmEntries = Object.entries(cache.alarms || {});
  for (let i = 0; i < alarmEntries.length; i += concurrency) {
    const chunk = alarmEntries.slice(i, i + concurrency);
    await Promise.all(chunk.map(async ([alarmId, alarm]) => {
      const inst = inferInstrument(alarm.symbol, alarm.tf);
      if (!inst || !isAssetMarketOpen(inst.sym)) return;
      try {
        const candles = await loadCandles(inst);
        if (!candles || candles.length < 35) return;
        const a = runFullAnalysis({ symbol: inst.sym, timeframe: inst.tf, candles });
        await processAlarm(inst, candles, a, cache, alarmId, alarm);
      } catch (err) {
        console.log(`  [${alarm.symbol} ${alarm.tf}] Alarm dilewati: ${err.message}`);
      }
    }));
  }

  saveCache(cache);
  /* Peringatan jujur di akhir run: kalau tidak ada token bot DAN tidak ada
     relay sentinel, semua pesan di atas hanya masuk log — HP tidak berbunyi.
     Dulu kondisi ini tidak pernah terlihat karena run tetap hijau. */
  const activeBotToken = BOT_TOKEN || RESOLVED_BOT_TOKEN;
  if (!activeBotToken && !getSentinelSecret()) {
    console.log('❌ [XSTARZG SENTINEL] TIDAK ADA KANAL PENGIRIMAN: TELEGRAM_BOT_TOKEN dan SENTINEL_SECRET kosong. Semua notifikasi di atas hanya tertulis di log ini. Isi GitHub Secrets lalu jalankan ulang dengan test_mode.');
  }
  console.log(`🏁 [XSTARZG SENTINEL] Selesai: ${monitorTargets.length} posisi jurnal, ${alarmEntries.length} alarm lonceng.`);
}

/* UJI NOTIFIKASI DARI PANEL. Dulu tombol "Kirim notifikasi uji" hanya menulis
   antrean di D1; tidak ada satu pun pemanggil processTestPushRequest, jadi
   pengguna menunggu notifikasi yang memang tidak pernah dikirim. Sekarang
   setiap putaran sentinel mengambil antrean itu dan mengirimnya. */
async function runQueuedTestPush() {
  try {
    const { processTestPushRequest } = await import('./push-send.mjs');
    const out = await processTestPushRequest();
    if (out && out.sent) console.log('[push-test] notifikasi uji terkirim: ' + out.sent);
    else if (out && out.skipped && out.skipped !== 'NO_TEST_REQUEST') console.log('[push-test] tidak terkirim: ' + out.skipped);
  } catch (e) {
    console.log('[push-test] gagal: ' + (e && e.message));
  }
}

const isDirectExecution = Boolean(process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]));
if (isDirectExecution || process.env.RUN_SENTINEL === 'true' || process.argv.includes('--run') || process.argv.includes('--test')) {
  runQueuedTestPush().then(() => runSentinel());
}
