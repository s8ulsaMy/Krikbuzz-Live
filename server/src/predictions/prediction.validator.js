import { z } from 'zod';
import { PREDICTION_BUCKETS } from './prediction.constants.js';

export const createPredictionSchema = z
  .object({
    innings: z
      .number({ required_error: 'innings is required' })
      .int('innings must be an integer')
      .min(1, 'innings must be a positive integer'),
    over: z
      .number({ required_error: 'over is required' })
      .int('over must be an integer')
      .min(1, 'over must be a positive integer'),
    bucket: z.enum(PREDICTION_BUCKETS, {
      errorMap: () => ({ message: 'bucket must be one of "0-5", "6-10", "11+"' }),
    }),
  })
  .strict();
