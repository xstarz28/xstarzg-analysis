import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDoctrine } from '../public/js/shared/trading-doctrine.js';

/* Doktrin harus menilai RENCANA EXIT bertingkat (TP1 1:1, TP2 1:2, TP3 1:3),
   bukan hanya TP1. Sebelumnya TP1 yang dikunci engine tepat 1R selalu memicu
   RISK_REWARD_TOO_LOW, sehingga sinyal matang tidak pernah terbit ke jurnal
   maupun Telegram. */
function plan(overrides = {}) {
  const base = {
    direction: 'LONG',
    signalEligible: true,
    timeframe: 'M5',
    manualSelection: true,
    topDown: {
      macroBias: 'BULLISH',
      structBias: 'BULLISH',
      execBias: 'BULLISH',
      isAligned: true,
      alignmentStatus: 'ALIGNED_BULLISH'
    },
    levels: { entry: 100, sl: 99, tp1: 101, tp2: 102, tp3: 103 },
    indicators: { rsi: 55 },
    gateReasons: [],
    masterProfile: { riskPct: 1 }
  };
  return Object.assign(base, overrides);
}

test('rencana 1:1 / 1:2 / 1:3 lolos pilar risiko dan doktrin', () => {
  const d = evaluateDoctrine({ analysis: plan() });
  assert.equal(d.blockers.includes('RISK_REWARD_TOO_LOW'), false);
  assert.equal(d.verdict, 'PASS');
  assert.equal(d.rr, 2);
  assert.equal(d.rrTp1, 1);
});

test('runner yang mentok di 1:1.2 tetap dicatat sebagai blocker', () => {
  const d = evaluateDoctrine({
    analysis: plan({ levels: { entry: 100, sl: 99, tp1: 101, tp2: 101.2, tp3: 101.3 } })
  });
  assert.equal(d.blockers.includes('RISK_REWARD_TOO_LOW'), true);
  assert.equal(d.integrity < 100, true);
});

test('payload lama tanpa TP2/TP3 tetap dinilai dari TP1 seperti sebelumnya', () => {
  const d = evaluateDoctrine({ analysis: plan({ levels: { entry: 100, sl: 99, tp1: 102 } }) });
  assert.equal(d.blockers.includes('RISK_REWARD_TOO_LOW'), false);
  assert.equal(d.rr, 2);
});

test('SHORT memakai TP2 di bawah entry sebagai target runner', () => {
  const d = evaluateDoctrine({
    analysis: plan({
      direction: 'SHORT',
      topDown: {
        macroBias: 'BEARISH',
        structBias: 'BEARISH',
        execBias: 'BEARISH',
        isAligned: true,
        alignmentStatus: 'ALIGNED_BEARISH'
      },
      levels: { entry: 100, sl: 101, tp1: 99, tp2: 98, tp3: 97 }
    })
  });
  assert.equal(d.blockers.includes('RISK_REWARD_TOO_LOW'), false);
  assert.equal(d.rr, 2);
});
