import type { Request, Response } from 'express';
import {
  listAgentWiseUsers,
  getAgentWiseUserById,
  deleteAgentWiseUser,
} from '../services/agent-wise-user.service';
import { sendSuccess } from '../utils/api-response';
import { assertAgentMatchesToken, resolveAgentIdFromRequest } from '../utils/agent-scope';
import type { AgentWiseUserIdParams } from '../validations/agent-wise-user.validation';

/**
 * GET /agent-wise-users?agentId=
 */
export async function listAgentWiseUsersHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as { agentId?: string };
  const agentId = resolveAgentIdFromRequest(req, q.agentId);
  const items = await listAgentWiseUsers(agentId);
  sendSuccess(res, 'Agent user assignments retrieved', items);
}

/**
 * GET /agent-wise-users/:id (`id` = `awuId`)
 */
export async function getAgentWiseUserByIdHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as AgentWiseUserIdParams;
  const row = await getAgentWiseUserById(id);
  assertAgentMatchesToken(req, row.agentId);
  sendSuccess(res, 'Agent user assignment retrieved', row);
}

/**
 * DELETE /agent-wise-users/:id
 */
export async function deleteAgentWiseUserHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as AgentWiseUserIdParams;
  const current = await getAgentWiseUserById(id);
  assertAgentMatchesToken(req, current.agentId);
  await deleteAgentWiseUser(id, req.user.sub);
  sendSuccess(res, 'Agent user assignment deleted', {});
}
