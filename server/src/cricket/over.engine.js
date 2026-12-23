import { LEGAL_BALLS_PER_OVER } from './delivery.constants.js';

export function applyDeliveryToOver({ over, delivery }) {
  const newTotalRuns = over.totalRuns + delivery.totalRuns;
  const newLegalBalls = over.legalBalls + (delivery.isLegal ? 1 : 0);

  if (newLegalBalls > LEGAL_BALLS_PER_OVER) {
    throw new Error('Over cannot exceed 6 legal balls');
  }

  const isOverCompleted = newLegalBalls === LEGAL_BALLS_PER_OVER;

  return {
    totalRuns: newTotalRuns,
    legalBalls: newLegalBalls,
    isOverCompleted,
    status: isOverCompleted ? 'COMPLETED' : 'IN_PROGRESS',
  };
}
