import { Prisma } from '@prisma/client';
import { StatusCodes } from 'http-status-codes';
import { AppError } from '../utils/app-error';
import { logger } from '../utils/logger';
import {
  BUILT_IN_ROLES,
  LEGACY_BASE_GRANTS,
  LEGACY_CAPABILITY_GRANTS,
  type AccessApp,
  type GrantSpec,
} from '../config/access-catalog';
import * as accessCatalogRepository from '../repositories/access-catalog.repository';
import type { CatalogModuleRow } from '../repositories/access-catalog.repository';
import * as accessRoleRepository from '../repositories/access-role.repository';
import type {
  RoleListRow,
  RoleMatrixPage,
  RoleWithGrants,
} from '../repositories/access-role.repository';
import * as dealerRoleRepository from '../repositories/dealer-role.repository';

/** A role in the roles list. */
export interface RoleSummaryDto {
  roleId: string;
  roleName: string;
  description: string | null;
  isActive: boolean;
  /** True for the firm's built-in role (cannot be deleted or switched off). */
  builtIn: boolean;
  version: number;
  memberCount: number;
  pageCount: number;
  actionCount: number;
  updatedAt: Date;
}

/** A role with its matrix, for the matrix editor. */
export interface RoleDetailDto extends RoleSummaryDto {
  pages: RoleMatrixPage[];
}

/** Body of a matrix save. */
export interface SaveRoleMatrixInput {
  version: number;
  pages: RoleMatrixPage[];
}

/** Body of a role create. */
export interface CreateRoleInput {
  roleName: string;
  description?: string | null;
  /** Start from a copy of this role's matrix (same firm). */
  copyFromRoleId?: string | null;
}

/** Body of a role update. */
export interface UpdateRoleInput {
  roleName?: string;
  description?: string | null;
  isActive?: boolean;
}

const roleNotFound = (): AppError => new AppError('Role not found', StatusCodes.NOT_FOUND, 4254);

/**
 * Builds a role matrix from a grant spec over the given catalog rows: each named page granted, each
 * of its actions allowed when the spec says `'*'` or names it, else denied.
 *
 * @param catalog - Catalog rows (with ids).
 * @param spec - Page code → `'*'` or action codes.
 */
export function matrixFromGrantSpec(
  catalog: CatalogModuleRow[],
  spec: GrantSpec,
): RoleMatrixPage[] {
  const out: RoleMatrixPage[] = [];
  for (const module of catalog) {
    for (const page of module.pages) {
      const grant = spec[page.slug];
      if (grant === undefined) continue;
      out.push({
        pageId: page.pageId,
        canAccess: true,
        actions: page.actions.map((a) => ({
          actionId: a.actionId,
          allowed: grant === '*' || grant.includes(a.actionName),
        })),
      });
    }
  }
  return out;
}

/** Merges grant specs: a page is granted if any spec grants it, with the union of their actions. */
function mergeGrantSpecs(specs: GrantSpec[]): GrantSpec {
  const merged: Record<string, '*' | string[]> = {};
  for (const spec of specs) {
    for (const [page, actions] of Object.entries(spec)) {
      const current = merged[page];
      if (current === '*' || actions === '*') {
        merged[page] = '*';
        continue;
      }
      merged[page] = Array.from(new Set([...(current ?? []), ...actions]));
    }
  }
  return merged;
}

