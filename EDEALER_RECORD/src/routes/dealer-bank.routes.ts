import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireCapability } from '../utils/dealer-capabilities';
import {
  createBankSettlementHandler,
  createDealerBankHandler,
  deleteDealerBankHandler,
  getDealerBankHandler,
  listDealerBanksDdlHandler,
  listDealerBanksHandler,
  updateDealerBankHandler,
  voidBankSettlementHandler,
} from '../controllers/dealer-bank.controller';
import {
  createBankSettlementSchema,
  createDealerBankSchema,
  dealerBankIdSchema,
  dealerScopeQuerySchema,
  listDealerBanksSchema,
  updateDealerBankSchema,
  voidBankSettlementSchema,
} from '../validations/dealer-bank.validation';

// Banks and finance companies of a dealer (financed sales). Same capabilities as payments.
const router = Router();
const canView = requireCapability('payments.view');
const canManage = requireCapability('payments.manage');

router.use(authenticate);

router.get('/', canView, validate(listDealerBanksSchema), asyncHandler(listDealerBanksHandler));
router.get(
  '/ddl',
  canView,
  validate(dealerScopeQuerySchema),
  asyncHandler(listDealerBanksDdlHandler),
);
router.post(
  '/',
  canManage,
  validate(createDealerBankSchema),
  asyncHandler(createDealerBankHandler),
);
router.post(
  '/settlements/:settlementId/void',
  canManage,
  validate(voidBankSettlementSchema),
  asyncHandler(voidBankSettlementHandler),
);
router.get('/:id', canView, validate(dealerBankIdSchema), asyncHandler(getDealerBankHandler));
router.patch(
  '/:id',
  canManage,
  validate(updateDealerBankSchema),
  asyncHandler(updateDealerBankHandler),
);
router.delete(
  '/:id',
  canManage,
  validate(dealerBankIdSchema),
  asyncHandler(deleteDealerBankHandler),
);
router.post(
  '/:id/settlements',
  canManage,
  validate(createBankSettlementSchema),
  asyncHandler(createBankSettlementHandler),
);

export default router;
