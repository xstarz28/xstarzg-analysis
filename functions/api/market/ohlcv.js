import { fetchMarketCandles } from '../../lib/quant-core.js';

const MAX_TFS = 8;

/* Satu permintaan boleh membawa beberapa timeframe sekaligus (`tfs=D1,H4,H1,M15,M5,M1`).
   Dulu terminal memanggil endpoint ini 6x tiap 10 menit hanya untuk mengisi tangga
   Top-Down; sekarang 1 invocation mengembalikan semuanya, jadi kuota Functions
   Cloudflare tidak terpakai 6x untuk data yang sama. Mode `tf` tunggal tetap
   didukung untuk pemanggil lama (public/js/api.js). */
async function loadSeries(symbol, tf, limit) {
  try {
    const data = await fetchMarketCandles(symbol, tf, limit);
    return {
      timeframe: tf,
      source: data.source,
      syntheticBars: Number(data.syntheticBars) || 0,
      instrument: data.instrument,
      candles: data.candles
    };
  } catch (e) {
    return { timeframe: tf, error: String((e && e.message) || e).slice(0, 160), candles: [] };
  }
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const symbol = url.searchParams.get('symbol') || 'BTC/USDT';
  const limit = Math.min(500, parseInt(url.searchParams.get('limit') || '260', 10));
  const tfsParam = (url.searchParams.get('tfs') || '').trim();
  if (tfsParam) {
    const tfs = [...new Set(tfsParam.split(',').map(s => s.trim().toUpperCase()).filter(Boolean))].slice(0, MAX_TFS);
    if (!tfs.length) return Response.json({ ok: false, error: 'Parameter tfs kosong' }, { status: 400 });
    const loaded = await Promise.all(tfs.map(tf => loadSeries(symbol, tf, limit)));
    const series = {};
    loaded.forEach(node => { series[node.timeframe] = node; });
    return Response.json({ ok: true, symbol, tfs, series, bundled: true });
  }
  const tf = url.searchParams.get('tf') || 'H1';
  const data = await fetchMarketCandles(symbol, tf, limit);
  return Response.json({ ok: true, symbol: data.instrument.symbol, timeframe: tf, source: data.source, syntheticBars: Number(data.syntheticBars) || 0, instrument: data.instrument, candles: data.candles });
}