const isUniqueViolation = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/**
 * Returns the firm's built-in role, creating it on first use with its starting grants. A role the
 * firm already made with the same name is adopted (marked built-in, its grants kept). Safe under
 * concurrent calls (a lost race re-reads the winner's row).
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 */
export async function ensureBuiltInRole(app: AccessApp, firmId: string): Promise<RoleWithGrants> {
  const spec = BUILT_IN_ROLES[app];
  const existing = await accessRoleRepository.findSystemRole(firmId, spec.systemKey);
  if (existing) return existing;

  const sameName = await accessRoleRepository.findRoleByName(firmId, spec.name);
  if (sameName && sameName.roleType === app) {
    await accessRoleRepository.updateRole(sameName.roleId, {
      systemKey: spec.systemKey,
      isActive: true,
    });
    const adopted = await accessRoleRepository.findRoleWithGrants(sameName.roleId);
    if (adopted) return adopted;
  }

  try {
    const catalog = await accessCatalogRepository.findCatalog(app, true);
    return await accessRoleRepository.createRoleWithGrants(
      {
        roleType: app,
        typeId: firmId,
        roleName: sameName ? `${spec.name} (built-in)` : spec.name,
        description: spec.description,
        systemKey: spec.systemKey,
      },
      matrixFromGrantSpec(catalog, spec.grants),
    );
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const raced = await accessRoleRepository.findSystemRole(firmId, spec.systemKey);
    if (raced) return raced;
    throw err;
  }
}

/**
 * Role row → summary. `builtInMembers` = members with no role stored, who use the built-in role;
 * they are added to the built-in role's count.
 */
const toSummary = (row: RoleListRow, builtInMembers = 0): RoleSummaryDto => ({
  roleId: row.roleId,
  roleName: row.roleName,
  description: row.description,
  isActive: row.isActive,
  builtIn: row.systemKey !== null,
  version: row.version,
  memberCount:
    row._count.dealerMembers +
    row._count.agentMembers +
    (row.systemKey !== null ? builtInMembers : 0),
  pageCount: row._count.rolePages,
  actionCount: row._count.permissions,
  updatedAt: row.updatedAt,
});

/** Groups a role's stored grants into matrix pages. */
function toMatrixPages(role: RoleWithGrants): RoleMatrixPage[] {
  const byPage = new Map<string, RoleMatrixPage>();
  for (const rp of role.rolePages) {
    byPage.set(rp.pageId, { pageId: rp.pageId, canAccess: rp.canAccess, actions: [] });
  }
  for (const perm of role.permissions) {
    const page = byPage.get(perm.pageId);
    if (page) page.actions.push({ actionId: perm.actionId, allowed: perm.isAllowed });
  }
  return Array.from(byPage.values());
}

/** Loads a role and checks it belongs to the caller's firm (404 otherwise). */
async function getFirmRole(
  app: AccessApp,
  firmId: string,
  roleId: string,
): Promise<RoleWithGrants> {
  const role = await accessRoleRepository.findRoleWithGrants(roleId);
  if (!role || role.typeId !== firmId || role.roleType !== app) throw roleNotFound();
  return role;
}

/** Loads one role as a list row (counts) of the firm. */
async function getFirmRoleSummary(
  app: AccessApp,
  firmId: string,
  roleId: string,
): Promise<RoleSummaryDto> {
  const rows = await accessRoleRepository.listFirmRoles(app, firmId);
  const row = rows.find((r) => r.roleId === roleId);
  if (!row) throw roleNotFound();
  const builtInMembers =
    row.systemKey !== null ? await accessRoleRepository.countBuiltInRoleMembers(app, firmId) : 0;
  return toSummary(row, builtInMembers);
}

/**
 * Lists the firm's roles (the built-in role is created first if it does not exist yet).
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 */
export async function listRoles(app: AccessApp, firmId: string): Promise<RoleSummaryDto[]> {
  await ensureBuiltInRole(app, firmId);
  const [rows, builtInMembers] = await Promise.all([
    accessRoleRepository.listFirmRoles(app, firmId),
    accessRoleRepository.countBuiltInRoleMembers(app, firmId),
  ]);
  return rows.map((row) => toSummary(row, builtInMembers));
}

/**
 * Gets one role of the firm with its matrix.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param roleId - Role id.
 */
export async function getRole(
  app: AccessApp,
  firmId: string,
  roleId: string,
): Promise<RoleDetailDto> {
  const role = await getFirmRole(app, firmId, roleId);
  const summary = await getFirmRoleSummary(app, firmId, roleId);
  return { ...summary, pages: toMatrixPages(role) };
}

