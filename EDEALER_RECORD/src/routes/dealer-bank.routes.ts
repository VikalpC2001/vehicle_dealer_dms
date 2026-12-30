import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess, requireAnyAccess } from '../middlewares/access.middleware';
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

// Banks and finance companies of a dealer (financed sales). Dealer app only (agents are refused).
const router = Router();

router.use(authenticate);

router.get(
  '/',
  requireAccess('banks', 'list'),
  validate(listDealerBanksSchema),
  asyncHandler(listDealerBanksHandler),
);
router.get(
  '/ddl',
  // The bank picker in payment forms and the Payments filter use this list too.
  requireAnyAccess(['banks', 'list'], ['payments', 'view']),
  validate(dealerScopeQuerySchema),
  asyncHandler(listDealerBanksDdlHandler),
);
router.post(
  '/',
  requireAccess('banks', 'create'),
  validate(createDealerBankSchema),
  asyncHandler(createDealerBankHandler),
);
router.post(
  '/settlements/:settlementId/void',
  requireAccess('banks', 'void'),
  validate(voidBankSettlementSchema),
  asyncHandler(voidBankSettlementHandler),
);
router.get(
  '/:id',
  requireAccess('banks', 'view'),
  validate(dealerBankIdSchema),
  asyncHandler(getDealerBankHandler),
);
router.patch(
  '/:id',
  requireAccess('banks', 'update'),
  validate(updateDealerBankSchema),
  asyncHandler(updateDealerBankHandler),
);
router.delete(
  '/:id',
  requireAccess('banks', 'delete'),
  validate(dealerBankIdSchema),
  asyncHandler(deleteDealerBankHandler),
);
router.post(
  '/:id/settlements',
  requireAccess('banks', 'settle'),
  validate(createBankSettlementSchema),
  asyncHandler(createBankSettlementHandler),
);

export default router;
