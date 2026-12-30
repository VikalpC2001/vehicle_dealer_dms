import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess, requireAnyAccess } from '../middlewares/access.middleware';
import {
  createAssignmentHandler,
  listAssignmentsHandler,
  cancelAssignmentHandler,
  updateAssignmentCostHandler,
  listAgentAssignmentsHandler,
  getAssignmentDetailsHandler,
  updateAgentStatusHandler,
  listDealerAgentAssignmentsHandler,
  getDealerAgentAssignmentSummaryHandler,
} from '../controllers/process-assignment.controller';
import {
  createAssignmentSchema,
  listAssignmentsQuerySchema,
  assignmentIdParamsSchema,
  updateAssignmentCostSchema,
  agentAssignmentsQuerySchema,
  updateAgentStatusSchema,
  dealerAgentAssignmentsSchema,
  dealerAgentAssignmentSummarySchema,
} from '../validations/process-assignment.validation';

const router = Router();

/** All process assignment routes require a valid JWT. */
router.use(authenticate);

router.post(
  '/',
  requireAccess('rto-work', 'assign'),
  validate(createAssignmentSchema),
  asyncHandler(createAssignmentHandler),
);

router.get(
  '/',
  requireAccess('rto-work', 'view'),
  validate(listAssignmentsQuerySchema),
  asyncHandler(listAssignmentsHandler),
);

// Agent-scoped: literal `/agent` must precede any `/:id`-style route so it is not shadowed.
router.get(
  '/agent',
  // The dashboard, the board and the ledger read the agent's assignments too.
  requireAnyAccess(
    ['assignments', 'list'],
    ['dashboard', 'view'],
    ['agent-board', 'view'],
    ['ledger', 'view'],
  ),
  validate(agentAssignmentsQuerySchema),
  asyncHandler(listAgentAssignmentsHandler),
);

// Dealer-scoped: the work the caller's dealer has assigned to ONE agent (totals, then the list).
// Literal `/by-agent` routes precede the `/:id`-style routes so they are never shadowed.
router.get(
  '/by-agent/:agentId/summary',
  requireAccess('agents', 'view'),
  validate(dealerAgentAssignmentSummarySchema),
  asyncHandler(getDealerAgentAssignmentSummaryHandler),
);

router.get(
  '/by-agent/:agentId',
  requireAccess('agents', 'view'),
  validate(dealerAgentAssignmentsSchema),
  asyncHandler(listDealerAgentAssignmentsHandler),
);

router.get(
  '/:id/details',
  requireAccess('assignments', 'view'),
  validate(assignmentIdParamsSchema),
  asyncHandler(getAssignmentDetailsHandler),
);

router.patch(
  '/:id/agent-status',
  requireAnyAccess(['assignments', 'change-status'], ['agent-board', 'move']),
  validate(updateAgentStatusSchema),
  asyncHandler(updateAgentStatusHandler),
);

// Dealer-scoped: set/change/remove the agent cost recorded in the ledger for an assignment.
router.patch(
  '/:id/cost',
  requireAccess('rto-work', 'edit-cost'),
  validate(updateAssignmentCostSchema),
  asyncHandler(updateAssignmentCostHandler),
);

router.delete(
  '/:id',
  requireAccess('rto-work', 'cancel'),
  validate(assignmentIdParamsSchema),
  asyncHandler(cancelAssignmentHandler),
);

export default router;
