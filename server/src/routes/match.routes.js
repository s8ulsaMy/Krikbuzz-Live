import { Router } from 'express';
import {
  getMatchBallsController,
  getMatchesController,
  simulateMatchController,
} from '../controllers/match.controller.js';
import {
  createPredictionController,
  getLeaderboardController,
} from '../controllers/prediction.controller.js';
import { createChatController } from '../chat/chat.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';

export function createMatchRoutes({ chatService } = {}) {
  const router = Router();

  router.get('/', getMatchesController);
  router.get('/:id/balls', getMatchBallsController);
  router.get('/:id/leaderboard', getLeaderboardController);
  router.post('/:id/predictions', requireAuth, requireRole('FAN'), createPredictionController);
  router.post('/:id/simulate', requireAuth, requireRole('ADMIN'), simulateMatchController);

  if (chatService) {
    const chatController = createChatController(chatService);
    router.get('/:id/chat', chatController.getChatHistory);
    router.post('/:id/chat', requireAuth, chatController.postChat);
  }

  return router;
}

export default createMatchRoutes();
