import { Router } from 'express';
import healthRoutes from './healthRoutes.js';
import authRoutes from './auth.routes.js';
import { createMatchRoutes } from './match.routes.js';

export function createApiRoutes(deps = {}) {
  const router = Router();

  router.use('/health', healthRoutes);
  router.get('/ready', async (_req, res) => {
    if (!deps.checkReadiness) {
      return res.status(200).json({ status: 'ready', checks: { database: 'ok', redis: 'disabled' } });
    }
    const result = await deps.checkReadiness();
    return res.status(result.ready ? 200 : 503).json({
      status: result.ready ? 'ready' : 'not_ready',
      checks: result.checks,
    });
  });
  router.use('/auth', authRoutes);
  router.use('/matches', createMatchRoutes(deps));

  return router;
}

export default createApiRoutes();
