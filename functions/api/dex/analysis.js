import { evaluateFullAnalysis } from '../../lib/signal-engine.js';
import { assetQualityGate } from '../../lib/asset-quality.js';

/* Ambang kualitas DEX: token dengan likuiditas tipis tidak layak dianalisis
   dengan level SMC yang sama seperti pasar dalam. Angka ini bukan saran
   investasi, hanya gerbang agar level tidak menyesatkan. */
const MIN_LIQUIDITY_USD = 25000;
const MIN_VOLUME_24H_USD = 10000;
const MIN_DEEP_CANDLES = 120;

const CHAINS = {
  solana: { dex: 'solana', gecko: 'solana', goplus: null },
  base: { dex: 'base', gecko: 'base', goplus: '8453' },
  bsc: { dex: 'bsc', gecko: 'bsc', goplus: '56' },
  ethereum: { dex: 'ethereum', gecko: 'eth', goplus: '1' }
};
const TIMEFRAMES = {
  M5: { timeframe: 'minute', aggregate: 5, seconds: 300 },
  M15: { timeframe: 'minute', aggregate: 15, seconds: 900 },
  H1: { timeframe: 'hour', aggregate: 1, seconds: 3600 },
  H4: { timeframe: 'hour', aggregate: 4, seconds: 14400 },
  D1: { timeframe: 'day', aggregate: 1, seconds: 86400 }
};

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' }
  });
}

/* Cache hasil analisis DEX 60 detik per pool+timeframe.
   GeckoTerminal membatasi laju per IP edge; satu halaman meme yang dibuka
   berkali-kali (atau beberapa pengunjung pada pool yang sama) sebelumnya
   memicu satu rangkaian permintaan provider setiap kali dan berujung HTTP 429.
   60 detik cukup segar untuk M5 dan memotong panggilan provider drastis.
   Disimpan di memori isolate (Cache API tidak persisten di Pages Functions) dan
   juga di-cache di edge lewat s-maxage agar isolate lain ikut memakai hasilnya. */
const DEX_CACHE_TTL_MS = 60 * 1000;
const dexCache = new Map();
const DEX_CACHE_MAX_ENTRIES = 120;

function cacheGet(key) {
  const hit = dexCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > DEX_CACHE_TTL_MS) {
    dexCache.delete(key);
    return null;
  }
  return hit.data;
}

function cacheSet(key, data) {
  if (dexCache.size >= DEX_CACHE_MAX_ENTRIES) {
    const oldest = dexCache.keys().next();
    if (!oldest.done) dexCache.delete(oldest.value);
  }
  dexCache.set(key, { at: Date.now(), data });
}

/* Dipakai pengujian untuk mengisolasi cache antar-skenario provider. */
export function resetDexCache() {
  dexCache.clear();
}

function jsonCached(data, { cached = false, status = 200 } = {}) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=30',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Dex-Cache': cached ? 'hit' : 'miss'
    }
  });
}

async function getJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    // User-Agent wajib: sebagian provider (GeckoTerminal/RugCheck) menolak
    // permintaan tanpa UA dari IP edge, sehingga OHLCV tampak "unavailable".
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'XStarZG-Analysis/1.0 (+https://xstarzganalysis.pages.dev)'
      }
    });
    if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function validAddress(value) {
  return typeof value === 'string' && /^[A-Za-z0-9]{6,100}$/.test(value);
}

// Terima alamat mentah, alamat dengan spasi/newline, atau URL DexScreener yang
// ditempel utuh — lalu ambil alamat kontrak/pair-nya saja.
function cleanAddress(value) {
  let s = String(value || '').trim();
  try {
    const m = s.match(/dexscreener\.com\/(?:[a-z0-9-]+\/)?(?:pairs\/)?([A-Za-z0-9]{6,100})/i);
    if (m) s = m[1];
  } catch (e) {}
  return s.replace(/\s+/g, '');
}

