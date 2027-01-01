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
const canCreate = requireAppAccess({ DEALER: ['job-templates', 'create'] });
const canUpdate = requireAppAccess({ DEALER: ['job-templates', 'update'] });
const canDelete = requireAppAccess({ DEALER: ['job-templates', 'delete'] });

/** All dealer task template routes require a valid JWT. */
router.use(authenticate);

router.post(
  '/',
  canCreate,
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
  canUpdate,
  validate(updateDealerTaskTemplateSchema),
  asyncHandler(updateDealerTaskTemplateHandler),
);

router.delete(
  '/:id',
  canDelete,
  validate(getDealerTaskTemplateByIdSchema),
  asyncHandler(deleteDealerTaskTemplateHandler),
);

export default router;
