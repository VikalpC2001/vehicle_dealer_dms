import type { Request, Response } from 'express';
import { getPlatformStats } from '../services/platform-stats.service';
import { sendSuccess } from '../utils/api-response';
import { assertSuperAdmin } from '../utils/dealer-scope';

/**
 * GET /platform-stats — super-admin dashboard numbers (dealers, agents, requests, subscriptions,
 * vehicle processes, 12-month charts and the newest sign-ups). Super-admin only (403/4038).
 */
export async function getPlatformStatsHandler(req: Request, res: Response): Promise<void> {
  assertSuperAdmin(req);
  const stats = await getPlatformStats();
  sendSuccess(res, 'Platform stats retrieved', stats);
}
