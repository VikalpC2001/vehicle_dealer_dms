import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { authenticate } from '../middlewares/auth.middleware';
import { getPlatformStatsHandler } from '../controllers/platform-stats.controller';

const router = Router();

// --- SUPER-ADMIN — dashboard numbers (the handler asserts super-admin) -----------------------------
router.use(authenticate);
router.get('/', asyncHandler(getPlatformStatsHandler));

export default router;
