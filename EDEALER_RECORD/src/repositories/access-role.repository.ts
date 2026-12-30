import { Prisma } from '@prisma/client';
import type { Role, RolePage, RolePermission, RoleType } from '@prisma/client';
import { prisma } from '../config/prisma';

/** A role with its page grants and action defaults. */
export type RoleWithGrants = Role & { rolePages: RolePage[]; permissions: RolePermission[] };

/** A role row for the roles list, with member and grant counts. */
export type RoleListRow = Role & {
  _count: { dealerMembers: number; agentMembers: number; rolePages: number; permissions: number };
};

/** Fields required to create a role. `roleName` is unique per firm (DB-enforced). */
export interface CreateRoleData {
  roleType: RoleType;
  /** Dealer id (DEALER) or agent id (AGENT). */
  typeId: string;
  roleName: string;
  description?: string | null;
  systemKey?: string | null;
  legacyDealerRoleId?: string | null;
}

/** Mutable role fields (firm and type never change). */
export interface UpdateRoleData {
  roleName?: string;
  description?: string | null;
  isActive?: boolean;
  systemKey?: string | null;
}

/** One page of a role's matrix: the page grant plus a default for each of its actions. */
export interface RoleMatrixPage {
  pageId: string;
  canAccess: boolean;
  actions: Array<{ actionId: string; allowed: boolean }>;
}

const grantsInclude = {
  rolePages: true,
  permissions: true,
} satisfies Prisma.RoleInclude;

/**
 * Lists a firm's roles with how many members hold each and how much each grants.
 *
 * @param roleType - DEALER or AGENT.
 * @param typeId - Dealer id or agent id.
 */
export async function listFirmRoles(roleType: RoleType, typeId: string): Promise<RoleListRow[]> {
  return prisma.role.findMany({
    where: { roleType, typeId },
    orderBy: [{ isActive: 'desc' }, { roleName: 'asc' }],
    include: {
      _count: {
        select: {
          dealerMembers: true,
          agentMembers: true,
          rolePages: { where: { canAccess: true } },
          permissions: { where: { isAllowed: true } },
        },
      },
    },
  });
}

/**
 * Finds a role with its grants.
 *
 * @param roleId - Role id.
 */
export async function findRoleWithGrants(roleId: string): Promise<RoleWithGrants | null> {
  return prisma.role.findUnique({ where: { roleId }, include: grantsInclude });
}

/**
 * Finds a firm's built-in role by its system key.
 *
 * @param typeId - Dealer id or agent id.
 * @param systemKey - Built-in role key (EMPLOYEE / STAFF).
 */
export async function findSystemRole(
  typeId: string,
  systemKey: string,
): Promise<RoleWithGrants | null> {
  return prisma.role.findUnique({
    where: { typeId_systemKey: { typeId, systemKey } },
    include: grantsInclude,
  });
}

/**
 * Finds a firm's role by exact name.
 *
 * @param typeId - Dealer id or agent id.
 * @param roleName - Role name.
 */
export async function findRoleByName(typeId: string, roleName: string): Promise<Role | null> {
  return prisma.role.findUnique({ where: { typeId_roleName: { typeId, roleName } } });
}

/**
 * Lists the legacy DealerRole ids that were already converted into roles.
 *
 * @returns Set of converted DealerRole ids.
 */
export async function findConvertedLegacyRoleIds(): Promise<Set<string>> {
  const rows = await prisma.role.findMany({
    where: { legacyDealerRoleId: { not: null } },
    select: { legacyDealerRoleId: true },
  });
  return new Set(rows.map((r) => r.legacyDealerRoleId as string));
}

/**
 * Creates a role together with its starting grants, in one transaction. When `legacyDealerRoleId`
 * is set, dealer employees that held that legacy role (and have no new role yet) are moved onto the
 * new role in the same transaction.
 *
 * @param data - Role fields.
 * @param matrix - Starting page grants and action defaults.
 * @returns The created role with grants.
 */
export async function createRoleWithGrants(
  data: CreateRoleData,
  matrix: RoleMatrixPage[],
): Promise<RoleWithGrants> {
  return prisma.$transaction(async (tx) => {
    const role = await tx.role.create({
      data: {
        roleType: data.roleType,
        typeId: data.typeId,
        roleName: data.roleName,
        description: data.description ?? null,
        systemKey: data.systemKey ?? null,
        legacyDealerRoleId: data.legacyDealerRoleId ?? null,
      },
    });
    await writeMatrix(tx, role.roleId, matrix);
    if (data.legacyDealerRoleId) {
      await tx.dealerWiseUser.updateMany({
        where: { roleId: data.legacyDealerRoleId, accessRoleId: null, isOwner: false },
        data: { accessRoleId: role.roleId },
      });
    }
    return tx.role.findUniqueOrThrow({ where: { roleId: role.roleId }, include: grantsInclude });
  });
}

/**
 * Updates a role's name, description, switch or system key.
 *
 * @param roleId - Role id.
 * @param data - Fields to change.
 */
export async function updateRole(roleId: string, data: UpdateRoleData): Promise<Role> {
  return prisma.role.update({ where: { roleId }, data });
}

