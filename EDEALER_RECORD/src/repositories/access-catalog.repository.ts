import { prisma } from '../config/prisma';
import type { Module, Page, PageAction, PermissionKind, RoleType } from '@prisma/client';

/** A catalog page with its actions. */
export type CatalogPageRow = Page & { actions: PageAction[] };

/** A catalog module with its pages and their actions. */
export type CatalogModuleRow = Module & { pages: CatalogPageRow[] };

/** Fields the code catalog sync writes for a module (matched by `moduleType` + `code`). */
export interface SyncModuleData {
  moduleType: RoleType;
  code: string;
  label: string;
  sortOrder: number;
}

/** Fields the code catalog sync writes for a page (matched by `moduleId` + `slug`). */
export interface SyncPageData {
  moduleId: string;
  code: string;
  label: string;
  route: string | null;
  sortOrder: number;
}

/** Fields the code catalog sync writes for an action (matched by `pageId` + `actionName`). */
export interface SyncActionData {
  pageId: string;
  code: string;
  label: string;
  kind: PermissionKind;
  sortOrder: number;
}

/** What the super admin may change on a catalog row: its shown label and its on/off switch. */
export interface UpdateCatalogRowData {
  /** New shown label; `null` goes back to the label from the code catalog. */
  customLabel?: string | null;
  isActive?: boolean;
}

const orderBySort = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

/**
 * Loads one app's catalog as the code catalog defines it: modules with a `code`, pages and actions
 * still in the code catalog. Inactive rows are included when `includeInactive` is true (super-admin
 * view and the sync); otherwise only rows that are switched on, in modules that are switched on.
 *
 * @param moduleType - DEALER or AGENT.
 * @param includeInactive - Also return rows the super admin switched off.
 */
export async function findCatalog(
  moduleType: RoleType,
  includeInactive: boolean,
): Promise<CatalogModuleRow[]> {
  const active = includeInactive ? {} : { isActive: true };
  return prisma.module.findMany({
    where: { moduleType, code: { not: null }, ...active },
    orderBy: orderBySort,
    include: {
      pages: {
        where: { inCatalog: true, ...active },
        orderBy: orderBySort,
        include: { actions: { where: { inCatalog: true, ...active }, orderBy: orderBySort } },
      },
    },
  });
}

/**
 * Creates or updates a catalog module from the code catalog. The super admin's label and switch are
 * left alone (only the code label and the order are written).
 *
 * @param data - Module type, code, label and order.
 * @returns The module row.
 */
export async function upsertCatalogModule(data: SyncModuleData): Promise<Module> {
  return prisma.module.upsert({
    where: { moduleType_code: { moduleType: data.moduleType, code: data.code } },
    create: {
      moduleType: data.moduleType,
      code: data.code,
      moduleName: data.label,
      sortOrder: data.sortOrder,
    },
    update: { moduleName: data.label, sortOrder: data.sortOrder },
  });
}

/**
 * Creates or updates a catalog page from the code catalog and marks it as in the catalog.
 *
 * @param data - Module id, page code, label, route and order.
 * @returns The page row.
 */
export async function upsertCatalogPage(data: SyncPageData): Promise<Page> {
  return prisma.page.upsert({
    where: { moduleId_slug: { moduleId: data.moduleId, slug: data.code } },
    create: {
      moduleId: data.moduleId,
      slug: data.code,
      pageName: data.label,
      route: data.route,
      sortOrder: data.sortOrder,
    },
    update: {
      pageName: data.label,
      route: data.route,
      sortOrder: data.sortOrder,
      inCatalog: true,
    },
  });
}

/**
 * Whether a module already has a page with this code (in the code catalog or not).
 *
 * @param moduleId - Module id.
 * @param code - Page code.
 */
export async function catalogPageExists(moduleId: string, code: string): Promise<boolean> {
  const row = await prisma.page.findUnique({
    where: { moduleId_slug: { moduleId, slug: code } },
    select: { pageId: true },
  });
  return row !== null;
}