const CHAIN_ALIASES = {
  sol: 'solana', solana: 'solana',
  eth: 'ethereum', ethereum: 'ethereum', erc20: 'ethereum',
  bnb: 'bsc', bsc: 'bsc', bnbchain: 'bsc',
  base: 'base'
};

function normalizePair(pair) {
  return {
    chainId: pair.chainId,
    pairAddress: pair.pairAddress,
    dexId: pair.dexId || 'DEX',
    baseToken: pair.baseToken || {},
    quoteToken: pair.quoteToken || {},
    priceUsd: Number(pair.priceUsd) || null,
    liquidityUsd: Number(pair.liquidity && pair.liquidity.usd) || null,
    volume24h: Number(pair.volume && pair.volume.h24) || null,
    fdv: Number(pair.fdv) || null,
    change24h: Number(pair.priceChange && pair.priceChange.h24) || null,
    marketStatus: Number(pair.priceUsd) > 0 ? 'Price returned by provider' : 'Unavailable'
  };
}

async function searchPairs(chain, address) {
  const tokenUrl = `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(address)}`;
  const pairUrl = `https://api.dexscreener.com/latest/dex/pairs/${chain}/${encodeURIComponent(address)}`;
  const responses = await Promise.allSettled([getJson(tokenUrl), getJson(pairUrl)]);
  const payloads = responses.filter(result => result.status === 'fulfilled').map(result => result.value);
  if (!payloads.length) throw new Error('Market provider search is unavailable');
  const seen = new Set();
  const pairs = [];
  for (const payload of payloads) {
    for (const pair of Array.isArray(payload.pairs) ? payload.pairs : []) {
      if (pair.chainId !== chain || !pair.pairAddress || seen.has(pair.pairAddress)) continue;
      seen.add(pair.pairAddress);
      pairs.push(normalizePair(pair));
    }
  }
  if (!pairs.length) {
    // Cadangan: endpoint pencarian bebas DexScreener. Berguna saat pengguna
    // menempel alamat pair (bukan kontrak token) atau alamat baru yang belum
    // terindeks pada endpoint token/pair.
    try {
      const search = await getJson(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(address)}`);
      for (const pair of Array.isArray(search.pairs) ? search.pairs : []) {
        if (pair.chainId !== chain || !pair.pairAddress || seen.has(pair.pairAddress)) continue;
        seen.add(pair.pairAddress);
        pairs.push(normalizePair(pair));
      }
    } catch (e) {}
  }
  return pairs;
}

async function fetchSecurity(chain, address) {
  try {
    if (chain === 'solana') {
      const report = await getJson(`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(address)}/report`);
      const reportedAddress = String(report.mint || report.tokenMeta && report.tokenMeta.mint || '');
      if (reportedAddress !== address || !Number.isFinite(Number(report.score))) {
        return { status: 'unverified', source: 'RugCheck', message: 'Security response could not be matched to the selected contract.' };
      }
      const riskNames = Array.isArray(report.risks) ? report.risks.map(risk => risk.name || risk.description).filter(Boolean).slice(0, 5) : [];
      return {
        status: 'verified',
        source: 'RugCheck',
        message: 'Provider report matched the selected mint; this is not a guarantee of safety.',
        riskSummary: `Reported score ${Number(report.score)}${riskNames.length ? ` · ${riskNames.join(', ')}` : ''}`,
        holderDistribution: 'Unavailable from the returned report',
        tokenomics: report.tokenMeta && report.tokenMeta.supply ? `Reported supply ${report.tokenMeta.supply}` : 'Unavailable'
      };
    }
    const config = CHAINS[chain];
    if (!config.goplus) return { status: 'unverified', source: null, message: 'Security provider is not available for this chain.' };
    const data = await getJson(`https://api.gopluslabs.io/api/v1/token_security/${config.goplus}?contract_addresses=${encodeURIComponent(address)}`);
    const report = data && data.result && data.result[address.toLowerCase()];
    if (!report) return { status: 'unverified', source: 'GoPlus', message: 'No matching security report was returned.' };
    const holderCount = report.holder_count ? `${report.holder_count} holders reported` : 'Unavailable';
    const concentration = Array.isArray(report.holders) && report.holders.length
      ? `${report.holders.slice(0, 10).reduce((sum, holder) => sum + (Number(holder.percent) || 0), 0).toFixed(2)}% held by top 10 reported`
      : holderCount;
    const risks = [];
    if (report.is_honeypot === '1') risks.push('honeypot flag');
    if (report.is_mintable === '1') risks.push('mintable');
    if (report.is_blacklisted === '1') risks.push('blacklist capability');
    if (report.is_proxy === '1') risks.push('proxy contract');
    return {
      status: 'verified',
      source: 'GoPlus',
      message: 'Provider report matched the selected contract; flags may be incomplete and are not a guarantee of safety.',
      riskSummary: risks.length ? risks.join(', ') : 'No listed flags in provider response',
      holderDistribution: concentration,
      tokenomics: report.total_supply ? `Reported supply ${report.total_supply}` : 'Unavailable'
    };
  } catch (error) {
    return { status: 'unverified', source: null, message: `Security data unavailable: ${error.message}` };
  }
}

