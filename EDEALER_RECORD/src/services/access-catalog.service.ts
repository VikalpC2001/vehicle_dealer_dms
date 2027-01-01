import { StatusCodes } from 'http-status-codes';
import { AppError } from '../utils/app-error';
import { logger } from '../utils/logger';
import { ACCESS_CATALOG, type AccessApp } from '../config/access-catalog';
import * as accessCatalogRepository from '../repositories/access-catalog.repository';
import type { CatalogModuleRow } from '../repositories/access-catalog.repository';
import * as accessRoleRepository from '../repositories/access-role.repository';
import { invalidateCatalogCache, shownLabel } from './access-rights.service';

/** One action in the catalog tree. */
export interface CatalogActionDto {
  actionId: string;
  code: string;
  label: string;
  /** The label from the code catalog (before any super-admin rename). */
  defaultLabel: string;
  kind: 'ACTION' | 'FIELD';
  isActive: boolean;
}

/** One page in the catalog tree. */
export interface CatalogPageDto {
  pageId: string;
  code: string;
  label: string;
  defaultLabel: string;
  route: string | null;
  isActive: boolean;
  actions: CatalogActionDto[];
  /** Super-admin view only: how many roles grant this page. */
  roleCount?: number;
}

/** One module in the catalog tree. */
export interface CatalogModuleDto {
  moduleId: string;
  code: string;
  label: string;
  defaultLabel: string;
  isActive: boolean;
  pages: CatalogPageDto[];
}

/** Which kind of catalog row a super-admin edit targets. */
export type CatalogRowKind = 'module' | 'page' | 'action';

/** A super-admin edit: a new shown label (`null` = back to the code label) and/or the switch. */
export interface UpdateCatalogRowInput {
  label?: string | null;
  isActive?: boolean;
}

/** Result of one catalog sync run. */
export interface CatalogSyncResult {
  pages: number;
  actions: number;
  newActions: number;
  removedPages: number;
  removedActions: number;
  /** Roles that got a page split out of an older action (see `carryOver` in the catalog). */
  carriedOverRoles: number;
}

/**
 * Writes the code catalog (src/config/access-catalog.ts) to the database: creates or updates every
 * module, page and action, and marks rows the code no longer lists. A new ACTION on a page that
 * already existed reaches each role that grants the page with the value of that role's `update`
 * action there (else denied); new FIELDs and new pages start denied, except a page with a
 * `carryOver`: when it is first created, the roles and one-off permissions that allowed the old
 * action get it (one transaction, so a failed start tries again). Labels the super admin changed
 * and their on/off switches are kept. Runs on every API start; idempotent.
 *
 * @returns Counts for the log.
 */
export async function syncAccessCatalog(): Promise<CatalogSyncResult> {
  const result: CatalogSyncResult = {
    pages: 0,
    actions: 0,
    newActions: 0,
    removedPages: 0,
    removedActions: 0,
    carriedOverRoles: 0,
  };

  for (const app of Object.keys(ACCESS_CATALOG) as AccessApp[]) {
    const keepPageIds: string[] = [];
    const keepActionIds: string[] = [];
    const existingPageIds = new Set(
      (await accessCatalogRepository.findCatalog(app, true)).flatMap((m) =>
        m.pages.map((p) => p.pageId),
      ),
    );

    for (const [mi, moduleSpec] of ACCESS_CATALOG[app].entries()) {
      const module = await accessCatalogRepository.upsertCatalogModule({
        moduleType: app,
        code: moduleSpec.code,
        label: moduleSpec.label,
        sortOrder: (mi + 1) * 10,
      });
      for (const [pi, pageSpec] of moduleSpec.pages.entries()) {
        if (
          pageSpec.carryOver &&
          !(await accessCatalogRepository.catalogPageExists(module.moduleId, pageSpec.code))
        ) {
          const carried = await accessCatalogRepository.createPageCarryingGrants({
            moduleType: app,
            moduleId: module.moduleId,
            code: pageSpec.code,
            label: pageSpec.label,
            route: pageSpec.route,
            sortOrder: (pi + 1) * 10,
            actions: pageSpec.actions.map((a, ai) => ({
              code: a.code,
              label: a.label,
              kind: a.kind ?? 'ACTION',
              sortOrder: (ai + 1) * 10,
            })),
            fromPageCode: pageSpec.carryOver.page,
            fromActionCode: pageSpec.carryOver.action,
          });
          result.carriedOverRoles += carried.roles;
        }
        const page = await accessCatalogRepository.upsertCatalogPage({
          moduleId: module.moduleId,
          code: pageSpec.code,
          label: pageSpec.label,
          route: pageSpec.route,
          sortOrder: (pi + 1) * 10,
        });
        keepPageIds.push(page.pageId);
        result.pages += 1;

        const createdActions: Array<{ actionId: string; kind: string }> = [];
        for (const [ai, actionSpec] of pageSpec.actions.entries()) {
          const { action, created } = await accessCatalogRepository.upsertCatalogAction({
            pageId: page.pageId,
            code: actionSpec.code,
            label: actionSpec.label,
            kind: actionSpec.kind ?? 'ACTION',
            sortOrder: (ai + 1) * 10,
          });
          keepActionIds.push(action.actionId);
          result.actions += 1;
          if (created) createdActions.push({ actionId: action.actionId, kind: action.kind });
        }

        // Back-fill new ACTIONs on a page roles already had (a brand-new page reaches nobody).
        const newActions = createdActions.filter((a) => a.kind === 'ACTION');
        if (existingPageIds.has(page.pageId) && newActions.length > 0) {
          result.newActions += newActions.length;
          const updateAction = await findActionId(page.pageId, 'update');
          const roles = await accessRoleRepository.findRolesGrantingPage(page.pageId);
          for (const role of roles) {
            const allowed =
              updateAction !== null &&
              role.permissions.some((p) => p.actionId === updateAction && p.isAllowed);
            await accessRoleRepository.addRoleGrants(role.roleId, [
              {
                pageId: page.pageId,
                canAccess: true,
                actions: newActions.map((a) => ({ actionId: a.actionId, allowed })),
              },
            ]);
          }
        }
      }
    }

    result.removedPages += await accessCatalogRepository.markPagesOutOfCatalog(app, keepPageIds);
    result.removedActions += await accessCatalogRepository.markActionsOutOfCatalog(
      app,
      keepActionIds,
    );
  }

  invalidateCatalogCache();
  logger.info(
    `Access catalog synced: ${result.pages} pages, ${result.actions} actions` +
      (result.newActions ? `, ${result.newActions} new actions back-filled` : '') +
      (result.carriedOverRoles
        ? `, ${result.carriedOverRoles} role grants carried over to new pages`
        : '') +
      (result.removedPages || result.removedActions
        ? `, ${result.removedPages} pages and ${result.removedActions} actions no longer listed`
        : ''),
  );
  return result;
}

