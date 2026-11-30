/* ==================== FILTER KUALITAS PER KELAS ASET ====================
   Satu aturan untuk semua kelas aset itu keliru: kripto butuh volatilitas
   berbeda dari forex, dan pasar saham/komoditas punya jam buka yang tidak
   boleh dianalisis seolah-olah aktif 24/7. Modul ini menyatukan profil per
   kelas (sesi, lantai volatilitas, jam bursa) dan dipakai bersama oleh engine
   maupun endpoint DEX. Fungsi murni: tanpa efek samping, mudah diuji.
   ====================================================================== */

const HOUR_MS = 3600 * 1000;

export const CLASS_PROFILES = {
  crypto: {
    label: 'Crypto CEX',
    atrFloorPct: 0.35,      // ATR/ harga minimum agar level punya ruang
    atrCeilingPct: 25,      // di atas ini = spike/berita, level mudah dilewati
    sessionsUtc: null,      // 24/7
    weekendOpen: true,
    minBarsDeep: 200
  },
  dex: {
    label: 'DEX Meme',
    atrFloorPct: 1.5,       // token tipis: butuh volatilitas lebih tinggi
    atrCeilingPct: 80,
    sessionsUtc: null,
    weekendOpen: true,
    minBarsDeep: 120
  },
  forex: {
    label: 'Forex',
    atrFloorPct: 0.02,
    atrCeilingPct: 3,
    sessionsUtc: [[7, 21]], // London–New York
    weekendOpen: false,
    minBarsDeep: 200
  },
  metals: {
    label: 'Logam',
    atrFloorPct: 0.05,
    atrCeilingPct: 5,
    sessionsUtc: [[7, 22]],
    weekendOpen: false,
    minBarsDeep: 200
  },
  commodities: {
    label: 'Komoditas',
    atrFloorPct: 0.15,
    atrCeilingPct: 6,
    sessionsUtc: [[7, 22]],
    weekendOpen: false,
    minBarsDeep: 200
  },
  stocks: {
    label: 'Saham',
    atrFloorPct: 0.3,
    atrCeilingPct: 12,
    sessionsUtc: null,      // jam bursa masing-masing; dicek lewat bursa
    weekendOpen: false,
    minBarsDeep: 200
  }
};

/* Kelas dari simbol bila metadata instrumen tidak tersedia. */
export function classOf(symbol, assetClass) {
  const cls = String(assetClass || '').toLowerCase();
  if (cls && CLASS_PROFILES[cls]) return cls;
  const s = String(symbol || '').toUpperCase();
  if (s.endsWith('.JK') || ['NVDA', 'AAPL', 'MSFT', 'TSLA', 'SPY', 'QQQ', 'AMD', 'AMZN', 'META', 'GOOGL'].includes(s)) return 'stocks';
  if (/XAU|XAG/.test(s)) return 'metals';
  if (s.includes('/USDT') || s.includes('USDT') || s.includes('BTC') || s.includes('ETH')) return 'crypto';
  if (/(WTI|BRENT|USOIL|COPPER|NATGAS)/.test(s)) return 'commodities';
  if (/^[A-Z]{3}\/[A-Z]{3}$/.test(s)) return 'forex';
  return 'crypto';
}

export function atrPercent(candles, period = 14) {
  if (!Array.isArray(candles) || candles.length < period + 2) return null;
  let sum = 0;
  for (let i = candles.length - period; i < candles.length; i++) {
    const cur = candles[i], prev = candles[i - 1];
    if (!cur || !prev) continue;
    const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
    sum += tr;
  }
  const atr = sum / period;
  const price = candles[candles.length - 1].close;
  if (!(price > 0)) return null;
  return (atr / price) * 100;
}

function isWeekend(nowMs) {
  const day = new Date(nowMs).getUTCDay();
  return day === 0 || day === 6;
}

/* Jam bursa per simbol (UTC): IDX 02:00–09:00, saham AS 13:30–21:00. */
function inExchangeHours(symbol, nowMs) {
  const hour = new Date(nowMs).getUTCHours() + new Date(nowMs).getUTCMinutes() / 60;
  const s = String(symbol || '').toUpperCase();
  if (s.endsWith('.JK')) return hour >= 2 && hour < 9;
  return hour >= 13.5 && hour < 21;
}

