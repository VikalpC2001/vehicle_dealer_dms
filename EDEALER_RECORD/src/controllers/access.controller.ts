import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { AppError } from '../utils/app-error';
import { sendSuccess } from '../utils/api-response';
import { assertSuperAdmin } from '../utils/dealer-scope';
import type { AccessApp } from '../config/access-catalog';
import { getRequestRights } from '../middlewares/access.middleware';
import { rightsAllow } from '../services/access-rights.service';
import { sendMemberEmailCode, verifyMemberEmailCode } from '../services/member-email.service';
import {
  getAdminCatalogTree,
  getCatalogTree,
  updateCatalogRow,
} from '../services/access-catalog.service';
import {
  createRole,
  deleteRole,
  getRole,
  listRoles,
  saveRoleMatrix,
  updateRole,
} from '../services/access-role.service';
import {
  addMember,
  getMemberAccess,
  listMembers,
  resolveAdminFirm,
  saveMemberOverrides,
  setMemberActive,
  setMemberOwner,
  setMemberRole,
  type AccessCaller,
  type MemberActor,
} from '../services/access-member.service';
import type {
  AddMemberBody,
  AdminAddMemberBody,
  AdminFirmParams,
  AdminSetMemberActiveParams,
  AdminSetMemberOwnerParams,
  SendMemberEmailCodeBody,
  SetMemberActiveBody,
  SetMemberOwnerBody,
  VerifyMemberEmailCodeBody,
  AdminCatalogQuery,
  CreateAccessRoleBody,
  SaveMemberOverridesBody,
  SaveRoleMatrixBody,
  SetMemberRoleBody,
  UpdateAccessRoleBody,
  UpdateCatalogRowBody,
  UpdateCatalogRowParams,
} from '../validations/access.validation';

/** The caller's firm (from their fresh rights) and who they are. */
interface FirmContext {
  app: AccessApp;
  firmId: string;
  caller: AccessCaller;
}

/** Roles live inside a dealer or agent firm; the super admin and logins with no firm get 400/4259. */
async function firmContext(req: Request): Promise<FirmContext> {
  const rights = await getRequestRights(req);
  if ((rights.app !== 'DEALER' && rights.app !== 'AGENT') || !rights.member) {
    throw new AppError(
      'Roles and permissions are managed inside a dealer or agent firm',
      StatusCodes.BAD_REQUEST,
      4259,
    );
  }
  return {
    app: rights.app,
    firmId: rights.member.firmId,
    caller: {
      userId: req.user.sub,
      isOwner: rights.member.isOwner,
      roleId: rights.member.roleId,
    },
  };
}

/** GET /access/me — the caller's resolved rights (drives menus, page guards and buttons). */
export async function getMyAccessHandler(req: Request, res: Response): Promise<void> {
  sendSuccess(res, 'Access retrieved', await getRequestRights(req));
}

/** GET /access/catalog — the caller's app catalog (switched-on rows), for the editors. */
export async function getCatalogHandler(req: Request, res: Response): Promise<void> {
  const { app } = await firmContext(req);
  sendSuccess(res, 'Access catalog retrieved', await getCatalogTree(app));
}

/** GET /access/roles */
export async function listRolesHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId } = await firmContext(req);
  sendSuccess(res, 'Roles retrieved', await listRoles(app, firmId));
}

/** POST /access/roles */
export async function createRoleHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId } = await firmContext(req);
  const role = await createRole(app, firmId, req.body as CreateAccessRoleBody);
  sendSuccess(res, 'Role created', role, StatusCodes.CREATED);
}

/** GET /access/roles/:id */
export async function getRoleHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId } = await firmContext(req);
  sendSuccess(res, 'Role retrieved', await getRole(app, firmId, req.params.id));
}

/** PATCH /access/roles/:id */
export async function updateRoleHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId } = await firmContext(req);
  const role = await updateRole(app, firmId, req.params.id, req.body as UpdateAccessRoleBody);
  sendSuccess(res, 'Role updated', role);
}

