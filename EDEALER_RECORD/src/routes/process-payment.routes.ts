import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireCapability } from '../utils/dealer-capabilities';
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

// Dealer money: owner and roles with payments.view / payments.manage (agents hold no dealer
// capabilities, so they are refused with 4067).
const router = Router();
const canView = requireCapability('payments.view');
const canManage = requireCapability('payments.manage');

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
router.put('/deal', canManage, validate(saveDealSchema), asyncHandler(saveDealHandler));
router.patch(
  '/terms',
  canManage,
  validate(updatePaymentTermsSchema),
  asyncHandler(updatePaymentTermsHandler),
);
router.get(
  '/',
  canView,
  validate(listProcessPaymentsSchema),
  asyncHandler(getProcessPaymentsHandler),
);
router.post('/', canManage, validate(recordPaymentSchema), asyncHandler(recordPaymentHandler));
router.post('/:id/void', canManage, validate(voidPaymentSchema), asyncHandler(voidPaymentHandler));

export default router;