/** Throws 409/4258 when the firm already has a role with this name (case-insensitive). */
async function assertRoleNameFree(
  app: AccessApp,
  firmId: string,
  roleName: string,
  exceptRoleId?: string,
): Promise<void> {
  const rows = await accessRoleRepository.listFirmRoles(app, firmId);
  const wanted = roleName.trim().toLowerCase();
  if (rows.some((r) => r.roleId !== exceptRoleId && r.roleName.trim().toLowerCase() === wanted)) {
    throw new AppError('A role with this name already exists', StatusCodes.CONFLICT, 4258);
  }
}

/**
 * Creates a role for the firm. It starts with no pages, or with a copy of another role's matrix.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param input - Name, description, optional role to copy.
 */
export async function createRole(
  app: AccessApp,
  firmId: string,
  input: CreateRoleInput,
): Promise<RoleDetailDto> {
  await assertRoleNameFree(app, firmId, input.roleName);
  const matrix = input.copyFromRoleId
    ? toMatrixPages(await getFirmRole(app, firmId, input.copyFromRoleId))
    : [];
  try {
    const role = await accessRoleRepository.createRoleWithGrants(
      {
        roleType: app,
        typeId: firmId,
        roleName: input.roleName.trim(),
        description: input.description?.trim() || null,
      },
      matrix,
    );
    return getRole(app, firmId, role.roleId);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError('A role with this name already exists', StatusCodes.CONFLICT, 4258);
    }
    throw err;
  }
}

/**
 * Renames a role, changes its description, or switches it on/off. The built-in role cannot be
 * switched off (409/4253).
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param roleId - Role id.
 * @param input - Fields to change.
 */
export async function updateRole(
  app: AccessApp,
  firmId: string,
  roleId: string,
  input: UpdateRoleInput,
): Promise<RoleSummaryDto> {
  const role = await getFirmRole(app, firmId, roleId);
  if (input.isActive === false && role.systemKey !== null) {
    throw new AppError('The built-in role cannot be switched off', StatusCodes.CONFLICT, 4253);
  }
  if (input.roleName !== undefined) {
    await assertRoleNameFree(app, firmId, input.roleName, roleId);
  }
  try {
    await accessRoleRepository.updateRole(roleId, {
      roleName: input.roleName?.trim(),
      description: input.description === undefined ? undefined : input.description?.trim() || null,
      isActive: input.isActive,
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError('A role with this name already exists', StatusCodes.CONFLICT, 4258);
    }
    throw err;
  }
  return getFirmRoleSummary(app, firmId, roleId);
}

/**
 * Deletes a role. Refused for the built-in role (409/4253) and while members hold it (409/4252).
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param roleId - Role id.
 */
export async function deleteRole(app: AccessApp, firmId: string, roleId: string): Promise<void> {
  const role = await getFirmRole(app, firmId, roleId);
  if (role.systemKey !== null) {
    throw new AppError('The built-in role cannot be deleted', StatusCodes.CONFLICT, 4253);
  }
  if ((await accessRoleRepository.countRoleMembers(roleId)) > 0) {
    throw new AppError(
      'This role is still given to team members. Give them another role first.',
      StatusCodes.CONFLICT,
      4252,
    );
  }
  try {
    await accessRoleRepository.deleteRole(roleId);
  } catch (err) {
    // A member was given the role between the count and the delete (FK restrict).
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
      throw new AppError(
        'This role is still given to team members. Give them another role first.',
        StatusCodes.CONFLICT,
        4252,
      );
    }
    throw err;
  }
}

/**
 * Saves a role's matrix. Every page and action must be a switched-on row of the app's catalog and
 * each action must belong to the page it is listed under (400/4255). A stale `version` (someone else
 * saved first) is refused with 409/4251.
 *
 * @param app - DEALER or AGENT.
 * @param firmId - Dealer id or agent id.
 * @param roleId - Role id.
 * @param input - Version the editor loaded + granted pages with all their actions.
 * @param caller - Who saves: a team member cannot change the role they hold themselves (403/4260).
 */
