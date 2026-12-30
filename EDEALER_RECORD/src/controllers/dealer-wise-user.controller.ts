import type { Request, Response } from 'express';
import {
  listDealerWiseUsers,
  getDealerWiseUserById,
  deleteDealerWiseUser,
} from '../services/dealer-wise-user.service';
import { sendSuccess } from '../utils/api-response';
import { assertDealerMatchesToken, resolveDealerIdFromRequest } from '../utils/dealer-scope';
import type { DealerWiseUserIdParams } from '../validations/dealer-wise-user.validation';

/**
 * GET /dealer-wise-users?dealerId=
 */
export async function listDealerWiseUsersHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as { dealerId?: string };
  const dealerId = resolveDealerIdFromRequest(req, q.dealerId);
  const items = await listDealerWiseUsers(dealerId);
  sendSuccess(res, 'Dealer user assignments retrieved', items);
}

/**
 * GET /dealer-wise-users/:id (`id` = `dwuId`)
 */
export async function getDealerWiseUserByIdHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as DealerWiseUserIdParams;
  const row = await getDealerWiseUserById(id);
  assertDealerMatchesToken(req, row.dealerId);
  sendSuccess(res, 'Dealer user assignment retrieved', row);
}

/**
 * DELETE /dealer-wise-users/:id
 */
export async function deleteDealerWiseUserHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as DealerWiseUserIdParams;
  const current = await getDealerWiseUserById(id);
  assertDealerMatchesToken(req, current.dealerId);
  await deleteDealerWiseUser(id, req.user.sub);
  sendSuccess(res, 'Dealer user assignment deleted', {});
}
