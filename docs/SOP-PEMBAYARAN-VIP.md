# SOP Respons Pembayaran VIP (USDT BEP-20)

Dokumen internal. Tujuan: verifikasi manual tetap konsisten, cepat, dan tidak bisa
diakali saat trafik promosi masuk. Aktivasi saat ini **manual** — tidak ada webhook
pembayaran otomatis, jadi SLA dan bukti transaksi adalah pengaman utamanya.

## 1. Fakta yang wajib konsisten di semua jawaban

| Item | Nilai |
|---|---|
| Paket | VIP 30 hari — **$29 USDT** |
| Jaringan | **BNB Smart Chain (BEP-20)** saja |
| Alamat tujuan | Alamat resmi yang tertera di halaman billing aplikasi (jangan pernah menyalin dari chat) |
| Bukti yang diminta | **Hash transaksi (tx hash)** + screenshot, plus email akun Google yang dipakai login |
| SLA balasan pertama | ≤ 2 jam pada jam kerja (WIB 09.00–21.00) |
| SLA aktivasi | ≤ 1×24 jam setelah bukti lengkap |
| Refund | Tidak ada refund setelah lisensi aktif; tx salah jaringan/jumlah ditangani per kasus |

> Jangan pernah meminta seed phrase, private key, kode OTP, atau login Google pengguna.
> Admin hanya butuh **tx hash** dan email akun.

## 2. Alur verifikasi (checklist berurutan)

1. **Cocokkan akun** — email Google pada pesan harus sama dengan email akun XStarZG.
   Beda email → minta konfirmasi tertulis; jangan aktifkan ke akun lain.
2. **Cek jaringan** — hash harus transaksi **BEP-20 (BSC)**. Tx TRC-20/ERC-20 = dana
   tidak masuk; jelaskan dan minta kirim ulang, jangan aktivasi.
3. **Cek alamat tujuan** — harus alamat resmi di halaman billing. Kirim ke alamat lain
   = bukan tanggung jawab platform (tetap bantu telusuri, tanpa janji refund).
4. **Cek nominal** — terima ≥ 29 USDT. Kurang → tawarkan tambah kekurangan atau
   refund manual sesuai kebijakan (catat di log).
5. **Cek di BscScan** — buka `https://bscscan.com/tx/<hash>`: status **Success**,
   konfirmasi ≥ 3, waktu transaksi ≤ 60 menit dari klaim (tx lama = curiga dipakai ulang).
6. **Cek duplikasi** — hash yang sama tidak boleh mengaktifkan dua akun/perpanjangan
   ganda. Simpan hash di log; tx yang sudah dipakai ditolak dengan sopan.
7. **Aktivasi** — set masa aktif +30 hari (menumpuk dari sisa masa aktif bila ada),
   lalu konfirmasi ke pengguna beserta tanggal berakhir.
8. **Catat** — isi log (bagian 5) pada hari yang sama.

## 3. Template balasan

### 3.1 Bukti diterima & sedang diverifikasi
> Terima kasih, bukti pembayaran sudah kami terima (tx: `0x…`).
> Verifikasi manual berjalan, target maksimal 1×24 jam pada jam kerja. Kami kabari
> lagi di chat ini begitu lisensi aktif. Tidak perlu mengirim ulang bukti.

### 3.2 Bukti kurang
> Terima kasih. Agar bisa kami verifikasi, mohon kirim:
> 1) **hash transaksi** (bukan hanya screenshot), 2) email Google yang dipakai login,
> 3) nominal & waktu kirim. Tanpa hash kami tidak bisa mencocokkan pembayaran.

### 3.3 Jaringan salah (TRC-20/ERC-20)
> Transaksi Anda terdeteksi di jaringan **TRC-20/ERC-20**, sedangkan pembayaran VIP
> memakai **USDT BEP-20 (BNB Smart Chain)**. Dana tidak masuk ke alamat kami.
> Silakan kirim ulang di jaringan BEP-20; jika ragu, tanyakan alamat resmi dari
> halaman billing sebelum mengirim.

### 3.4 Nominal kurang
> Pembayaran masuk **X USDT**, sedangkan paket VIP 30 hari adalah **29 USDT**.
> Pilihan: (a) tambah kekurangan Y USDT, atau (b) kami proses refund manual ke
> alamat pengirim (biaya jaringan ditanggung pengirim). Mohon pilih salah satu.

### 3.5 Tx sudah pernah dipakai
> Hash transaksi ini sudah tercatat untuk aktivasi lain pada `<tanggal>`, jadi tidak
> bisa dipakai lagi. Jika menurut Anda ini keliru, kirim screenshot riwayat dompet
> yang menampilkan tx tersebut beserta tanggalnya.

### 3.6 Aktivasi selesai
> ✅ VIP aktif sampai **<tanggal>**.
> Akses: terminal `xstarzganalysis.pages.dev` dan screener `/instrument/`.
> Silakan mulai dari tab Trader (entry selalu M5), dan baca FAQ bila ada pertanyaan
> soal login Google atau cara baca skor. Masukan bisa dikirim via Instagram
> @xstarzganalysis.

## 4. Kasus khusus

- **Kirim dua kali** (double send): verifikasi tx kedua secara terpisah; tawarkan
  perpanjangan 30 hari berikutnya atau refund manual — pilih satu, catat.
- **Akun berbeda membayar untuk akun lain**: butuh konfirmasi tertulis dari pemilik
  akun tujuan; aktivasi hanya ke email yang login.
- **Chargeback/klaim tidak pernah bayar**: bukti utama adalah tx di BscScan; jawab
  dengan tautan tx dan tanggal, tanpa membuka data pengguna lain.
- **Permintaan refund setelah aktif**: kebijakan tidak ada refund; jika ada keluhan
  teknis nyata (tidak bisa login, fitur mati), tawarkan perpanjangan kompensasi
  alih-alih refund.
- **Server/auth bermasalah** (`/api/health` menunjukkan DB/JWT missing): tunda
  aktivasi, beri tahu pengguna, jangan memungut pembayaran baru sampai pulih.

## 5. Log wajib (satu baris per pembayaran)

`tanggal | email akun | paket | nominal | jaringan | tx hash | status verifikasi | admin | masa aktif baru | catatan`

Simpan minimal 12 bulan. Log ini yang dipakai saat sengketa dan saat menghitung
konversi promosi.

## 6. Sebelum kampanye promosi

- [ ] Alamat BEP-20 di halaman billing sudah benar & diuji dengan tx kecil.
- [ ] FAQ publik memuat: login hanya Google, verifikasi manual 1×24 jam, screener VIP
      (teaser 3 baris untuk publik).
- [ ] Template di atas disimpan di catatan cepat (WhatsApp/Telegram/IG DM).
- [ ] Admin kedua ditunjuk untuk jam di luar 09.00–21.00 WIB.
- [ ] Log pembayaran dibuat dan diuji sekali dengan transaksi uji internal.
