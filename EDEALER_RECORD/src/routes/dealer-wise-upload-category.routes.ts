import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess } from '../middlewares/access.middleware';
import {
  createDealerWiseUploadCategoryHandler,
  listDealerWiseUploadCategoriesHandler,
  listDealerWiseUploadCategoriesViewInStepHandler,
  getDealerWiseUploadCategoryByIdHandler,
  updateDealerWiseUploadCategoryHandler,
  deleteDealerWiseUploadCategoryHandler,
  updateDealerWiseUploadOrderRanksHandler,
} from '../controllers/dealer-wise-upload-category.controller';
import {
  createDealerWiseUploadCategorySchema,
  listDealerWiseUploadCategoriesSchema,
  listDealerWiseUploadCategoriesViewInStepSchema,
  getDealerWiseUploadCategoryByIdSchema,
  updateDealerWiseUploadCategorySchema,
  updateDealerWiseUploadOrderRanksSchema,
} from '../validations/dealer-wise-upload-category.validation';

const router = Router();
const canCreate = requireAccess('wizard-documents', 'create');
const canUpdate = requireAccess('wizard-documents', 'update');
const canDelete = requireAccess('wizard-documents', 'delete');

router.use(authenticate);

router.post(
  '/',
  canCreate,
  validate(createDealerWiseUploadCategorySchema),
  asyncHandler(createDealerWiseUploadCategoryHandler),
);

router.get(
  '/',
  validate(listDealerWiseUploadCategoriesSchema),
  asyncHandler(listDealerWiseUploadCategoriesHandler),
);

router.put(
  '/order',
  canUpdate,
  validate(updateDealerWiseUploadOrderRanksSchema),
  asyncHandler(updateDealerWiseUploadOrderRanksHandler),
);

router.get(
  '/view-in-step',
  validate(listDealerWiseUploadCategoriesViewInStepSchema),
  asyncHandler(listDealerWiseUploadCategoriesViewInStepHandler),
);

router.get(
  '/:id',
  validate(getDealerWiseUploadCategoryByIdSchema),
  asyncHandler(getDealerWiseUploadCategoryByIdHandler),
);

router.patch(
  '/:id',
  canUpdate,
  validate(updateDealerWiseUploadCategorySchema),
  asyncHandler(updateDealerWiseUploadCategoryHandler),
);

router.delete(
  '/:id',
  canDelete,
  validate(getDealerWiseUploadCategoryByIdSchema),
  asyncHandler(deleteDealerWiseUploadCategoryHandler),
);

export default router;