export async function saveRoleMatrix(
  app: AccessApp,
  firmId: string,
  roleId: string,
  input: SaveRoleMatrixInput,
  caller: { isOwner: boolean; roleId: string | null },
): Promise<RoleDetailDto> {
  await getFirmRole(app, firmId, roleId);
  if (!caller.isOwner && caller.roleId === roleId) {
    throw new AppError(
      'You cannot change the role you hold yourself. Ask your firm owner.',
      StatusCodes.FORBIDDEN,
      4260,
    );
  }
  const catalog = await accessCatalogRepository.findCatalog(app, false);
  const actionsByPage = new Map<string, Set<string>>();
  for (const module of catalog) {
    for (const page of module.pages) {
      actionsByPage.set(page.pageId, new Set(page.actions.map((a) => a.actionId)));
    }
  }
  const seenPages = new Set<string>();
  for (const page of input.pages) {
    const actions = actionsByPage.get(page.pageId);
    if (!actions || seenPages.has(page.pageId)) {
      throw new AppError('Unknown page in the permissions', StatusCodes.BAD_REQUEST, 4255);
    }
    seenPages.add(page.pageId);
    for (const action of page.actions) {
      if (!actions.has(action.actionId)) {
        throw new AppError('Unknown action in the permissions', StatusCodes.BAD_REQUEST, 4255);
      }
    }
  }

  const scope = {
    pageIds: Array.from(actionsByPage.keys()),
    actionIds: Array.from(actionsByPage.values()).flatMap((s) => Array.from(s)),
  };
  const saved = await accessRoleRepository.replaceRoleMatrix(
    roleId,
    input.version,
    input.pages.map((p) => ({
      pageId: p.pageId,
      canAccess: p.canAccess,
      actions: Array.from(new Map(p.actions.map((a) => [a.actionId, a])).values()),
    })),
    scope,
  );
  if (!saved) {
    throw new AppError(
      'Someone else changed this role. Reload to see the latest permissions.',
      StatusCodes.CONFLICT,
      4251,
    );
  }
  return getRole(app, firmId, roleId);
}

/**
 * One-time conversion of the old fixed-capability dealer roles (DealerRole) into access roles.
 * Each old role becomes a role with the same name whose grants match its old capabilities (plus
 * the pages every employee could open before), and its employees are moved onto it. Idempotent:
 * converted roles are remembered by `legacyDealerRoleId`. Never throws.
 *
 * @returns How many old roles were converted.
 */
export async function convertLegacyDealerRoles(): Promise<number> {
  try {
    const legacyRoles = await dealerRoleRepository.listAllDealerRoles();
    if (legacyRoles.length === 0) return 0;
    const converted = await accessRoleRepository.findConvertedLegacyRoleIds();
    const todo = legacyRoles.filter((r) => !converted.has(r.roleId));
    if (todo.length === 0) return 0;

    const catalog = await accessCatalogRepository.findCatalog('DEALER', true);
    let count = 0;
    for (const legacy of todo) {
      const spec = mergeGrantSpecs([
        LEGACY_BASE_GRANTS,
        ...legacy.capabilities.map((cap) => LEGACY_CAPABILITY_GRANTS[cap] ?? {}),
      ]);
      const taken = await accessRoleRepository.findRoleByName(legacy.dealerId, legacy.roleName);
      try {
        await accessRoleRepository.createRoleWithGrants(
          {
            roleType: 'DEALER',
            typeId: legacy.dealerId,
            roleName: taken ? `${legacy.roleName} (old)` : legacy.roleName,
            description: null,
            legacyDealerRoleId: legacy.roleId,
          },
          matrixFromGrantSpec(catalog, spec),
        );
        count += 1;
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
    }
    return count;
  } catch (err) {
    logger.error('Converting old dealer roles failed', err);
    return 0;
  }
}
