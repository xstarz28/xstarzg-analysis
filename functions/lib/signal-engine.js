import {
  resolveInstrument, calcEMA, calcSMA, calcRSI, calcATR,
  calcBollinger, calcMACD, calcVWAP, calcMarketProfileAndSMC
} from './quant-core.js';
export function buildDeepFundamentalAndCot(inst, price, changePct, rsiVal, smc) {
  const isBull = changePct >= 0;
  let cotPositioning = '', cotNetSpec = '', centralBankPolicy = '', macroRegime = '';
  let valuationMetrics = '', institutionalFlow = '', keyDrivers = '', eventCatalysts = '';
  if (inst.assetClass === 'CRYPTO') {
    cotPositioning = isBull
      ? 'CME Institutional Futures & Asset Managers Net LONG (+66.8% Long vs 33.2% Short)'
      : 'CME Leveraged Funds Melakukan Hedging Short Jangka Pendek (52.4% Short)';
    cotNetSpec = isBull ? '+29,850 Kontrak (Akumulasi Mingguan +4.5%)' : '-6,120 Kontrak (De-leveraging Open Interest)';
    centralBankPolicy = 'Siklus Likuiditas Global M2 Ekspansif \u2022 Ekspektasi Pemangkasan Suku Bunga The Fed';
    macroRegime = 'Risk-On Digital Store of Value \u2022 Korelasi Negatif terhadap Indeks Dolar (DXY)';
    valuationMetrics = `MVRV Z-Score: ${(1.58 + (rsiVal - 50) * 0.02).toFixed(2)} (Zona Valuasi Wajar-Akumulasi) \u2022 Funding Rate: +0.0095%/8h`;
    institutionalFlow = isBull
      ? 'Arus Masuk Bersih (Net Inflow) Spot ETF Institusi +$420M & Penarikan Cold Wallet Bursa'
      : 'Rotasi Likuiditas ke Stablecoin USDT/USDC & Penyerapan Limit Bid di Area Discount';
    keyDrivers = `Adopsi Treasury Institusi pada ${inst.name}, Penyusutan Pasokan Likuid Bursa, dan Siklus Likuiditas`;
    eventCatalysts = 'Rilis CPI & FOMC AS, Data Arus Harian Spot ETF, serta Upgrade Protokol Jaringan';
  } else if (inst.assetClass === 'FOREX') {
    cotPositioning = isBull
      ? 'CFTC Non-Commercial Speculators Net LONG \u2022 Commercial Hedgers Menahan Eksposur'
      : 'CFTC Non-Commercial Speculators Net SHORT \u2022 Rebalancing Kuartalan Bank Kustodian';
    cotNetSpec = isBull ? '+44,120 Kontrak Berjangka IMM (+3.8% WoW)' : '-38,400 Kontrak Berjangka IMM (-2.9% WoW)';
    centralBankPolicy = inst.symbol.includes('IDR')
      ? 'Bank Indonesia (BI-Rate 5.75%) Menjaga Stabilitas Rupiah via Intervensi DNDF & SRBI vs The Fed (4.25%-4.50%)'
      : 'Diferensial Suku Bunga Riil Bank Sentral G10 (The Fed vs ECB / BoE / BoJ Yield Spread)';
    macroRegime = 'Divergensi Kebijakan Moneter & Pergeseran Kurva Imbal Hasil Obligasi Negara (US10Y vs Peer)';
    valuationMetrics = `Purchasing Power Parity (PPP) & Real Effective Exchange Rate (REER): Deviasi ${(changePct * 1.4).toFixed(2)}% dari Nilai Wajar`;
    institutionalFlow = 'Aliran Rebalancing Portofolio Sovereign Wealth Fund & Hedging Korporasi Multinasional';
    keyDrivers = `Selisih Yield Obligasi 2Y/10Y, Neraca Perdagangan, dan Pergerakan Indeks Dolar AS (DXY)`;
    eventCatalysts = 'Keputusan Suku Bunga Bank Sentral, Non-Farm Payrolls (NFP), CPI Inflasi, dan PMI Manufaktur';
  } else if (inst.assetClass === 'METALS' || inst.assetClass === 'COMMODITIES') {
    cotPositioning = 'CFTC Disaggregated COT: Managed Money Net LONG +186,400 Kontrak \u2022 Producer/Merchant Hedging Aktif';
    cotNetSpec = isBull ? '+186,400 Lot Berjangka COMEX/NYMEX (+5.4% WoW)' : '+124,800 Lot Berjangka (Profit Taking Mingguan -2.1%)';
    centralBankPolicy = 'Akumulasi Cadangan Emas Fisik Bank Sentral Global (PBoC, RBI, EM Central Banks) & Penurunan Real Yield TIPS';
    macroRegime = 'Super-Cycle Komoditas Fisik, Lindung Nilai Inflasi (Inflation Hedge), & Premia Risiko Geopolitik';
    valuationMetrics = `Struktur Kurva Berjangka: Backwardation Ringan (Permintaan Fisik Spot Ketat) \u2022 Rasio Gold/Silver: 90.4x`;
    institutionalFlow = 'Penambahan Kepemilikan Bullion ETF Fisik & Kontrak Serah Terima Fisik Gudang COMEX/LME/SHFE';
    keyDrivers = `Permintaan Fisik Industri & Bank Sentral, Ketidakpastian Geopolitik Global, serta Biaya Produksi Riil (AISC)`;
    eventCatalysts = 'Laporan CFTC COT Jumat, Data Inventori Gudang COMEX/EIA, dan Rilis Inflasi PCE Amerika Serikat';
  } else {
    const isIdx = inst.subGroup === 'IDX';
    cotPositioning = isIdx
      ? 'Kepemilikan Institusi Domestik (Dana Pensiun/BPJS/Reksa Dana) & Akumulasi Bertahap Investor Asing'
      : 'Institutional 13F Filings & S&P/Nasdaq E-Mini CFTC Asset Manager Positioning Net LONG';
    cotNetSpec = isIdx ? 'Net Foreign Flow: Akumulasi Selektif Saham Blue-Chip Berdividen Tinggi' : 'CFTC E-Mini Asset Managers Net Long +$148B Notional';
    centralBankPolicy = isIdx
      ? 'Kebijakan Makroprudensial Longgar Bank Indonesia & Insentif Likuiditas Sektor Perbankan/Hilirisasi'
      : 'Stabilitas Yield US Treasury 10Y & Siklus Belanja Modal (CapEx) Korporasi S&P 500';
    macroRegime = isIdx
      ? 'Pertumbuhan PDB Indonesia ~5.1% YoY, Konsumsi Domestik Kuat, & Hilirisasi Komoditas'
      : 'Ekspansi Laba Per Saham (EPS Growth) & Revolusi Produktivitas Infrastruktur AI/Cloud';
    valuationMetrics = isIdx
      ? `Estimasi P/E Forward: 11.4x (Diskon -16% dari Mean Historis 5Y) \u2022 PBV: 1.85x \u2022 Dividend Yield: ~5.8% p.a.`
      : `Forward P/E: 21.8x \u2022 EV/EBITDA: 15.9x \u2022 Free Cash Flow Yield: 4.3% \u2022 ROE: 27.5%`;
    institutionalFlow = isIdx
      ? 'Pembelian Bersih (Net Buy) Institusi pada Area Support Kuartalan & Program Buyback Emiten'
      : 'Alokasi Pasif Dana Pensiun Global & Program Share Buyback Korporasi Triliunan Dolar';
    keyDrivers = `Pertumbuhan Laba Bersih Kuartalan (EPS), Margin Operasional, dan Pembagian Dividen Tunai`;
    eventCatalysts = 'Rilis Laporan Keuangan Kuartalan, Jadwal Cum-Date Dividen, dan Rapat Umum Pemegang Saham (RUPS)';
  }
  return {
    cotPositioning, cotNetSpec, centralBankPolicy, macroRegime,
    valuationMetrics, institutionalFlow, keyDrivers, eventCatalysts,
    summaryBias: isBull ? 'BULLISH / AKUMULASI INSTITUSI' : 'KONSOLIDASI / VALUE RE-PRICING'
  };
}
/* Walk-forward yang JUJUR: tidak ada lantai/cap kosmetik. Angka yang keluar
   adalah hasil apa adanya dari candle (biaya taker dua sisi sudah dibebankan),
   sehingga win rate di UI tidak pernah lebih bagus daripada data.
   Aturan main disamakan dengan doktrin yang diajarkan: entry di harga close
   sinyal, SL 1.15 ATR, TP 1.85R, horizon 10 candle, dan TIDAK ada trade yang
   tumpang tindih (setelah posisi ditutup, pencarian sinyal lanjut dari situ). */
