import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { processInstrumentAnalysis } from '../scripts/market-sentinel.mjs';

const ROOT = process.cwd();
function makeCandles() {
  const out = [];
  for (let i = 0; i < 60; i++) {
    out.push({ time: 1000 + i * 300, open: 100, high: 101, low: 99, close: 100.5, volume: 500 });
  }
  return out;
}
function analysis(over = {}) {
  return {
    direction: 'LONG',
    confluenceScore: 88,
    signalEligible: true,
    signalTier: 'ELITE',
    atr: 0.5,
    regime: 'Bullish Institutional Flow',
    anchorClosedTime: 1000 + 59 * 300,
    topDown: { isAligned: true, execBias: 'BULLISH', execConfirmed: true },
    /* Entry dekat harga live (100,5): setup yang sudah berjalan >0,5R kini
       ditahan gerbang entry telat, jadi fixture ini menguji gerbang sinyal,
       bukan keterlambatan. */
    levels: { entry: 100.2, sl: 99.2, tp1: 101.5, tp2: 102.5 },
    ...over
  };
}

test('feed estimasi/tidak terverifikasi tidak pernah diumumkan walau dua putaran', async () => {
  const cache = { notified: {}, slPlusLocks: {} };
  const messages = [];
  const sendFn = async (m) => { messages.push(m); };
  for (let i = 0; i < 3; i++) {
    await processInstrumentAnalysis({
      inst: { sym: 'EUR/GBP', tf: 'M5', type: 'forex', hz: 'scalping' },
      candles: makeCandles(),
      a: analysis({ feedUnverified: true }),
      cache, sendFn, minScore: 78
    });
  }
  assert.equal(messages.length, 0, 'skor 88 dari feed estimasi tidak boleh menjadi sinyal');
});

test('sinyal wajib lolos dua putaran: putaran pertama hanya kandidat', async () => {
  const cache = { notified: {}, slPlusLocks: {} };
  const messages = [];
  const sendFn = async (m) => { messages.push(m); };
  const args = {
    inst: { sym: 'EUR/USD', tf: 'M5', type: 'forex', hz: 'scalping' },
    candles: makeCandles(),
    a: analysis(),
    cache, sendFn, minScore: 78
  };
  await processInstrumentAnalysis(args);
  assert.equal(messages.length, 0, 'putaran pertama tidak boleh mengirim');
  await processInstrumentAnalysis(args);
  assert.equal(messages.length, 1, 'putaran kedua menerbitkan satu sinyal');
});

test('cooldown 4 jam per pasangan mencegah sinyal berulang dengan entry berbeda', async () => {
  const cache = { notified: {}, slPlusLocks: {} };
  const messages = [];
  const sendFn = async (m) => { messages.push(m); };
  const inst = { sym: 'GBP/JPY', tf: 'M5', type: 'forex', hz: 'scalping' };
  const base = {
    inst, candles: makeCandles(), cache, sendFn, minScore: 78
  };
  await processInstrumentAnalysis({ ...base, a: analysis({ anchorClosedTime: 5000 }) });
  await processInstrumentAnalysis({ ...base, a: analysis({ anchorClosedTime: 5000 }) });
  assert.equal(messages.length, 1, 'setup pertama terbit setelah dua putaran');

  // Entry & anchor baru pada pasangan yang sama — dulu ini menjadi pesan ke-2/3/4.
  cache.slPlusLocks = {};
  cache.notified = {};
  const fresh = analysis({ anchorClosedTime: 9999, levels: { entry: 100.4, sl: 99.4, tp1: 101.4, tp2: 102.4 } });
  await processInstrumentAnalysis({ ...base, a: fresh });
  await processInstrumentAnalysis({ ...base, a: fresh });
  assert.equal(messages.length, 1, 'cooldown 4 jam menahan sinyal kedua untuk pasangan yang sama');
});

test('klien Telegram hanya boleh mengumumkan sinyal resmi M5 yang sudah terkunci', () => {
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  assert.ok(app.includes('GERBANG SINYAL RESMI'), 'klien harus punya gerbang sinyal resmi');
  assert.ok(app.includes('if (a.signalEligible !== true) return;'));
  assert.ok(app.includes('if (a.topDown.execConfirmed !== true) return;'));
  assert.ok(app.includes("if (String(tf).toUpperCase() !== 'M5') return;"));
  assert.ok(app.includes("if (!(a.lockedSignal && a.lockedSignal.status === 'ACTIVE')) return;"));
});

test('screener menandai READY yang gugur, bukan menghilang diam-diam', () => {
  const scr = fs.readFileSync(path.join(ROOT, 'public/instrument/screener.js'), 'utf8');
  assert.ok(scr.includes('m5Lost'), 'jejak READY gugur harus disimpan');
  assert.ok(scr.includes('READY gugur'), 'UI harus menyebut READY yang gugur');
  assert.ok(scr.includes('dibatalkan'), 'UI harus menyatakan level dibatalkan');
});

test('alarm harga memicu analisis ulang tanpa refresh', () => {
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  assert.ok(app.includes('rerunAnalysis'), 'paFire harus menjalankan ulang analisis');
  assert.ok(app.includes('Analisis ulang'), 'pengguna harus diberi tahu analisis dijalankan ulang');
});
