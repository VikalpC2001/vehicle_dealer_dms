import type { MemberPermissionOverride, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import type { RoleWithGrants } from './access-role.repository';

/** Which app a member belongs to: a dealer employee or an agent staff user. */
export type MemberApp = 'DEALER' | 'AGENT';

/** A member's access state: owner flag, role (with grants) and one-off overrides. */
export interface MemberAccessRow {
  app: MemberApp;
  /** DealerWiseUser.dwuId or AgentWiseUser.awuId. */
  memberId: string;
  /** Dealer id or agent id. */
  firmId: string;
  userId: string;
  isOwner: boolean;
  accessRoleId: string | null;
  accessRole: RoleWithGrants | null;
  overrides: MemberPermissionOverride[];
}

/** A member row for the team list. */
export interface MemberListRow {
  app: MemberApp;
  memberId: string;
  firmId: string;
  userId: string;
  userName: string;
  emailId: string;
  mobileNo: string;
  isOwner: boolean;
  accessRoleId: string | null;
  roleName: string | null;
  roleSystemKey: string | null;
  overrideCount: number;
  /** False when an owner turned this login's access off. */
  isActive: boolean;
  deactivatedAt: Date | null;
  createdAt: Date;
}

/** One change to a member's overrides: `true` grant, `false` deny, `null` back to the role default. */
export interface OverrideChange {
  actionId: string;
  allowed: boolean | null;
}

const accessInclude = {
  accessRole: { include: { rolePages: true, permissions: true } },
  overrides: true,
} satisfies Prisma.DealerWiseUserInclude;

const listInclude = {
  user: { select: { userName: true, emailId: true, mobileNo: true } },
  accessRole: { select: { roleName: true, systemKey: true } },
  _count: { select: { overrides: true } },
} satisfies Prisma.DealerWiseUserInclude;

type DealerAccess = Prisma.DealerWiseUserGetPayload<{ include: typeof accessInclude }>;
type AgentAccess = Prisma.AgentWiseUserGetPayload<{ include: typeof accessInclude }>;
type DealerList = Prisma.DealerWiseUserGetPayload<{ include: typeof listInclude }>;
type AgentList = Prisma.AgentWiseUserGetPayload<{ include: typeof listInclude }>;

const fromDealer = (row: DealerAccess): MemberAccessRow => ({
  app: 'DEALER',
  memberId: row.dwuId,
  firmId: row.dealerId,
  userId: row.userId,
  isOwner: row.isOwner,
  accessRoleId: row.accessRoleId,
  accessRole: row.accessRole,
  overrides: row.overrides,
});

const fromAgent = (row: AgentAccess): MemberAccessRow => ({
  app: 'AGENT',
  memberId: row.awuId,
  firmId: row.agentId,
  userId: row.userId,
  isOwner: row.isOwner,
  accessRoleId: row.accessRoleId,
  accessRole: row.accessRole,
  overrides: row.overrides,
});

const listFromDealer = (row: DealerList): MemberListRow => ({
  app: 'DEALER',
  memberId: row.dwuId,
  firmId: row.dealerId,
  userId: row.userId,
  userName: row.user.userName,
  emailId: row.user.emailId,
  mobileNo: row.user.mobileNo,
  isOwner: row.isOwner,
  accessRoleId: row.accessRoleId,
  roleName: row.accessRole?.roleName ?? null,
  roleSystemKey: row.accessRole?.systemKey ?? null,
  overrideCount: row._count.overrides,
  isActive: row.isActive,
  deactivatedAt: row.deactivatedAt,
  createdAt: row.createdAt,
});

const listFromAgent = (row: AgentList): MemberListRow => ({
  app: 'AGENT',
  memberId: row.awuId,
  firmId: row.agentId,
  userId: row.userId,
  userName: row.user.userName,
  emailId: row.user.emailId,
  mobileNo: row.user.mobileNo,
  isOwner: row.isOwner,
  accessRoleId: row.accessRoleId,
  roleName: row.accessRole?.roleName ?? null,
  roleSystemKey: row.accessRole?.systemKey ?? null,
  overrideCount: row._count.overrides,
  isActive: row.isActive,
  deactivatedAt: row.deactivatedAt,
  createdAt: row.createdAt,
});

/**
 * Finds the access state of the user's membership in an app (a user belongs to one firm per app).
 *
 * @param app - DEALER or AGENT.
 * @param userId - User id from the token.
 */
export async function findMemberAccessByUserId(
  app: MemberApp,
  userId: string,
): Promise<MemberAccessRow | null> {
  if (app === 'DEALER') {
    const row = await prisma.dealerWiseUser.findUnique({
      where: { userId },
      include: accessInclude,
    });
    return row ? fromDealer(row) : null;
  }
  const row = await prisma.agentWiseUser.findUnique({ where: { userId }, include: accessInclude });
  return row ? fromAgent(row) : null;
}

/**
 * Finds a member's access state by member id.
 *
 * @param app - DEALER or AGENT.
 * @param memberId - DealerWiseUser.dwuId or AgentWiseUser.awuId.
 */
export async function findMemberAccessById(
  app: MemberApp,
  memberId: string,
): Promise<MemberAccessRow | null> {
  if (app === 'DEALER') {
    const row = await prisma.dealerWiseUser.findUnique({
      where: { dwuId: memberId },
      include: accessInclude,
    });
    return row ? fromDealer(row) : null;
  }
  const row = await prisma.agentWiseUser.findUnique({
    where: { awuId: memberId },
    include: accessInclude,
  });
  return row ? fromAgent(row) : null;
}

/**
 * Lists a firm's members (owner first, then by join date) with their role and override count.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 */
export async function listFirmMembers(app: MemberApp, firmId: string): Promise<MemberListRow[]> {
  const orderBy = [{ isOwner: 'desc' as const }, { createdAt: 'asc' as const }];
  if (app === 'DEALER') {
    const rows = await prisma.dealerWiseUser.findMany({
      where: { dealerId: firmId },
      orderBy,
      include: listInclude,
    });
    return rows.map(listFromDealer);
  }
  const rows = await prisma.agentWiseUser.findMany({
    where: { agentId: firmId },
    orderBy,
    include: listInclude,
  });
  return rows.map(listFromAgent);
}

/**
 * Sets (or clears) a member's role. When the role really changes, every override of the member is
 * deleted in the same transaction: they were tuned against the old role.
 *
 * @param app - DEALER or AGENT.
 * @param memberId - Member id.
 * @param roleId - New role id, or `null` for the built-in role.
 */
export async function setMemberRole(
  app: MemberApp,
  memberId: string,
  roleId: string | null,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    if (app === 'DEALER') {
      await tx.memberPermissionOverride.deleteMany({ where: { dwuId: memberId } });
      await tx.dealerWiseUser.update({
        where: { dwuId: memberId },
        data: { accessRoleId: roleId },
      });
      return;
    }
    await tx.memberPermissionOverride.deleteMany({ where: { awuId: memberId } });
    await tx.agentWiseUser.update({ where: { awuId: memberId }, data: { accessRoleId: roleId } });
  });
}

