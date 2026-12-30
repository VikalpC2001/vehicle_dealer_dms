import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAppAccess } from '../middlewares/access.middleware';
import {
  createDealerTagHandler,
  listDealerTagsHandler,
  updateDealerTagHandler,
  deleteDealerTagHandler,
} from '../controllers/dealer-tag.controller';
import {
  createDealerTagSchema,
  listDealerTagsSchema,
  updateDealerTagSchema,
  dealerTagIdSchema,
} from '../validations/dealer-tag.validation';

const router = Router();
// Dealer staff manage tags in Settings; agent staff manage a (placeholder) dealer's tag list.
const canManage = requireAppAccess({
  DEALER: ['settings', 'manage-tags'],
  AGENT: ['dealers', 'manage-tags'],
});

/** All dealer tag routes require a valid JWT. */
router.use(authenticate);

router.post('/', canManage, validate(createDealerTagSchema), asyncHandler(createDealerTagHandler));

router.get('/', validate(listDealerTagsSchema), asyncHandler(listDealerTagsHandler));

router.patch(
  '/:id',
  canManage,
  validate(updateDealerTagSchema),
  asyncHandler(updateDealerTagHandler),
);

router.delete('/:id', canManage, validate(dealerTagIdSchema), asyncHandler(deleteDealerTagHandler));

export default router;
