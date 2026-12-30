import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess, requireAnyAccess } from '../middlewares/access.middleware';
import {
  createVehicleProcessHandler,
  startVehicleProcessWithVehicleHandler,
  listVehicleProcessesHandler,
  listAgentBoardProcessesHandler,
  getVehicleProcessByIdHandler,
  getVehicleProcessDetailsHandler,
  updateVehicleProcessHandler,
  updateVehicleProcessAgentStatusHandler,
  setVehicleProcessReceiptHandler,
  deleteVehicleProcessReceiptHandler,
  setVehicleProcessTrackingHandler,
  setVehicleProcessStatusHandler,
  setVehicleProcessSoldDateHandler,
  setVehicleProcessTagsHandler,
  setVehicleProcessReferencesHandler,
  deleteVehicleProcessHandler,
  restoreVehicleProcessHandler,
  permanentlyDeleteVehicleProcessHandler,
  bulkRestoreProcessesHandler,
  bulkPermanentlyDeleteProcessesHandler,
  listBinProcessesHandler,
  listAgentBinProcessesHandler,
} from '../controllers/vehicle-process.controller';
import {
  createVehicleProcessSchema,
  startVehicleProcessWithVehicleSchema,
  listVehicleProcessesSchema,
  listBinProcessesSchema,
  bulkBinActionSchema,
  getVehicleProcessByIdSchema,
  getVehicleProcessDetailsSchema,
  updateVehicleProcessSchema,
  updateVehicleProcessAgentStatusSchema,
  setVehicleProcessReceiptSchema,
  setVehicleProcessTrackingSchema,
  setVehicleProcessStatusSchema,
  setVehicleProcessSoldDateSchema,
  setVehicleProcessTagsSchema,
  setVehicleProcessReferencesSchema,
} from '../validations/vehicle-process.validation';
import { exportProcessesHandler } from '../controllers/process-export.controller';
import { exportProcessesSchema } from '../validations/process-export.validation';
import {
  listProcessCommentsHandler,
  createProcessCommentHandler,
  updateProcessCommentHandler,
  deleteProcessCommentHandler,
} from '../controllers/process-comment.controller';
import {
  listProcessCommentsSchema,
  createProcessCommentSchema,
  updateProcessCommentSchema,
  deleteProcessCommentSchema,
} from '../validations/process-comment.validation';

const router = Router();

/** All vehicle-process routes require a valid JWT. */
router.use(authenticate);

router.post(
  '/start',
  requireAccess('vehicles', 'create'),
  validate(startVehicleProcessWithVehicleSchema),
  asyncHandler(startVehicleProcessWithVehicleHandler),
);