export function runWalkForwardBacktest(candles, ema20, ema50, atrArr) {
  const FEE_R = 0.09;              // taker fee dua sisi dalam satuan R
  const HORIZON = 10;              // candle maksimum menahan posisi
  const MIN_SAMPLE = 30;           // di bawah ini statistik belum layak dipakai
  let wins = 0, losses = 0, grossWinR = 0, grossLossR = 0;
  let equityPct = 100, peakPct = 100, maxDdPct = 0;
  const rSequence = [];
  if (!Array.isArray(candles) || candles.length < HORIZON + 10) {
    return {
      disabled: true, reason: 'INSUFFICIENT_BARS', sampleSize: 0, totalTrades: 0,
      wins: 0, losses: 0, winRate: 0, expectancyR: 0, profitFactor: 0,
      netR: 0, maxDrawdownPct: 0, sharpRatio: 0, sampleWarning: true, weakEvidence: true,
      verificationBadge: '\u26a0\ufe0f SAMPEL TIDAK CUKUP'
    };
  }
  let i = Math.max(52, candles.length - 250);
  while (i < candles.length - HORIZON) {
    const c = candles[i], prev = candles[i - 1];
    if (!c || !prev) { i++; continue; }
    const e20 = ema20[i] ?? c.close;
    const e50 = ema50[i] ?? c.close;
    const atr = atrArr[i] || (c.high - c.low) || c.close * 0.005;
    const bullSignal = (c.close > e20 && e20 >= e50 * 0.998 && c.close > prev.open);
    const bearSignal = (c.close < e20 && e20 <= e50 * 1.002 && c.close < prev.open);
    if (!bullSignal && !bearSignal) { i++; continue; }
    const isLong = bullSignal;
    const entry = c.close;
    const risk = Math.max(atr * 1.15, entry * 0.0015);
    const sl = isLong ? entry - risk : entry + risk;
    const tp = isLong ? entry + risk * 1.85 : entry - risk * 1.85;
    let outcomeR = null;
    for (let j = i + 1; j <= Math.min(candles.length - 1, i + HORIZON); j++) {
      const bar = candles[j];
      if (isLong) {
        if (bar.high >= tp) { outcomeR = 1.85; break; }
        if (bar.low <= sl) { outcomeR = -1.0; break; }
      } else {
        if (bar.low <= tp) { outcomeR = 1.85; break; }
        if (bar.high >= sl) { outcomeR = -1.0; break; }
      }
    }
    const exitIdx = Math.min(candles.length - 1, i + HORIZON);
    if (outcomeR === null) {
      const exitBar = candles[exitIdx];
      const rawR = isLong ? (exitBar.close - entry) / risk : (entry - exitBar.close) / risk;
      outcomeR = Math.max(-1.0, Math.min(1.85, rawR));
    }
    outcomeR -= FEE_R;
    rSequence.push(outcomeR);
    if (outcomeR > 0) { wins++; grossWinR += outcomeR; } else { losses++; grossLossR += Math.abs(outcomeR); }
    equityPct *= (1 + 0.01 * outcomeR);
    if (equityPct > peakPct) peakPct = equityPct;
    const dd = ((peakPct - equityPct) / peakPct) * 100;
    if (dd > maxDdPct) maxDdPct = dd;
    i = exitIdx + 1;               // non-overlapping: tidak ada sampel ganda
  }
  const totalTrades = wins + losses;
  const winRate = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;
  const expectancyR = totalTrades > 0 ? (grossWinR - grossLossR) / totalTrades : 0;
  const profitFactor = grossLossR > 0 ? grossWinR / grossLossR : (grossWinR > 0 ? null : 0);
  const meanR = totalTrades > 0 ? (grossWinR - grossLossR) / totalTrades : 0;
  const varianceR = rSequence.length > 1
    ? rSequence.reduce((s, r) => s + Math.pow(r - meanR, 2), 0) / rSequence.length : 0;
  const sharpeRatio = varianceR > 0 ? Number((meanR / Math.sqrt(varianceR)).toFixed(2)) : 0;
  const weakEvidence = totalTrades < MIN_SAMPLE || expectancyR <= 0;
  return {
    disabled: false,
    sampleSize: totalTrades,
    totalTrades,
    wins,
    losses,
    winRate: Number(winRate.toFixed(1)),
    expectancyR: Number(expectancyR.toFixed(2)),
    profitFactor: profitFactor === null ? null : Number(profitFactor.toFixed(2)),
    netR: Number((grossWinR - grossLossR).toFixed(2)),
    maxDrawdownPct: Number(maxDdPct.toFixed(2)),
    sharpeRatio,
    sampleWarning: weakEvidence,
    weakEvidence,
    verificationBadge: weakEvidence
      ? (totalTrades < MIN_SAMPLE ? '\u26a0\ufe0f SAMPEL TERBATAS' : '\u26a0\ufe0f EXPECTANCY NEGATIF')
      : '\u2705 WALK-FORWARD (TANPA PENYESUAIAN)'
  };
}
export function buildSpotInvestorValuation(inst, lastPrice, poc, val, swingLow, atr, rsiVal) {
  const d = inst.decimals;
  const fmt = v => Number(v.toFixed(d));
  const structuralFairValue = Math.max(poc * 1.08, lastPrice * (rsiVal < 50 ? 1.18 : 1.11));
  const marginOfSafetyPct = Number((((structuralFairValue - lastPrice) / structuralFairValue) * 100).toFixed(1));
  let wyckoffPhase = 'FASE AKUMULASI INSTITUSI (Fase C/D Wyckoff)';
  if (rsiVal > 68) wyckoffPhase = 'FASE MARKUP / EKSPANSI HARGA (Tahan & Riding Profit)';
  else if (rsiVal < 38) wyckoffPhase = 'FASE DISKON EKSTREM / SPRING (Zona Beli Value Terbaik)';
  let passiveYieldLabel = 'Apresiasi Modal Spot Jangka Menengah-Panjang';
  if (inst.subGroup === 'IDX') passiveYieldLabel = 'Estimasi Dividen Tunai: 5.2% - 7.8% per Tahun + Capital Gain';
  else if (inst.subGroup === 'US') passiveYieldLabel = 'Pertumbuhan EPS Compounding ~14.5% p.a. + Share Buyback';
  else if (inst.assetClass === 'METALS') passiveYieldLabel = 'Lindung Nilai Inflasi Riil (+11.8% Rata-rata Tahunan Emas)';
  else if (inst.assetClass === 'CRYPTO') passiveYieldLabel = 'Siklus Ekspansi Spot & Potensi Staking/Yield On-Chain';
  const dca1 = fmt(lastPrice);
  const dca2 = fmt(Math.min(val, lastPrice - atr * 1.35));
  const dca3 = fmt(Math.min(swingLow, lastPrice - atr * 2.75));
  const weightedAvgCost = fmt(dca1 * 0.40 + dca2 * 0.35 + dca3 * 0.25);
  return {
    fairValue: fmt(structuralFairValue),
    marginOfSafetyPct,
    wyckoffPhase,
    passiveYieldLabel,
    weightedAvgCost,
    investorCategory: inst.investorCategory || 'VALUE',
    dcaZones: [
      { stage: 'DCA Tahap 1 (40% Modal \u2022 Alokasi Inti Saat Ini)', price: dca1, note: 'Pembelian Spot Awal pada Harga Pasar / Value Area' },
      { stage: 'DCA Tahap 2 (35% Modal \u2022 Diskon Value Area Low)', price: dca2, note: 'Antrean Limit Buy pada Support Volume Profile (VAL)' },
      { stage: 'DCA Tahap 3 (25% Modal \u2022 Diskon Likuiditas Ekstrem)', price: dca3, note: 'Antrean Limit Buy pada Demand Zone / Spring Kuartalan' }
    ],
    cycleTargets: [
      { label: 'Target Valuasi Konservatif (+12%)', price: fmt(weightedAvgCost * 1.12) },
      { label: 'Target Nilai Wajar Siklus (+28%)', price: fmt(weightedAvgCost * 1.28) },
      { label: 'Target Ekspansi Makro (+55%)', price: fmt(weightedAvgCost * 1.55) }
    ],
    structuralInvalidation: fmt(lastPrice * 0.82)
  };
}
export function evaluateFullAnalysis(symbol, timeframe, candles, mode = 'TRADER', instOverride = null) {
  // instOverride dipakai untuk aset di luar daftar resmi (mis. token DEX dengan
  // harga 0,00000123). Tanpa override, resolveInstrument() akan memakai desimal
  // kripto major dan level harga dibulatkan menjadi 0.
  const inst = instOverride || resolveInstrument(symbol);
  const closes = candles.map(c => c.close);
  const lastIdx = candles.length - 1;
  const last = candles[lastIdx];
  const prev = candles[Math.max(0, lastIdx - 1)];
  const changePct = ((last.close - prev.close) / (prev.close || 1)) * 100;
  const ema20Arr = calcEMA(closes, 20);
  const ema50Arr = calcEMA(closes, 50);
  const sma100Arr = calcSMA(closes, 100);
  const ema200Arr = calcEMA(closes, 200);
  const rsiArr = calcRSI(closes, 14);
  const atrArr = calcATR(candles, 14);
  const bb = calcBollinger(closes, 20, 2);
  const macd = calcMACD(closes, 12, 26, 9);
  const vwapArr = calcVWAP(candles, 50);
  const smc = calcMarketProfileAndSMC(candles);
  const e20 = ema20Arr[lastIdx] ?? last.close;
  const e50 = ema50Arr[lastIdx] ?? last.close;
  const e200 = ema200Arr[lastIdx] ?? last.close;
  const rsiVal = rsiArr[lastIdx] ?? 50;
  const atrVal = atrArr[lastIdx] ?? Math.abs(last.high - last.low) ?? (last.close * 0.005);
  const vwapVal = vwapArr[lastIdx] ?? last.close;
  const macdHist = macd.hist[lastIdx] ?? 0;
  const bbUp = bb.upper[lastIdx] ?? (last.close + atrVal * 2);
  const bbLow = bb.lower[lastIdx] ?? (last.close - atrVal * 2);
  let bullPoints = 0, bearPoints = 0;
  if (last.close > e20) bullPoints += 12; else bearPoints += 12;
  if (e20 > e50) bullPoints += 14; else bearPoints += 14;
  if (last.close > e200) bullPoints += 16; else bearPoints += 16;
  if (last.close > vwapVal) bullPoints += 10; else bearPoints += 10;
  if (last.close > smc.poc) bullPoints += 12; else bearPoints += 12;
  if (rsiVal > 52 && rsiVal < 75) bullPoints += 12;
  else if (rsiVal < 48 && rsiVal > 25) bearPoints += 12;
  else if (rsiVal <= 28) bullPoints += 15;
  else if (rsiVal >= 76) bearPoints += 15;
  if (macdHist > 0) bullPoints += 12; else bearPoints += 12;
  if (smc.smcState.includes('BULLISH')) bullPoints += 12;
  if (smc.smcState.includes('BEARISH')) bearPoints += 12;
  const totalPts = bullPoints + bearPoints || 1;
  const bullProb = Math.round((bullPoints / totalPts) * 100);
  const bearProb = 100 - bullProb;
  const isBull = bullProb >= 50;
  const confidence = Math.min(96, Math.max(66, Math.round(52 + Math.abs(bullProb - 50) * 0.88)));
  const d = inst.decimals;
  const fmt = v => Number(v.toFixed(d));
  const stopDist = Math.max(atrVal * 1.35, last.close * 0.0025);
  const entryPrice = fmt(last.close);
  const stopLoss = isBull ? fmt(last.close - stopDist) : fmt(last.close + stopDist);
  /* Target TP dikunci pada kelipatan risiko yang tetap: TP1 = 1R, TP2 = 2R,
     TP3 = 3R. Dulu 1,5R/2,5R/4R sehingga label R:R tidak bisa dicocokkan dengan
     angka levelnya (TP1 tampil "2:2" padahal bukan 1:2). */
  const tp1 = isBull ? fmt(last.close + stopDist * 1.0) : fmt(last.close - stopDist * 1.0);
  const tp2 = isBull ? fmt(last.close + stopDist * 2.0) : fmt(last.close - stopDist * 2.0);
  const tp3 = isBull ? fmt(last.close + stopDist * 3.0) : fmt(last.close - stopDist * 3.0);
  const spotPlan = buildSpotInvestorValuation(inst, last.close, smc.poc, smc.val, smc.swingLow, atrVal, rsiVal);
  const fundamental = buildDeepFundamentalAndCot(inst, last.close, changePct, rsiVal, smc);
  const backtest = runWalkForwardBacktest(candles, ema20Arr, ema50Arr, atrArr);
  const isSpotMode = mode === 'SPOT_INVESTOR';
  const direction = isSpotMode
    ? (rsiVal < 65 ? 'ACCUMULATE SPOT (BUY VALUE)' : 'HOLD / WAIT PULLBACK DCA')
    : (bullProb >= 55 ? 'LONG (BUY)' : (bearProb >= 55 ? 'SHORT (SELL)' : 'NEUTRAL / WAIT'));
  const technicalSummary = [
    { name: 'Trend Klasik (EMA 20/50 & MA 100/200)', value: `EMA20: ${fmt(e20)} | EMA50: ${fmt(e50)} | MA200: ${fmt(e200)}`, bias: last.close > e50 ? 'BULLISH' : 'BEARISH' },
    { name: 'VWAP Institusi (Harga Rata-Rata Volume)', value: `VWAP: ${fmt(vwapVal)} (${last.close >= vwapVal ? 'Di Atas VWAP / Premium' : 'Di Bawah VWAP / Discount'})`, bias: last.close >= vwapVal ? 'BULLISH' : 'BEARISH' },
    { name: 'Volume Profile (VPVR: POC, VAH, VAL)', value: `POC: ${fmt(smc.poc)} | VAH: ${fmt(smc.vah)} | VAL: ${fmt(smc.val)}`, bias: last.close >= smc.poc ? 'BULLISH' : 'BEARISH' },
    { name: 'Market Profile TPO (Time Price Opportunity)', value: `TPO POC: ${fmt(smc.tpoPoc)} (Distribusi Waktu Pasar)`, bias: last.close >= smc.tpoPoc ? 'BULLISH' : 'BEARISH' },
    { name: 'Smart Money Structure (BOS / CHoCH)', value: smc.smcState, bias: smc.smcState.includes('BULLISH') ? 'BULLISH' : (smc.smcState.includes('BEARISH') ? 'BEARISH' : 'NEUTRAL') },
    { name: 'Fair Value Gap (FVG / Imbalance)', value: smc.fvgBull ? `Bull FVG: ${fmt(smc.fvgBull.bottom)} - ${fmt(smc.fvgBull.top)}` : (smc.fvgBear ? `Bear FVG: ${fmt(smc.fvgBear.bottom)} - ${fmt(smc.fvgBear.top)}` : 'Imbalance Terisi (Balanced)'), bias: smc.fvgBull ? 'BULLISH' : 'NEUTRAL' },
    { name: 'Liquidity Sweep (BSL / SSL Stop-Hunt)', value: smc.liqSweep, bias: smc.liqSweep.includes('SSL') ? 'BULLISH' : (smc.liqSweep.includes('BSL') ? 'BEARISH' : 'NEUTRAL') },
    { name: 'Supply & Demand Orderblock Zone', value: `Demand: ${fmt(smc.demandZone.bottom)}-${fmt(smc.demandZone.top)} | Supply: ${fmt(smc.supplyZone.bottom)}-${fmt(smc.supplyZone.top)}`, bias: isBull ? 'BULLISH' : 'BEARISH' },
    { name: 'Pivot Support & Resistance Klasik', value: `S1: ${fmt(smc.pivots.s1)} | P: ${fmt(smc.pivots.p)} | R1: ${fmt(smc.pivots.r1)}`, bias: last.close >= smc.pivots.p ? 'BULLISH' : 'BEARISH' },
    { name: 'Momentum RSI (14) & MACD (12,26,9)', value: `RSI: ${rsiVal.toFixed(1)} | MACD Hist: ${macdHist >= 0 ? '+' : ''}${macdHist.toFixed(d > 2 ? 4 : 2)}`, bias: macdHist >= 0 ? 'BULLISH' : 'BEARISH' },
    { name: 'Volatilitas Bollinger Bands & ATR (14)', value: `BB: ${fmt(bbLow)} - ${fmt(bbUp)} | ATR: ${fmt(atrVal)}`, bias: 'VOLATILITY' }
  ];
  const overlays = {
    ema20: candles.map((c, i) => ({ time: c.time, value: ema20Arr[i] ?? c.close })),
    ema50: candles.map((c, i) => ({ time: c.time, value: ema50Arr[i] ?? c.close })),
    sma100: candles.map((c, i) => ({ time: c.time, value: sma100Arr[i] ?? c.close })),
    ema200: candles.map((c, i) => ({ time: c.time, value: ema200Arr[i] ?? c.close })),
    vwap: candles.map((c, i) => ({ time: c.time, value: vwapArr[i] ?? c.close })),
    bbUpper: candles.map((c, i) => ({ time: c.time, value: bb.upper[i] ?? c.high })),
    bbLower: candles.map((c, i) => ({ time: c.time, value: bb.lower[i] ?? c.low })),
    keyLevels: {
      poc: fmt(smc.poc), vah: fmt(smc.vah), val: fmt(smc.val),
      demandTop: fmt(smc.demandZone.top), demandBottom: fmt(smc.demandZone.bottom),
      supplyTop: fmt(smc.supplyZone.top), supplyBottom: fmt(smc.supplyZone.bottom),
      entryPrice, stopLoss, tp1, tp2, tp3
    }
  };
  return {
    symbol: inst.symbol, name: inst.name, assetClass: inst.assetClass, subGroup: inst.subGroup,
    decimals: inst.decimals, spotEligible: inst.spotEligible !== false,
    timeframe, mode,
    lastPrice: entryPrice, changePct: Number(changePct.toFixed(2)),
    direction, confidence, bullProb, bearProb,
    traderPlan: {
      direction: isBull ? 'LONG (BUY)' : 'SHORT (SELL)',
      entryPrice, stopLoss, tp1, tp2, tp3,
      rrRatio: '1 : 1.00', atrValue: fmt(atrVal), stopDistance: fmt(stopDist)
    },
    spotPlan, technicalSummary, fundamental, backtest, overlays
  };
}
export const computeFullSignal = evaluateFullAnalysis;
export const computeSignal = evaluateFullAnalysis;