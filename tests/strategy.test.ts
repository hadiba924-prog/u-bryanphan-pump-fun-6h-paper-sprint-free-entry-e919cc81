// Unit tests for the repo strategy's pure helpers and bot factory.
// Run with: node --test tests/strategy.test.ts
// (TDD: these were written first against the helper contracts, watched to fail, then made green.)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sellValueLamports, priceOf, exitDecision, createStrategy, DEFAULT_PARAMS } from '../strategy.ts';

describe('sellValueLamports', () => {
  it('returns 0 when selling nothing', () => {
    assert.equal(sellValueLamports(0n, 1000n, 1000n, 100n), 0n);
  });
  it('applies the 1.25% curve fee (95 bps protocol + 30 bps creator), rounded up', () => {
    // Sell 100 tokens from a pool with vq=1_000_000, vt=10_000, rq=1_000_000 (real reserve ample).
    // gross = vq * tokens / (vt + tokens) = 1_000_000 * 100 / 10_100 = 9_900 lamports.
    // fee = ceil(9_900 * 125 / 10_000) = ceil(123.75) = 124, net = 9_776.
    assert.equal(sellValueLamports(100n, 1_000_000n, 10_000n, 1_000_000n), 9_776n);
  });
  it('never returns more than the real quote reserve', () => {
    // Selling nearly the whole supply against a tiny real reserve: the gross is capped at rq.
    // q = min(9_999 * 1_000_000 / 19_999, 100) = 100; fee = ceil(100 * 125 / 10_000) = 2; net = 98.
    assert.equal(sellValueLamports(9_999n, 1_000_000n, 10_000n, 100n), 98n);
  });
});

describe('priceOf', () => {
  it('is the quote-over-token ratio', () => {
    assert.equal(priceOf(2_000n, 1_000n), 2);
    assert.equal(priceOf(0n, 1_000n), 0);
    assert.equal(priceOf(1_000n, 0n), 0);
  });
});

describe('exitDecision', () => {
  const p = { tp: 0.2, sl: 0.08, trailArm: 0.15, trail: 0.1, maxHold: 300, exitOnDevSell: true, fadeNet: -1e9 };
  const s = { value: 1.0, cost: 1.0, peak: 1.0, heldSlots: 5, devSold: false, netFlow: 0 };
  it('takes profit at +20%', () => {
    assert.equal(exitDecision({ ...s, value: 1.2, peak: 1.2 }, p), 'tp');
  });
  it('stops out at -8%', () => {
    assert.equal(exitDecision({ ...s, value: 0.92 }, p), 'sl');
  });
  it('holds inside the band', () => {
    assert.equal(exitDecision({ ...s, value: 1.05, peak: 1.05 }, p), 'hold-on');
  });
  it('trails after arming at +15%', () => {
    // Peak +20%, now back to +8%: trail is 10% below peak (1.20 -> 1.08), so 1.08 sells.
    assert.equal(exitDecision({ ...s, value: 1.08, peak: 1.2 }, p), 'trail');
    // Still above the trail line: hold.
    assert.equal(exitDecision({ ...s, value: 1.15, peak: 1.2 }, p), 'hold-on');
  });
  it('exits when the creator sells', () => {
    assert.equal(exitDecision({ ...s, devSold: true }, p), 'dev-sell');
  });
  it('exits at the hold limit', () => {
    assert.equal(exitDecision({ ...s, value: 1.05, peak: 1.05, heldSlots: 300 }, p), 'hold');
  });
});

describe('createStrategy', () => {
  it('builds a bot with the champion defaults', () => {
    const bot = createStrategy();
    assert.equal(typeof bot.onBatch, 'function');
    assert.equal(typeof bot.onDone, 'function');
    assert.equal(DEFAULT_PARAMS.minBuyers, 12);
    assert.equal(DEFAULT_PARAMS.maxAge, 6);
    assert.equal(DEFAULT_PARAMS.stakeSol, 0.3);
    assert.equal(DEFAULT_PARAMS.tp, 0.2);
    assert.equal(DEFAULT_PARAMS.sl, 0.08);
    assert.equal(DEFAULT_PARAMS.maxTopShare, 0.3);
    assert.equal(DEFAULT_PARAMS.maxDevBuySol, 1);
    assert.equal(DEFAULT_PARAMS.targetCoins, 22);
    assert.equal(DEFAULT_PARAMS.probeSol, 0.01);
  });
});
