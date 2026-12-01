/* Halaman legal (/legal/) — dua bahasa, memakai kunci bahasa yang sama dengan
   terminal (localStorage xstarzg_lang lewat /i18n/standalone.js).
   Isi di bawah adalah teks milik proyek sendiri (bukan input pengguna), jadi
   aman dirender sebagai HTML. */
(function () {
  'use strict';

  var CONTACT = {
    instagram: 'https://instagram.com/xstarzganalysis',
    // Kanal email resmi untuk tagihan, pengembalian dana, dan permintaan hapus data.
    // Ganti satu baris ini bila kelak memakai alamat khusus (mis. support@domain).
    email: 'sevenfoldarmy2822@gmail.com',
    terminal: '/'
  };

  var CONTENT = {
    id: {
      title: 'Syarat, Privasi & Risiko',
      subtitle: 'Baca sebelum berlangganan atau memakai sinyal',
      navTerminal: 'Terminal',
      navLegal: 'Legal',
      tocTerms: 'Syarat Layanan',
      tocPrivacy: 'Privasi',
      tocRefund: 'Pengembalian Dana',
      tocRisk: 'Risiko',
      tocContact: 'Kontak',
      termsTitle: '1. Syarat Layanan',
      updated: 'Terakhir diperbarui: 30 November 2026',
      privacyTitle: '2. Kebijakan Privasi',
      refundTitle: '3. Kebijakan Pengembalian Dana',
      riskTitle: '4. Pernyataan Risiko',
      contactTitle: '5. Kontak & Dukungan',
      docTitle: 'Catatan tentang dokumen ini',
      footer: 'Dengan memakai layanan ini, kamu menyatakan telah membaca halaman Syarat, Privasi, dan Risiko.',
      footerTerminal: 'terminal',
      footerScreener: 'screener',
      pageTitle: 'Syarat, Privasi & Risiko — XStarZG',
      terms: [
        '<p><strong>Layanan.</strong> XStarZG Analysis adalah alat bantu riset dan analisis teknis. Layanan menyediakan sinyal otomatis, screener multi-aset, monitor funding, kalkulator risiko, data fundamental, dan notifikasi. Layanan ini <strong>bukan</strong> manajer investasi, broker, penasihat keuangan berlisensi, atau pihak yang mengeksekusi order atas nama pengguna.</p>',
        '<p><strong>Akun.</strong> Sebagian fitur dapat dipakai tanpa akun. Login memakai akun Google. Kamu bertanggung jawab menjaga akses ke akun tersebut dan atas semua aktivitas yang terjadi di dalamnya. Satu akun untuk satu orang; berbagi akun, menjual ulang akses, atau membagikan tautan unduhan data secara massal tidak diizinkan.</p>',
        '<p><strong>Langganan VIP.</strong> Pembayaran dilakukan dengan USDT (BEP-20) ke alamat dompet resmi yang ditampilkan pada modal pembayaran dan endpoint faktur server. Verifikasi dilakukan on-chain melalui hash transaksi. Nominal, jaringan, dan alamat yang sah hanya yang tampil di dalam aplikasi; abaikan instruksi pembayaran dari pihak lain. Akses aktif setelah transaksi terkonfirmasi dan terverifikasi.</p>',
        '<div class="kv"><span>Harga</span><span>Ditampilkan pada modal pembayaran sebelum kamu membayar (USD, setara USDT)</span><span>Jaringan</span><span>BNB Smart Chain (BEP-20)</span><span>Masa aktif</span><span>Sesuai paket yang tertera saat pembelian</span></div>',
        '<p><strong>Penggunaan yang dilarang.</strong> Dilarang memakai layanan untuk manipulasi pasar, menyalin lalu menjual ulang sinyal sebagai produk sendiri, melakukan scraping otomatis massal, menyerang atau membebani infrastruktur, atau memakai layanan untuk kegiatan yang melanggar hukum di wilayahmu.</p>',
        '<p><strong>Perubahan layanan.</strong> Fitur dapat ditambah, diubah, atau dihentikan. Bila sebuah fitur berbayar dihentikan permanen, sisa masa aktif yang belum terpakai akan dikembalikan atau dialihkan ke fitur pengganti — lihat bagian Pengembalian Dana.</p>',
        '<p><strong>Batasan tanggung jawab.</strong> Layanan disediakan "sebagaimana adanya". Sepanjang diizinkan hukum, kami tidak bertanggung jawab atas kerugian trading, kehilangan keuntungan, atau kerugian tidak langsung lain yang timbul dari penggunaan layanan. Tanggung jawab maksimum kami atas klaim apa pun dibatasi pada biaya langganan yang kamu bayarkan dalam 3 (tiga) bulan terakhir.</p>',
        '<p><strong>Hukum yang berlaku.</strong> Syarat ini tunduk pada hukum Republik Indonesia. Sengketa diupayakan diselesaikan secara musyawarah terlebih dahulu.</p>'
      ],
      privacy: [
        '<p><strong>Yang kami simpan.</strong> Saat kamu login: alamat email, nama tampilan, dan ID akun Google yang diperlukan untuk mengenali akunmu. Saat memakai fitur: status langganan, riwayat verifikasi pembayaran (hash transaksi on-chain yang bersifat publik), preferensi bahasa, dan data buku risiko yang kamu simpan sendiri di browser.</p>',
        '<p><strong>Yang tidak kami minta.</strong> Kami tidak pernah meminta seed phrase, private key, password exchange, atau akses ke danamu. Siapa pun yang memintanya atas nama XStarZG adalah penipu.</p>',
        '<p><strong>Cookie & penyimpanan lokal.</strong> Kami memakai localStorage untuk bahasa, tema, dan buku risiko; cookie sesi untuk login. Tidak ada cookie iklan pihak ketiga.</p>',
        '<p><strong>Pihak ketiga.</strong> Data harga diambil dari penyedia publik (antara lain Yahoo Finance, Binance, GeckoTerminal, SEC EDGAR, dan sumber makro publik). Permintaan ke penyedia tersebut berasal dari server kami, bukan dari browsermu, kecuali feed DEX yang memang diambil langsung dari browsermu. Notifikasi dikirim lewat Telegram bila kamu menghubungkan bot.</p>',
        '<p><strong>Penyimpanan & keamanan.</strong> Data akun disimpan di basis data Cloudflare D1. Kata sandi tidak kami simpan karena login memakai Google. Akses dibatasi dan rahasia aplikasi disimpan sebagai secret, bukan di dalam kode.</p>',
        '<p><strong>Hakmu.</strong> Kamu dapat meminta salinan atau penghapusan data akun kapan saja melalui kontak di bawah. Penghapusan akun menghapus data akun dan status langganan; data pembayaran on-chain tidak dapat dihapus karena tercatat publik di blockchain.</p>',
        '<p><strong>Anak.</strong> Layanan ini untuk pengguna berusia 18 tahun ke atas.</p>'
      ],
      refund: [
        '<p><strong>Uji dulu sebelum bayar.</strong> Fitur utama dapat dicoba sebelum berlangganan. Karena akses digital langsung terbuka setelah pembayaran terverifikasi, pengembalian dana mengikuti ketentuan berikut.</p>',
        '<ul><li><strong>Dalam 3 hari</strong> sejak pembayaran terverifikasi dan pemakaian masih wajar (contoh: kamu baru membuka terminal beberapa kali), kamu dapat mengajukan pengembalian dana penuh tanpa alasan.</li><li><strong>Setelah 3 hari</strong> atau bila fitur VIP sudah dipakai secara intensif, dana tidak dapat dikembalikan, kecuali layanan gagal kami sediakan.</li><li><strong>Layanan tidak berfungsi.</strong> Bila akses VIP tidak aktif padahal transaksi sudah terkonfirmasi dan terverifikasi, kami perbaiki aksesnya atau kembalikan dana penuh.</li><li><strong>Penghentian permanen.</strong> Bila fitur berbayar dihentikan permanen, sisa masa aktif dikembalikan secara proporsional.</li></ul>',
        '<p><strong>Cara mengajukan.</strong> Hubungi kontak di bagian 5 dengan menyertakan hash transaksi dan tanggal pembayaran. Permintaan diproses maksimal 7 hari kerja. Pengembalian dikirim ke alamat dompet pengirim; biaya jaringan menjadi tanggungan pengirim kecuali kesalahan berasal dari kami.</p>',
        '<p><strong>Yang tidak dapat dikembalikan.</strong> Kerugian trading, kerugian akibat sinyal yang diikuti, atau biaya gas/transaksi yang kamu keluarkan sendiri di luar harga langganan.</p>'
      ],
      risk: [
        '<p><strong>Trading dapat menghabiskan seluruh modalmu.</strong> Sinyal, level, skor, dan analisis di layanan ini adalah keluaran model statistik atas data historis. Data historis tidak menjamin hasil di masa depan. Tidak ada jaminan profit, tidak ada tingkat akurasi yang dijanjikan, dan tidak ada strategi yang bebas risiko.</p>',
        '<p><strong>Sinyal sedang dalam validasi.</strong> Performa live ditampilkan apa adanya di halaman performa, termasuk bila hasilnya masih negatif atau sampelnya masih kecil. Selama statusnya masih <em>under validation</em>, perlakukan sinyal sebagai bahan riset, bukan instruksi trading.</p>',
        '<p><strong>Kualitas data.</strong> Harga dapat tertunda, terputus, atau berbeda antar penyedia. Bila pasar sedang buka tetapi data tertinggal, sistem menampilkan peringatan. Untuk instrumen yang pasarnya tutup, bar terakhir bisa berasal dari sesi sebelumnya.</p>',
        '<p><strong>Keputusan ada di tanganmu.</strong> Kamu bertanggung jawab penuh atas setiap order, ukuran posisi, dan risiko yang kamu ambil. Gunakan uang yang siap kamu risikokan, batasi risiko per posisi, dan jangan memakai uang pinjaman.</p>',
        '<p><strong>Bukan nasihat keuangan.</strong> Seluruh isi layanan bersifat informasi dan edukasi. Untuk keputusan besar, konsultasikan dengan penasihat keuangan berlisensi di wilayahmu.</p>'
      ],
      contact: [
        '<p>Dukungan, pertanyaan tagihan, dan permintaan penghapusan data dilayani lewat email resmi (balasan maksimal 2 hari kerja) atau DM Instagram:</p>',
        '<div class="kv"><span>Email</span><span><a href="mailto:' + CONTACT.email + '?subject=XStarZG%20Support">' + CONTACT.email + '</a> (tagihan, refund, hapus data)</span><span>Instagram</span><span><a href="' + CONTACT.instagram + '" target="_blank" rel="noopener">@xstarzganalysis</a> (DM cepat)</span><span>Terminal</span><span><a href="/">xstarzganalysis.pages.dev</a></span><span>Waktu respons</span><span>Maksimal 2 hari kerja</span></div>',
        '<p>Sertakan bukti pembayaran (hash transaksi) bila pertanyaanmu menyangkut langganan. Jangan pernah mengirim seed phrase atau private key kepada siapa pun, termasuk kepada kami.</p>'
      ],
      note: [
        '<p>Dokumen ini disusun sebagai standar layanan digital berlangganan dan ditulis agar mudah dibaca, bukan hasil tinjauan penasihat hukum. Sebelum promosi besar-besaran atau penjualan dalam skala luas, mintalah peninjauan oleh penasihat hukum di wilayahmu — terutama untuk kewajiban pajak, perlindungan konsumen, dan aturan pembayaran aset kripto.</p>'
      ]
    },
    en: {
      title: 'Terms, Privacy & Risk',
      subtitle: 'Read before subscribing or using signals',
      navTerminal: 'Terminal',
      navLegal: 'Legal',
      tocTerms: 'Terms of Service',
      tocPrivacy: 'Privacy',
      tocRefund: 'Refunds',
      tocRisk: 'Risk',
      tocContact: 'Contact',
      termsTitle: '1. Terms of Service',
      updated: 'Last updated: 30 November 2026',
      privacyTitle: '2. Privacy Policy',
      refundTitle: '3. Refund Policy',
      riskTitle: '4. Risk Disclosure',
      contactTitle: '5. Contact & Support',
      docTitle: 'A note about this document',
      footer: 'By using this service you confirm that you have read the Terms, Privacy and Risk sections.',
      footerTerminal: 'terminal',
      footerScreener: 'screener',
      pageTitle: 'Terms, Privacy & Risk — XStarZG',
      terms: [
        '<p><strong>The service.</strong> XStarZG Analysis is a research and technical analysis tool. It provides automated signals, a multi-asset screener, funding monitoring, risk calculators, fundamental data and notifications. It is <strong>not</strong> an investment manager, broker, licensed financial adviser, or a party that places orders on your behalf.</p>',
        '<p><strong>Accounts.</strong> Some features work without an account. Sign-in uses Google. You are responsible for keeping that account secure and for all activity under it. One account per person; sharing accounts, reselling access, or redistributing data in bulk is not allowed.</p>',
        '<p><strong>VIP subscription.</strong> Payment is made in USDT (BEP-20) to the official wallet address shown in the payment modal and in the server invoice endpoint. Verification happens on-chain via the transaction hash. Only the amount, network and address shown inside the app are valid; ignore payment instructions from anyone else.</p>',
        '<div class="kv"><span>Price</span><span>Shown in the payment modal before you pay (USD, USDT equivalent)</span><span>Network</span><span>BNB Smart Chain (BEP-20)</span><span>Duration</span><span>As stated for the package you purchase</span></div>',
        '<p><strong>Prohibited use.</strong> You may not use the service for market manipulation, to resell signals as your own product, for bulk automated scraping, to attack or overload the infrastructure, or for anything unlawful in your jurisdiction.</p>',
        '<p><strong>Changes.</strong> Features may be added, changed or discontinued. If a paid feature is permanently discontinued, unused time is refunded or migrated to a replacement feature — see the Refund Policy.</p>',
        '<p><strong>Limitation of liability.</strong> The service is provided "as is". To the extent permitted by law, we are not liable for trading losses, lost profits or other indirect losses arising from use of the service. Our maximum liability for any claim is limited to the subscription fees you paid in the last 3 (three) months.</p>',
        '<p><strong>Governing law.</strong> These terms are governed by the laws of the Republic of Indonesia. Disputes will first be pursued amicably.</p>'
      ],
      privacy: [
        '<p><strong>What we store.</strong> On sign-in: email address, display name and the Google account ID needed to identify you. On use: subscription status, payment verification history (public on-chain transaction hashes), language preference, and any risk book you save in your own browser.</p>',
        '<p><strong>What we never ask for.</strong> We never ask for seed phrases, private keys, exchange passwords or access to your funds. Anyone requesting them on behalf of XStarZG is a scammer.</p>',
        '<p><strong>Cookies & local storage.</strong> We use localStorage for language, theme and the risk book; a session cookie for sign-in. No third-party advertising cookies.</p>',
        '<p><strong>Third parties.</strong> Price data comes from public providers (including Yahoo Finance, Binance, GeckoTerminal, SEC EDGAR and public macro sources). Requests to those providers originate from our servers, not your browser, except DEX feeds which are fetched directly from your browser. Notifications are delivered via Telegram if you connect the bot.</p>',
        '<p><strong>Storage & security.</strong> Account data is stored in Cloudflare D1. We do not store passwords because sign-in uses Google. Access is restricted and application secrets are held as secrets, never in code.</p>',
        '<p><strong>Your rights.</strong> You may request a copy or deletion of your account data at any time via the contact below. Deletion removes account data and subscription status; on-chain payment records cannot be deleted because they are public on the blockchain.</p>',
        '<p><strong>Children.</strong> This service is for users aged 18 and over.</p>'
      ],
      refund: [
        '<p><strong>Try before you pay.</strong> Core features can be tried before subscribing. Because digital access opens immediately after verified payment, refunds follow the rules below.</p>',
        '<ul><li><strong>Within 3 days</strong> of verified payment with reasonable use (for example, you only opened the terminal a few times), you may request a full refund without giving a reason.</li><li><strong>After 3 days</strong> or where VIP features have been used intensively, payments are non-refundable unless we failed to provide the service.</li><li><strong>Service not working.</strong> If VIP access is not active although the transaction is confirmed and verified, we fix access or refund in full.</li><li><strong>Permanent discontinuation.</strong> If a paid feature is permanently discontinued, remaining time is refunded pro rata.</li></ul>',
        '<p><strong>How to request.</strong> Contact us via section 5 with the transaction hash and payment date. Requests are handled within 7 business days. Refunds are sent to the sending wallet; network fees are borne by the sender unless the error was ours.</p>',
        '<p><strong>Not refundable.</strong> Trading losses, losses from following signals, or gas/transaction fees you paid outside the subscription price.</p>'
      ],
      risk: [
        '<p><strong>Trading can wipe out your capital.</strong> Signals, levels, scores and analysis here are outputs of statistical models over historical data. Historical data does not guarantee future results. There is no guaranteed profit, no promised accuracy rate, and no risk-free strategy.</p>',
        '<p><strong>Signals are under validation.</strong> Live performance is shown as it is on the performance page, including while results are still negative or the sample is small. While the status is <em>under validation</em>, treat signals as research material, not trading instructions.</p>',
        '<p><strong>Data quality.</strong> Prices can be delayed, interrupted, or differ between providers. When a market is open but data lags, the system shows a warning. For instruments whose market is closed, the last bar may come from the previous session.</p>',
        '<p><strong>The decision is yours.</strong> You are fully responsible for every order, position size and risk you take. Use money you can afford to risk, cap risk per position, and never trade with borrowed money.</p>',
        '<p><strong>Not financial advice.</strong> All content is informational and educational. For major decisions, consult a licensed financial adviser in your jurisdiction.</p>'
      ],
      contact: [
        '<p>Support, billing questions and data deletion requests are handled by email (reply within 2 business days) or Instagram DM:</p>',
        '<div class="kv"><span>Email</span><span><a href="mailto:' + CONTACT.email + '?subject=XStarZG%20Support">' + CONTACT.email + '</a> (billing, refunds, data deletion)</span><span>Instagram</span><span><a href="' + CONTACT.instagram + '" target="_blank" rel="noopener">@xstarzganalysis</a> (fast DM)</span><span>Terminal</span><span><a href="/">xstarzganalysis.pages.dev</a></span><span>Response time</span><span>Within 2 business days</span></div>',
        '<p>Include proof of payment (transaction hash) for subscription questions. Never send a seed phrase or private key to anyone, including us.</p>'
      ],
      note: [
        '<p>This document is written as a clear baseline for a digital subscription service; it has not been reviewed by a lawyer. Before a large promotional push or wide-scale sales, have it reviewed by a legal adviser in your jurisdiction — especially for tax, consumer protection and crypto payment rules.</p>'
      ]
    }
  };

  function mount() {
    var i18n = window.XSZI18N;
    var lang = i18n && i18n.lang === 'en' ? 'en' : 'id';
    var dict = CONTENT[lang] || CONTENT.id;

    document.title = dict.pageTitle;
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < nodes.length; i++) {
      var key = nodes[i].getAttribute('data-i18n');
      if (dict[key]) nodes[i].textContent = dict[key];
    }
    ['terms', 'privacy', 'refund', 'risk', 'contact', 'note'].forEach(function (key) {
      var el = document.getElementById('legal-' + key);
      if (el) el.innerHTML = (dict[key] || []).join('');
    });
    var select = document.querySelector('[data-lang-select]');
    if (select) select.value = lang;
  }

  mount();
  if (window.XSZI18N && window.XSZI18N.onChange) window.XSZI18N.onChange(mount);
})();
