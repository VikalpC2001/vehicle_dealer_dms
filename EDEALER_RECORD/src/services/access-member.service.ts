import { StatusCodes } from 'http-status-codes';
import { AppError } from '../utils/app-error';
import type { AccessApp } from '../config/access-catalog';
import * as accessCatalogRepository from '../repositories/access-catalog.repository';
import * as accessRoleRepository from '../repositories/access-role.repository';
import * as memberAccessRepository from '../repositories/member-access.repository';
import type {
  MemberAccessRow,
  MemberListRow,
  OverrideChange,
} from '../repositories/member-access.repository';
import * as userRepository from '../repositories/user.repository';
import * as dealerRepository from '../repositories/dealer.repository';
import * as agentRepository from '../repositories/agent.repository';
import { resolveMemberRights, type EffectiveRights } from './access-rights.service';
import { ensureBuiltInRole } from './access-role.service';
import { assertMemberEmailVerified } from './member-email.service';
import { assertMobileNotTaken, hashPassword } from './password-auth.service';
import { recordSessionState } from './session-version.service';

/** A team member in the Team list. */
export interface MemberDto {
  memberId: string;
  userId: string;
  userName: string;
  emailId: string;
  mobileNo: string;
  isOwner: boolean;
  /** The member's role; for a member with no role this is the firm's built-in role. */
  roleId: string | null;
  roleName: string | null;
  /** True when the member is on the firm's built-in role. */
  builtInRole: boolean;
  overrideCount: number;
  /** False when an owner (or the super admin) turned this login's access off. */
  isActive: boolean;
  /** When the access was turned off (null while on). */
  deactivatedAt: Date | null;
  /** True for the caller's own row. */
  isYou: boolean;
  createdAt: Date;
}

/** One stored override. */
export interface MemberOverrideDto {
  actionId: string;
  allowed: boolean;
}

/** A member with their overrides and what they can do, for the member permission editor. */
export interface MemberAccessDto {
  member: MemberDto;
  overrides: MemberOverrideDto[];
  effective: EffectiveRights;
}

/** Who is making the change (to stop people changing their own permissions). */
export interface AccessCaller {
  userId: string;
  isOwner: boolean;
  roleId: string | null;
}

const memberNotFound = (): AppError =>
  new AppError('Team member not found', StatusCodes.NOT_FOUND, 4257);

const ownerHasFullAccess = (): AppError =>
  new AppError(
    'The owner always has full access. Roles and one-off permissions do not apply.',
    StatusCodes.BAD_REQUEST,
    4256,
  );

const notYourself = (): AppError =>
  new AppError(
    'You cannot change your own role or permissions. Ask your firm owner.',
    StatusCodes.FORBIDDEN,
    4260,
  );

function toMemberDto(
  row: MemberListRow,
  builtIn: { roleId: string; roleName: string },
  callerUserId: string,
): MemberDto {
  const onBuiltIn = !row.isOwner && (row.accessRoleId === null || row.roleSystemKey !== null);
  return {
    memberId: row.memberId,
    userId: row.userId,
    userName: row.userName,
    emailId: row.emailId,
    mobileNo: row.mobileNo,
    isOwner: row.isOwner,
    roleId: row.isOwner ? null : (row.accessRoleId ?? builtIn.roleId),
    roleName: row.isOwner ? null : (row.roleName ?? builtIn.roleName),
    builtInRole: onBuiltIn,
    overrideCount: row.isOwner ? 0 : row.overrideCount,
    isActive: row.isActive,
    deactivatedAt: row.deactivatedAt,
    isYou: row.userId === callerUserId,
    createdAt: row.createdAt,
  };
}

/**
 * Lists the firm's team (owner first) with each member's role.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param callerUserId - The caller (marks their own row).
 */
export async function listMembers(
  app: AccessApp,
  firmId: string,
  callerUserId: string,
): Promise<MemberDto[]> {
  const builtIn = await ensureBuiltInRole(app, firmId);
  const rows = await memberAccessRepository.listFirmMembers(app, firmId);
  return rows.map((r) => toMemberDto(r, builtIn, callerUserId));
}

