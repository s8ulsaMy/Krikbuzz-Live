import { z } from 'zod';

export const MODERATION_CATEGORIES = Object.freeze([
  'none',
  'hate',
  'harassment',
  'threat',
  'sexual',
  'severe_abuse',
  'other',
]);

export const moderationDecisionSchema = z
  .object({
    allowed: z.boolean(),
    category: z.enum(MODERATION_CATEGORIES),
    confidence: z.number().min(0).max(1),
  })
  .strict();

export const MODERATION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    allowed: { type: 'boolean' },
    category: {
      type: 'string',
      enum: [...MODERATION_CATEGORIES],
    },
    confidence: {
      type: 'number',
      minimum: 0,
      maximum: 1,
    },
  },
  required: ['allowed', 'category', 'confidence'],
  additionalProperties: false,
};
