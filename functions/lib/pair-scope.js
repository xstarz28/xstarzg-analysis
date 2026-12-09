/* ==================== CAKUPAN PAIR PER PENERIMA ====================
   Dulu bot 24/7 mengumumkan setiap setup yang ditemukannya kepada SEMUA
   subscriber VIP. Pemilik akun yang hanya memantau XAU/USD tetap menerima
   SOL/BTC/ETH saat tidur — bukan sinyal yang diminta, dan bukan posisi yang
   dibuka. Sekarang tiap baris telegram_subscribers menyimpan daftar pair yang
   benar-benar dibuka pengguna (kolom `pairs`, dipisah koma).
   Aturan:
     - `*`  -> ikut semua pair (pilihan sadar pengguna)
     - daftar -> hanya pair di daftar itu
     - kosong -> bot DIAM untuk sinyal pemindaian pasar; jurnal pribadi,
                SL+, TP, dan alarm harga tetap berjalan seperti biasa.
   Modul ini dipakai endpoint, sentinel, dan pengirim push agar aturannya satu. */

export const MAX_FOLLOWED_PAIRS = 30;

export function normaliseSymbol(value) {
  const sym = String(value || '').trim().toUpperCase();
  if (!sym) return '';
  if (!/^[A-Z0-9][A-Z0-9._/-]{1,19}$/.test(sym)) return '';
  return sym;
}

export function parsePairs(value) {
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) {
      const sym = String(item || '').trim().toUpperCase();
      if (sym === '*') return ['*'];
      const clean = normaliseSymbol(sym);
      if (clean && !out.includes(clean)) out.push(clean);
    }
    return out.slice(0, MAX_FOLLOWED_PAIRS);
  }
  const raw = String(value || '').trim();
  if (!raw) return [];
  return parsePairs(raw.split(','));
}

export function serialisePairs(list) {
  const clean = parsePairs(list);
  return clean.join(',');
}

export function addPair(list, symbol) {
  const current = parsePairs(list);
  if (current.includes('*')) return current;
  const sym = normaliseSymbol(symbol);
  if (!sym) return current;
  if (current.includes(sym)) return current;
  const next = current.concat([sym]);
  return next.slice(-MAX_FOLLOWED_PAIRS);
}

export function removePair(list, symbol) {
  const current = parsePairs(list);
  const sym = normaliseSymbol(symbol);
  return current.filter(item => item !== sym);
}

/* Apakah penerima ini ingin menerima alert untuk simbol tersebut? */
export function pairMatches(pairs, symbol) {
  const list = parsePairs(pairs);
  if (list.includes('*')) return true;
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym) return false;
  return list.includes(sym);
}
