import { Router } from 'express';
import healthRoutes from './healthRoutes.js';
import authRoutes from './auth.routes.js';
import { createMatchRoutes } from './match.routes.js';

export function createApiRoutes(deps = {}) {
  const router = Router();

  router.use('/health', healthRoutes);
  router.use('/auth', authRoutes);
  router.use('/matches', createMatchRoutes(deps));

  return router;
}

export default createApiRoutes();
