import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess } from '../middlewares/access.middleware';
import {
  createPersonHandler,
  listPersonsHandler,
  getPersonByIdHandler,
  updatePersonHandler,
  deletePersonHandler,
  changeBuyerHandler,
  revokeBuyerHandler,
} from '../controllers/person.controller';
import {
  createPersonSchema,
  listPersonsSchema,
  getPersonByIdSchema,
  updatePersonSchema,
  deletePersonSchema,
  changeBuyerSchema,
  revokeBuyerSchema,
} from '../validations/person.validation';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  requireAccess('vehicle-persons', 'view'),
  validate(listPersonsSchema),
  asyncHandler(listPersonsHandler),
);
router.post(
  '/',
  requireAccess('vehicle-persons', 'create'),
  validate(createPersonSchema),
  asyncHandler(createPersonHandler),
);
// Literal path — before `/:id` so "change-buyer" isn't captured as a person id.
router.post(
  '/change-buyer',
  requireAccess('vehicle-persons', 'change-buyer'),
  validate(changeBuyerSchema),
  asyncHandler(changeBuyerHandler),
);
router.post(
  '/revoke-buyer',
  requireAccess('vehicle-persons', 'revoke-buyer'),
  validate(revokeBuyerSchema),
  asyncHandler(revokeBuyerHandler),
);
router.get(
  '/:id',
  requireAccess('vehicle-persons', 'view'),
  validate(getPersonByIdSchema),
  asyncHandler(getPersonByIdHandler),
);
router.patch(
  '/:id',
  requireAccess('vehicle-persons', 'update'),
  validate(updatePersonSchema),
  asyncHandler(updatePersonHandler),
);
router.delete(
  '/:id',
  requireAccess('vehicle-persons', 'update'),
  validate(deletePersonSchema),
  asyncHandler(deletePersonHandler),
);

export default router;
