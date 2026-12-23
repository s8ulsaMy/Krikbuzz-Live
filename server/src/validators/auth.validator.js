import { z } from 'zod';
import { isWithinBcryptByteLimit, MAX_BCRYPT_BYTES } from '../utils/password.js';

export const signupSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Invalid email address'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long')
      .refine((val) => isWithinBcryptByteLimit(val), {
        message: `Password must not exceed ${MAX_BCRYPT_BYTES} bytes`,
      }),
    name: z
      .string()
      .trim()
      .min(1, 'Name is required')
      .max(100, 'Name must not exceed 100 characters'),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Invalid email address'),
    password: z.string().min(1, 'Password is required'),
  })
  .strict();
