#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { alertUpcomingNews } from './market-sentinel.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_FILE = path.resolve(__dirname, '../.sentinel-cache.json');

function loadCache() {
  try {
    if (fs.existsSync(CACHE_FILE)) return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch (e) {}
  return { newsNotified: {}, newsCacheVersion: 0 };
}
function saveCache(cache) {
  try { fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf8'); } catch (e) {}
}

const cache = loadCache();
try {
  const n = await alertUpcomingNews(cache);
  console.log('[news-alert] ' + n + ' pengingat news dikirim.');
} catch (e) {
  console.log('[news-alert] gagal: ' + String((e && e.message) || e).slice(0, 200));
}
saveCache(cache);
process.exit(0);