/**
 * Applies override changes to a member in one transaction: upsert for grant/deny, delete for `null`.
 *
 * @param app - DEALER or AGENT.
 * @param memberId - Member id.
 * @param changes - The changes to apply.
 * @returns The member's overrides after the change.
 */
export async function applyMemberOverrides(
  app: MemberApp,
  memberId: string,
  changes: OverrideChange[],
): Promise<MemberPermissionOverride[]> {
  const memberWhere = app === 'DEALER' ? { dwuId: memberId } : { awuId: memberId };
  return prisma.$transaction(async (tx) => {
    for (const change of changes) {
      if (change.allowed === null) {
        await tx.memberPermissionOverride.deleteMany({
          where: { ...memberWhere, actionId: change.actionId },
        });
        continue;
      }
      const existing = await tx.memberPermissionOverride.findFirst({
        where: { ...memberWhere, actionId: change.actionId },
        select: { overrideId: true },
      });
      if (existing) {
        await tx.memberPermissionOverride.update({
          where: { overrideId: existing.overrideId },
          data: { allowed: change.allowed },
        });
      } else {
        await tx.memberPermissionOverride.create({
          data: { ...memberWhere, actionId: change.actionId, allowed: change.allowed },
        });
      }
    }
    return tx.memberPermissionOverride.findMany({ where: memberWhere });
  });
}

