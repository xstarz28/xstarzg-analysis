#!/usr/bin/env node
/* ============================================================================
   build-macro.mjs — tulis public/data/macro.json dari Yahoo Finance.
   Dijalankan di GitHub Actions (IP-nya tidak diblokir Yahoo seperti Cloudflare),
   lalu halaman membaca file statis ini. Endpoint /api/macro/regime tetap ada
   sebagai cadangan live.
   ========================================================================== */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { computeMacro } from '../functions/lib/macro-regime.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'public/data/macro.json');

async function main() {
  const data = await computeMacro();
  if (!data) {
    console.error('[macro] GAGAL: Yahoo tidak mengembalikan cukup data (indeks/emas/minyak). File lama dibiarkan.');
    process.exit(1);
  }
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, `${JSON.stringify({ ...data, generatedAt: new Date().toISOString() }, null, 2)}\n`, 'utf8');
  console.log(`[macro] ${data.regime} • growth ${data.growth} • inflasi ${data.inflation} • USD ${data.usdBias} • risk ${data.riskAppetite}` +
    (data.missing && data.missing.length ? ` • sumber gagal: ${data.missing.join(', ')}` : ''));
}

main().catch((error) => {
  console.error('[macro] GAGAL:', error.stack || error.message);
  process.exit(1);
});
