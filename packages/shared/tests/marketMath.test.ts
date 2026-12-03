import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertValidTransition,
  calculateImpliedProbabilities,
  calculateProjectedPayout,
  determineUpDownOutcome,
  validateOraclePrice,
} from '../src/marketMath.js';

test('lifecycle state transitions enforce valid paths only', () => {
  assert.doesNotThrow(() => assertValidTransition('CREATED', 'OPEN'));
  assert.doesNotThrow(() => assertValidTransition('OPEN', 'LOCKED'));
  assert.doesNotThrow(() => assertValidTransition('LOCKED', 'RESOLVING'));
  assert.doesNotThrow(() => assertValidTransition('RESOLVING', 'RESOLVED'));
  assert.doesNotThrow(() => assertValidTransition('CANCELLED', 'REFUNDED'));

  assert.throws(() => assertValidTransition('OPEN', 'RESOLVED'));
  assert.throws(() => assertValidTransition('RESOLVED', 'OPEN'));
  assert.throws(() => assertValidTransition('REFUNDED', 'RESOLVED'));
  assert.throws(() => assertValidTransition('LOCKED', 'OPEN'));
});

test('implied probabilities and projected payouts are deterministic', () => {
  const empty = calculateImpliedProbabilities(0, 0);
  assert.equal(empty.upProbability, 50);
  assert.equal(empty.downProbability, 50);

  const probs = calculateImpliedProbabilities(600, 400);
  assert.equal(probs.upProbability, 60);
  assert.equal(probs.downProbability, 40);

  const proj = calculateProjectedPayout('UP', 200, 300, 500, 200);
  // Total = 1000, fee 2% = 20, distributable = 980, user share = 200/500 = 40% => 392
  assert.equal(proj.projectedPoolTotal, 1000);
  assert.equal(proj.projectedGrossPayout, 392);
  assert.equal(proj.projectedNetProfit, 192);
});

test('oracle validation rejects stale and overly wide confidence prices', () => {
  const nowMs = 1_700_000_000_000;
  const fresh = validateOraclePrice(185.4, 0.12, Math.floor(nowMs / 1000) - 5, nowMs, 30, 150);
  assert.equal(fresh.valid, true);

  const stale = validateOraclePrice(185.4, 0.12, Math.floor(nowMs / 1000) - 45, nowMs, 30, 150);
  assert.equal(stale.valid, false);

  const wideConf = validateOraclePrice(185.4, 5.0, Math.floor(nowMs / 1000) - 2, nowMs, 30, 150);
  assert.equal(wideConf.valid, false);
});

test('UP/DOWN deterministic outcome handles up, down, and exact tie', () => {
  assert.equal(determineUpDownOutcome(100, 100.01), 'UP');
  assert.equal(determineUpDownOutcome(100, 99.99), 'DOWN');
  assert.equal(determineUpDownOutcome(100, 100), 'TIE_REFUND');
});