router.post(
  '/',
  requireAccess('vehicles', 'create'),
  validate(createVehicleProcessSchema),
  asyncHandler(createVehicleProcessHandler),
);
router.get(
  '/',
  // The dashboard's recent list and search read this list too.
  requireAnyAccess(['vehicles', 'list'], ['dashboard', 'view']),
  validate(listVehicleProcessesSchema),
  asyncHandler(listVehicleProcessesHandler),
);
// Literal paths — must precede `/:id` so they are not captured as an id.
router.get(
  '/agent-board',
  requireAnyAccess(['agent-board', 'view'], ['vehicles', 'list'], ['assignments', 'list']),
  asyncHandler(listAgentBoardProcessesHandler),
);
// Export the dealer's processes over a date range as an Excel/PDF file (streams a binary download).
// Dealer app only: the agent app has no export page, so agents are refused.
router.get(
  '/export',
  requireAccess('export', 'export'),
  validate(exportProcessesSchema),
  asyncHandler(exportProcessesHandler),
);
// Recycle bin: soft-deleted processes (auto-purged 7 days after deletion).
router.get(
  '/bin',
  requireAccess('bin', 'list'),
  validate(listBinProcessesSchema),
  asyncHandler(listBinProcessesHandler),
);
// Agent-global recycle bin: the caller agent's binned processes across all placeholder dealers they own.
router.get(
  '/agent-bin',
  requireAccess('bin', 'list'),
  validate(listBinProcessesSchema),
  asyncHandler(listAgentBinProcessesHandler),
);
// Bulk (multi-select) bin actions — literal `/bin/*` paths, kept before `/:id` so they aren't captured.
router.post(
  '/bin/restore',
  requireAccess('bin', 'restore'),
  validate(bulkBinActionSchema),
  asyncHandler(bulkRestoreProcessesHandler),
);
router.post(
  '/bin/permanent-delete',
  requireAccess('bin', 'delete-forever'),
  validate(bulkBinActionSchema),
  asyncHandler(bulkPermanentlyDeleteProcessesHandler),
);
router.get(
  '/:id/details',
  requireAccess('vehicles', 'view'),
  validate(getVehicleProcessDetailsSchema),
  asyncHandler(getVehicleProcessDetailsHandler),
);
router.get(
  '/:id',
  requireAccess('vehicles', 'view'),
  validate(getVehicleProcessByIdSchema),
  asyncHandler(getVehicleProcessByIdHandler),
);
router.patch(
  '/:id/agent-status',
  requireAnyAccess(['vehicles', 'change-status'], ['agent-board', 'move']),
  validate(updateVehicleProcessAgentStatusSchema),
  asyncHandler(updateVehicleProcessAgentStatusHandler),
);
// Agent-only RTO receipt (PDF/image, dealer can download) + RC-book tracking number.
router.patch(
  '/:id/receipt',
  requireAccess('rto-receipt', 'update'),
  validate(setVehicleProcessReceiptSchema),
  asyncHandler(setVehicleProcessReceiptHandler),
);
router.delete(
  '/:id/receipt',
  requireAccess('rto-receipt', 'update'),
  validate(getVehicleProcessByIdSchema),
  asyncHandler(deleteVehicleProcessReceiptHandler),
);
router.patch(
  '/:id/tracking',
  requireAccess('rto-receipt', 'update'),
  validate(setVehicleProcessTrackingSchema),
  asyncHandler(setVehicleProcessTrackingHandler),
);
// Fixed lifecycle status (Sold/Complete/Scrap; null = open). Enforces one open process per vehicle.
router.patch(
  '/:id/status',
  requireAccess('vehicles', 'change-status'),
  validate(setVehicleProcessStatusSchema),
  asyncHandler(setVehicleProcessStatusHandler),
);
// Edit the recorded sold date of a sold process.
router.patch(
  '/:id/sold-date',
  requireAccess('vehicles', 'update'),
  validate(setVehicleProcessSoldDateSchema),
  asyncHandler(setVehicleProcessSoldDateHandler),
);
// Full-replace the process's tags (Finder-style labels).
router.put(
  '/:id/tags',
  requireAccess('vehicles', 'manage-tags'),
  validate(setVehicleProcessTagsSchema),
  asyncHandler(setVehicleProcessTagsHandler),
);
// Set or remove who referred the seller / the buyer (after creation).
router.put(
  '/:id/references',
  requireAccess('vehicles', 'update'),
  validate(setVehicleProcessReferencesSchema),
  asyncHandler(setVehicleProcessReferencesHandler),
);
router.patch(
  '/:id',
  requireAccess('vehicles', 'update'),
  validate(updateVehicleProcessSchema),
  asyncHandler(updateVehicleProcessHandler),
);
// Soft delete → recycle bin (kept 7 days). Restore, or permanently hard-delete, a binned process.
router.delete(
  '/:id',
  requireAccess('vehicles', 'delete'),
  validate(getVehicleProcessByIdSchema),
  asyncHandler(deleteVehicleProcessHandler),
);
router.post(
  '/:id/restore',
  requireAccess('bin', 'restore'),
  validate(getVehicleProcessByIdSchema),
  asyncHandler(restoreVehicleProcessHandler),
);
router.delete(
  '/:id/permanent',
  requireAccess('bin', 'delete-forever'),
  validate(getVehicleProcessByIdSchema),
  asyncHandler(permanentlyDeleteVehicleProcessHandler),
);

// Shared, per-process comment thread (dealer owner ↔ assigned/managing agent).
router.get(
  '/:id/comments',
  requireAccess('vehicle-comments', 'view'),
  validate(listProcessCommentsSchema),
  asyncHandler(listProcessCommentsHandler),
);
router.post(
  '/:id/comments',
  requireAccess('vehicle-comments', 'create'),
  validate(createProcessCommentSchema),
  asyncHandler(createProcessCommentHandler),
);
router.patch(
  '/:id/comments/:commentId',
  requireAccess('vehicle-comments', 'create'),
  validate(updateProcessCommentSchema),
  asyncHandler(updateProcessCommentHandler),
);
router.delete(
  '/:id/comments/:commentId',
  requireAccess('vehicle-comments', 'create'),
  validate(deleteProcessCommentSchema),
  asyncHandler(deleteProcessCommentHandler),
);

export default router;
