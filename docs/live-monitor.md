# Pemantau 24/7 (jeda detik)

Dokumen ini menjelaskan biaya, kuota, dan cara memasang pemantau yang berjalan
terus. Tanpa pemantau ini, SL+/TP dan sinyal pemindaian menunggu penjadwal 5
menit. Dengan pemantau ini, SL+/TP diperiksa tiap 15 detik dan katalog dipindai
tiap 60 detik.

## Jalur termurah: GitHub Actions (tanpa kartu, tanpa server)

Repo `xstarz28/xstarzg-analysis` **publik**, jadi menit GitHub Actions gratis.
Workflow `.github/workflows/live-monitor.yml` menjalankan satu job selama 5 jam
45 menit, lalu job berikutnya menyambung. Tidak ada kartu, tidak ada VM, tidak
ada kuota Cloudflare tambahan.

Cara pakai: buka tab **Actions** di repo GitHub → pilih **XStarZG Live Monitor
(detik)** → **Run workflow**. Setelah itu ia menyambung sendiri tiap 30 menit.

Selama pemantau hidup, workflow sentinel 5 menit melewati dirinya sendiri
(lihat langkah `guard`), jadi tidak ada pesan dobel. Kalau pemantau mati,
sentinel 5 menit otomatis mengambil alih.

Jalur Oracle di bawah hanya perlu bila Anda ingin pemantau berjalan di mesin
sendiri.

## Biaya dan kuota

| Pilihan | Biaya | Cocok? |
| --- | --- | --- |
| **Oracle Cloud Always Free** (4 core ARM, 24 GB RAM, 10 TB/bulan) | **$0** selamanya | **Ya — pilihan termurah** |
| Hetzner CX22 (2 core, 4 GB) | ± €3,79/bulan | Ya, kalau Oracle sulit |
| Fly.io / Railway | ± $2–5/bulan | Ya, lebih mahal |
| GitHub Actions tiap 1 menit | gratis (repo publik), **tetapi jeda antrean 10–60 detik dan tetap bukan detik** | Tidak |
| Cloudflare Worker cron | gratis, tetapi CPU 10 ms per panggilan dan tidak bisa menjalankan mesin analisis | Tidak |

Kuota layanan lain **tidak bertambah**:

- **Cloudflare:** pemantau ini tidak memakai Functions. Kuota Cloudflare tidak berubah.
- **Exchange (Binance) dan Yahoo:** gratis. Pemantau memakai feed publik yang sama dengan sentinel.
- **Telegram dan Web Push:** gratis.
- **GitHub Actions:** bisa dikurangi. Setelah pemantau hidup, cron Worker 5 menit
  sebaiknya dimatikan supaya pesan tidak dobel.

Beban jaringan: ± 20–60 permintaan per menit. Ini jauh di bawah batas publik
Binance (6000 beban per menit).

## Pemasangan di Oracle Cloud Always Free (Ubuntu ARM)

1. Buat akun Oracle Cloud, lalu buat VM **Ampere A1** (Always Free), Ubuntu 22.04/24.04.
2. Buka port SSH, masuk, lalu pasang Node 22:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt-get install -y nodejs git
   ```
3. Ambil kode:
   ```bash
   git clone https://github.com/xstarz28/xstarzg-analysis.git
   cd xstarzg-analysis
   npm install --no-save --no-fund web-push@3.6.7
   ```
4. Buat berkas rahasia (jangan di-commit):
   ```bash
   sudo install -d -m 700 /etc/xstarzg
   sudo tee /etc/xstarzg/live-monitor.env >/dev/null <<'EOF'
   TELEGRAM_BOT_TOKEN=isi_token_bot
   SENTINEL_SECRET=isi_secret_sentinel
   VAPID_PUBLIC_KEY=isi_kunci_publik
   VAPID_PRIVATE_KEY=isi_kunci_privat
   VAPID_SUBJECT=mailto:admin@xstarzganalysis.pages.dev
   XSTARZG_API_HOST=https://xstarzganalysis.pages.dev
   LIVE_LOCK_TICK_MS=15000
   LIVE_ALARM_TICK_MS=15000
   LIVE_SCAN_TICK_MS=60000
   EOF
   sudo chmod 600 /etc/xstarzg/live-monitor.env
   ```
5. Uji satu putaran:
   ```bash
   cd ~/xstarzg-analysis
   sudo env $(cat /etc/xstarzg/live-monitor.env | xargs) node scripts/live-monitor.mjs --once
   ```
6. Jalankan permanen dengan systemd:
   ```bash
   sudo tee /etc/systemd/system/xstarzg-live-monitor.service >/dev/null <<'EOF'
   [Unit]
   Description=XStarZG Live Monitor
   After=network-online.target

   [Service]
   WorkingDirectory=/home/ubuntu/xstarzg-analysis
   EnvironmentFile=/etc/xstarzg/live-monitor.env
   ExecStart=/usr/bin/node scripts/live-monitor.mjs
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=multi-user.target
   EOF
   sudo systemctl daemon-reload
   sudo systemctl enable --now xstarzg-live-monitor
   journalctl -u xstarzg-live-monitor -f
   ```
7. Matikan cron Worker 5 menit agar tidak ada pesan dobel:
   Cloudflare dashboard → Workers & Pages → `xstarzg-cron-dispatch` → Settings →
   Triggers → hapus cron `*/5 * * * *`.

Cron GitHub per jam boleh dibiarkan sebagai jaring pengaman kalau VM mati. Saat
VM hidup, pesan bisa muncul dua kali pada jam tersebut. Kalau itu mengganggu,
matikan juga workflow `market-sentinel.yml`.

## Pengaturan

| Variabel | Bawaan | Arti |
| --- | --- | --- |
| `LIVE_LOCK_TICK_MS` | 15000 | jeda cek SL+/TP jurnal |
| `LIVE_ALARM_TICK_MS` | 15000 | jeda cek alarm harga |
| `LIVE_SCAN_TICK_MS` | 60000 | jeda satu putaran pindai katalog |
| `LIVE_SCAN_SIZE` | 21 (semua) | jumlah instrumen per putaran |
| `LIVE_CONCURRENCY` | 4 | permintaan paralel |

Jangan turunkan `LIVE_SCAN_TICK_MS` di bawah 20 detik: Yahoo membalas 429 dan
sinyal forex/emas jadi tertunda.

## Batas yang harus diketahui

- Alarm SL+/TP butuh satu candle baru untuk dinilai, jadi jeda nyata 15–60 detik.
- Sinyal pemindaian baru muncul setelah candle M5 **tutup**; pemantau melihatnya
  dalam 60 detik berikutnya.
- HP yang memakai penghemat baterai tetap bisa menahan notifikasi. Matikan
  penghemat baterai untuk browser/APK XStarZG.
- Satu berkas cache dipakai bersama sentinel. Jalankan satu pemroses saja.
