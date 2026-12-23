import { Router } from 'express';
import {
  loginController,
  meController,
  signupController,
} from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();

router.post('/signup', signupController);
router.post('/login', loginController);
router.get('/me', requireAuth, meController);

export default router;
