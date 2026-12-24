import { z } from 'zod';

export const MAX_ASK_QUESTION_LENGTH = 300;

export const askMatchSchema = z
  .object({
    question: z
      .string({ required_error: 'question is required' })
      .transform((val) => val.replace(/\s+/g, ' ').trim())
      .refine((val) => val.length >= 1, {
        message: 'question must not be empty',
      })
      .refine((val) => val.length <= MAX_ASK_QUESTION_LENGTH, {
        message: `question must not exceed ${MAX_ASK_QUESTION_LENGTH} characters`,
      }),
  })
  .strict();
