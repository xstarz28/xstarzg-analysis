#!/usr/bin/env node
/* ============================================================================
   PEMBUAT KUNCI VAPID UNTUK WEB PUSH
   ----------------------------------------------------------------------------
   Jalankan di komputer Anda sendiri, bukan di repo:

       node scripts/generate-vapid-keys.mjs

   Skrip ini HANYA mencetak kunci ke layar dan tidak menulis berkas apa pun,
   supaya kunci privat tidak pernah masuk ke repository atau riwayat commit.

   Lalu simpan:
     • VAPID_PUBLIC_KEY  -> Cloudflare Pages → Settings → Environment variables
                            (production & preview) DAN GitHub → Settings → Secrets
     • VAPID_PRIVATE_KEY -> HANYA GitHub → Settings → Secrets
     • VAPID_SUBJECT     -> GitHub Secrets, isi: mailto:email-anda@domain
   ========================================================================== */

import crypto from 'node:crypto';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

const pubJwk = publicKey.export({ format: 'jwk' });
const privJwk = privateKey.export({ format: 'jwk' });

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

// Kunci publik Web Push = titik EC tidak terkompresi: 0x04 || X || Y
const raw = Buffer.concat([
  Buffer.from([4]),
  Buffer.from(pubJwk.x, 'base64url'),
  Buffer.from(pubJwk.y, 'base64url')
]);

const publicKeyB64 = b64url(raw);
const privateKeyB64 = b64url(Buffer.from(privJwk.d, 'base64url'));

console.log('\n=== VAPID KEYS (jangan dibagikan, jangan di-commit) ===\n');
console.log('VAPID_PUBLIC_KEY=' + publicKeyB64);
console.log('VAPID_PRIVATE_KEY=' + privateKeyB64);
console.log('VAPID_SUBJECT=mailto:alamat-email-anda\n');
console.log('Simpan kunci publik di Cloudflare Pages (Environment variables) dan GitHub Secrets.');
console.log('Kunci privat HANYA di GitHub Secrets. Kunci publik juga aman ditampilkan di browser.\n');