/** Loads a member of the firm (404 when not in this firm). */
async function getFirmMember(
  app: AccessApp,
  firmId: string,
  memberId: string,
): Promise<MemberAccessRow> {
  const member = await memberAccessRepository.findMemberAccessById(app, memberId);
  if (!member || member.firmId !== firmId) throw memberNotFound();
  return member;
}

/**
 * Gets one member with their overrides and resolved rights (the owner's preview).
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param memberId - Member id.
 * @param callerUserId - The caller.
 */
export async function getMemberAccess(
  app: AccessApp,
  firmId: string,
  memberId: string,
  callerUserId: string,
): Promise<MemberAccessDto> {
  const member = await getFirmMember(app, firmId, memberId);
  const list = await listMembers(app, firmId, callerUserId);
  const dto = list.find((m) => m.memberId === memberId);
  if (!dto) throw memberNotFound();
  return {
    member: dto,
    overrides: member.isOwner
      ? []
      : member.overrides.map((o) => ({ actionId: o.actionId, allowed: o.allowed })),
    effective: await resolveMemberRights(member),
  };
}

/**
 * Checks a role can be given to a member of this firm and returns what to store: `null` for the
 * built-in role (choosing it is the same as no role), otherwise the role id.
 *
 * @throws 404/4254 for another firm's or unknown role; 409/4262 for a switched-off role.
 */
async function resolveGivableRole(
  app: AccessApp,
  firmId: string,
  roleId: string | null,
): Promise<string | null> {
  if (roleId === null) return null;
  const role = await accessRoleRepository.findRoleWithGrants(roleId);
  if (!role || role.typeId !== firmId || role.roleType !== app) {
    throw new AppError('Role not found', StatusCodes.NOT_FOUND, 4254);
  }
  if (!role.isActive) {
    throw new AppError(
      'This role is switched off. Switch it on first.',
      StatusCodes.CONFLICT,
      4262,
    );
  }
  return role.systemKey !== null ? null : role.roleId;
}

/** Refuses changes to the owner and to the caller's own permissions. */
function assertChangeable(member: MemberAccessRow, caller: AccessCaller): void {
  if (member.isOwner) throw ownerHasFullAccess();
  if (member.userId === caller.userId) throw notYourself();
}

/**
 * Gives a member a role (`null` = the firm's built-in role). When the role really changes, the
 * member's one-off overrides are cleared: they were tuned against the old role.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param memberId - Member id.
 * @param roleId - Role id of the same firm, or null.
 * @param caller - Who is making the change.
 * @returns The member's new state.
 */
export async function setMemberRole(
  app: AccessApp,
  firmId: string,
  memberId: string,
  roleId: string | null,
  caller: AccessCaller,
): Promise<MemberAccessDto> {
  const member = await getFirmMember(app, firmId, memberId);
  assertChangeable(member, caller);

  const target = await resolveGivableRole(app, firmId, roleId);
  const current = member.accessRole?.systemKey ? null : member.accessRoleId;
  if (current !== target) {
    await memberAccessRepository.setMemberRole(app, memberId, target);
  }
  return getMemberAccess(app, firmId, memberId, caller.userId);
}

/**
 * Applies one-off permission changes to a member: `true` force-allow, `false` force-deny, `null`
 * back to the role default. Any switched-on action of the app may be changed, including actions on
 * pages the member's role does not grant (that opens the page for this member only).
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param memberId - Member id.
 * @param changes - The changes (a diff, not the full set).
 * @param caller - Who is making the change.
 * @returns The member's new state.
 */
export async function saveMemberOverrides(
  app: AccessApp,
  firmId: string,
  memberId: string,
  changes: OverrideChange[],
  caller: AccessCaller,
): Promise<MemberAccessDto> {
  const member = await getFirmMember(app, firmId, memberId);
  assertChangeable(member, caller);

  const catalog = await accessCatalogRepository.findCatalog(app, false);
  const known = new Set(
    catalog.flatMap((m) => m.pages.flatMap((p) => p.actions.map((a) => a.actionId))),
  );
  const byAction = new Map<string, OverrideChange>();
  for (const change of changes) {
    if (!known.has(change.actionId)) {
      throw new AppError('Unknown action in the permissions', StatusCodes.BAD_REQUEST, 4255);
    }
    byAction.set(change.actionId, change);
  }
  await memberAccessRepository.applyMemberOverrides(app, memberId, Array.from(byAction.values()));
  return getMemberAccess(app, firmId, memberId, caller.userId);
}

