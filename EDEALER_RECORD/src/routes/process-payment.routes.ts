import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess } from '../middlewares/access.middleware';
import {
  getProcessPaymentsHandler,
  listPendingPaymentsHandler,
  paymentOverviewHandler,
  recordPaymentHandler,
  saveDealHandler,
  updatePaymentTermsHandler,
  voidPaymentHandler,
} from '../controllers/process-payment.controller';
import {
  listPendingPaymentsSchema,
  listProcessPaymentsSchema,
  paymentOverviewSchema,
  recordPaymentSchema,
  saveDealSchema,
  updatePaymentTermsSchema,
  voidPaymentSchema,
} from '../validations/process-payment.validation';

// Dealer money (dealer app only; agents are refused with 4250).
const router = Router();
const canView = requireAccess('payments', 'view');

router.use(authenticate);

router.get(
  '/pending',
  canView,
  validate(listPendingPaymentsSchema),
  asyncHandler(listPendingPaymentsHandler),
);
router.get(
  '/overview',
  canView,
  validate(paymentOverviewSchema),
  asyncHandler(paymentOverviewHandler),
);
router.put(
  '/deal',
  requireAccess('payments', 'edit-deal'),
  validate(saveDealSchema),
  asyncHandler(saveDealHandler),
);
router.patch(
  '/terms',
  requireAccess('payments', 'edit-deal'),
  validate(updatePaymentTermsSchema),
  asyncHandler(updatePaymentTermsHandler),
);
router.get(
  '/',
  canView,
  validate(listProcessPaymentsSchema),
  asyncHandler(getProcessPaymentsHandler),
);
router.post(
  '/',
  requireAccess('payments', 'record'),
  validate(recordPaymentSchema),
  asyncHandler(recordPaymentHandler),
);
router.post(
  '/:id/void',
  requireAccess('payments', 'void'),
  validate(voidPaymentSchema),
  asyncHandler(voidPaymentHandler),
);

export default router;
