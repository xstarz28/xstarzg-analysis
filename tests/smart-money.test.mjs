import test from 'node:test';
import assert from 'node:assert/strict';

import { summarizeNetflow, onRequestGet } from '../functions/api/market/smart-money.js';

test('netflow 7d dipisah inflow dan outflow tanpa mengarang angka', () => {
  const payload = {
    data: [
      { token_symbol: 'WBTC', net_flow_7d_usd: 23000, chain: 'ethereum', token_sectors: ['Scaling & Connectivity'], trader_count: 12, market_cap_usd: 900000 },
      { token_symbol: 'GRASS', net_flow_7d_usd: 10000, chain: 'solana', token_sectors: ['Artificial Intelligence'], trader_count: 5, market_cap_usd: 120000 },
      { token_symbol: 'CYBER', net_flow_7d_usd: -21000, chain: 'ethereum', token_sectors: [], trader_count: 7, market_cap_usd: 40000 },
      { token_symbol: 'KMNO', net_flow_7d_usd: -2000, chain: 'solana', token_sectors: ['DeFi'], trader_count: 3, market_cap_usd: 30000 },
      { token_symbol: 'NOFLOW', net_flow_7d_usd: 0, chain: 'base', token_sectors: [] },
      { token_symbol: '', net_flow_7d_usd: 5000 },
      { token_symbol: 'BROKEN', net_flow_7d_usd: 'n/a' }
    ]
  };
  const s = summarizeNetflow(payload);
  assert.equal(s.ok, true);
  assert.deepEqual(s.inflow.map(r => r.symbol), ['WBTC', 'GRASS']);
  assert.deepEqual(s.outflow.map(r => r.symbol), ['CYBER', 'KMNO']);
  assert.equal(s.inflow[0].netflow7d, 23000);
  assert.equal(s.inflow[0].sector, 'Scaling & Connectivity');
  assert.equal(s.scanned, 5, 'baris tanpa simbol/angka dibuang; netflow 0 tetap terhitung');
  assert.equal(s.source, 'NANSEN');
});

test('respons kosong tidak dianggap sukses', () => {
  assert.equal(summarizeNetflow({ data: [] }).ok, false);
  assert.equal(summarizeNetflow(null).ok, false);
});

test('endpoint tidak memanggil Nansen tanpa kunci API', async () => {
  let called = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async () => { called++; throw new Error('should not fetch'); };
  try {
    const res = await onRequestGet({ env: {}, request: new Request('https://x/api/market/smart-money') });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, false);
    assert.equal(body.reason, 'not_connected');
    assert.equal(called, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test('panel smart money hanya dirender bila data tersedia (bukan angka contoh)', async () => {
  const fs = await import('node:fs');
  const app = fs.readFileSync('public/app.js', 'utf-8');
  assert.ok(app.includes("fetch('/api/market/smart-money'"));
  assert.ok(app.includes('function smartMoneyBlock()'));
  assert.ok(app.includes("if (!sm) return '';"), 'tanpa data tidak ada panel');
  assert.ok(app.includes('Sumber: Nansen'));
});
