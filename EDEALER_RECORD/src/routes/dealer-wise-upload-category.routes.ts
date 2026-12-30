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
const canManage = requireAccess('settings', 'manage-documents');

router.use(authenticate);

router.post(
  '/',
  canManage,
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
  canManage,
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
  canManage,
  validate(updateDealerWiseUploadCategorySchema),
  asyncHandler(updateDealerWiseUploadCategoryHandler),
);

router.delete(
  '/:id',
  canManage,
  validate(getDealerWiseUploadCategoryByIdSchema),
  asyncHandler(deleteDealerWiseUploadCategoryHandler),
);

export default router;
