#!/usr/bin/env node
/* Cap versi aset berbasis isi file.
   index.html memuat /app.js?v=... dan /styles.css?v=... . Selama versi itu tidak
   berubah, browser boleh menyimpan kedua file besar tersebut lama (immutable),
   sehingga kunjungan berulang tidak lagi menghabiskan kuota request Cloudflare.
   Skrip ini menghitung hash isi dan menulis ulang query versi pada index.html,
   jadi setiap perubahan app.js/styles.css otomatis menghasilkan URL baru. */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const indexPath = path.join(root, 'public/index.html');
const assets = ['public/app.js', 'public/styles.css'];

const hash = crypto.createHash('sha256');
for (const rel of assets) {
  hash.update(fs.readFileSync(path.join(root, rel)));
}
const version = hash.digest('hex').slice(0, 10);

let html = fs.readFileSync(indexPath, 'utf8');
const before = html;
html = html.replace(/(\/app\.js\?v=)[\w.-]+/g, `$1${version}`);
html = html.replace(/(\/styles\.css\?v=)[\w.-]+/g, `$1${version}`);
// Token versi untuk version-guard.js: perangkat yang masih memegang bundle lama
// melepas service worker & cache-nya sekali, lalu memuat ulang.
html = html.replace(/(<meta name="asset-version" content=")[^"]*(")/g, `$1${version}$2`);

if (html !== before) {
  fs.writeFileSync(indexPath, html);
  console.log(`[stamp] versi aset diperbarui → ${version}`);
} else {
  console.log(`[stamp] versi aset tetap → ${version}`);
}

/* Halaman screener memuat modulnya sendiri tanpa hash: HP yang sudah membuka
   halaman ini bisa terus memakai screener lama. Versi diturunkan dari isi file
   screener supaya setiap perubahan ikut mengganti URL-nya. */
const screenerPath = path.join(root, 'public/instrument/screener.js');
const scraperVersion = crypto.createHash('sha256')
  .update(fs.readFileSync(screenerPath))
  .digest('hex').slice(0, 10);
const screenerIndexPath = path.join(root, 'public/instrument/index.html');
let screenerHtml = fs.readFileSync(screenerIndexPath, 'utf8');
const screenerBefore = screenerHtml;
screenerHtml = screenerHtml.replace(/(\/instrument\/screener\.js\?v=)[\w.-]+/g, `$1${scraperVersion}`);
if (screenerHtml !== screenerBefore) {
  fs.writeFileSync(screenerIndexPath, screenerHtml);
  console.log(`[stamp] versi screener diperbarui → ${scraperVersion}`);
} else {
  console.log(`[stamp] versi screener tetap → ${scraperVersion}`);
}