/** A new page split out of an older action, and where its grants come from. */
export interface CarryOverPageData extends SyncPageData {
  moduleType: RoleType;
  /** The page's actions (without `pageId`). */
  actions: Array<Omit<SyncActionData, 'pageId'>>;
  /** The old page and action whose grants the new page takes over. */
  fromPageCode: string;
  fromActionCode: string;
}

/**
 * Creates a page split out of an older action, in one transaction: the page, its actions, and the
 * grants. Every role that grants the old page and allows the old action gets the new page with all
 * its ACTIONs allowed; every one-off permission on the old action is copied to each new ACTION
 * (same allow/deny). Nothing is copied when the old action does not exist (a new database).
 *
 * @param data - The new page and its source.
 * @returns How many roles and one-off permissions were carried over.
 */
export async function createPageCarryingGrants(
  data: CarryOverPageData,
): Promise<{ roles: number; overrides: number }> {
  return prisma.$transaction(async (tx) => {
    const page = await tx.page.create({
      data: {
        moduleId: data.moduleId,
        slug: data.code,
        pageName: data.label,
        route: data.route,
        sortOrder: data.sortOrder,
      },
    });
    const created: PageAction[] = [];
    for (const action of data.actions) {
      created.push(
        await tx.pageAction.create({
          data: {
            pageId: page.pageId,
            actionName: action.code,
            label: action.label,
            kind: action.kind,
            sortOrder: action.sortOrder,
          },
        }),
      );
    }
    const granted = created.filter((a) => a.kind === 'ACTION');

    const source = await tx.pageAction.findFirst({
      where: {
        actionName: data.fromActionCode,
        page: { slug: data.fromPageCode, module: { moduleType: data.moduleType } },
      },
      select: { actionId: true, pageId: true },
    });
    if (!source || granted.length === 0) return { roles: 0, overrides: 0 };

    const allowed = await tx.rolePermission.findMany({
      where: {
        actionId: source.actionId,
        isAllowed: true,
        role: { rolePages: { some: { pageId: source.pageId, canAccess: true } } },
      },
      select: { roleId: true },
    });
    const roleIds = [...new Set(allowed.map((p) => p.roleId))];
    if (roleIds.length > 0) {
      await tx.rolePage.createMany({
        data: roleIds.map((roleId) => ({ roleId, pageId: page.pageId, canAccess: true })),
        skipDuplicates: true,
      });
      await tx.rolePermission.createMany({
        data: roleIds.flatMap((roleId) =>
          granted.map((a) => ({
            roleId,
            pageId: page.pageId,
            actionId: a.actionId,
            isAllowed: true,
          })),
        ),
        skipDuplicates: true,
      });
    }

    const overrides = await tx.memberPermissionOverride.findMany({
      where: { actionId: source.actionId },
      select: { dwuId: true, awuId: true, allowed: true },
    });
    if (overrides.length > 0) {
      await tx.memberPermissionOverride.createMany({
        data: overrides.flatMap((o) =>
          granted.map((a) => ({
            dwuId: o.dwuId,
            awuId: o.awuId,
            actionId: a.actionId,
            allowed: o.allowed,
          })),
        ),
        skipDuplicates: true,
      });
    }
    return { roles: roleIds.length, overrides: overrides.length };
  });
}

/**
 * Creates or updates a catalog action from the code catalog and marks it as in the catalog.
 *
 * @param data - Page id, action code, label, kind and order.
 * @returns The action row and whether it was newly created.
 */
export async function upsertCatalogAction(
  data: SyncActionData,
): Promise<{ action: PageAction; created: boolean }> {
  const existing = await prisma.pageAction.findUnique({
    where: { pageId_actionName: { pageId: data.pageId, actionName: data.code } },
  });
  if (existing) {
    const action = await prisma.pageAction.update({
      where: { actionId: existing.actionId },
      data: { label: data.label, kind: data.kind, sortOrder: data.sortOrder, inCatalog: true },
    });
    return { action, created: false };
  }
  const action = await prisma.pageAction.create({
    data: {
      pageId: data.pageId,
      actionName: data.code,
      label: data.label,
      kind: data.kind,
      sortOrder: data.sortOrder,
    },
  });
  return { action, created: true };
}

