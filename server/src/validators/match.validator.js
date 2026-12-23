import { z } from 'zod';

export const ballsQuerySchema = z.object({
  since: z
    .string()
    .optional()
    .default('0')
    .refine((val) => /^\d+$/.test(val), {
      message: 'since must be a non-negative integer',
    })
    .transform((val) => Number.parseInt(val, 10))
    .refine((num) => Number.isSafeInteger(num) && num >= 0, {
      message: 'since must be a non-negative safe integer',
    }),
});

export const simulateBodySchema = z
  .object({
    action: z.enum(['pause', 'resume'], {
      errorMap: () => ({ message: 'action must be "pause" or "resume"' }),
    }),
  })
  .strict();