/**
 * Deletes a role (its grants cascade). The DB refuses while members still hold it.
 *
 * @param roleId - Role id.
 */
export async function deleteRole(roleId: string): Promise<void> {
  await prisma.role.delete({ where: { roleId } });
}

/**
 * Counts the dealer employees and agent staff that hold a role.
 *
 * @param roleId - Role id.
 */
export async function countRoleMembers(roleId: string): Promise<number> {
  const [dealer, agent] = await Promise.all([
    prisma.dealerWiseUser.count({ where: { accessRoleId: roleId } }),
    prisma.agentWiseUser.count({ where: { accessRoleId: roleId } }),
  ]);
  return dealer + agent;
}

/**
 * Counts the firm's members on the built-in role: no role stored (`accessRoleId` null) and not the
 * owner (the owner has full access, not a role).
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 */
export async function countBuiltInRoleMembers(
  app: 'DEALER' | 'AGENT',
  firmId: string,
): Promise<number> {
  return app === 'DEALER'
    ? prisma.dealerWiseUser.count({
        where: { dealerId: firmId, accessRoleId: null, isOwner: false },
      })
    : prisma.agentWiseUser.count({
        where: { agentId: firmId, accessRoleId: null, isOwner: false },
      });
}

/** The catalog rows a matrix save replaces (the ones the editor shows: switched on, in the catalog). */
export interface MatrixScope {
  pageIds: string[];
  actionIds: string[];
}

/**
 * Replaces a role's matrix (page grants + action defaults) for the rows in `scope`, and bumps its
 * version, in one serializable transaction. Grants on rows outside the scope (switched off by the
 * super admin) are kept, so switching a row back on restores them. The version must still be
 * `expectedVersion`, so two people editing the same role cannot silently overwrite each other.
 *
 * @param roleId - Role id.
 * @param expectedVersion - The version the editor loaded.
 * @param matrix - The new grants (only granted pages need to be listed; all inside `scope`).
 * @param scope - The page and action ids the editor showed.
 * @returns The updated role with grants, or `null` when the version no longer matches.
 */
export async function replaceRoleMatrix(
  roleId: string,
  expectedVersion: number,
  matrix: RoleMatrixPage[],
  scope: MatrixScope,
): Promise<RoleWithGrants | null> {
  return prisma.$transaction(
    async (tx) => {
      const bumped = await tx.role.updateMany({
        where: { roleId, version: expectedVersion },
        data: { version: { increment: 1 } },
      });
      if (bumped.count === 0) return null;
      await tx.rolePermission.deleteMany({ where: { roleId, actionId: { in: scope.actionIds } } });
      await tx.rolePage.deleteMany({ where: { roleId, pageId: { in: scope.pageIds } } });
      await writeMatrix(tx, roleId, matrix);
      return tx.role.findUniqueOrThrow({ where: { roleId }, include: grantsInclude });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

/**
 * Adds page grants and action defaults to a role without touching what it already has (used by the
 * catalog sync when a new page or action should reach roles that held its source).
 *
 * @param roleId - Role id.
 * @param matrix - Grants to add; existing rows for the same page/action are left as they are.
 */
export async function addRoleGrants(roleId: string, matrix: RoleMatrixPage[]): Promise<void> {
  if (matrix.length === 0) return;
  await prisma.$transaction(async (tx) => {
    await tx.rolePage.createMany({
      data: matrix.map((p) => ({ roleId, pageId: p.pageId, canAccess: p.canAccess })),
      skipDuplicates: true,
    });
    const actions = matrix.flatMap((p) =>
      p.actions.map((a) => ({
        roleId,
        pageId: p.pageId,
        actionId: a.actionId,
        isAllowed: a.allowed,
      })),
    );
    if (actions.length > 0) {
      await tx.rolePermission.createMany({ data: actions, skipDuplicates: true });
    }
  });
}

/**
 * Lists every role of an app that grants a page, with its action defaults on that page (used by
 * the catalog sync to give a new action the value of a sibling action).
 *
 * @param pageId - Page id.
 */
export async function findRolesGrantingPage(
  pageId: string,
): Promise<Array<{ roleId: string; permissions: RolePermission[] }>> {
  return prisma.role.findMany({
    where: { rolePages: { some: { pageId, canAccess: true } } },
    select: { roleId: true, permissions: { where: { pageId } } },
  });
}

/** Writes page grants and action defaults for a role (inside a transaction). */
async function writeMatrix(
  tx: Prisma.TransactionClient,
  roleId: string,
  matrix: RoleMatrixPage[],
): Promise<void> {
  if (matrix.length === 0) return;
  await tx.rolePage.createMany({
    data: matrix.map((p) => ({ roleId, pageId: p.pageId, canAccess: p.canAccess })),
  });
  const actions = matrix.flatMap((p) =>
    p.actions.map((a) => ({
      roleId,
      pageId: p.pageId,
      actionId: a.actionId,
      isAllowed: a.allowed,
    })),
  );
  if (actions.length > 0) await tx.rolePermission.createMany({ data: actions });
}
