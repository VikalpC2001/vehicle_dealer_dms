import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess } from '../middlewares/access.middleware';
import {
  listDealerWiseUsersHandler,
  getDealerWiseUserByIdHandler,
  deleteDealerWiseUserHandler,
} from '../controllers/dealer-wise-user.controller';
import {
  listDealerWiseUsersSchema,
  dealerWiseUserIdParamsSchema,
} from '../validations/dealer-wise-user.validation';

const router = Router();

router.use(authenticate);

// Adding a member (a new login with a checked email, a role or owner) is `POST /access/members`.
// Linking an existing login to the firm is not offered: it would skip the email check.

router.get(
  '/',
  validate(listDealerWiseUsersSchema),
  asyncHandler(listDealerWiseUsersHandler),
);

router.get(
  '/:id',
  validate(dealerWiseUserIdParamsSchema),
  asyncHandler(getDealerWiseUserByIdHandler),
);

router.delete(
  '/:id',
  requireAccess('team', 'remove-member'),
  validate(dealerWiseUserIdParamsSchema),
  asyncHandler(deleteDealerWiseUserHandler),
);

export default router;
