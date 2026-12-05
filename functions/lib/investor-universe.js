/* ============================================================================
   investor-universe.js — KATALOG KHUSUS INVESTOR (bukan daftar trader).
   ----------------------------------------------------------------------------
   Isinya aset yang lazim dipakai investor digital untuk alokasi jangka panjang:
   indeks inti, sektor, dividen/defensif, obligasi & suku bunga, aset riil, REIT,
   kripto mayor, dolar & volatilitas. TIDAK memuat altcoin/meme — itu wilayah
   screener trader.

   Setiap entri menyebut sumber datanya sendiri agar tidak pernah jatuh ke
   instrumen lain: `yahoo` untuk ETF/saham/indeks, `crypto` untuk pair Binance.
   ========================================================================== */

export const INVESTOR_GROUPS = [
  { id: 'CORE', name: 'Inti Pasar', en: 'Core Market' },
  { id: 'SECTOR', name: 'Sektor', en: 'Sectors' },
  { id: 'DIVIDEND', name: 'Dividen & Defensif', en: 'Dividend & Defensive' },
  { id: 'BONDS', name: 'Obligasi & Suku Bunga', en: 'Bonds & Rates' },
  { id: 'REAL', name: 'Aset Riil', en: 'Real Assets' },
  { id: 'REITS', name: 'Properti (REIT)', en: 'Real Estate (REIT)' },
  { id: 'COUNTRY', name: 'Negara Besar', en: 'Major Countries' },
  { id: 'CRYPTO', name: 'Kripto Mayor', en: 'Crypto Majors' },
  { id: 'MACRO', name: 'Dolar & Volatilitas', en: 'Dollar & Volatility' }
];