/** DELETE /access/roles/:id */
export async function deleteRoleHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId } = await firmContext(req);
  await deleteRole(app, firmId, req.params.id);
  sendSuccess(res, 'Role deleted', null);
}

/** PUT /access/roles/:id/matrix */
export async function saveRoleMatrixHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId, caller } = await firmContext(req);
  const role = await saveRoleMatrix(
    app,
    firmId,
    req.params.id,
    req.body as SaveRoleMatrixBody,
    caller,
  );
  sendSuccess(res, 'Permissions saved', role);
}

/** GET /access/members */
export async function listMembersHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId, caller } = await firmContext(req);
  sendSuccess(res, 'Team retrieved', await listMembers(app, firmId, caller.userId));
}

/** GET /access/members/:memberId */
export async function getMemberHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId, caller } = await firmContext(req);
  const member = await getMemberAccess(app, firmId, req.params.memberId, caller.userId);
  sendSuccess(res, 'Team member retrieved', member);
}

/** PUT /access/members/:memberId/role */
export async function setMemberRoleHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId, caller } = await firmContext(req);
  const { roleId } = req.body as SetMemberRoleBody;
  const member = await setMemberRole(app, firmId, req.params.memberId, roleId, caller);
  sendSuccess(res, 'Role given', member);
}

/** PUT /access/members/:memberId/overrides */
export async function saveMemberOverridesHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId, caller } = await firmContext(req);
  const { overrides } = req.body as SaveMemberOverridesBody;
  const member = await saveMemberOverrides(app, firmId, req.params.memberId, overrides, caller);
  sendSuccess(res, 'Permissions saved', member);
}

/** GET /access/admin/catalog?app= — super admin: the whole catalog with switches and counts. */
export async function getAdminCatalogHandler(req: Request, res: Response): Promise<void> {
  assertSuperAdmin(req);
  const { app } = req.query as unknown as AdminCatalogQuery;
  sendSuccess(res, 'Access catalog retrieved', await getAdminCatalogTree(app));
}

/** PATCH /access/admin/catalog/:kind/:id — super admin: rename or switch a catalog row. */
export async function updateCatalogRowHandler(req: Request, res: Response): Promise<void> {
  assertSuperAdmin(req);
  const { kind, id } = req.params as unknown as UpdateCatalogRowParams;
  await updateCatalogRow(kind, id, req.body as UpdateCatalogRowBody);
  sendSuccess(res, 'Catalog item updated', null);
}

/** The super admin as the actor of a member change (may add and change owners anywhere). */
const superAdminActor = (req: Request): MemberActor => ({
  userId: req.user.sub,
  isSuperAdmin: true,
  isOwner: false,
  canAssignRoles: true,
});

/** The caller (in their firm) as the actor of a member change. */
async function firmActor(
  req: Request,
): Promise<{ app: AccessApp; firmId: string; actor: MemberActor }> {
  const { app, firmId, caller } = await firmContext(req);
  const rights = await getRequestRights(req);
  return {
    app,
    firmId,
    actor: {
      userId: caller.userId,
      isSuperAdmin: false,
      isOwner: caller.isOwner,
      canAssignRoles: rightsAllow(rights, 'team', 'assign-roles'),
    },
  };
}

/**
 * POST /access/members/email-code — email a code to a new team member's address. Firm members with
 * `team.add-member` (the code mail names their firm) and the super admin.
 */
export async function sendMemberEmailCodeHandler(req: Request, res: Response): Promise<void> {
  const { emailId } = req.body as SendMemberEmailCodeBody;
  const firm = req.user.isSuperAdmin ? null : await firmContext(req);
  const result = await sendMemberEmailCode(
    req.user.sub,
    emailId,
    firm ? { app: firm.app, firmId: firm.firmId } : null,
  );
  sendSuccess(res, 'Code sent', result);
}

