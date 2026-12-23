import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRunRate,
  computeScoreboardFromBalls,
  formatOvers,
  shouldRotateStrike,
} from '../../src/cricket/scoring.engine.js';
import { validateDelivery } from '../../src/cricket/delivery.validator.js';
import { applyDeliveryToInnings } from '../../src/cricket/innings.engine.js';
import { applyDeliveryToOver } from '../../src/cricket/over.engine.js';

const battingPlayers = Array.from({ length: 11 }, (_, i) => ({
  id: `bat_${i + 1}`,
  battingOrder: i + 1,
  role: i < 5 ? 'BATTER' : 'ALL_ROUNDER',
}));

const bowlingPlayers = Array.from({ length: 11 }, (_, i) => ({
  id: `bowl_${i + 1}`,
  battingOrder: i + 1,
  role: i >= 6 ? 'BOWLER' : 'BATTER',
}));

describe('Cricket Scoring & Innings Engine', () => {
  it('formats overs using integer arithmetic (47 legal balls -> 7.5)', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(47), '7.5');
    assert.equal(formatOvers(120), '20.0');
  });

  it('calculates run rate rounded to 2 decimals and handles 0 legal balls', () => {
    assert.equal(calculateRunRate(0, 0), 0);
    assert.equal(calculateRunRate(15, 12), 7.5);
    assert.equal(calculateRunRate(47, 36), 7.83);
  });

  it('computes scoreboard totals, extras, boundaries, and batting/bowling stats', () => {
    const balls = [
      { strikerId: 'bat_1', nonStrikerId: 'bat_2', bowlerId: 'bowl_11', batterRuns: 0, extraRuns: 0, totalRuns: 0, extraType: null, isLegal: true, isWicket: false },
      { strikerId: 'bat_1', nonStrikerId: 'bat_2', bowlerId: 'bowl_11', batterRuns: 1, extraRuns: 0, totalRuns: 1, extraType: null, isLegal: true, isWicket: false },
      { strikerId: 'bat_2', nonStrikerId: 'bat_1', bowlerId: 'bowl_11', batterRuns: 2, extraRuns: 0, totalRuns: 2, extraType: null, isLegal: true, isWicket: false },
      { strikerId: 'bat_2', nonStrikerId: 'bat_1', bowlerId: 'bowl_11', batterRuns: 3, extraRuns: 0, totalRuns: 3, extraType: null, isLegal: true, isWicket: false },
      { strikerId: 'bat_1', nonStrikerId: 'bat_2', bowlerId: 'bowl_11', batterRuns: 4, extraRuns: 0, totalRuns: 4, extraType: null, isLegal: true, isWicket: false },
      { strikerId: 'bat_1', nonStrikerId: 'bat_2', bowlerId: 'bowl_11', batterRuns: 6, extraRuns: 0, totalRuns: 6, extraType: null, isLegal: true, isWicket: false },
      { strikerId: 'bat_2', nonStrikerId: 'bat_1', bowlerId: 'bowl_10', batterRuns: 0, extraRuns: 1, totalRuns: 1, extraType: 'WIDE', isLegal: false, isWicket: false },
      { strikerId: 'bat_2', nonStrikerId: 'bat_1', bowlerId: 'bowl_10', batterRuns: 4, extraRuns: 1, totalRuns: 5, extraType: 'NO_BALL', isLegal: false, isWicket: false },
      { strikerId: 'bat_2', nonStrikerId: 'bat_1', bowlerId: 'bowl_10', batterRuns: 0, extraRuns: 2, totalRuns: 2, extraType: 'BYE', isLegal: true, isWicket: false },
      { strikerId: 'bat_2', nonStrikerId: 'bat_1', bowlerId: 'bowl_10', batterRuns: 0, extraRuns: 1, totalRuns: 1, extraType: 'LEG_BYE', isLegal: true, isWicket: false },
      { strikerId: 'bat_1', nonStrikerId: 'bat_2', bowlerId: 'bowl_10', batterRuns: 0, extraRuns: 0, totalRuns: 0, extraType: null, isLegal: true, isWicket: true, wicketType: 'BOWLED', dismissedPlayerId: 'bat_1' },
    ];

    const board = computeScoreboardFromBalls(balls);
    assert.equal(board.totalRuns, 25);
    assert.equal(board.totalWickets, 1);
    assert.equal(board.legalBalls, 9);
    assert.equal(board.overs, '1.3');
    assert.equal(board.runRate, 16.67);
    assert.equal(board.fours, 2);
    assert.equal(board.sixes, 1);
    assert.equal(board.boundaries, 3);
    assert.deepEqual(board.extras, {
      total: 5,
      wides: 1,
      noBalls: 1,
      byes: 2,
      legByes: 1,
      penalties: 0,
    });

    const bat1 = board.battingStats.find((b) => b.playerId === 'bat_1');
    assert.equal(bat1.runs, 11);
    assert.equal(bat1.isOut, true);
    assert.equal(bat1.wicketType, 'BOWLED');

    const bowl10 = board.bowlingStats.find((b) => b.playerId === 'bowl_10');
    assert.equal(bowl10.wickets, 1);
    assert.equal(bowl10.legalBalls, 3);
    assert.equal(bowl10.runsConceded, 6); // wide(1) + nb+4(5), excludes bye(2) and leg-bye(1)
  });

  it('handles strike rotation on odd runs, byes, and single end-of-over rotation', () => {
    assert.equal(shouldRotateStrike({ extraType: null, batterRuns: 1, extraRuns: 0 }), true);
    assert.equal(shouldRotateStrike({ extraType: null, batterRuns: 2, extraRuns: 0 }), false);
    assert.equal(shouldRotateStrike({ extraType: 'BYE', batterRuns: 0, extraRuns: 1 }), true);
    assert.equal(shouldRotateStrike({ extraType: 'WIDE', batterRuns: 0, extraRuns: 1 }), false);

    // On 6th legal ball with 1 run: run rotates strike once, over-end rotates back once -> net unchanged
    const res = applyDeliveryToInnings({
      innings: {
        runs: 10,
        wickets: 0,
        legalBalls: 5,
        strikerId: 'bat_1',
        nonStrikerId: 'bat_2',
        nextBatterOrder: 3,
        currentBowlerId: 'bowl_11',
      },
      delivery: {
        strikerId: 'bat_1',
        nonStrikerId: 'bat_2',
        bowlerId: 'bowl_11',
        batterRuns: 1,
        extraRuns: 0,
        totalRuns: 1,
        extraType: null,
        isLegal: true,
        isWicket: false,
      },
      overCompleted: true,
      currentOverNumber: 1,
      battingPlayers,
      bowlingPlayers,
    });

    assert.equal(res.strikerId, 'bat_1');
    assert.equal(res.nonStrikerId, 'bat_2');
    assert.notEqual(res.currentBowlerId, 'bowl_11');
  });

  it('replaces dismissed batter and completes innings at 10 wickets or 20 overs', () => {
    const wicketRes = applyDeliveryToInnings({
      innings: {
        runs: 20,
        wickets: 0,
        legalBalls: 2,
        strikerId: 'bat_1',
        nonStrikerId: 'bat_2',
        nextBatterOrder: 3,
        currentBowlerId: 'bowl_11',
      },
      delivery: {
        strikerId: 'bat_1',
        nonStrikerId: 'bat_2',
        bowlerId: 'bowl_11',
        batterRuns: 0,
        extraRuns: 0,
        totalRuns: 0,
        extraType: null,
        isLegal: true,
        isWicket: true,
        wicketType: 'CAUGHT',
        dismissedPlayerId: 'bat_1',
      },
      overCompleted: false,
      currentOverNumber: 1,
      battingPlayers,
      bowlingPlayers,
    });

    assert.equal(wicketRes.wickets, 1);
    assert.equal(wicketRes.strikerId, 'bat_3');
    assert.equal(wicketRes.nextBatterOrder, 4);
    assert.equal(wicketRes.inningsCompleted, false);

    // 10th wicket completes innings
    const allOut = applyDeliveryToInnings({
      innings: {
        runs: 100,
        wickets: 9,
        legalBalls: 60,
        strikerId: 'bat_10',
        nonStrikerId: 'bat_11',
        nextBatterOrder: 12,
        currentBowlerId: 'bowl_11',
      },
      delivery: {
        strikerId: 'bat_10',
        nonStrikerId: 'bat_11',
        bowlerId: 'bowl_11',
        batterRuns: 0,
        extraRuns: 0,
        totalRuns: 0,
        extraType: null,
        isLegal: true,
        isWicket: true,
        wicketType: 'BOWLED',
        dismissedPlayerId: 'bat_10',
      },
      overCompleted: false,
      currentOverNumber: 11,
      battingPlayers,
      bowlingPlayers,
    });
    assert.equal(allOut.inningsCompleted, true);
    assert.equal(allOut.status, 'COMPLETED');

    // 20th over completion (120th legal ball) completes innings
    const twentyOvers = applyDeliveryToInnings({
      innings: {
        runs: 160,
        wickets: 4,
        legalBalls: 119,
        strikerId: 'bat_5',
        nonStrikerId: 'bat_6',
        nextBatterOrder: 7,
        currentBowlerId: 'bowl_11',
      },
      delivery: {
        strikerId: 'bat_5',
        nonStrikerId: 'bat_6',
        bowlerId: 'bowl_11',
        batterRuns: 2,
        extraRuns: 0,
        totalRuns: 2,
        extraType: null,
        isLegal: true,
        isWicket: false,
      },
      overCompleted: true,
      currentOverNumber: 20,
      battingPlayers,
      bowlingPlayers,
    });
    assert.equal(twentyOvers.legalBalls, 120);
    assert.equal(twentyOvers.inningsCompleted, true);
  });

  it('rejects invalid deliveries and over overflow', () => {
    assert.throws(() =>
      validateDelivery({
        strikerId: 'bat_1',
        nonStrikerId: 'bat_2',
        bowlerId: 'bowl_11',
        batterRuns: 4,
        extraRuns: 0,
        totalRuns: 6,
        extraType: null,
        isLegal: true,
        isWicket: false,
      })
    );

    assert.throws(() =>
      validateDelivery({
        strikerId: 'bat_1',
        nonStrikerId: 'bat_2',
        bowlerId: 'bowl_11',
        batterRuns: 0,
        extraRuns: 1,
        totalRuns: 1,
        extraType: 'NO_BALL',
        isLegal: false,
        isWicket: true,
        wicketType: 'LBW',
        dismissedPlayerId: 'bat_1',
      })
    );

    assert.throws(() =>
      applyDeliveryToOver({
        over: { totalRuns: 6, legalBalls: 6 },
        delivery: { totalRuns: 1, isLegal: true },
      })
    );
  });
});
