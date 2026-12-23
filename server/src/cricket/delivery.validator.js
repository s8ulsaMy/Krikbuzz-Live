import {
  EXTRA_TYPES,
  MAX_OVERS_PER_INNINGS,
  MAX_WICKETS_PER_INNINGS,
  LEGAL_BALLS_PER_OVER,
  NO_BALL_ALLOWED_WICKET_TYPES,
  WIDE_ALLOWED_WICKET_TYPES,
  WICKET_TYPES,
} from './delivery.constants.js';

export function validateDelivery(delivery, inningsState = null) {
  if (!delivery || typeof delivery !== 'object') {
    throw new Error('Delivery must be an object');
  }

  const {
    batterRuns,
    extraRuns,
    totalRuns,
    extraType = null,
    isLegal,
    isWicket = false,
    wicketType = null,
    dismissedPlayerId = null,
    strikerId,
    nonStrikerId,
    bowlerId,
  } = delivery;

  if (!Number.isInteger(batterRuns) || batterRuns < 0) {
    throw new Error('batterRuns must be a non-negative integer');
  }
  if (!Number.isInteger(extraRuns) || extraRuns < 0) {
    throw new Error('extraRuns must be a non-negative integer');
  }
  if (!Number.isInteger(totalRuns) || totalRuns !== batterRuns + extraRuns) {
    throw new Error('totalRuns must equal batterRuns + extraRuns');
  }

  if (extraType !== null && !Object.values(EXTRA_TYPES).includes(extraType)) {
    throw new Error(`Invalid extraType: ${extraType}`);
  }

  const expectedLegal = extraType !== EXTRA_TYPES.WIDE && extraType !== EXTRA_TYPES.NO_BALL;
  if (isLegal !== expectedLegal) {
    throw new Error(`isLegal (${isLegal}) is inconsistent with extraType (${extraType})`);
  }

  if (extraType === EXTRA_TYPES.WIDE && batterRuns !== 0) {
    throw new Error('Wide deliveries cannot credit batterRuns');
  }

  if ((extraType === EXTRA_TYPES.BYE || extraType === EXTRA_TYPES.LEG_BYE) && batterRuns !== 0) {
    throw new Error('Bye and leg-bye deliveries cannot credit batterRuns');
  }

  if (!strikerId || !nonStrikerId || !bowlerId) {
    throw new Error('strikerId, nonStrikerId, and bowlerId are required');
  }
  if (strikerId === nonStrikerId) {
    throw new Error('strikerId and nonStrikerId must be distinct players');
  }

  if (isWicket) {
    if (!wicketType || !Object.values(WICKET_TYPES).includes(wicketType)) {
      throw new Error(`Invalid or missing wicketType: ${wicketType}`);
    }
    if (!dismissedPlayerId) {
      throw new Error('dismissedPlayerId is required when isWicket is true');
    }
    if (dismissedPlayerId !== strikerId && dismissedPlayerId !== nonStrikerId) {
      throw new Error('dismissedPlayerId must be either the current striker or non-striker');
    }
    if (wicketType !== WICKET_TYPES.RUN_OUT && dismissedPlayerId !== strikerId) {
      throw new Error(`Only RUN_OUT can dismiss the non-striker (got ${wicketType})`);
    }
    if (extraType === EXTRA_TYPES.NO_BALL && !NO_BALL_ALLOWED_WICKET_TYPES.has(wicketType)) {
      throw new Error(`Wicket type ${wicketType} is not allowed on a NO_BALL`);
    }
    if (extraType === EXTRA_TYPES.WIDE && !WIDE_ALLOWED_WICKET_TYPES.has(wicketType)) {
      throw new Error(`Wicket type ${wicketType} is not allowed on a WIDE`);
    }
  } else {
    if (wicketType !== null || dismissedPlayerId !== null) {
      throw new Error('wicketType and dismissedPlayerId must be null when isWicket is false');
    }
  }

  if (inningsState) {
    if (inningsState.wickets >= MAX_WICKETS_PER_INNINGS) {
      throw new Error('Innings already reached maximum 10 wickets');
    }
    const maxLegalBalls = MAX_OVERS_PER_INNINGS * LEGAL_BALLS_PER_OVER;
    if (inningsState.legalBalls >= maxLegalBalls) {
      throw new Error('Innings already reached maximum 20 overs');
    }
  }

  return true;
}