/** Who is adding a member or changing owners. */
export interface MemberActor {
  userId: string;
  /** The platform super admin (may add owners to any firm). */
  isSuperAdmin: boolean;
  /** An owner of this firm. */
  isOwner: boolean;
  /** May give roles (`team.assign-roles`); without it a new member gets the built-in role. */
  canAssignRoles: boolean;
}

/** A new member: their login, how the email was checked, and their access. */
export interface AddMemberInput {
  userName: string;
  emailId: string;
  mobileNo: string;
  password: string;
  /** From `POST /access/members/email-code/verify`. */
  emailToken: string;
  /** The member's role; `null`/missing = the firm's built-in role. Ignored for an owner. */
  roleId?: string | null;
  /** Add as an owner (full access). Only an owner or the super admin may. */
  isOwner?: boolean;
}

const onlyOwnersManageOwners = (): AppError =>
  new AppError('Only an owner can add or change owners', StatusCodes.FORBIDDEN, 4263);

const cannotGiveRoles = (): AppError =>
  new AppError(
    'You do not have permission to do this. Ask your firm owner to allow it.',
    StatusCodes.FORBIDDEN,
    4250,
  );

/**
 * Adds a team member: a new login (email checked with a code) linked to the firm, with a role
 * (default: the firm's built-in role) or as an owner.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param input - The new login and access.
 * @param actor - Who is adding them.
 * @returns The new member, as the team list shows them.
 * @throws 400/4265 email not checked; 409/4091 email taken; 409/4096 mobile number taken;
 *   403/4263 owner by a non-owner;
 *   403/4250 a role without `team.assign-roles`; 404/4254, 409/4262 for the role.
 */
export async function addMember(
  app: AccessApp,
  firmId: string,
  input: AddMemberInput,
  actor: MemberActor,
): Promise<MemberDto> {
  const emailId = input.emailId.trim().toLowerCase();
  assertMemberEmailVerified(input.emailToken, actor.userId, emailId);

  const asOwner = input.isOwner === true;
  if (asOwner && !actor.isOwner && !actor.isSuperAdmin) throw onlyOwnersManageOwners();

  let accessRoleId: string | null = null;
  if (!asOwner) {
    accessRoleId = await resolveGivableRole(app, firmId, input.roleId ?? null);
    if (accessRoleId !== null && !actor.canAssignRoles) throw cannotGiveRoles();
  }

  if (await userRepository.findUserByEmail(emailId)) {
    throw new AppError('An account with this email already exists', StatusCodes.CONFLICT, 4091);
  }
  await assertMobileNotTaken(input.mobileNo);

  const memberId = await memberAccessRepository.createMemberWithUser(app, firmId, {
    userName: input.userName.trim(),
    emailId,
    mobileNo: input.mobileNo.trim(),
    passwordHash: await hashPassword(input.password),
    isOwner: asOwner,
    accessRoleId,
  });
  const members = await listMembers(app, firmId, actor.userId);
  const added = members.find((m) => m.memberId === memberId);
  if (!added) throw memberNotFound();
  return added;
}

/**
 * Makes a member an owner, or takes their owner access away (they go back to the built-in role).
 * Only an owner of the firm, or the super admin, may. Nobody changes their own owner access, and a
 * firm always keeps at least one owner whose access is on.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param memberId - Member id.
 * @param isOwner - The new owner state.
 * @param actor - Who is changing it.
 * @returns The member after the change.
 * @throws 403/4263 not an owner; 403/4260 yourself; 404/4257 member; 409/4264 the last owner.
 */
