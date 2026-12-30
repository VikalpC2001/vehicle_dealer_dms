import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess } from '../middlewares/access.middleware';
import {
  listAgentWiseUsersHandler,
  getAgentWiseUserByIdHandler,
  deleteAgentWiseUserHandler,
} from '../controllers/agent-wise-user.controller';
import {
  listAgentWiseUsersSchema,
  agentWiseUserIdParamsSchema,
} from '../validations/agent-wise-user.validation';

const router = Router();

router.use(authenticate);

// Adding a member (a new login with a checked email, a role or owner) is `POST /access/members`.
// Linking an existing login to the firm is not offered: it would skip the email check.

router.get(
  '/',
  validate(listAgentWiseUsersSchema),
  asyncHandler(listAgentWiseUsersHandler),
);

router.get(
  '/:id',
  validate(agentWiseUserIdParamsSchema),
  asyncHandler(getAgentWiseUserByIdHandler),
);

router.delete(
  '/:id',
  requireAccess('team', 'remove-member'),
  validate(agentWiseUserIdParamsSchema),
  asyncHandler(deleteAgentWiseUserHandler),
);

export default router;
