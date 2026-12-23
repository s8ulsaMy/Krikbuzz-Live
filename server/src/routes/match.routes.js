import { Router } from 'express';
import {
  getMatchBallsController,
  getMatchesController,
  simulateMatchController,
} from '../controllers/match.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';

const router = Router();

router.get('/', getMatchesController);
router.get('/:id/balls', getMatchBallsController);
router.post('/:id/simulate', requireAuth, requireRole('ADMIN'), simulateMatchController);

export default router;
