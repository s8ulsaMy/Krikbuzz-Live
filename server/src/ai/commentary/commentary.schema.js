import { z } from 'zod';

export const MAX_COMMENTARY_LENGTH = 180;

export const commentaryOutputSchema = z
  .object({
    commentary: z
      .string()
      .transform((val) => val.trim())
      .refine((val) => val.length >= 5, {
        message: 'Commentary must be at least 5 characters',
      })
      .refine((val) => val.length <= MAX_COMMENTARY_LENGTH, {
        message: `Commentary must not exceed ${MAX_COMMENTARY_LENGTH} characters`,
      })
      .refine((val) => !/[\r\n]/.test(val), {
        message: 'Commentary must be a single line',
      })
      .refine((val) => !/[*_`#\[\]]/.test(val), {
        message: 'Commentary must not contain Markdown formatting',
      })
      .refine((val) => !/https?:\/\/|www\./i.test(val), {
        message: 'Commentary must not contain URLs',
      }),
  })
  .strict();

export const COMMENTARY_JSON_SCHEMA = {
  type: 'object',
  properties: {
    commentary: {
      type: 'string',
      description: 'One concise plain-text commentary line under 180 characters.',
    },
  },
  required: ['commentary'],
  additionalProperties: false,
};

export function validateCommentaryAgainstDelivery(text, delivery) {
  const lower = text.toLowerCase();

  if (!delivery.isWicket && /\b(wicket|bowled|caught|lbw|stumped|run out|hit wicket|dismissed)\b/i.test(lower)) {
    throw new Error('Commentary mentions a wicket when isWicket is false');
  }

  if (delivery.batterRuns !== 4 && /\b(four runs|hits a four|for four)\b/i.test(lower)) {
    throw new Error('Commentary claims four runs when batterRuns is not 4');
  }

  if (delivery.batterRuns !== 6 && /\b(six runs|hits a six|for six|maximum)\b/i.test(lower)) {
    throw new Error('Commentary claims six runs when batterRuns is not 6');
  }

  // Reject numeric literals not matching allowed delivery numbers
  const allowedNumbers = new Set([
    delivery.overNumber,
    delivery.deliveryNumber,
    delivery.batterRuns,
    delivery.extraRuns,
    delivery.totalRuns,
  ]);
  const numericTokens = text.match(/\b\d+\b/g) || [];
  for (const token of numericTokens) {
    const num = Number.parseInt(token, 10);
    if (!allowedNumbers.has(num)) {
      throw new Error(`Commentary contains unsupported numeric literal: ${num}`);
    }
  }

  return true;
}
