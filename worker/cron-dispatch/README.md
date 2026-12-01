# XStarZG Cron Dispatcher (Worker terpisah dari situs)

Worker kecil yang **hanya** memicu workflow GitHub tiap 5 menit. Tidak ada kode
situs yang berubah, tidak ada route `/api/*` baru, dan kalau Worker ini mati
situs tetap jalan.

## Kenapa perlu

GitHub Actions tidak menjalankan jadwal `*/5` dengan patuh. Dari 30 run
`market-sentinel.yml` terakhir: durasi tiap run **0,2–0,7 menit**, tapi jarak
antar-run **5–14 jam**. Jadi ini murni masalah penjadwal GitHub, bukan skrip
sentinel yang lambat. Repo publik → menit Actions gratis, jadi kita hanya perlu
pemicu yang benar-benar tepat waktu.

## Isi

| File | Fungsi |
| --- | --- |
| `index.js` | Handler `scheduled` (tiap 5 menit) + `fetch` untuk uji manual |
| `wrangler.toml` | Nama Worker, entry, dan Cron Trigger `*/5 * * * *` |

Yang dipicu:

- `market-sentinel.yml` — setiap 5 menit (posisi manual, alarm harga, Telegram)
- `screener-refresh.yml` — hanya saat menit ke-0/15/30/45 (snapshot TradFi H4)

## Cara pasang (dashboard, tanpa token ke siapa pun)

1. Cloudflare Dashboard → **Workers & Pages** → **Create** → **Worker**.
2. Nama bebas, mis. `xstarzg-cron-dispatch` → **Deploy**.
3. **Edit code** → hapus isi default → tempel seluruh isi `index.js` → **Deploy**.
4. **Settings → Variables and Secrets** → tambah dua **Secret** (Encrypt):
   - `GH_TOKEN` — fine-grained PAT: hanya repo `xstarz28/xstarzg-analysis`,
     izin **Actions: Read and write**, masa berlaku 90 hari.
   - `TRIGGER_KEY` — string acak buatan sendiri (untuk uji manual).
5. **Settings → Triggers → Cron Triggers** → **Add** → `*/5 * * * *`.
6. Uji: buka `https://<worker>.workers.dev/?key=<TRIGGER_KEY>` → harus
   `{"ok":true,...}`, lalu cek tab Actions repo: muncul run `workflow_dispatch`.

Atau lewat terminal (kalau mau `wrangler`):

```bash
cd worker/cron-dispatch
npx wrangler@3 deploy
npx wrangler@3 secret put GH_TOKEN
npx wrangler@3 secret put TRIGGER_KEY
```

## Biaya

- 288 invocation/hari (ditambah ~96 dispatch screener) ≈ **384/hari** dari
  kuota gratis 100.000/hari — sekitar 0,4%.
- Cron Trigger gratis.
- Run GitHub memakai repo publik: tanpa biaya menit.

## Setelah aktif

Kurangi jadwal GitHub `*/5` di `market-sentinel.yml` menjadi cadangan (mis.
`7 * * * *`) supaya tidak dobel-dispatch dan tidak menumpuk di antrean.
