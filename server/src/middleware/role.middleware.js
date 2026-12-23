import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export function requireRole(...allowedRoles) {
  const normalizedAllowed = allowedRoles.map((r) => String(r).toUpperCase());

  return (req, _res, next) => {
    if (!req.auth || !req.auth.role) {
      return next(new UnauthorizedError('Authentication required'));
    }

    if (!normalizedAllowed.includes(req.auth.role)) {
      return next(new ForbiddenError('Insufficient permissions'));
    }

    return next();
  };
}