/** A new login and its firm link, created together. */
export interface CreateMemberWithUserData {
  userName: string;
  /** Lower case; checked with a code before this is called. */
  emailId: string;
  mobileNo: string;
  /** bcrypt hash. */
  passwordHash: string;
  isOwner: boolean;
  /** The member's role; `null` = the firm's built-in role (always null for an owner). */
  accessRoleId: string | null;
}

/**
 * Creates a verified login and links it to the firm, in one transaction (nothing is left behind
 * when the link fails). A taken email fails with Prisma P2002 (409).
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param data - The login and link fields.
 * @returns The new member id (dwuId or awuId).
 */
export async function createMemberWithUser(
  app: MemberApp,
  firmId: string,
  data: CreateMemberWithUserData,
): Promise<string> {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        userName: data.userName,
        emailId: data.emailId,
        mobileNo: data.mobileNo,
        password: data.passwordHash,
        gender: null,
        emailVerified: true,
      },
      select: { userId: true },
    });
    const link = { userId: user.userId, isOwner: data.isOwner, accessRoleId: data.accessRoleId };
    if (app === 'DEALER') {
      const row = await tx.dealerWiseUser.create({
        data: { ...link, dealerId: firmId },
        select: { dwuId: true },
      });
      return row.dwuId;
    }
    const row = await tx.agentWiseUser.create({
      data: { ...link, agentId: firmId },
      select: { awuId: true },
    });
    return row.awuId;
  });
}

/** Outcome of {@link setMemberOwner}. */
export type SetOwnerOutcome = 'ok' | 'member-not-found' | 'caller-not-owner' | 'last-owner';

/**
 * Gives or takes away a member's owner access. Runs with the firm row locked, so two owners taking
 * each other's access at the same moment cannot leave the firm with no owner. Only owners whose
 * access is on count as the owners a firm must keep. Either way the
 * member's role and one-off changes are cleared: an owner needs none, and a member who stops being
 * an owner starts again on the firm's built-in role.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param memberId - Member id.
 * @param isOwner - Owner (true) or team member (false).
 * @param callerUserId - When set, this user must still be an owner of the firm with their access on
 *   (checked under the lock).
 */
export async function setMemberOwner(
  app: MemberApp,
  firmId: string,
  memberId: string,
  isOwner: boolean,
  callerUserId: string | null,
): Promise<SetOwnerOutcome> {
  return prisma.$transaction(async (tx) => {
    if (app === 'DEALER') {
      await tx.$queryRaw`SELECT 1 FROM "dealers" WHERE "dealerId" = ${firmId}::uuid FOR UPDATE`;
      const member = await tx.dealerWiseUser.findUnique({ where: { dwuId: memberId } });
      if (!member || member.dealerId !== firmId) return 'member-not-found';
      if (callerUserId !== null) {
        const caller = await tx.dealerWiseUser.findUnique({ where: { userId: callerUserId } });
        if (!caller || caller.dealerId !== firmId || !caller.isOwner || !caller.isActive) {
          return 'caller-not-owner';
        }
      }
      if (member.isOwner === isOwner) return 'ok';
      if (!isOwner) {
        const others = await tx.dealerWiseUser.count({
          where: { dealerId: firmId, isOwner: true, isActive: true, NOT: { dwuId: memberId } },
        });
        if (others === 0) return 'last-owner';
      }
      await tx.memberPermissionOverride.deleteMany({ where: { dwuId: memberId } });
      await tx.dealerWiseUser.update({
        where: { dwuId: memberId },
        data: { isOwner, accessRoleId: null },
      });
      return 'ok';
    }
    await tx.$queryRaw`SELECT 1 FROM "agents" WHERE "agentId" = ${firmId}::uuid FOR UPDATE`;
    const member = await tx.agentWiseUser.findUnique({ where: { awuId: memberId } });
    if (!member || member.agentId !== firmId) return 'member-not-found';
    if (callerUserId !== null) {
      const caller = await tx.agentWiseUser.findUnique({ where: { userId: callerUserId } });
      if (!caller || caller.agentId !== firmId || !caller.isOwner || !caller.isActive) {
        return 'caller-not-owner';
      }
    }
    if (member.isOwner === isOwner) return 'ok';
    if (!isOwner) {
      const others = await tx.agentWiseUser.count({
        where: { agentId: firmId, isOwner: true, isActive: true, NOT: { awuId: memberId } },
      });
      if (others === 0) return 'last-owner';
    }
    await tx.memberPermissionOverride.deleteMany({ where: { awuId: memberId } });
    await tx.agentWiseUser.update({
      where: { awuId: memberId },
      data: { isOwner, accessRoleId: null },
    });
    return 'ok';
  });
}