/** Id of a page's action by code, or null. */
async function findActionId(pageId: string, code: string): Promise<string | null> {
  const page = await accessCatalogRepository.findCatalogPageById(pageId);
  if (!page) return null;
  const catalog = await accessCatalogRepository.findCatalog(page.module.moduleType, true);
  for (const module of catalog) {
    const found = module.pages.find((p) => p.pageId === pageId);
    if (found) return found.actions.find((a) => a.actionName === code)?.actionId ?? null;
  }
  return null;
}

/** Maps catalog rows to the tree DTO. */
function toTree(rows: CatalogModuleRow[], roleCounts?: Map<string, number>): CatalogModuleDto[] {
  return rows.map((m) => ({
    moduleId: m.moduleId,
    code: m.code ?? '',
    label: shownLabel(m, m.moduleName),
    defaultLabel: m.moduleName,
    isActive: m.isActive,
    pages: m.pages.map((p) => ({
      pageId: p.pageId,
      code: p.slug,
      label: shownLabel(p, p.pageName),
      defaultLabel: p.pageName,
      route: p.route,
      isActive: p.isActive,
      ...(roleCounts ? { roleCount: roleCounts.get(p.pageId) ?? 0 } : {}),
      actions: p.actions.map((a) => ({
        actionId: a.actionId,
        code: a.actionName,
        label: shownLabel(a, a.label),
        defaultLabel: a.label ?? a.actionName,
        kind: a.kind,
        isActive: a.isActive,
      })),
    })),
  }));
}

/**
 * The app's switched-on catalog, for the role matrix and the member permission editor.
 *
 * @param app - DEALER or AGENT.
 */
export async function getCatalogTree(app: AccessApp): Promise<CatalogModuleDto[]> {
  return toTree(await accessCatalogRepository.findCatalog(app, false));
}

/**
 * The app's whole catalog including switched-off rows, with how many roles grant each page
 * (super-admin catalog screen).
 *
 * @param app - DEALER or AGENT.
 */
export async function getAdminCatalogTree(app: AccessApp): Promise<CatalogModuleDto[]> {
  const rows = await accessCatalogRepository.findCatalog(app, true);
  const counts = await accessCatalogRepository.countRoleGrantsByPage(
    rows.flatMap((m) => m.pages.map((p) => p.pageId)),
  );
  return toTree(rows, counts);
}

/**
 * Super-admin edit of one catalog row: rename it (an empty or `null` label goes back to the code
 * label) or switch it on/off. Switching off hides the row from everyone, owners included.
 *
 * @param kind - module, page or action.
 * @param id - Row id.
 * @param input - New label and/or switch.
 */
export async function updateCatalogRow(
  kind: CatalogRowKind,
  id: string,
  input: UpdateCatalogRowInput,
): Promise<void> {
  const data = {
    ...(input.label !== undefined ? { customLabel: input.label?.trim() || null } : {}),
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
  };
  const notFound = new AppError('Catalog item not found', StatusCodes.NOT_FOUND, 4261);
  if (kind === 'module') {
    const row = await accessCatalogRepository.findCatalogModuleById(id);
    if (!row || row.code === null) throw notFound;
    await accessCatalogRepository.updateCatalogModule(id, data);
  } else if (kind === 'page') {
    const row = await accessCatalogRepository.findCatalogPageById(id);
    if (!row || !row.inCatalog || row.module.code === null) throw notFound;
    await accessCatalogRepository.updateCatalogPage(id, data);
  } else {
    const row = await accessCatalogRepository.findCatalogActionById(id);
    if (!row || !row.inCatalog || row.page.module.code === null) throw notFound;
    await accessCatalogRepository.updateCatalogAction(id, data);
  }
  invalidateCatalogCache();
}
