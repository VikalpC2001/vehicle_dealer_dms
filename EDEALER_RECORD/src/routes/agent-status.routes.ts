import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess, requireAnyAccess } from '../middlewares/access.middleware';
import {
  syncAgentStatusesHandler,
  listAgentStatusesForSessionHandler,
  getAgentStatusesByAgentIdHandler,
  updateAgentStatusOrderHandler,
} from '../controllers/agent-status.controller';
import {
  syncAgentStatusesSchema,
  listAgentStatusesForSessionSchema,
  getAgentStatusesByAgentIdSchema,
  updateAgentStatusOrderSchema,
} from '../validations/agent-status.validation';

const router = Router();
// Saving the whole list needs one of the three here; the controller then checks each kind of change
// (add / edit or move / remove) against its own action.
const canSave = requireAnyAccess(
  ['work-statuses', 'create'],
  ['work-statuses', 'update'],
  ['work-statuses', 'delete'],
);
const canReorder = requireAccess('work-statuses', 'update');

/** All agent status routes require a valid JWT. */
router.use(authenticate);

// Sync all statuses for an agent
router.post(
  '/',
  canSave,
  validate(syncAgentStatusesSchema),
  asyncHandler(syncAgentStatusesHandler),
);

// Update status order for an agent (must be before :agentId so "order" is not captured)
router.put(
  '/order',
  canReorder,
  validate(updateAgentStatusOrderSchema),
  asyncHandler(updateAgentStatusOrderHandler),
);

router.get(
  '/',
  validate(listAgentStatusesForSessionSchema),
  asyncHandler(listAgentStatusesForSessionHandler),
);

// Get statuses by agentId (path must match JWT agent for non-admin)
router.get(
  '/:agentId',
  validate(getAgentStatusesByAgentIdSchema),
  asyncHandler(getAgentStatusesByAgentIdHandler),
);

export default router;