const CG_PLATFORM = { ethereum: 'ethereum', bsc: 'binance-smart-chain', base: 'base' };

/* OHLCV DEX dengan cache 2 menit + sumber cadangan.
   GeckoTerminal membatasi laju per IP edge (HTTP 429) sehingga chart sering kosong
   walau data pasar ada. Cache bersama mengurangi panggilan drastis; untuk EVM
   dipakai CoinGecko OHLC sebagai cadangan saat GeckoTerminal menolak. */
async function getDexOhlcv(chain, pool, baseTokenAddress, interval, tf) {
  const cfg = CHAINS[chain];
  const cacheKey = new Request(`https://xs-dex-cache.internal/ohlcv/${chain}/${pool}/${tf}`);
  try {
    if (typeof caches !== 'undefined' && caches.default) {
      const hit = await caches.default.match(cacheKey);
      if (hit) return await hit.json();
    }
  } catch (e) {}

  const payload = { rows: null, source: 'Unavailable', error: null };
  try {
    const j = await getJson(`https://api.geckoterminal.com/api/v2/networks/${cfg.gecko}/pools/${encodeURIComponent(pool)}/ohlcv/${interval.timeframe}?aggregate=${interval.aggregate}&limit=300&currency=usd`);
    const rows = j && j.data && j.data.attributes ? j.data.attributes.ohlcv_list : null;
    if (Array.isArray(rows) && rows.length) {
      payload.rows = rows;
      payload.source = 'GeckoTerminal';
    }
  } catch (e) {
    payload.error = e.message;
  }

  const cgPlatform = CG_PLATFORM[chain];
  if (!payload.rows && cgPlatform && /^0x[a-fA-F0-9]{40}$/.test(String(baseTokenAddress || ''))) {
    try {
      const days = tf === 'D1' ? 30 : 1;
      const cg = await getJson(`https://api.coingecko.com/api/v3/coins/${cgPlatform}/contract/${encodeURIComponent(baseTokenAddress)}/ohlc?vs_currency=usd&days=${days}`);
      const arr = Array.isArray(cg) ? cg : [];
      if (arr.length >= 20) {
        payload.rows = arr.map(r => [Math.floor(Number(r[0]) / 1000), Number(r[1]), Number(r[2]), Number(r[3]), Number(r[4]), 0]);
        payload.source = 'CoinGecko';
        payload.error = null;
      }
    } catch (e) {
      payload.error = payload.error || e.message;
    }
  }

  try {
    if (payload.rows && typeof caches !== 'undefined' && caches.default) {
      await caches.default.put(cacheKey, new Response(JSON.stringify(payload), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=120' }
      }));
    }
  } catch (e) {}
  return payload;
}

/* Normalisasi skala OHLCV ke harga pasar yang dilaporkan DexScreener.
   Sebagian pool mengembalikan candle dalam satuan kuota (mis. WBNB/USDT tampil
   ~0.997 padahal harga pasar 555.8) atau terbalik. Series diskalakan agar candle
   terakhir = priceUsd; orientasi ditentukan dari arah perubahan 24 jam
   (DexScreener) dibandingkan arah series candle. Tanpa ini chart dan indikator
   DEX bisa menampilkan skala yang menyesatkan. */
