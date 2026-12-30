import { Router, type RequestHandler } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import {
  requireAccess,
  requireAccessBy,
  requireAnyAccess,
  type AccessRef,
} from '../middlewares/access.middleware';
import { getProcessUploadPhotoKind } from '../services/process-upload-photo.service';
import {
  createProcessUploadPhotoHandler,
  bulkCreateProcessUploadPhotosHandler,
  listProcessUploadPhotosHandler,
  getProcessUploadPhotoByIdHandler,
  updateProcessUploadPhotoHandler,
  setStarredVehiclePhotoHandler,
  deleteProcessUploadPhotoHandler,
  listPhotoBinHandler,
  restorePhotoFromBinHandler,
  deletePhotoFromBinHandler,
} from '../controllers/process-upload-photo.controller';
import {
  createProcessUploadPhotoSchema,
  bulkCreateProcessUploadPhotosSchema,
  listProcessUploadPhotosSchema,
  getProcessUploadPhotoByIdSchema,
  updateProcessUploadPhotoSchema,
  starProcessUploadPhotoSchema,
  deleteProcessUploadPhotoSchema,
  listPhotoBinSchema,
  restorePhotoFromBinSchema,
  deletePhotoFromBinSchema,
} from '../validations/process-upload-photo.validation';

const router = Router();

// Documents and vehicle photos share these routes; the permission follows the row's kind.
const canView = requireAnyAccess(['vehicle-documents', 'view'], ['vehicle-photos', 'view']);

/** Adding a row: `kind` VEHICLE = a vehicle photo, anything else = a document. */
const uploadRef = (kind: unknown): AccessRef =>
  kind === 'VEHICLE' ? ['vehicle-photos', 'upload'] : ['vehicle-documents', 'upload'];

/** Replace / delete: checked against the stored row's kind (missing row → the handler 404s). */
const byStoredKind = (document: AccessRef, vehicle: AccessRef): RequestHandler =>
  requireAccessBy(async (req) => {
    const kind = await getProcessUploadPhotoKind(String(req.params.id));
    if (!kind) return null;
    return kind === 'VEHICLE' ? vehicle : document;
  });

router.use(authenticate);

router.get(
  '/',
  canView,
  validate(listProcessUploadPhotosSchema),
  asyncHandler(listProcessUploadPhotosHandler),
);

// Photo Bin (deleted documents / vehicle photos, restorable for 7 days). Registered BEFORE `/:id` so
// `GET /bin` is not read as a photo id.
router.get(
  '/bin',
  requireAccess('photo-bin', 'view'),
  validate(listPhotoBinSchema),
  asyncHandler(listPhotoBinHandler),
);

router.post(
  '/bin/:id/restore',
  requireAccess('photo-bin', 'restore'),
  validate(restorePhotoFromBinSchema),
  asyncHandler(restorePhotoFromBinHandler),
);

router.delete(
  '/bin/:id',
  requireAccess('photo-bin', 'delete-forever'),
  validate(deletePhotoFromBinSchema),
  asyncHandler(deletePhotoFromBinHandler),
);

// Bulk items carry no kind: every row is created as a document.
router.post(
  '/bulk',
  requireAccess('vehicle-documents', 'upload'),
  validate(bulkCreateProcessUploadPhotosSchema),
  asyncHandler(bulkCreateProcessUploadPhotosHandler),
);

router.post(
  '/',
  requireAccessBy((req) =>
    Promise.resolve(uploadRef((req.body as { kind?: unknown } | undefined)?.kind)),
  ),
  validate(createProcessUploadPhotoSchema),
  asyncHandler(createProcessUploadPhotoHandler),
);

router.get(
  '/:id',
  canView,
  validate(getProcessUploadPhotoByIdSchema),
  asyncHandler(getProcessUploadPhotoByIdHandler),
);

router.patch(
  '/:id',
  byStoredKind(['vehicle-documents', 'replace'], ['vehicle-photos', 'upload']),
  validate(updateProcessUploadPhotoSchema),
  asyncHandler(updateProcessUploadPhotoHandler),
);

router.patch(
  '/:id/star',
  requireAccess('vehicle-photos', 'set-profile'),
  validate(starProcessUploadPhotoSchema),
  asyncHandler(setStarredVehiclePhotoHandler),
);

router.delete(
  '/:id',
  byStoredKind(['vehicle-documents', 'delete'], ['vehicle-photos', 'delete']),
  validate(deleteProcessUploadPhotoSchema),
  asyncHandler(deleteProcessUploadPhotoHandler),
);

export default router;
