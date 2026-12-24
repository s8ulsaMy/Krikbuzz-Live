import { z } from 'zod';
import {
  DEFAULT_CHAT_HISTORY_LIMIT,
  MAX_CHAT_HISTORY_LIMIT,
  MAX_CHAT_TEXT_LENGTH,
} from './chat.constants.js';

export const createChatSchema = z
  .object({
    text: z
      .string({ required_error: 'text is required' })
      .transform((val) => val.normalize('NFC').trim())
      .refine((val) => val.length >= 1, {
        message: 'Message text must not be empty',
      })
      .refine((val) => val.length <= MAX_CHAT_TEXT_LENGTH, {
        message: `Message text must not exceed ${MAX_CHAT_TEXT_LENGTH} characters`,
      }),
  })
  .strict();

export const chatHistoryQuerySchema = z.object({
  cursor: z
    .string()
    .optional()
    .refine((val) => val === undefined || /^\d+$/.test(val), {
      message: 'cursor must be a positive integer',
    })
    .transform((val) => (val === undefined ? null : Number.parseInt(val, 10)))
    .refine((val) => val === null || (Number.isSafeInteger(val) && val > 0), {
      message: 'cursor must be a positive safe integer',
    }),
  limit: z
    .string()
    .optional()
    .default(String(DEFAULT_CHAT_HISTORY_LIMIT))
    .refine((val) => /^\d+$/.test(val), {
      message: 'limit must be a positive integer',
    })
    .transform((val) => Number.parseInt(val, 10))
    .refine((val) => Number.isSafeInteger(val) && val >= 1 && val <= MAX_CHAT_HISTORY_LIMIT, {
      message: `limit must be between 1 and ${MAX_CHAT_HISTORY_LIMIT}`,
    }),
});