function normalizeCandleScale(candles, refPriceUsd, refChangePct) {
  const ref = Number(refPriceUsd);
  const info = { applied: false, inverted: false, scale: 1, refPrice: Number.isFinite(ref) ? ref : null };
  if (!Array.isArray(candles) || candles.length < 2 || !(ref > 0)) return { candles, info };
  const last = Number(candles[candles.length - 1].close);
  if (!(last > 0)) return { candles, info };
  const drift = Math.abs(last / ref - 1);
  if (drift <= 0.25) return { candles, info };

  const firstRef = candles[Math.max(0, candles.length - 40)];
  const first = Number(firstRef && firstRef.close);
  const candleRet = first > 0 ? (last / first - 1) * 100 : null;
  const refRet = Number(refChangePct);
  let inverted = false;
  if (candleRet != null && Number.isFinite(refRet) && Math.abs(candleRet) > 0.5) {
    // Return terbalik kira-kira -candleRet; pilih yang lebih dekat ke perubahan 24h.
    inverted = Math.abs(-candleRet - refRet) + 1 < Math.abs(candleRet - refRet);
  }
  const invertedSeries = inverted
    ? candles.map(c => ({
      time: c.time,
      open: c.open > 0 ? 1 / c.open : c.open,
      high: c.low > 0 ? 1 / c.low : c.high,
      low: c.high > 0 ? 1 / c.high : c.low,
      close: c.close > 0 ? 1 / c.close : c.close,
      volume: c.volume
    }))
    : candles;
  const invertedLast = Number(invertedSeries[invertedSeries.length - 1].close);
  if (!(invertedLast > 0)) return { candles, info };
  const scale = ref / invertedLast;
  const scaled = invertedSeries.map(c => ({
    time: c.time,
    open: Number((c.open * scale).toPrecision(12)),
    high: Number((c.high * scale).toPrecision(12)),
    low: Number((c.low * scale).toPrecision(12)),
    close: Number((c.close * scale).toPrecision(12)),
    volume: c.volume
  }));
  info.applied = true;
  info.inverted = inverted;
  info.scale = Number(scale.toPrecision(12));
  return { candles: scaled, info };
}


/* Instrumen sintetis untuk engine: desimal mengikuti harga token (mis. 0,00000123)
   supaya level tidak dibulatkan menjadi 0 oleh fungsi format kripto major. */
function dexInstrument(pair) {
  const base = (pair && pair.baseToken && pair.baseToken.symbol) ? String(pair.baseToken.symbol).toUpperCase() : 'DEX';
  const price = Number(pair && pair.priceUsd) || 0;
  const decimals = price > 0
    ? Math.min(12, Math.max(2, Math.ceil(-Math.log10(price)) + 4))
    : 8;
  return {
    symbol: `${base}/USD`,
    name: (pair && pair.baseToken && pair.baseToken.name) || `${base} (DEX)`,
    assetClass: 'CRYPTO',
    subGroup: 'DEX',
    decimals,
    basePrice: price || 1,
    spotEligible: false,
    investorCategory: 'SPECULATIVE'
  };
}

function dexQualityGate(pair, candles) {
  const reasons = [];
  const liquidity = Number(pair && pair.liquidityUsd) || 0;
  const volume = Number(pair && pair.volume24h) || 0;
  if (!(liquidity >= MIN_LIQUIDITY_USD)) reasons.push(`Likuiditas $${Math.round(liquidity).toLocaleString('en-US')} di bawah minimum $${MIN_LIQUIDITY_USD.toLocaleString('en-US')}`);
  if (!(volume >= MIN_VOLUME_24H_USD)) reasons.push(`Volume 24 jam $${Math.round(volume).toLocaleString('en-US')} di bawah minimum $${MIN_VOLUME_24H_USD.toLocaleString('en-US')}`);
  if (!(candles.length >= MIN_DEEP_CANDLES)) reasons.push(`Histori ${candles.length} bar, minimum ${MIN_DEEP_CANDLES} untuk struktur yang layak`);
  return {
    ok: reasons.length === 0,
    reasons,
    minLiquidityUsd: MIN_LIQUIDITY_USD,
    minVolume24hUsd: MIN_VOLUME_24H_USD,
    minDeepCandles: MIN_DEEP_CANDLES,
    liquidityUsd: liquidity,
    volume24hUsd: volume
  };
}