function inSessions(nowMs, sessions) {
  if (!sessions || !sessions.length) return true;
  const hour = new Date(nowMs).getUTCHours();
  return sessions.some(([start, end]) => (start <= end ? hour >= start && hour < end : hour >= start || hour < end));
}

/* Hasil gate:
   blocked  -> jangan terbitkan level/sinyal sama sekali
   warnings -> boleh tampil, tetapi trader harus tahu keterbatasannya */
export function assetQualityGate(input) {
  const {
    symbol, assetClass, candles = [], nowMs = Date.now(), liquidityUsd = null, volume24hUsd = null, tfHours = 1
  } = input || {};
  const cls = classOf(symbol, assetClass);
  const profile = CLASS_PROFILES[cls];
  const reasons = [];
  const warnings = [];
  let blocked = false;

  const atrPct = atrPercent(candles, 14);
  if (atrPct !== null) {
    if (atrPct < profile.atrFloorPct) {
      warnings.push(`Volatilitas ${atrPct.toFixed(2)}% di bawah lantai ${profile.label} (${profile.atrFloorPct}%) — level rawan noise`);
    } else if (atrPct > profile.atrCeilingPct) {
      warnings.push(`Volatilitas ${atrPct.toFixed(2)}% di atas batas ${profile.label} (${profile.atrCeilingPct}%) — kemungkinan spike/berita`);
    }
  }

  if (!profile.weekendOpen && isWeekend(nowMs)) {
    blocked = true;
    reasons.push(`Pasar ${profile.label} tutup akhir pekan — level tidak boleh dianggap aktif`);
  }
  if (!inSessions(nowMs, profile.sessionsUtc)) {
    warnings.push(`Di luar sesi utama ${profile.label} — likuiditas lebih tipis`);
  }
  /* Data tertinggal: hanya jadi masalah kalau pasarnya SEDANG buka. Di luar jam
     bursa, bar terakhir yang lebih tua adalah hal normal (mis. Jumat → Senin). */
  const lastBar = candles.length ? candles[candles.length - 1] : null;
  const lastBarTimeSec = lastBar && Number.isFinite(Number(lastBar.time))
    ? (Number(lastBar.time) > 1e11 ? Number(lastBar.time) / 1000 : Number(lastBar.time))
    : null;
  const ageHours = lastBarTimeSec ? (nowMs / 1000 - lastBarTimeSec) / 3600 : null;
  const marketOpenNow = profile.weekendOpen
    ? inSessions(nowMs, profile.sessionsUtc)
    : (!isWeekend(nowMs) && inSessions(nowMs, profile.sessionsUtc) && (cls !== 'stocks' || inExchangeHours(symbol, nowMs)));
  const lagLimitHours = Math.max(3 * (Number(tfHours) || 1), 3);
  if (marketOpenNow && ageHours !== null && ageHours > lagLimitHours) {
    warnings.push(`Pasar ${profile.label} sedang buka tetapi data tertinggal ${ageHours.toFixed(1)} jam — sinyal tidak boleh dipercaya sampai feed segar`);
  }
  if (candles.length < profile.minBarsDeep) {
    warnings.push(`Histori ${candles.length} bar < ${profile.minBarsDeep} yang dibutuhkan ${profile.label}`);
  }
  if (cls === 'dex') {
    if (!(Number(liquidityUsd) >= 25000)) {
      blocked = true;
      reasons.push('Likuiditas DEX di bawah $25.000 — level tidak layak diperdagangkan');
    }
    if (!(Number(volume24hUsd) >= 10000)) {
      blocked = true;
      reasons.push('Volume 24 jam DEX di bawah $10.000');
    }
  }

  return {
    assetClass: cls,
    label: profile.label,
    atrPct: atrPct === null ? null : Number(atrPct.toFixed(3)),
    staleHours: ageHours === null ? null : Number(ageHours.toFixed(1)),
    marketOpen: marketOpenNow,
    blocked,
    reasons,
    warnings,
    ok: !blocked,
    profile: {
      atrFloorPct: profile.atrFloorPct,
      atrCeilingPct: profile.atrCeilingPct,
      weekendOpen: profile.weekendOpen,
      minBarsDeep: profile.minBarsDeep
    }
  };
}
