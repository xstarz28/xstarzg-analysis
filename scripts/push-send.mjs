#!/usr/bin/env node
/* ============================================================================
   PENGIRIM WEB PUSH (dijalankan sentinel di GitHub Actions, bukan Functions)
   ----------------------------------------------------------------------------
   Alur: baca daftar perangkat dari /api/push/subscriptions (header
   X-Sentinel-Key) -> kirim satu notifikasi per perangkat lewat paket web-push
   -> hapus endpoint yang sudah mati (404/410).

   Secret yang dibutuhkan (JANGAN ditulis di repo):
     VAPID_PUBLIC_KEY   kunci publik, sama dengan yang dipasang di Cloudflare
     VAPID_PRIVATE_KEY  kunci privat, HANYA di GitHub Secrets
     VAPID_SUBJECT      mailto:alamat-anda (kontak VAPID)
     SENTINEL_SECRET    sudah dipakai bot Telegram
   Paket web-push diinstal oleh workflow (npm install --no-save web-push).

   Tanpa secret, fungsi ini tidak melakukan apa pun dan mengatakannya dengan
   jelas — tidak ada notifikasi palsu yang diklaim terkirim.
   ========================================================================== */

const DEFAULT_HOST = process.env.XSTARZG_API_HOST || 'https://xstarzganalysis.pages.dev';

export function plainPushText(html, max = 200) {
  const text = String(html || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

function credentials() {
  return {
    publicKey: String(process.env.VAPID_PUBLIC_KEY || '').trim(),
    privateKey: String(process.env.VAPID_PRIVATE_KEY || '').trim(),
    subject: String(process.env.VAPID_SUBJECT || 'mailto:admin@xstarzganalysis.pages.dev').trim(),
    sentinel: String(process.env.SENTINEL_SECRET || '').trim()
  };
}

async function loadWebPush() {
  try {
    const mod = await import('web-push');
    return mod.default || mod;
  } catch (error) {
    console.log('[push] paket web-push belum terpasang — dilewati. Jalankan: npm install --no-save web-push@3.6.7');
    return null;
  }
}

export async function sendPushToAll({ title = 'XSTARZG', textId = '', textEn = '', url = '/', tag = 'xstarzg-signal', host = DEFAULT_HOST } = {}) {
  const creds = credentials();
  if (!creds.publicKey || !creds.privateKey) {
    console.log('[push] dilewati: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY belum diset.');
    return { ok: false, sent: 0, skipped: 'NO_VAPID' };
  }
  if (!creds.sentinel) {
    console.log('[push] dilewati: SENTINEL_SECRET belum diset, daftar perangkat tidak bisa dibaca.');
    return { ok: false, sent: 0, skipped: 'NO_SENTINEL_SECRET' };
  }

  let subscriptions = [];
  try {
    const res = await fetch(`${host}/api/push/subscriptions`, {
      headers: { 'X-Sentinel-Key': creds.sentinel },
      cache: 'no-store'
    });
    const data = await res.json();
    if (!res.ok || !data || !data.ok) {
      console.log('[push] daftar perangkat tidak bisa dibaca:', (data && data.error) || res.status);
      return { ok: false, sent: 0, skipped: 'LIST_FAILED' };
    }
    subscriptions = Array.isArray(data.subscriptions) ? data.subscriptions : [];
  } catch (error) {
    console.log('[push] jaringan gagal saat mengambil daftar perangkat:', error && error.message);
    return { ok: false, sent: 0, skipped: 'NETWORK' };
  }

  if (!subscriptions.length) {
    console.log('[push] tidak ada perangkat terdaftar.');
    return { ok: true, sent: 0, total: 0 };
  }

  const webpush = await loadWebPush();
  if (!webpush) return { ok: false, sent: 0, skipped: 'NO_LIBRARY' };
  webpush.setVapidDetails(creds.subject, creds.publicKey, creds.privateKey);

  let sent = 0;
  const dead = [];
  for (const sub of subscriptions) {
    const body = String(sub.lang || 'en').toLowerCase().startsWith('id') ? (textId || textEn) : (textEn || textId);
    const payload = JSON.stringify({ title, body: plainPushText(body, 220), url, tag });
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload);
      sent++;
    } catch (error) {
      const code = Number(error && error.statusCode);
      if (code === 404 || code === 410) {
        dead.push(sub.endpoint);
      } else {
        console.log(`[push] gagal (${code || 'net'}):`, error && error.message);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
  }

  if (dead.length) {
    try {
      await fetch(`${host}/api/push/subscriptions`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'X-Sentinel-Key': creds.sentinel },
        body: JSON.stringify({ endpoints: dead })
      });
      console.log(`[push] ${dead.length} endpoint mati dibuang.`);
    } catch (error) {
      console.log('[push] gagal membuang endpoint mati:', error && error.message);
    }
  }

  console.log(`[push] terkirim ${sent}/${subscriptions.length} perangkat.`);
  return { ok: sent > 0, sent, total: subscriptions.length, dead: dead.length };
}
