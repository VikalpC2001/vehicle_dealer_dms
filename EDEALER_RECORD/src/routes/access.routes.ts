import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate } from '../middlewares/auth.middleware';
import { requireAccess } from '../middlewares/access.middleware';
import {
  addMemberHandler,
  adminAddFirmMemberHandler,
  adminListFirmMembersHandler,
  adminSetFirmMemberActiveHandler,
  adminSetFirmMemberOwnerHandler,
  sendMemberEmailCodeHandler,
  setMemberActiveHandler,
  setMemberOwnerHandler,
  verifyMemberEmailCodeHandler,
  createRoleHandler,
  deleteRoleHandler,
  getAdminCatalogHandler,
  getCatalogHandler,
  getMemberHandler,
  getMyAccessHandler,
  getRoleHandler,
  listMembersHandler,
  listRolesHandler,
  saveMemberOverridesHandler,
  saveRoleMatrixHandler,
  setMemberRoleHandler,
  updateCatalogRowHandler,
  updateRoleHandler,
} from '../controllers/access.controller';
import {
  addMemberSchema,
  adminAddMemberSchema,
  adminFirmSchema,
  adminSetMemberActiveSchema,
  adminSetMemberOwnerSchema,
  sendMemberEmailCodeSchema,
  setMemberActiveSchema,
  setMemberOwnerSchema,
  verifyMemberEmailCodeSchema,
  adminCatalogSchema,
  createAccessRoleSchema,
  memberIdSchema,
  roleIdSchema,
  saveMemberOverridesSchema,
  saveRoleMatrixSchema,
  setMemberRoleSchema,
  updateAccessRoleSchema,
  updateCatalogRowSchema,
} from '../validations/access.validation';

const router = Router();

router.use(authenticate);

const canView = requireAccess('team', 'view');
const canManageRoles = requireAccess('team', 'manage-roles');
const canAssign = requireAccess('team', 'assign-roles');
// The super admin passes every gate, so these also serve the super admin's "add login" screen.
const canAdd = requireAccess('team', 'add-member');

// Any signed-in user: their own rights.
router.get('/me', asyncHandler(getMyAccessHandler));

// Super admin: the catalog (literal paths before the firm routes).
router.get('/admin/catalog', validate(adminCatalogSchema), asyncHandler(getAdminCatalogHandler));
router.patch(
  '/admin/catalog/:kind/:id',
  validate(updateCatalogRowSchema),
  asyncHandler(updateCatalogRowHandler),
);

// Super admin: a firm's logins and owners (each handler asserts super admin).
router.get(
  '/admin/firms/:kind/:firmId/members',
  validate(adminFirmSchema),
  asyncHandler(adminListFirmMembersHandler),
);
router.post(
  '/admin/firms/:kind/:firmId/members',
  validate(adminAddMemberSchema),
  asyncHandler(adminAddFirmMemberHandler),
);
router.put(
  '/admin/firms/:kind/:firmId/members/:memberId/owner',
  validate(adminSetMemberOwnerSchema),
  asyncHandler(adminSetFirmMemberOwnerHandler),
);
router.put(
  '/admin/firms/:kind/:firmId/members/:memberId/active',
  validate(adminSetMemberActiveSchema),
  asyncHandler(adminSetFirmMemberActiveHandler),
);

// Adding a member: check their email with a code first (firm members with add-member, super admin).
router.post(
  '/members/email-code',
  canAdd,
  validate(sendMemberEmailCodeSchema),
  asyncHandler(sendMemberEmailCodeHandler),
);
router.post(
  '/members/email-code/verify',
  canAdd,
  validate(verifyMemberEmailCodeSchema),
  asyncHandler(verifyMemberEmailCodeHandler),
);

// Firm owner (or a member allowed to manage the team): catalog, roles, members.
router.get('/catalog', canView, asyncHandler(getCatalogHandler));

router.get('/roles', canView, asyncHandler(listRolesHandler));
router.post(
  '/roles',
  canManageRoles,
  validate(createAccessRoleSchema),
  asyncHandler(createRoleHandler),
);
router.get('/roles/:id', canView, validate(roleIdSchema), asyncHandler(getRoleHandler));
router.patch(
  '/roles/:id',
  canManageRoles,
  validate(updateAccessRoleSchema),
  asyncHandler(updateRoleHandler),
);
router.delete(
  '/roles/:id',
  canManageRoles,
  validate(roleIdSchema),
  asyncHandler(deleteRoleHandler),
);
router.put(
  '/roles/:id/matrix',
  canManageRoles,
  validate(saveRoleMatrixSchema),
  asyncHandler(saveRoleMatrixHandler),
);

router.get('/members', canView, asyncHandler(listMembersHandler));
router.post('/members', canAdd, validate(addMemberSchema), asyncHandler(addMemberHandler));
// Owners only (checked in the service); the gate keeps a switched-off Team page closed.
router.put(
  '/members/:memberId/owner',
  canView,
  validate(setMemberOwnerSchema),
  asyncHandler(setMemberOwnerHandler),
);
// Owners only (checked in the service): turn a member's access off or on.
router.put(
  '/members/:memberId/active',
  canView,
  validate(setMemberActiveSchema),
  asyncHandler(setMemberActiveHandler),
);
router.get('/members/:memberId', canView, validate(memberIdSchema), asyncHandler(getMemberHandler));
router.put(
  '/members/:memberId/role',
  canAssign,
  validate(setMemberRoleSchema),
  asyncHandler(setMemberRoleHandler),
);
router.put(
  '/members/:memberId/overrides',
  canAssign,
  validate(saveMemberOverridesSchema),
  asyncHandler(saveMemberOverridesHandler),
);

export default router;
