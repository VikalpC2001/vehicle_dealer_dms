import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess } from '../middlewares/access.middleware';
import {
  createProcessExpenseHandler,
  listProcessExpensesHandler,
  getProcessExpenseByIdHandler,
  updateProcessExpenseHandler,
  deleteProcessExpenseHandler,
} from '../controllers/process-expense.controller';
import {
  createProcessExpenseSchema,
  listProcessExpensesSchema,
  updateProcessExpenseSchema,
  processExpenseIdSchema,
} from '../validations/process-expense.validation';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  requireAccess('vehicle-expenses', 'view'),
  validate(listProcessExpensesSchema),
  asyncHandler(listProcessExpensesHandler),
);
router.post(
  '/',
  requireAccess('vehicle-expenses', 'create'),
  validate(createProcessExpenseSchema),
  asyncHandler(createProcessExpenseHandler),
);
router.get(
  '/:id',
  requireAccess('vehicle-expenses', 'view'),
  validate(processExpenseIdSchema),
  asyncHandler(getProcessExpenseByIdHandler),
);
router.patch(
  '/:id',
  requireAccess('vehicle-expenses', 'update'),
  validate(updateProcessExpenseSchema),
  asyncHandler(updateProcessExpenseHandler),
);
router.delete(
  '/:id',
  requireAccess('vehicle-expenses', 'delete'),
  validate(processExpenseIdSchema),
  asyncHandler(deleteProcessExpenseHandler),
);

export default router;
