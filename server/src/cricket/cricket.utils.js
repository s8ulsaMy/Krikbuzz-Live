import { EXTRA_TYPES, LEGAL_BALLS_PER_OVER } from './delivery.constants.js';

export function formatOvers(legalBalls) {
  if (!Number.isInteger(legalBalls) || legalBalls < 0) {
    throw new Error('legalBalls must be a non-negative integer');
  }
  const completedOvers = Math.floor(legalBalls / LEGAL_BALLS_PER_OVER);
  const remainingBalls = legalBalls % LEGAL_BALLS_PER_OVER;
  return `${completedOvers}.${remainingBalls}`;
}

export function calculateRunRate(totalRuns, legalBalls) {
  if (!Number.isInteger(legalBalls) || legalBalls < 0) {
    throw new Error('legalBalls must be a non-negative integer');
  }
  if (legalBalls === 0) {
    return 0;
  }
  return Number(((totalRuns * LEGAL_BALLS_PER_OVER) / legalBalls).toFixed(2));
}

export function getCompletedRunsForStrikeRotation(delivery) {
  const { extraType, batterRuns = 0, extraRuns = 0 } = delivery;

  if (extraType === EXTRA_TYPES.WIDE) {
    return Math.max(0, extraRuns - 1);
  }
  if (extraType === EXTRA_TYPES.NO_BALL) {
    return batterRuns;
  }
  if (extraType === EXTRA_TYPES.BYE || extraType === EXTRA_TYPES.LEG_BYE) {
    return extraRuns;
  }
  if (extraType === EXTRA_TYPES.PENALTY) {
    return 0;
  }
  return batterRuns;
}

export function shouldRotateStrike(delivery) {
  const completedRuns = getCompletedRunsForStrikeRotation(delivery);
  return completedRuns % 2 === 1;
}

export function rotateStrike(strikerId, nonStrikerId) {
  return {
    strikerId: nonStrikerId,
    nonStrikerId: strikerId,
  };
}
