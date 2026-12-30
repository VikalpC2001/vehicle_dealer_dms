import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess, requireAnyAccess } from '../middlewares/access.middleware';
import {
  createDealerReferenceHandler,
  listDealerReferencesHandler,
  listDealerReferencesForDropdownHandler,
  getDealerReferenceByIdHandler,
  updateDealerReferenceHandler,
  deleteDealerReferenceHandler,
} from '../controllers/dealer-reference.controller';
import {
  createDealerReferenceSchema,
  listDealerReferencesSchema,
  listDealerReferencesForDropdownSchema,
  getDealerReferenceByIdSchema,
  updateDealerReferenceSchema,
} from '../validations/dealer-reference.validation';

const router = Router();

/** All dealer reference routes require a valid JWT. */
router.use(authenticate);

router.post(
  '/',
  // The vehicle page adds a new reference inline while editing the seller/buyer references.
  requireAnyAccess(['settings', 'manage-references'], ['vehicles', 'update']),
  validate(createDealerReferenceSchema),
  asyncHandler(createDealerReferenceHandler),
);

router.get(
  '/ddl',
  validate(listDealerReferencesForDropdownSchema),
  asyncHandler(listDealerReferencesForDropdownHandler),
);

router.get(
  '/',
  validate(listDealerReferencesSchema),
  asyncHandler(listDealerReferencesHandler),
);

router.get(
  '/:id',
  validate(getDealerReferenceByIdSchema),
  asyncHandler(getDealerReferenceByIdHandler),
);

router.patch(
  '/:id',
  requireAccess('settings', 'manage-references'),
  validate(updateDealerReferenceSchema),
  asyncHandler(updateDealerReferenceHandler),
);

router.delete(
  '/:id',
  requireAccess('settings', 'manage-references'),
  validate(getDealerReferenceByIdSchema),
  asyncHandler(deleteDealerReferenceHandler),
);

export default router;

