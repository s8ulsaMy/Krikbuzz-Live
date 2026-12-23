export const PREDICTION_BUCKETS = Object.freeze(['0-5', '6-10', '11+']);

export const BUCKET_TO_PRISMA = Object.freeze({
  '0-5': 'ZERO_TO_FIVE',
  '6-10': 'SIX_TO_TEN',
  '11+': 'ELEVEN_PLUS',
});

export const PRISMA_TO_BUCKET = Object.freeze({
  ZERO_TO_FIVE: '0-5',
  SIX_TO_TEN: '6-10',
  ELEVEN_PLUS: '11+',
});

export const BUCKET_INDEX = Object.freeze({
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
});

export const PREDICTION_POINTS = Object.freeze({
  EXACT: 10,
  ADJACENT: 3,
  MISS: 0,
});