export const INVESTOR_UNIVERSE = [
  /* Inti pasar */
  { symbol: 'SPY', name: 'S&P 500 ETF (SPY)', group: 'CORE', yahoo: 'SPY', note: 'Indeks saham AS paling likuid' },
  { symbol: 'QQQ', name: 'Nasdaq 100 ETF (QQQ)', group: 'CORE', yahoo: 'QQQ', note: 'Teknologi & pertumbuhan AS' },
  { symbol: 'VTI', name: 'Total US Market (VTI)', group: 'CORE', yahoo: 'VTI', note: 'Seluruh pasar saham AS' },
  { symbol: 'IWM', name: 'Russell 2000 (IWM)', group: 'CORE', yahoo: 'IWM', note: 'Saham kecil AS' },
  { symbol: 'ACWI', name: 'MSCI All-Country World (ACWI)', group: 'CORE', yahoo: 'ACWI', note: 'Saham global termasuk emerging market' },
  { symbol: 'IHSG', name: 'IHSG (IDX Composite)', group: 'CORE', yahoo: '^JKSE', note: 'Indeks saham Indonesia' },

  /* Sektor */
  { symbol: 'XLK', name: 'Technology Select Sector (XLK)', group: 'SECTOR', yahoo: 'XLK', note: 'Sektor teknologi AS' },
  { symbol: 'XLE', name: 'Energy Select Sector (XLE)', group: 'SECTOR', yahoo: 'XLE', note: 'Sektor energi AS' },
  { symbol: 'XLV', name: 'Health Care Select Sector (XLV)', group: 'SECTOR', yahoo: 'XLV', note: 'Sektor kesehatan AS' },
  { symbol: 'XLF', name: 'Financial Select Sector (XLF)', group: 'SECTOR', yahoo: 'XLF', note: 'Sektor keuangan AS' },
  { symbol: 'XLP', name: 'Consumer Staples (XLP)', group: 'SECTOR', yahoo: 'XLP', note: 'Kebutuhan pokok, defensif' },
  { symbol: 'XLU', name: 'Utilities Select Sector (XLU)', group: 'SECTOR', yahoo: 'XLU', note: 'Utilitas, sensitif suku bunga' },

  /* Dividen & defensif */
  { symbol: 'SCHD', name: 'Schwab US Dividend Equity (SCHD)', group: 'DIVIDEND', yahoo: 'SCHD', note: 'Dividen berkualitas AS' },
  { symbol: 'VYM', name: 'Vanguard High Dividend Yield (VYM)', group: 'DIVIDEND', yahoo: 'VYM', note: 'Imbal hasil dividen tinggi' },
  { symbol: 'KO', fundamental: 'US', name: 'Coca-Cola (KO)', group: 'DIVIDEND', yahoo: 'KO', note: 'Defensif, dividen stabil' },
  { symbol: 'PG', fundamental: 'US', name: 'Procter & Gamble (PG)', group: 'DIVIDEND', yahoo: 'PG', note: 'Kebutuhan pokok global' },
  { symbol: 'JNJ', fundamental: 'US', name: 'Johnson & Johnson (JNJ)', group: 'DIVIDEND', yahoo: 'JNJ', note: 'Kesehatan defensif' },

  /* Obligasi & suku bunga */
  { symbol: 'TLT', name: 'US Treasury 20+ Year (TLT)', group: 'BONDS', yahoo: 'TLT', note: 'Obligasi pemerintah AS panjang' },
  { symbol: 'IEF', name: 'US Treasury 7-10 Year (IEF)', group: 'BONDS', yahoo: 'IEF', note: 'Durasi menengah' },
  { symbol: 'SHY', name: 'US Treasury 1-3 Year (SHY)', group: 'BONDS', yahoo: 'SHY', note: 'Durasi pendek, mirip kas' },
  { symbol: 'LQD', name: 'Investment Grade Corporate (LQD)', group: 'BONDS', yahoo: 'LQD', note: 'Obligasi korporasi IG' },
  { symbol: 'HYG', name: 'High Yield Corporate (HYG)', group: 'BONDS', yahoo: 'HYG', note: 'Obligasi korporasi yield tinggi' },
  { symbol: 'TIP', name: 'Treasury Inflation-Protected (TIP)', group: 'BONDS', yahoo: 'TIP', note: 'Proteksi inflasi AS' },

  /* Aset riil */
  { symbol: 'GLD', name: 'Gold ETF (GLD)', group: 'REAL', yahoo: 'GLD', note: 'Emas fisik' },
  { symbol: 'SLV', name: 'Silver ETF (SLV)', group: 'REAL', yahoo: 'SLV', note: 'Perak fisik' },
  { symbol: 'DBC', name: 'Commodity Index (DBC)', group: 'REAL', yahoo: 'DBC', note: 'Keranjang komoditas' },

  /* REIT */
  { symbol: 'VNQ', name: 'Vanguard Real Estate (VNQ)', group: 'REITS', yahoo: 'VNQ', note: 'REIT Amerika' },
  { symbol: 'SCHH', name: 'Schwab US REIT (SCHH)', group: 'REITS', yahoo: 'SCHH', note: 'REIT Amerika, biaya rendah' },

  /* Negara besar — satu ETF per ekonomi utama, semuanya 1 request Yahoo saat
     snapshot dibangun (bukan per kunjungan), jadi kuota tetap datar. */
  { symbol: 'EWJ', name: 'Jepang (EWJ)', group: 'COUNTRY', yahoo: 'EWJ', note: 'Saham Jepang, ekonomi terbesar Asia setelah China' },
  { symbol: 'EWU', name: 'Inggris (EWU)', group: 'COUNTRY', yahoo: 'EWU', note: 'Saham Inggris' },
  { symbol: 'EWG', name: 'Jerman (EWG)', group: 'COUNTRY', yahoo: 'EWG', note: 'Saham Jerman, inti ekonomi zona euro' },
  { symbol: 'MCHI', name: 'China (MCHI)', group: 'COUNTRY', yahoo: 'MCHI', note: 'Saham China daratan' },
  { symbol: 'INDA', name: 'India (INDA)', group: 'COUNTRY', yahoo: 'INDA', note: 'Saham India' },
  { symbol: 'EWZ', name: 'Brasil (EWZ)', group: 'COUNTRY', yahoo: 'EWZ', note: 'Saham Brasil, eksportir komoditas' },
  { symbol: 'EWC', name: 'Kanada (EWC)', group: 'COUNTRY', yahoo: 'EWC', note: 'Saham Kanada, energi & bank' },
  { symbol: 'EWA', name: 'Australia (EWA)', group: 'COUNTRY', yahoo: 'EWA', note: 'Saham Australia, tambang & bank' },

  /* Kripto mayor saja */
  { symbol: 'BTC/USDT', name: 'Bitcoin (BTC)', group: 'CRYPTO', crypto: 'BTC/USDT', yahoo: 'BTC-USD', note: 'Aset kripto utama' },
  { symbol: 'ETH/USDT', name: 'Ethereum (ETH)', group: 'CRYPTO', crypto: 'ETH/USDT', yahoo: 'ETH-USD', note: 'Platform smart contract terbesar' },
  { symbol: 'SOL/USDT', name: 'Solana (SOL)', group: 'CRYPTO', crypto: 'SOL/USDT', yahoo: 'SOL-USD', note: 'Kripto mayor berkapitalisasi besar' },
  { symbol: 'BNB/USDT', name: 'BNB (BNB)', group: 'CRYPTO', crypto: 'BNB/USDT', yahoo: 'BNB-USD', note: 'Kripto mayor bursa' },

  /* Dolar & volatilitas */
  { symbol: 'DXY', name: 'US Dollar Index (DXY)', group: 'MACRO', yahoo: 'DX-Y.NYB', note: 'Kekuatan dolar AS' },
  { symbol: 'VIX', name: 'CBOE Volatility Index (VIX)', group: 'MACRO', yahoo: '^VIX', note: 'Takut pasar; bukan aset investasi langsung' },
  { symbol: 'USD/IDR', name: 'USD / IDR', group: 'MACRO', yahoo: 'IDR=X', note: 'Kurs dolar terhadap rupiah' }
];

export function investorGroupLabel(groupId, lang) {
  const g = INVESTOR_GROUPS.find((x) => x.id === groupId);
  if (!g) return groupId;
  return lang === 'id' ? g.name : g.en;
}
