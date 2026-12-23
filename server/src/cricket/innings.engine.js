import {
  LEGAL_BALLS_PER_OVER,
  MAX_OVERS_PER_INNINGS,
  MAX_WICKETS_PER_INNINGS,
} from './delivery.constants.js';
import { rotateStrike, shouldRotateStrike } from './cricket.utils.js';
import { selectNextBatter, selectNextBowler } from './player.engine.js';

export function applyDeliveryToInnings({
  innings,
  delivery,
  overCompleted,
  currentOverNumber,
  battingPlayers,
  bowlingPlayers,
}) {
  const newRuns = innings.runs + delivery.totalRuns;
  const newWickets = innings.wickets + (delivery.isWicket ? 1 : 0);
  const newLegalBalls = innings.legalBalls + (delivery.isLegal ? 1 : 0);

  const maxLegalBalls = MAX_OVERS_PER_INNINGS * LEGAL_BALLS_PER_OVER;
  const inningsCompleted =
    newWickets >= MAX_WICKETS_PER_INNINGS || newLegalBalls >= maxLegalBalls;

  let strikerId = innings.strikerId;
  let nonStrikerId = innings.nonStrikerId;
  let nextBatterOrder = innings.nextBatterOrder;
  let currentBowlerId = innings.currentBowlerId;

  if (delivery.isWicket && !inningsCompleted) {
    const replaced = selectNextBatter({
      battingPlayers,
      strikerId,
      nonStrikerId,
      dismissedPlayerId: delivery.dismissedPlayerId,
      nextBatterOrder,
    });
    strikerId = replaced.strikerId;
    nonStrikerId = replaced.nonStrikerId;
    nextBatterOrder = replaced.nextBatterOrder;
  } else if (shouldRotateStrike(delivery)) {
    const rotated = rotateStrike(strikerId, nonStrikerId);
    strikerId = rotated.strikerId;
    nonStrikerId = rotated.nonStrikerId;
  }

  if (overCompleted && !inningsCompleted) {
    const rotated = rotateStrike(strikerId, nonStrikerId);
    strikerId = rotated.strikerId;
    nonStrikerId = rotated.nonStrikerId;

    currentBowlerId = selectNextBowler({
      bowlingPlayers,
      previousBowlerId: innings.currentBowlerId,
      nextOverNumber: currentOverNumber + 1,
    });
  }

  return {
    runs: newRuns,
    wickets: newWickets,
    legalBalls: newLegalBalls,
    strikerId,
    nonStrikerId,
    nextBatterOrder,
    currentBowlerId,
    inningsCompleted,
    status: inningsCompleted ? 'COMPLETED' : 'IN_PROGRESS',
  };
}
