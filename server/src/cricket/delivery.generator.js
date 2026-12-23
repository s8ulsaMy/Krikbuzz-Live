import { EXTRA_TYPES, WICKET_TYPES } from './delivery.constants.js';

const WEIGHTED_OUTCOMES = [
  { weight: 32, kind: 'DOT' },
  { weight: 30, kind: 'SINGLE' },
  { weight: 10, kind: 'DOUBLE' },
  { weight: 2, kind: 'TRIPLE' },
  { weight: 11, kind: 'FOUR' },
  { weight: 5, kind: 'SIX' },
  { weight: 3, kind: 'WIDE' },
  { weight: 2, kind: 'NO_BALL' },
  { weight: 1, kind: 'BYE' },
  { weight: 1, kind: 'LEG_BYE' },
  { weight: 3, kind: 'WICKET' },
];

const TOTAL_WEIGHT = WEIGHTED_OUTCOMES.reduce((sum, item) => sum + item.weight, 0);

const LEGAL_WICKET_POOL = [
  WICKET_TYPES.CAUGHT,
  WICKET_TYPES.BOWLED,
  WICKET_TYPES.LBW,
  WICKET_TYPES.CAUGHT_AND_BOWLED,
  WICKET_TYPES.RUN_OUT,
  WICKET_TYPES.STUMPED,
  WICKET_TYPES.HIT_WICKET,
];

function pickWeightedOutcome(roll) {
  const scaled = roll * TOTAL_WEIGHT;
  let cumulative = 0;
  for (const item of WEIGHTED_OUTCOMES) {
    cumulative += item.weight;
    if (scaled < cumulative) {
      return item.kind;
    }
  }
  return 'DOT';
}

export function generateDelivery({
  rng = Math.random,
  strikerId,
  nonStrikerId,
  bowlerId,
}) {
  if (typeof rng !== 'function') {
    throw new Error('rng must be a function');
  }
  if (!strikerId || !nonStrikerId || !bowlerId) {
    throw new Error('strikerId, nonStrikerId, and bowlerId are required');
  }

  const outcome = pickWeightedOutcome(rng());
  const secondary = rng();

  const base = {
    strikerId,
    nonStrikerId,
    bowlerId,
    batterRuns: 0,
    extraRuns: 0,
    totalRuns: 0,
    extraType: null,
    isLegal: true,
    isWicket: false,
    wicketType: null,
    dismissedPlayerId: null,
  };

  switch (outcome) {
    case 'DOT':
      return base;
    case 'SINGLE':
      return { ...base, batterRuns: 1, totalRuns: 1 };
    case 'DOUBLE':
      return { ...base, batterRuns: 2, totalRuns: 2 };
    case 'TRIPLE':
      return { ...base, batterRuns: 3, totalRuns: 3 };
    case 'FOUR':
      return { ...base, batterRuns: 4, totalRuns: 4 };
    case 'SIX':
      return { ...base, batterRuns: 6, totalRuns: 6 };
    case 'WIDE': {
      const extraRuns = secondary < 0.85 ? 1 : 2;
      return {
        ...base,
        extraRuns,
        totalRuns: extraRuns,
        extraType: EXTRA_TYPES.WIDE,
        isLegal: false,
      };
    }
    case 'NO_BALL': {
      const batterRuns = secondary < 0.5 ? 0 : secondary < 0.85 ? 1 : 4;
      const extraRuns = 1;
      return {
        ...base,
        batterRuns,
        extraRuns,
        totalRuns: batterRuns + extraRuns,
        extraType: EXTRA_TYPES.NO_BALL,
        isLegal: false,
      };
    }
    case 'BYE': {
      const extraRuns = secondary < 0.75 ? 1 : 2;
      return {
        ...base,
        extraRuns,
        totalRuns: extraRuns,
        extraType: EXTRA_TYPES.BYE,
        isLegal: true,
      };
    }
    case 'LEG_BYE': {
      const extraRuns = secondary < 0.75 ? 1 : 2;
      return {
        ...base,
        extraRuns,
        totalRuns: extraRuns,
        extraType: EXTRA_TYPES.LEG_BYE,
        isLegal: true,
      };
    }
    case 'WICKET': {
      const idx = Math.min(
        LEGAL_WICKET_POOL.length - 1,
        Math.floor(secondary * LEGAL_WICKET_POOL.length)
      );
      const wicketType = LEGAL_WICKET_POOL[idx];
      const dismissedPlayerId =
        wicketType === WICKET_TYPES.RUN_OUT && rng() >= 0.7 ? nonStrikerId : strikerId;

      return {
        ...base,
        isWicket: true,
        wicketType,
        dismissedPlayerId,
      };
    }
    default:
      return base;
  }
}
