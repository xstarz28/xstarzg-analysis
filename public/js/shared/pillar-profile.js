/* ============================================================================
   PROFIL PILAR PER KELOMPOK INSTRUMEN & PER OTAK (SNIPER / SCALPING)
   ----------------------------------------------------------------------------
   Satu sumber kebenaran: bobot 4 ember skor dan daftar pilar yang dipakai.
   Tidak ada instrumen yang "mengandalkan 18 pilar sekaligus": yang tampil hanya
   pilar yang benar-benar ikut keputusan untuk profil itu.

   Ember skor (terverifikasi di signal-engine.js):
     trend      <- EMA20/50, MA-200, VWAP, keselarasan HTF
     structure  <- BOS/CHoCH, liquidity sweep, POC VPVR, POC TPO, orderflow
     momentum   <- RSI(14), MACD histogram
     quant      <- ORB, Theta index, VWAP entry quality, Efficiency Ratio

   Pilar yang TIDAK memberi angka ke skor, hanya ke level/entry:
     Supply & Demand, Pivot S/R, Fibonacci Retracement, Fibonacci Extension.
   Bollinger/ATR dipakai untuk rezim volatilitas, bukan arah.
   ========================================================================== */

export const PILLARS = [
  { id: 'ema',         no: 1,  name: 'EMA Ribbon 20/50',        bucket: 'trend' },
  { id: 'ma200',       no: 2,  name: 'MA-200 Macro Filter',      bucket: 'trend' },
  { id: 'vwap',        no: 3,  name: 'VWAP Institusional',       bucket: 'trend' },
  { id: 'vpvr',        no: 4,  name: 'Volume Profile (VPVR)',    bucket: 'structure' },
  { id: 'tpo',         no: 5,  name: 'TPO Market Profile',       bucket: 'structure' },
  { id: 'smc',         no: 6,  name: 'SMC BOS / CHoCH',          bucket: 'structure' },
  { id: 'fvg',         no: 7,  name: 'Fair Value Gap',           bucket: 'structure' },
  { id: 'sweep',       no: 8,  name: 'Liquidity Sweep',          bucket: 'structure' },
  { id: 'sd',          no: 9,  name: 'Supply & Demand',          bucket: 'levels' },
  { id: 'pivot',       no: 10, name: 'Pivot S/R',                bucket: 'levels' },
  { id: 'rsi',         no: 11, name: 'RSI(14) & MACD',           bucket: 'momentum' },
  { id: 'bb',          no: 12, name: 'Bollinger & ATR',          bucket: 'volatility' },
  { id: 'orb',         no: 13, name: 'ORB Opening Range',        bucket: 'quant' },
  { id: 'theta',       no: 14, name: 'Theta Index',              bucket: 'quant' },
  { id: 'vwapEntry',   no: 15, name: 'VWAP Entry Quality',       bucket: 'quant' },
  { id: 'er',          no: 16, name: 'Efficiency Ratio',         bucket: 'quant' },
  { id: 'fiboRetrace', no: 17, name: 'Fibonacci Retracement',    bucket: 'levels' },
  { id: 'fiboExt',     no: 18, name: 'Fibonacci Extension',      bucket: 'levels' }
];

/* Bobot ember per kelompok instrumen. Angka ini sama dengan yang sudah dipakai
   mesin; sekarang disimpan di satu tempat agar tidak ada dua versi. */
export const ASSET_WEIGHTS = {
  crypto:    { structure: 0.34, momentum: 0.26, trend: 0.22, quant: 0.18 },
  forex:     { structure: 0.32, trend: 0.28, quant: 0.24, momentum: 0.16 },
  stocks:    { trend: 0.34, quant: 0.28, structure: 0.24, momentum: 0.14 },
  commodity: { trend: 0.30, structure: 0.28, quant: 0.24, momentum: 0.18 }
};

/* Dorongan otak: SCALPING butuh kecepatan (momentum + quant), SNIPER butuh
   struktur & tren. Nilai 1 = tetap seperti bobot instrumen. */
export const BRAIN_TILT = {
  SCALP:  { structure: 0.85, momentum: 1.35, trend: 0.80, quant: 1.40 },
  SNIPER: { structure: 1.00, momentum: 1.00, trend: 1.00, quant: 1.00 }
};

/* Pilar yang dipakai per otak. Yang tidak ada di daftar berarti tidak dipakai
   pada profil itu dan tidak ditampilkan di dashboard. */
export const BRAIN_PILLARS = {
  SCALP:  ['ema', 'vwap', 'vpvr', 'smc', 'fvg', 'sweep', 'sd', 'rsi', 'bb', 'theta', 'vwapEntry', 'er', 'fiboRetrace'],
  SNIPER: ['ema', 'ma200', 'vwap', 'vpvr', 'tpo', 'smc', 'fvg', 'sweep', 'sd', 'pivot', 'rsi', 'bb', 'orb', 'theta', 'vwapEntry', 'er', 'fiboRetrace', 'fiboExt']
};

/* Pilar yang TIDAK relevan untuk kelompok instrumen tertentu.
   ORB butuh jam buka bursa: crypto 24 jam tidak punya opening range, jadi ORB
   tidak dipakai di sana. TPO butuh sesi panjang; di M1-M15 belum terbentuk. */
export const ASSET_OFF = {
  crypto: ['orb'],
  forex: ['tpo'],
  stocks: [],
  commodity: ['tpo']
};

export function brainOf(timeframe) {
  const t = String(timeframe || '').toUpperCase();
  if (t === 'M1' || t === 'M5' || t === 'M15') return 'SCALP';
  return 'SNIPER';
}

function normalize(weights) {
  const sum = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  const out = {};
  Object.keys(weights).forEach(k => { out[k] = weights[k] / sum; });
  return out;
}

/* Profil final untuk satu instrumen + satu timeframe. */
export function profileFor(assetClass, timeframe) {
  const asset = ASSET_WEIGHTS[assetClass] ? assetClass : 'forex';
  const base = ASSET_WEIGHTS[asset];
  const brain = brainOf(timeframe);
  const tilt = BRAIN_TILT[brain];
  const mixed = {};
  Object.keys(base).forEach(k => { mixed[k] = base[k] * (tilt[k] || 1); });
  const weights = normalize(mixed);
  const off = ASSET_OFF[asset] || [];
  const pillars = BRAIN_PILLARS[brain].filter(id => off.indexOf(id) === -1);
  const pillarNos = pillars.map(id => (PILLARS.find(p => p.id === id) || {}).no).filter(Number.isFinite);
  return {
    assetClass: asset,
    brain,
    weights,
    pillars,
    pillarNos,
    pillarCount: pillars.length,
    excluded: (ASSET_OFF[asset] || []).slice()
  };
}

export function weightOf(profile, bucket, fallback) {
  if (profile && profile.weights && Number.isFinite(profile.weights[bucket])) return profile.weights[bucket];
  return fallback;
}
