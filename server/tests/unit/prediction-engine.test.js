import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateOverRunsFromBalls,
  classifyRunsBucket,
  scorePrediction,
} from '../../src/predictions/prediction.engine.js';

describe('Phase 6 Unit: Prediction Bucket & Scoring Engine', () => {
  it('classifies over run totals into exact buckets', () => {
    assert.equal(classifyRunsBucket(0), '0-5');
    assert.equal(classifyRunsBucket(5), '0-5');
    assert.equal(classifyRunsBucket(6), '6-10');
    assert.equal(classifyRunsBucket(10), '6-10');
    assert.equal(classifyRunsBucket(11), '11+');
    assert.equal(classifyRunsBucket(14), '11+');
  });

  it('scores all 9 predicted-vs-actual bucket combinations accurately', () => {
    const matrix = [
      ['0-5', 3, 10],
      ['0-5', 8, 3],
      ['0-5', 12, 0],
      ['6-10', 4, 3],
      ['6-10', 7, 10],
      ['6-10', 15, 3],
      ['11+', 2, 0],
      ['11+', 9, 3],
      ['11+', 11, 10],
    ];

    for (const [predicted, actualRuns, expectedPoints] of matrix) {
      assert.equal(
        scorePrediction(predicted, actualRuns),
        expectedPoints,
        `Expected ${expectedPoints} for predicted=${predicted}, actualRuns=${actualRuns}`
      );
    }
  });

  it('sums totalRuns across batter runs and all extra types', () => {
    const total = calculateOverRunsFromBalls([
      { totalRuns: 0 },
      { totalRuns: 1 },
      { totalRuns: 5 }, // no-ball + 4
      { totalRuns: 1 }, // wide
      { totalRuns: 2 }, // bye
      { totalRuns: 4 },
    ]);
    assert.equal(total, 13);
    assert.equal(classifyRunsBucket(total), '11+');
  });
});
