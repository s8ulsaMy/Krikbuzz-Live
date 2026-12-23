import {
  createFanUser,
  findUserByEmail,
  findUserById,
} from '../repositories/auth.repository.js';
import { ConflictError, UnauthorizedError } from '../utils/errors.js';
import { signAccessToken } from '../utils/jwt.js';
import { comparePassword, hashPassword } from '../utils/password.js';

export function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role.toLowerCase(),
  };
}

export async function signup({ email, password, name }) {
  const passwordHash = await hashPassword(password);

  let user;
  try {
    user = await createFanUser({ name, email, passwordHash });
  } catch (err) {
    if (err?.code === 'P2002') {
      throw new ConflictError('An account with this email already exists');
    }
    throw err;
  }

  const token = signAccessToken(user.id);
  return {
    token,
    user: sanitizeUser(user),
  };
}

export async function login({ email, password }) {
  const user = await findUserByEmail(email);
  if (!user) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const isValid = await comparePassword(password, user.passwordHash);
  if (!isValid) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const token = signAccessToken(user.id);
  return {
    token,
    user: sanitizeUser(user),
  };
}

export async function getCurrentUser(userId) {
  const user = await findUserById(userId);
  if (!user) {
    throw new UnauthorizedError('Authentication account is unavailable');
  }
  return sanitizeUser(user);
}
