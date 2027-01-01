import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAppAccess } from '../middlewares/access.middleware';
import {
  syncDealerTaskStatusesHandler,
  listDealerTaskStatusesForSessionHandler,
  getDealerTaskStatusesByDealerIdHandler,
  updateDealerTaskStatusOrderHandler,
} from '../controllers/dealer-task-status.controller';
import {
  syncDealerTaskStatusesSchema,
  listDealerTaskStatusesForSessionSchema,
  getDealerTaskStatusesByDealerIdSchema,
  updateDealerTaskStatusOrderSchema,
} from '../validations/dealer-task-status.validation';

const router = Router();
// Saving the whole list needs one of the three here; the controller then checks each kind of change
// (add / edit or move / remove) against its own action.
const canSave = requireAppAccess({
  DEALER: [
    ['task-statuses', 'create'],
    ['task-statuses', 'update'],
    ['task-statuses', 'delete'],
  ],
});
const canReorder = requireAppAccess({ DEALER: ['task-statuses', 'update'] });

/** All dealer task status routes require a valid JWT. */
router.use(authenticate);

// Sync all task statuses for a dealer
router.post(
  '/',
  canSave,
  validate(syncDealerTaskStatusesSchema),
  asyncHandler(syncDealerTaskStatusesHandler),
);

// Update task status order for a dealer (must be before :dealerId so "order" is not captured)
router.put(
  '/order',
  canReorder,
  validate(updateDealerTaskStatusOrderSchema),
  asyncHandler(updateDealerTaskStatusOrderHandler),
);

router.get(
  '/',
  validate(listDealerTaskStatusesForSessionSchema),
  asyncHandler(listDealerTaskStatusesForSessionHandler),
);

// Get task statuses by dealerId (path must match JWT dealer for non-admin)
router.get(
  '/:dealerId',
  validate(getDealerTaskStatusesByDealerIdSchema),
  asyncHandler(getDealerTaskStatusesByDealerIdHandler),
);

export default router;