/**
 * Marks the pages of an app that the code catalog no longer lists. Their grants are kept, so putting
 * a page back in the code catalog restores them.
 *
 * @param moduleType - DEALER or AGENT.
 * @param keepPageIds - Ids of the pages the code catalog still lists.
 * @returns How many pages were marked.
 */
export async function markPagesOutOfCatalog(
  moduleType: RoleType,
  keepPageIds: string[],
): Promise<number> {
  const result = await prisma.page.updateMany({
    where: { module: { moduleType }, inCatalog: true, pageId: { notIn: keepPageIds } },
    data: { inCatalog: false },
  });
  return result.count;
}

/**
 * Marks the actions of an app that the code catalog no longer lists (grants are kept).
 *
 * @param moduleType - DEALER or AGENT.
 * @param keepActionIds - Ids of the actions the code catalog still lists.
 * @returns How many actions were marked.
 */
export async function markActionsOutOfCatalog(
  moduleType: RoleType,
  keepActionIds: string[],
): Promise<number> {
  const result = await prisma.pageAction.updateMany({
    where: { page: { module: { moduleType } }, inCatalog: true, actionId: { notIn: keepActionIds } },
    data: { inCatalog: false },
  });
  return result.count;
}

/**
 * Finds a catalog module by id.
 *
 * @param moduleId - Module id.
 */
export async function findCatalogModuleById(moduleId: string): Promise<Module | null> {
  return prisma.module.findUnique({ where: { moduleId } });
}

/**
 * Finds a catalog page by id, with its module.
 *
 * @param pageId - Page id.
 */
export async function findCatalogPageById(
  pageId: string,
): Promise<(Page & { module: Module }) | null> {
  return prisma.page.findUnique({ where: { pageId }, include: { module: true } });
}

/**
 * Finds a catalog action by id, with its page and module.
 *
 * @param actionId - Action id.
 */
export async function findCatalogActionById(
  actionId: string,
): Promise<(PageAction & { page: Page & { module: Module } }) | null> {
  return prisma.pageAction.findUnique({
    where: { actionId },
    include: { page: { include: { module: true } } },
  });
}

/**
 * Super-admin edit of a module's label or switch.
 *
 * @param moduleId - Module id.
 * @param data - New custom label and/or switch.
 */
export async function updateCatalogModule(
  moduleId: string,
  data: UpdateCatalogRowData,
): Promise<Module> {
  return prisma.module.update({ where: { moduleId }, data });
}

/**
 * Super-admin edit of a page's label or switch.
 *
 * @param pageId - Page id.
 * @param data - New custom label and/or switch.
 */
export async function updateCatalogPage(pageId: string, data: UpdateCatalogRowData): Promise<Page> {
  return prisma.page.update({ where: { pageId }, data });
}

/**
 * Super-admin edit of an action's label or switch.
 *
 * @param actionId - Action id.
 * @param data - New custom label and/or switch.
 */
export async function updateCatalogAction(
  actionId: string,
  data: UpdateCatalogRowData,
): Promise<PageAction> {
  return prisma.pageAction.update({ where: { actionId }, data });
}

/**
 * Counts, per page, how many roles grant it (shown to the super admin next to the switch).
 *
 * @param pageIds - Pages to count for.
 * @returns Map of page id → number of roles that grant it.
 */
export async function countRoleGrantsByPage(pageIds: string[]): Promise<Map<string, number>> {
  if (pageIds.length === 0) return new Map();
  const rows = await prisma.rolePage.groupBy({
    by: ['pageId'],
    where: { pageId: { in: pageIds }, canAccess: true },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.pageId, r._count._all]));
}
