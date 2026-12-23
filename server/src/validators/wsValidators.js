import { z } from 'zod';

const wsQuerySchema = z.object({
  matchId: z
    .string({ required_error: 'matchId is required' })
    .trim()
    .min(1, 'matchId must not be empty')
    .max(64, 'matchId is too long')
    .regex(/^[a-zA-Z0-9_-]+$/, 'matchId contains invalid characters'),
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

export function validateWsQuery(searchParams) {
  const raw = {
    matchId: searchParams.get('matchId') ?? undefined,
    since: searchParams.get('since') ?? undefined,
  };

  return wsQuerySchema.safeParse(raw);
}