/** POST /access/members/email-code/verify — check the code; returns the `emailToken` for adding. */
export async function verifyMemberEmailCodeHandler(req: Request, res: Response): Promise<void> {
  const { emailId, code } = req.body as VerifyMemberEmailCodeBody;
  sendSuccess(res, 'Email confirmed', await verifyMemberEmailCode(req.user.sub, emailId, code));
}

/** POST /access/members — add a team member (new login, checked email, role or owner). */
export async function addMemberHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId, actor } = await firmActor(req);
  const member = await addMember(app, firmId, req.body as AddMemberBody, actor);
  sendSuccess(res, 'Team member added', member, StatusCodes.CREATED);
}

/** PUT /access/members/:memberId/owner — owners only: make a member an owner, or take it away. */
export async function setMemberOwnerHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId, actor } = await firmActor(req);
  const { isOwner } = req.body as SetMemberOwnerBody;
  const member = await setMemberOwner(app, firmId, req.params.memberId, isOwner, actor);
  sendSuccess(res, isOwner ? 'Owner added' : 'Owner access removed', member);
}

/** PUT /access/members/:memberId/active — owners only: turn a member's access off or on. */
export async function setMemberActiveHandler(req: Request, res: Response): Promise<void> {
  const { app, firmId, actor } = await firmActor(req);
  const { isActive } = req.body as SetMemberActiveBody;
  const member = await setMemberActive(app, firmId, req.params.memberId, isActive, actor);
  sendSuccess(res, isActive ? 'Access turned on' : 'Access turned off', member);
}

/** GET /access/admin/firms/:kind/:firmId/members — super admin: a firm's logins and owners. */
export async function adminListFirmMembersHandler(req: Request, res: Response): Promise<void> {
  assertSuperAdmin(req);
  const { kind, firmId } = req.params as unknown as AdminFirmParams;
  const app = await resolveAdminFirm(kind, firmId);
  sendSuccess(res, 'Team retrieved', await listMembers(app, firmId, req.user.sub));
}

/** POST /access/admin/firms/:kind/:firmId/members — super admin: add a login (owner or built-in role). */
export async function adminAddFirmMemberHandler(req: Request, res: Response): Promise<void> {
  assertSuperAdmin(req);
  const { kind, firmId } = req.params as unknown as AdminFirmParams;
  const app = await resolveAdminFirm(kind, firmId);
  const body = req.body as AdminAddMemberBody;
  const member = await addMember(app, firmId, { ...body, roleId: null }, superAdminActor(req));
  sendSuccess(res, 'Team member added', member, StatusCodes.CREATED);
}

/** PUT /access/admin/firms/:kind/:firmId/members/:memberId/owner — super admin: owner on/off. */
export async function adminSetFirmMemberOwnerHandler(req: Request, res: Response): Promise<void> {
  assertSuperAdmin(req);
  const { kind, firmId, memberId } = req.params as unknown as AdminSetMemberOwnerParams;
  const app = await resolveAdminFirm(kind, firmId);
  const { isOwner } = req.body as SetMemberOwnerBody;
  const member = await setMemberOwner(app, firmId, memberId, isOwner, superAdminActor(req));
  sendSuccess(res, isOwner ? 'Owner added' : 'Owner access removed', member);
}

/** PUT /access/admin/firms/:kind/:firmId/members/:memberId/active — super admin: access off/on. */
export async function adminSetFirmMemberActiveHandler(req: Request, res: Response): Promise<void> {
  assertSuperAdmin(req);
  const { kind, firmId, memberId } = req.params as unknown as AdminSetMemberActiveParams;
  const app = await resolveAdminFirm(kind, firmId);
  const { isActive } = req.body as SetMemberActiveBody;
  const member = await setMemberActive(app, firmId, memberId, isActive, superAdminActor(req));
  sendSuccess(res, isActive ? 'Access turned on' : 'Access turned off', member);
}
