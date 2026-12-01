# XStarZG Cron Dispatcher — ritme 5 menit

> **Paling mudah: jangan deploy Worker sama sekali.** Pakai **cron-job.org**
> (gratis, tanpa kartu, tanpa Cloudflare). Lihat bagian "Cara paling mudah"
> di bawah — 5 menit, tanpa kode. Worker di folder ini hanya alternatif kalau
> Anda ingin semuanya di dalam akun Cloudflare.

## Cara paling mudah — cron-job.org (tanpa Cloudflare)

1. **Buat token GitHub** (Settings → Developer settings → Fine-grained tokens):
   - Repository access: **Only select repositories** → `xstarz28/xstarzg-analysis`
   - Permissions → **Actions: Read and write** (hanya itu)
   - Expiration: 90 hari (catat tanggalnya; kalau kedaluwarsa, trigger berhenti diam-diam)
2. Daftar gratis di **cron-job.org** → **Create cronjob**.
3. Isi:
   - **Title**: `XStarZG sentinel 5 menit`
   - **URL**: `https://api.github.com/repos/xstarz28/xstarzg-analysis/actions/workflows/market-sentinel.yml/dispatches`
   - **Schedule**: setiap 5 menit (Every 5 minutes)
   - Buka **Advanced**:
     - Request method: **POST**
     - Headers:
       - `Accept` = `application/vnd.github+json`
       - `Authorization` = `Bearer <token dari langkah 1>`
       - `Content-Type` = `application/json`
     - Request body: `{"ref":"main"}`
4. **Test run** → harus 204. Lalu cek tab Actions repo: muncul run `workflow_dispatch`.
5. (Opsional) cron-job.org bisa mengirim notifikasi kalau job gagal.

Konsekuensi yang perlu Anda tahu: token GitHub tersimpan di cron-job.org.
Kalau tidak mau, pakai Worker di bawah (token tetap di Cloudflare).

---

## Alternatif — Worker di akun Cloudflare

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

## Status

Aktif sejak 2026-12-01 (Worker `xstarzg-cron`, Cron Trigger `*/5 * * * *`).
Terverifikasi berturut-turut pada 05:35, 05:40, 05:45 UTC — jarak 5,0 menit,
semua `success`. Jadwal `schedule:` di `market-sentinel.yml` sudah diturunkan
menjadi `7 * * * *` (cadangan per jam) supaya tidak dobel-dispatch.

Catatan penting saat memasang: header `user-agent` **wajib** dikirim ke
`api.github.com`. GitHub menjawab `403` untuk permintaan tanpa User-Agent dan
memeriksanya sebelum token dibaca, sedangkan `fetch` di Workers tidak menambah
header itu sendiri — gejalanya sangat mirip "token kurang izin" padahal token
benar.

## Kalau macet di dashboard Cloudflare

Alur Workers yang sekarang: **Workers & Pages → Create → Worker → nama →
Deploy → Edit code → tempel `index.js` → Deploy → Settings → Variables and
Secrets (2 secret) → Settings → Triggers → Add Cron `*/5 * * * *`**.

Kalau tombol Create/Triggers tidak ada (akun belum punya subdomain
`workers.dev`), jangan buang waktu di sana — pakai cron-job.org di atas.
Situs, D1, dan Telegram tidak terpengaruh sama sekali oleh pilihan ini.