async function analyzePair(chain, pairAddress, tf) {
  const config = CHAINS[chain];
  const interval = TIMEFRAMES[tf];
  const market = await getJson(`https://api.dexscreener.com/latest/dex/pairs/${config.dex}/${encodeURIComponent(pairAddress)}`);
  const rawPair = (Array.isArray(market.pairs) ? market.pairs : []).find(pair =>
    pair.chainId === config.dex &&
    (pair.pairAddress === pairAddress || pair.pairAddress.toLowerCase() === pairAddress.toLowerCase())
  );
  if (!rawPair) return json({ ok: false, error: 'The provider did not return this pair on the selected blockchain.' }, 404);
  const pair = normalizePair(rawPair);
  const tokenAddress = rawPair.baseToken && rawPair.baseToken.address;
  const [ohlcvData, securityDataRaw] = await Promise.all([
    getDexOhlcv(chain, pairAddress, tokenAddress, interval, tf),
    fetchSecurity(chain, tokenAddress).catch(() => ({
      status: 'unverified', source: null, message: 'Security data unavailable.'
    }))
  ]);
  const candleRows = ohlcvData.rows;
  const candles = (Array.isArray(candleRows) ? candleRows : []).map(row => ({
    time: Number(row[0]),
    open: Number(row[1]),
    high: Number(row[2]),
    low: Number(row[3]),
    close: Number(row[4]),
    volume: Number(row[5])
  })).filter(candle =>
    Number.isFinite(candle.time) && candle.open > 0 && candle.high > 0 &&
    candle.low > 0 && candle.close > 0 && Number.isFinite(candle.volume) &&
    candle.volume >= 0 && candle.high >= Math.max(candle.open, candle.low, candle.close) &&
    candle.low <= Math.min(candle.open, candle.high, candle.close)
  ).sort((a, b) => a.time - b.time);
  // Samakan skala candle dengan harga pasar (harga, bukan orientasi yang salah).
  const normalized = normalizeCandleScale(candles, pair.priceUsd, pair.change24h);
  const candlesScaled = normalized.candles;
  const newest = candlesScaled.length ? candlesScaled[candlesScaled.length - 1].time * 1000 : 0;
  const ageMs = newest ? Date.now() - newest : Infinity;
  const fresh = ageMs >= 0 && ageMs <= interval.seconds * 2000;
  const securityData = securityDataRaw;
  const marketValid = pair.priceUsd > 0 && pair.liquidityUsd > 0 && candlesScaled.length >= 20 && fresh;
  const classGate = assetQualityGate({
    symbol: `${(pair.baseToken && pair.baseToken.symbol) || 'DEX'}/USD`,
    assetClass: 'dex',
    candles: candlesScaled,
    liquidityUsd: pair.liquidityUsd,
    volume24hUsd: pair.volume24h
  });
  const qualityGate = {
    ok: classGate.ok,
    reasons: [...classGate.reasons, ...classGate.warnings],
    warnings: classGate.warnings,
    assetClass: classGate.assetClass,
    atrPct: classGate.atrPct,
    liquidityUsd: Number(pair.liquidityUsd) || 0,
    volume24hUsd: Number(pair.volume24h) || 0,
    minLiquidityUsd: MIN_LIQUIDITY_USD,
    minVolume24hUsd: MIN_VOLUME_24H_USD,
    minDeepCandles: MIN_DEEP_CANDLES
  };
  // Engine SMC yang SAMA dengan CEX: struktur (OB/FVG), volume profile, ATR,
  // level, dan walk-forward. Sebelumnya token meme memakai otak berbeda.
  let smc = null;
  if (candlesScaled.length >= 40) {
    try {
      const inst = dexInstrument(pair);
      const a = evaluateFullAnalysis(inst.symbol, tf, candlesScaled, 'TRADER', inst);
      smc = {
        direction: a.direction,
        confidence: a.confidence,
        bullProb: a.bullProb,
        bearProb: a.bearProb,
        levels: a.traderPlan,
        atr: a.traderPlan ? a.traderPlan.atrValue : null,
        structure: Array.isArray(a.technicalSummary) ? a.technicalSummary.slice(0, 3).map(t => ({ name: t.name, bias: t.bias, value: t.value })) : [],
        backtest: a.backtest ? { winRate: a.backtest.winRate, sampleSize: a.backtest.sampleSize, netR: a.backtest.netR, weakEvidence: !!a.backtest.weakEvidence } : null,
        engine: 'shared-smc-v1'
      };
    } catch (error) {
      smc = { engine: 'shared-smc-v1', error: String(error && error.message || error) };
    }
  }
  const valid = marketValid && securityData.status === 'verified';
  return json({
    ok: true,
    pair,
    smc,
    qualityGate,
    candles: candlesScaled,
    priceNormalization: {
      applied: normalized.info.applied,
      inverted: normalized.info.inverted,
      scale: normalized.info.scale,
      marketPriceUsd: normalized.info.refPrice
    },
    security: securityData,
    marketSource: 'DexScreener',
    ohlcvSource: ohlcvData.source,
    asOf: newest ? new Date(newest).toISOString() : null,
    freshness: newest ? (fresh ? 'fresh' : 'stale') : 'unavailable',
    marketValidity: marketValid ? 'verified' : 'unverified',
    validity: valid ? 'verified' : 'unverified',
    error: (!candleRows && ohlcvData.error) ? `OHLCV unavailable: ${ohlcvData.error}` : null
  });
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const action = url.searchParams.get('action');
  const rawChain = String(url.searchParams.get('chain') || '').toLowerCase().trim();
  const chain = CHAIN_ALIASES[rawChain] || rawChain;
  const address = cleanAddress(url.searchParams.get('address') || url.searchParams.get('pairAddress'));
  if (!CHAINS[chain]) return json({ ok: false, error: 'Unsupported blockchain.' }, 400);
  if (!validAddress(address)) return json({ ok: false, error: 'A valid contract or pair address is required.' }, 400);
  try {
    if (action === 'search') {
      const pairs = await searchPairs(CHAINS[chain].dex, address);
      return json({
        ok: true,
        pairs,
        hint: pairs.length ? null : `No pair was returned for ${address} on ${chain}. Check the selected blockchain, then try the pair address from the DEX chart URL.`
      });
    }
    if (action === 'analyze') {
      const tf = url.searchParams.get('tf') || 'M5';
      if (!TIMEFRAMES[tf]) return json({ ok: false, error: 'Unsupported timeframe.' }, 400);
      const cacheKey = `${chain}|${address.toLowerCase()}|${tf}`;
      const cachedPayload = cacheGet(cacheKey);
      if (cachedPayload) return jsonCached(cachedPayload, { cached: true });
      const result = await analyzePair(chain, address, tf);
      /* Hanya hasil yang berhasil (candle tersedia) yang di-cache: pesan galat
         provider harus dicoba ulang pada permintaan berikutnya. */
      try {
        const body = await result.clone().json();
        if (result.ok && body && body.ok && body.candles) {
          cacheSet(cacheKey, body);
          return jsonCached(body);
        }
        return result;
      } catch (e) {
        return result;
      }
    }
    return json({ ok: false, error: 'Unsupported action.' }, 400);
  } catch (error) {
    return json({ ok: false, error: error.message }, 502);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') return json({ ok: false, error: 'Method not allowed.' }, 405);
  return onRequestGet(context);
}
