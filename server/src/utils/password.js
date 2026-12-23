import bcrypt from 'bcryptjs';

export const BCRYPT_COST = 12;
export const MAX_BCRYPT_BYTES = 72;

export function isWithinBcryptByteLimit(password) {
  return typeof password === 'string' && Buffer.byteLength(password, 'utf8') <= MAX_BCRYPT_BYTES;
}

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string');
  }
  if (!isWithinBcryptByteLimit(password)) {
    throw new Error(`Password exceeds bcrypt ${MAX_BCRYPT_BYTES}-byte limit`);
  }
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function comparePassword(password, passwordHash) {
  if (
    typeof password !== 'string' ||
    typeof passwordHash !== 'string' ||
    !isWithinBcryptByteLimit(password)
  ) {
    return false;
  }
  return bcrypt.compare(password, passwordHash);
}
