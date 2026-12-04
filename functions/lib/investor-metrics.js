/* ============================================================================
   investor-metrics.js — METRIK INVESTOR DARI CANDLE HARIAN.
   ----------------------------------------------------------------------------
   Semua angka dihitung dari candle nyata yang diberikan pemanggil; tidak ada
   nilai cadangan atau estimasi. Bila histori tidak cukup, fungsi mengembalikan
   null untuk metrik yang tidak bisa dihitung (jangan mengarang).
   ========================================================================== */

export function sma(values, period) {
  if (!Array.isArray(values) || values.length < period) return null;
  let sum = 0;
  for (let i = values.length - period; i < values.length; i++) sum += values[i];
  return sum / period;
}

export function rsi(values, period = 14) {
  if (!Array.isArray(values) || values.length <= period) return null;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gains += d; else losses -= d;
  }
  let avgG = gains / period, avgL = losses / period;
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    avgG = (avgG * (period - 1) + (d > 0 ? d : 0)) / period;
    avgL = (avgL * (period - 1) + (d < 0 ? -d : 0)) / period;
  }
  if (avgL === 0) return 100;
  return 100 - 100 / (1 + avgG / avgL);
}

export function annualVol(closes, window = 20) {
  if (!Array.isArray(closes) || closes.length < window + 1) return null;
  const rets = [];
  for (let i = closes.length - window; i < closes.length; i++) {
    const prev = closes[i - 1];
    if (prev > 0) rets.push(closes[i] / prev - 1);
  }
  if (rets.length < 2) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / (rets.length - 1);
  return Math.sqrt(variance) * Math.sqrt(252);
}

export function maxDrawdown(closes, window = 252) {
  if (!Array.isArray(closes) || closes.length < 2) return null;
  const slice = closes.slice(-window);
  let peak = slice[0], worst = 0;
  for (const c of slice) {
    if (c > peak) peak = c;
    if (peak > 0) worst = Math.min(worst, c / peak - 1);
  }
  return worst;
}

function pctChange(closes, barsBack) {
  if (!Array.isArray(closes) || closes.length <= barsBack) return null;
  const prev = closes[closes.length - 1 - barsBack];
  const last = closes[closes.length - 1];
  if (!(prev > 0)) return null;
  return last / prev - 1;
}

/* Skor 0-100 khusus investor: tren jangka panjang, momentum 12-1, dan risiko.
   Tidak memakai sinyal intraday — horizonnya mingguan/bulanan. */
export function investorScore(m) {
  /* Rentang maksimum 94 dan minimum 6 supaya tidak semua aset defensif menumpuk
     di 100; momentum tetap menjadi pembeda utama antar instrumen. */
  let score = 50;
  if (m.price != null && m.sma200 != null) score += m.price > m.sma200 ? 10 : -10;
  if (m.sma50 != null && m.sma200 != null) score += m.sma50 > m.sma200 ? 8 : -8;
  if (m.price != null && m.sma50 != null) score += m.price > m.sma50 ? 4 : -4;
  if (m.mom12_1 != null) score += Math.max(-10, Math.min(10, m.mom12_1 * 25));
  if (m.vol != null) score += m.vol <= 0.18 ? 5 : m.vol <= 0.28 ? 2 : m.vol >= 0.55 ? -6 : 0;
  if (m.maxDD != null) score += m.maxDD >= -0.20 ? 5 : m.maxDD >= -0.35 ? 2 : m.maxDD <= -0.55 ? -6 : 0;
  if (m.rsi != null) {
    if (m.rsi >= 75) score -= 5;         // terlalu panas untuk masuk sekarang
    else if (m.rsi <= 30) score += 2;    // murah secara teknikal
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}

/* candles: [{ time, open, high, low, close }] harian, urut lama → baru. */
export function computeInvestorMetrics(candles) {
  if (!Array.isArray(candles) || candles.length < 60) return null;
  const closes = candles.map((c) => Number(c.close)).filter((n) => Number.isFinite(n) && n > 0);
  if (closes.length < 60) return null;
  const price = closes[closes.length - 1];
  const sma50 = sma(closes, 50);
  const sma200 = sma(closes, 200);
  const m = {
    price,
    bars: closes.length,
    lastBarTime: candles[candles.length - 1].time || null,
    chg1d: pctChange(closes, 1),
    chg1w: pctChange(closes, 5),
    chg1m: pctChange(closes, 21),
    chg3m: pctChange(closes, 63),
    chg1y: pctChange(closes, 252),
    sma50,
    sma200,
    rsi: rsi(closes, 14),
    vol: annualVol(closes, 20),
    maxDD: maxDrawdown(closes, 252),
    mom12_1: (closes.length > 252 && closes[closes.length - 22] > 0)
      ? closes[closes.length - 22] / closes[closes.length - 252] - 1
      : null,
    trend: null
  };
  if (sma200 != null) m.trend = price > sma200 ? (sma50 != null && sma50 > sma200 ? 'UP' : 'RECOVERING') : (sma50 != null && sma50 < sma200 ? 'DOWN' : 'WEAKENING');
  m.score = investorScore(m);
  return m;
}