export async function setMemberOwner(
  app: AccessApp,
  firmId: string,
  memberId: string,
  isOwner: boolean,
  actor: MemberActor,
): Promise<MemberDto> {
  if (!actor.isOwner && !actor.isSuperAdmin) throw onlyOwnersManageOwners();
  const member = await getFirmMember(app, firmId, memberId);
  if (member.userId === actor.userId) {
    throw new AppError('You cannot change your own owner access', StatusCodes.FORBIDDEN, 4260);
  }

  const outcome = await memberAccessRepository.setMemberOwner(
    app,
    firmId,
    memberId,
    isOwner,
    actor.isSuperAdmin ? null : actor.userId,
  );
  if (outcome === 'member-not-found') throw memberNotFound();
  if (outcome === 'caller-not-owner') throw onlyOwnersManageOwners();
  if (outcome === 'last-owner') {
    throw new AppError(
      'A firm needs at least one owner whose access is on. Make someone else an owner first.',
      StatusCodes.CONFLICT,
      4264,
    );
  }

  const members = await listMembers(app, firmId, actor.userId);
  const updated = members.find((m) => m.memberId === memberId);
  if (!updated) throw memberNotFound();
  return updated;
}

const onlyOwnersSwitchAccess = (): AppError =>
  new AppError('Only an owner can turn access on or off', StatusCodes.FORBIDDEN, 4269);

/**
 * Turns a member's access off or on. Off: the person cannot sign in, and every session of theirs
 * ends (all devices; an open screen notices on its next request or heartbeat). On: they can sign in
 * again. Their role, one-off changes and owner flag are kept either way.
 *
 * Only an owner of the firm, or the super admin, may — for team members and owners alike. Nobody
 * turns their own access off, and a firm always keeps at least one owner whose access is on.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param memberId - Member id.
 * @param isActive - On (true) or off (false).
 * @param actor - Who is changing it.
 * @returns The member after the change.
 * @throws 403/4269 not an owner; 403/4260 yourself; 404/4257 member; 409/4264 the last owner.
 */
export async function setMemberActive(
  app: AccessApp,
  firmId: string,
  memberId: string,
  isActive: boolean,
  actor: MemberActor,
): Promise<MemberDto> {
  if (!actor.isOwner && !actor.isSuperAdmin) throw onlyOwnersSwitchAccess();
  const member = await getFirmMember(app, firmId, memberId);
  if (member.userId === actor.userId) {
    throw new AppError('You cannot turn off your own access', StatusCodes.FORBIDDEN, 4260);
  }

  const outcome = await memberAccessRepository.setMemberActive(
    app,
    firmId,
    memberId,
    isActive,
    actor.isSuperAdmin ? null : actor.userId,
  );
  if (outcome.kind === 'member-not-found') throw memberNotFound();
  if (outcome.kind === 'caller-not-owner') throw onlyOwnersSwitchAccess();
  if (outcome.kind === 'last-owner') {
    throw new AppError(
      'A firm needs at least one owner whose access is on. Turn on or add another owner first.',
      StatusCodes.CONFLICT,
      4264,
    );
  }
  // This instance applies it on the very next request; others within the session cache's 5 seconds.
  recordSessionState(outcome.userId, {
    version: outcome.tokenVersion,
    memberActive: outcome.isActive,
  });

  const members = await listMembers(app, firmId, actor.userId);
  const updated = members.find((m) => m.memberId === memberId);
  if (!updated) throw memberNotFound();
  return updated;
}

/**
 * The firm the super admin is managing logins for.
 *
 * @param kind - `dealer` or `agent` (from the URL).
 * @param firmId - Dealer id or agent id.
 * @returns The firm's app.
 * @throws 404/4043 or 404/4044 unknown firm; 400/4268 an agent's own (placeholder) dealer, which has no logins.
 */
export async function resolveAdminFirm(
  kind: 'dealer' | 'agent',
  firmId: string,
): Promise<AccessApp> {
  if (kind === 'dealer') {
    const dealer = await dealerRepository.findDealerById(firmId);
    if (!dealer) throw new AppError('Dealer not found', StatusCodes.NOT_FOUND, 4043);
    if (dealer.isPlaceholder) {
      throw new AppError(
        'This dealer is kept by an agent and has no logins',
        StatusCodes.BAD_REQUEST,
        4268,
      );
    }
    return 'DEALER';
  }
  const agent = await agentRepository.findAgentById(firmId);
  if (!agent) throw new AppError('Agent not found', StatusCodes.NOT_FOUND, 4044);
  return 'AGENT';
}
