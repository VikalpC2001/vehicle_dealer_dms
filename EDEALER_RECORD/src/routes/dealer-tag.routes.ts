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
// Dealer staff manage tags in Settings (add, edit and remove are separate permissions); agent
// staff manage a (placeholder) dealer's tag list with one permission.
const canCreate = requireAppAccess({
  DEALER: ['tags', 'create'],
  AGENT: ['dealers', 'manage-tags'],
});
const canUpdate = requireAppAccess({
  DEALER: ['tags', 'update'],
  AGENT: ['dealers', 'manage-tags'],
});
const canDelete = requireAppAccess({
  DEALER: ['tags', 'delete'],
  AGENT: ['dealers', 'manage-tags'],
});

/** All dealer tag routes require a valid JWT. */
router.use(authenticate);

router.post('/', canCreate, validate(createDealerTagSchema), asyncHandler(createDealerTagHandler));

router.get('/', validate(listDealerTagsSchema), asyncHandler(listDealerTagsHandler));

router.patch(
  '/:id',
  canUpdate,
  validate(updateDealerTagSchema),
  asyncHandler(updateDealerTagHandler),
);

router.delete('/:id', canDelete, validate(dealerTagIdSchema), asyncHandler(deleteDealerTagHandler));

export default router;
