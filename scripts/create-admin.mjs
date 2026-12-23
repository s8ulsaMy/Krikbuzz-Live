import { z } from 'zod';
import { env } from '../server/src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../server/src/config/prisma.js';
import { createAdminUser, findUserByEmail } from '../server/src/repositories/auth.repository.js';
import { sanitizeUser } from '../server/src/services/auth.service.js';
import { hashPassword, isWithinBcryptByteLimit, MAX_BCRYPT_BYTES } from '../server/src/utils/password.js';

const adminInputSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid ADMIN_EMAIL is required'),
  password: z
    .string()
    .min(12, 'ADMIN_PASSWORD must be at least 12 characters long')
    .refine((val) => isWithinBcryptByteLimit(val), {
      message: `ADMIN_PASSWORD must not exceed ${MAX_BCRYPT_BYTES} bytes`,
    }),
  name: z.string().trim().min(1, 'ADMIN_NAME is required').max(100),
});

export async function bootstrapAdmin(rawInput) {
  const parsed = adminInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid admin bootstrap configuration: ${details}`);
  }

  const { email, password, name } = parsed.data;
  await connectDatabase();

  const existing = await findUserByEmail(email);
  if (existing) {
    if (existing.role === 'ADMIN') {
      return {
        status: 'exists',
        user: sanitizeUser(existing),
        message: 'Admin account already exists; no changes made.',
      };
    }

    throw new Error(
      'An account with this email already exists with role FAN. Silent promotion is blocked; privileged promotion requires separate explicit approval.'
    );
  }

  const passwordHash = await hashPassword(password);
  const created = await createAdminUser({ name, email, passwordHash });

  return {
    status: 'created',
    user: sanitizeUser(created),
    message: 'Admin account created successfully.',
  };
}

const isDirectExecution = process.argv[1]?.endsWith('create-admin.mjs');
if (isDirectExecution) {
  try {
    const result = await bootstrapAdmin({
      email: env.ADMIN_EMAIL ?? '',
      password: env.ADMIN_PASSWORD ?? '',
      name: env.ADMIN_NAME ?? '',
    });
    console.log(result.message, { id: result.user.id, email: result.user.email, role: result.user.role });
  } catch (err) {
    console.error('Admin bootstrap failed:', err.message);
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}