/** Outcome of {@link setMemberActive}. */
export type SetActiveOutcome =
  | { kind: 'ok'; userId: string; tokenVersion: number; isActive: boolean }
  | { kind: 'member-not-found' }
  | { kind: 'caller-not-owner' }
  | { kind: 'last-owner' };

/**
 * Turns a member's access off or on. Turning it off also bumps the user's session version in the
 * same transaction, which ends every session of that login on all devices; turning it back on
 * does not bring those sessions back (the person signs in again).
 *
 * Runs with the firm row locked, like {@link setMemberOwner}: two owners turning each other off at
 * the same moment cannot leave the firm with no owner whose access is on.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param memberId - Member id.
 * @param isActive - On (true) or off (false).
 * @param callerUserId - When set, this user must be an owner of the firm with their access on
 *   (checked under the lock).
 */
export async function setMemberActive(
  app: MemberApp,
  firmId: string,
  memberId: string,
  isActive: boolean,
  callerUserId: string | null,
): Promise<SetActiveOutcome> {
  return prisma.$transaction(async (tx) => {
    let member: { userId: string; isOwner: boolean; isActive: boolean } | null;
    let otherActiveOwners: () => Promise<number>;
    let writeMember: () => Promise<unknown>;
    const data = { isActive, deactivatedAt: isActive ? null : new Date() };

    if (app === 'DEALER') {
      await tx.$queryRaw`SELECT 1 FROM "dealers" WHERE "dealerId" = ${firmId}::uuid FOR UPDATE`;
      const row = await tx.dealerWiseUser.findUnique({ where: { dwuId: memberId } });
      member = row && row.dealerId === firmId ? row : null;
      if (member && callerUserId !== null) {
        const caller = await tx.dealerWiseUser.findUnique({ where: { userId: callerUserId } });
        if (!caller || caller.dealerId !== firmId || !caller.isOwner || !caller.isActive) {
          return { kind: 'caller-not-owner' };
        }
      }
      otherActiveOwners = (): Promise<number> =>
        tx.dealerWiseUser.count({
          where: { dealerId: firmId, isOwner: true, isActive: true, NOT: { dwuId: memberId } },
        });
      writeMember = (): Promise<unknown> =>
        tx.dealerWiseUser.update({ where: { dwuId: memberId }, data });
    } else {
      await tx.$queryRaw`SELECT 1 FROM "agents" WHERE "agentId" = ${firmId}::uuid FOR UPDATE`;
      const row = await tx.agentWiseUser.findUnique({ where: { awuId: memberId } });
      member = row && row.agentId === firmId ? row : null;
      if (member && callerUserId !== null) {
        const caller = await tx.agentWiseUser.findUnique({ where: { userId: callerUserId } });
        if (!caller || caller.agentId !== firmId || !caller.isOwner || !caller.isActive) {
          return { kind: 'caller-not-owner' };
        }
      }
      otherActiveOwners = (): Promise<number> =>
        tx.agentWiseUser.count({
          where: { agentId: firmId, isOwner: true, isActive: true, NOT: { awuId: memberId } },
        });
      writeMember = (): Promise<unknown> =>
        tx.agentWiseUser.update({ where: { awuId: memberId }, data });
    }

    if (!member) return { kind: 'member-not-found' };
    const { userId } = member;
    if (member.isActive !== isActive) {
      if (!isActive && member.isOwner && (await otherActiveOwners()) === 0) {
        return { kind: 'last-owner' };
      }
      await writeMember();
      if (!isActive) {
        const user = await tx.user.update({
          where: { userId },
          data: { tokenVersion: { increment: 1 } },
          select: { tokenVersion: true },
        });
        return { kind: 'ok', userId, tokenVersion: user.tokenVersion, isActive };
      }
    }
    const user = await tx.user.findUniqueOrThrow({
      where: { userId },
      select: { tokenVersion: true },
    });
    return { kind: 'ok', userId, tokenVersion: user.tokenVersion, isActive };
  });
}
