import { findUserById } from '../repositories/auth.repository.js';
import { sanitizeUser } from '../services/auth.service.js';
import { UnauthorizedError } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/jwt.js';

export async function requireAuth(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Authentication required');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new UnauthorizedError('Authentication required');
    }

    let decoded;
    try {
      decoded = verifyAccessToken(token);
    } catch {
      throw new UnauthorizedError('Invalid or expired authentication token');
    }

    const userId = decoded?.sub;
    if (!userId || typeof userId !== 'string') {
      throw new UnauthorizedError('Invalid authentication token');
    }

    const user = await findUserById(userId);
    if (!user) {
      throw new UnauthorizedError('Authentication account is unavailable');
    }

    req.user = sanitizeUser(user);
    req.auth = {
      userId: user.id,
      role: user.role,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}
