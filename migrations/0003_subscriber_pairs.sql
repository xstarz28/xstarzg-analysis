-- Pair yang benar-benar dibuka pengguna (dipisah koma).
-- '*' berarti ikut semua pair. Kosong berarti bot diam untuk sinyal pemindaian
-- pasar, sementara jurnal pribadi, SL+, TP, dan alarm harga tetap dikirim.
ALTER TABLE telegram_subscribers ADD COLUMN pairs TEXT DEFAULT '';
