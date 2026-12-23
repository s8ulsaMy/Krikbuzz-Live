import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateDelivery } from '../../src/cricket/delivery.generator.js';
import { validateDelivery } from '../../src/cricket/delivery.validator.js';

function createSequenceRng(values) {
  let idx = 0;
  return () => {
    const val = values[idx % values.length];
    idx += 1;
    return val;
  };
}

describe('Deterministic Delivery Generator', () => {
  const baseParams = {
    strikerId: 'bat_1',
    nonStrikerId: 'bat_2',
    bowlerId: 'bowl_11',
  };

  it('generates valid dot, single, boundary, extra, and wicket deliveries deterministically', () => {
    // 0.0 -> DOT, 0.40 -> SINGLE, 0.80 -> FOUR, 0.88 -> SIX, 0.91 -> WIDE, 0.94 -> NO_BALL, 0.98 -> WICKET
    const samples = [
      [0.05, 0.1],
      [0.4, 0.1],
      [0.8, 0.1],
      [0.88, 0.1],
      [0.91, 0.1],
      [0.94, 0.6],
      [0.98, 0.2, 0.5],
    ];

    for (const seq of samples) {
      const delivery = generateDelivery({
        ...baseParams,
        rng: createSequenceRng(seq),
      });
      assert.equal(validateDelivery(delivery), true);
    }
  });

  it('produces varied valid deliveries over a deterministic pseudo-random stream', () => {
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const outcomes = new Set();
    for (let i = 0; i < 100; i += 1) {
      const d = generateDelivery({ ...baseParams, rng });
      assert.equal(validateDelivery(d), true);
      outcomes.add(`${d.extraType || 'LEGAL'}:${d.batterRuns}:${d.isWicket}`);
    }

    assert.ok(outcomes.size >= 5, 'Expected varied delivery outcomes');
  });
});
