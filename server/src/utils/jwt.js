import jwt from 'jsonwebtoken';
import { env, validateJwtSecretValue } from '../config/env.js';

function assertSecret(secret) {
  const err = validateJwtSecretValue(secret);
  if (err) {
    throw new Error(err);
  }
}

export function signAccessToken(userId, overrides = {}) {
  const secret = overrides.secret ?? env.JWT_SECRET;
  assertSecret(secret);

  if (!userId || typeof userId !== 'string') {
    throw new Error('userId is required to sign JWT');
  }

  const expiresIn = overrides.expiresIn ?? env.JWT_EXPIRES_IN;
  const issuer = overrides.issuer ?? env.JWT_ISSUER;
  const audience = overrides.audience ?? env.JWT_AUDIENCE;

  return jwt.sign({}, secret, {
    algorithm: 'HS256',
    subject: userId,
    issuer,
    audience,
    expiresIn,
  });
}

export function verifyAccessToken(token, overrides = {}) {
  const secret = overrides.secret ?? env.JWT_SECRET;
  assertSecret(secret);

  if (!token || typeof token !== 'string') {
    throw new Error('Token is required');
  }

  const issuer = overrides.issuer ?? env.JWT_ISSUER;
  const audience = overrides.audience ?? env.JWT_AUDIENCE;

  return jwt.verify(token, secret, {
    algorithms: ['HS256'],
    issuer,
    audience,
  });
}
