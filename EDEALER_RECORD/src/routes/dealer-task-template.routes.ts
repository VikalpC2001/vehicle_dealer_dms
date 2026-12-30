import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAppAccess } from '../middlewares/access.middleware';
import {
  createDealerTaskTemplateHandler,
  listDealerTaskTemplatesHandler,
  getDealerTaskTemplateByIdHandler,
  updateDealerTaskTemplateHandler,
  deleteDealerTaskTemplateHandler,
} from '../controllers/dealer-task-template.controller';
import {
  createDealerTaskTemplateSchema,
  listDealerTaskTemplatesSchema,
  getDealerTaskTemplateByIdSchema,
  updateDealerTaskTemplateSchema,
} from '../validations/dealer-task-template.validation';

const router = Router();
const canManage = requireAppAccess({ DEALER: ['settings', 'manage-job-templates'] });

/** All dealer task template routes require a valid JWT. */
router.use(authenticate);

router.post(
  '/',
  canManage,
  validate(createDealerTaskTemplateSchema),
  asyncHandler(createDealerTaskTemplateHandler),
);

router.get(
  '/',
  validate(listDealerTaskTemplatesSchema),
  asyncHandler(listDealerTaskTemplatesHandler),
);

router.get(
  '/:id',
  validate(getDealerTaskTemplateByIdSchema),
  asyncHandler(getDealerTaskTemplateByIdHandler),
);

router.patch(
  '/:id',
  canManage,
  validate(updateDealerTaskTemplateSchema),
  asyncHandler(updateDealerTaskTemplateHandler),
);

router.delete(
  '/:id',
  canManage,
  validate(getDealerTaskTemplateByIdSchema),
  asyncHandler(deleteDealerTaskTemplateHandler),
);

export default router;
