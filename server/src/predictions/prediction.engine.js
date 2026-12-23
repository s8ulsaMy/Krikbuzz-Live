import { BUCKET_INDEX, PREDICTION_POINTS } from './prediction.constants.js';

export function classifyRunsBucket(actualRuns) {
  if (!Number.isInteger(actualRuns) || actualRuns < 0) {
    throw new Error('actualRuns must be a non-negative integer');
  }
  if (actualRuns <= 5) return '0-5';
  if (actualRuns <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predictedBucket, actualRuns) {
  const predictedIdx = BUCKET_INDEX[predictedBucket];
  if (predictedIdx === undefined) {
    throw new Error(`Invalid prediction bucket: ${predictedBucket}`);
  }

  const actualBucket = classifyRunsBucket(actualRuns);
  const actualIdx = BUCKET_INDEX[actualBucket];
  const distance = Math.abs(predictedIdx - actualIdx);

  if (distance === 0) return PREDICTION_POINTS.EXACT;
  if (distance === 1) return PREDICTION_POINTS.ADJACENT;
  return PREDICTION_POINTS.MISS;
}

export function calculateOverRunsFromBalls(balls = []) {
  let sum = 0;
  for (const ball of balls) {
    sum += ball.totalRuns ?? 0;
  }
  return sum;
}
