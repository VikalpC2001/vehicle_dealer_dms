import type { RoleType } from '@prisma/client';
import type { JwtPayload } from '../types';
import * as accessCatalogRepository from '../repositories/access-catalog.repository';
import type { CatalogModuleRow } from '../repositories/access-catalog.repository';
import * as memberAccessRepository from '../repositories/member-access.repository';
import type { MemberAccessRow } from '../repositories/member-access.repository';
import type { RoleWithGrants } from '../repositories/access-role.repository';
import { ensureBuiltInRole } from './access-role.service';

/** The two apps whose staff get roles. */
export type AccessApp = RoleType;

/** One page the caller may open, with the value of each of its actions. */
export interface EffectivePage {
  pageId: string;
  label: string;
  /** Frontend route, or null for a section inside another screen. */
  route: string | null;
  /** Action code → allowed. */
  keys: Record<string, boolean>;
  /** true = the role grants the page; false = only a one-off override opens it. */
  grantedByRole: boolean;
}

/** The caller's resolved rights. The frontend gets the same object from `GET /access/me`. */
export interface EffectiveRights {
  /** DEALER / AGENT, `ADMIN` for the super admin, or null for a login with no firm. */
  app: AccessApp | 'ADMIN' | null;
  /** Owner or super admin: every page and action that is switched on. */
  fullAccess: boolean;
  /** Changes whenever the rights change (role version or full access); for client caches. */
  version: string;
  member: {
    memberId: string;
    firmId: string;
    isOwner: boolean;
    roleId: string | null;
    roleName: string | null;
    /** True when the member is on the firm's built-in role. */
    builtInRole: boolean;
  } | null;
  /** Every page route the caller may open. */
  routes: string[];
  /** Pages the caller may open, keyed by page code. */
  pages: Record<string, EffectivePage>;
}

const CATALOG_CACHE_MS = 30_000;
const catalogCache = new Map<AccessApp, { at: number; rows: Promise<CatalogModuleRow[]> }>();

/**
 * The app's active catalog (switched-on modules → pages → actions), cached for a short time.
 *
 * @param app - DEALER or AGENT.
 */
export function getActiveCatalog(app: AccessApp): Promise<CatalogModuleRow[]> {
  const cached = catalogCache.get(app);
  if (cached && Date.now() - cached.at < CATALOG_CACHE_MS) return cached.rows;
  const rows = accessCatalogRepository.findCatalog(app, false);
  catalogCache.set(app, { at: Date.now(), rows });
  rows.catch(() => catalogCache.delete(app));
  return rows;
}

/** Drops the cached catalog (after the catalog sync or a super-admin edit). */
export function invalidateCatalogCache(): void {
  catalogCache.clear();
}

/** Shown label of a catalog row: the super admin's rename, else the code label. */
export function shownLabel(row: { customLabel: string | null }, codeLabel: string | null): string {
  return row.customLabel?.trim() || codeLabel || '';
}

const NO_RIGHTS: EffectiveRights = {
  app: null,
  fullAccess: false,
  version: 'none',
  member: null,
  routes: [],
  pages: {},
};

/** Every switched-on page and action of the app, all allowed (owners). */
function buildFullMap(catalog: CatalogModuleRow[]): Pick<EffectiveRights, 'routes' | 'pages'> {
  const routes: string[] = [];
  const pages: Record<string, EffectivePage> = {};
  for (const module of catalog) {
    for (const page of module.pages) {
      if (page.route) routes.push(page.route);
      const keys: Record<string, boolean> = {};
      for (const action of page.actions) keys[action.actionName] = true;
      pages[page.slug] = {
        pageId: page.pageId,
        label: shownLabel(page, page.pageName),
        route: page.route,
        keys,
        grantedByRole: true,
      };
    }
  }
  return { routes, pages };
}

/** Role defaults + member overrides over the catalog (deny by default). */
function buildRoleMap(
  catalog: CatalogModuleRow[],
  role: RoleWithGrants | null,
  overrides: MemberAccessRow['overrides'],
): Pick<EffectiveRights, 'routes' | 'pages'> {
  const overrideByAction = new Map(overrides.map((o) => [o.actionId, o.allowed]));
  const roleActive = Boolean(role?.isActive);
  const grantedPages = new Set(
    roleActive ? role!.rolePages.filter((rp) => rp.canAccess).map((rp) => rp.pageId) : [],
  );
  const roleDefault = new Map(
    roleActive ? role!.permissions.map((p) => [p.actionId, p.isAllowed]) : [],
  );

  const routes: string[] = [];
  const pages: Record<string, EffectivePage> = {};
  for (const module of catalog) {
    for (const page of module.pages) {
      const byRole = grantedPages.has(page.pageId);
      // A page the role does not grant opens only when an override grants one of its actions.
      const byOverride =
        !byRole && page.actions.some((a) => overrideByAction.get(a.actionId) === true);
      if (!byRole && !byOverride) continue;

      const keys: Record<string, boolean> = {};
      for (const action of page.actions) {
        const override = overrideByAction.get(action.actionId);
        keys[action.actionName] = byRole
          ? (override ?? roleDefault.get(action.actionId) ?? false)
          : override === true;
      }
      if (page.route) routes.push(page.route);
      pages[page.slug] = {
        pageId: page.pageId,
        label: shownLabel(page, page.pageName),
        route: page.route,
        keys,
        grantedByRole: byRole,
      };
    }
  }
  return { routes, pages };
}

/**
 * Resolves a member's rights from their owner flag, role (or the firm's built-in role) and
 * overrides. Used for the caller (`resolveRightsForUser`) and for the owner's preview of a member.
 *
 * @param member - The member's access state.
 */
export async function resolveMemberRights(member: MemberAccessRow): Promise<EffectiveRights> {
  const catalog = await getActiveCatalog(member.app);
  if (member.isOwner) {
    return {
      app: member.app,
      fullAccess: true,
      version: 'owner',
      member: {
        memberId: member.memberId,
        firmId: member.firmId,
        isOwner: true,
        roleId: null,
        roleName: null,
        builtInRole: false,
      },
      ...buildFullMap(catalog),
    };
  }

  // A role from another firm (should never happen) is ignored: the member falls back to built-in.
  const ownRole =
    member.accessRole &&
    member.accessRole.typeId === member.firmId &&
    member.accessRole.roleType === member.app
      ? member.accessRole
      : null;
  const role = ownRole ?? (await ensureBuiltInRole(member.app, member.firmId));

  return {
    app: member.app,
    fullAccess: false,
    version: `${role.roleId}:${role.version}:${role.updatedAt.getTime()}:${member.overrides.length}`,
    member: {
      memberId: member.memberId,
      firmId: member.firmId,
      isOwner: false,
      roleId: role.roleId,
      roleName: role.roleName,
      builtInRole: role.systemKey !== null,
    },
    ...buildRoleMap(catalog, role, member.overrides),
  };
}

/**
 * Resolves the rights of the token's user, fresh from the database (a role change applies on the
 * next request, no new login needed). A login that is no longer linked to the token's firm gets no
 * rights.
 *
 * @param user - The verified token payload (`req.user`).
 */
export async function resolveRightsForUser(user: JwtPayload): Promise<EffectiveRights> {
  if (user.isSuperAdmin) {
    return { ...NO_RIGHTS, app: 'ADMIN', fullAccess: true, version: 'admin' };
  }
  const app: AccessApp | null = user.dealerId ? 'DEALER' : user.agentId ? 'AGENT' : null;
  const firmId = user.dealerId ?? user.agentId ?? null;
  if (!app || !firmId) return NO_RIGHTS;

  const member = await memberAccessRepository.findMemberAccessByUserId(app, user.sub);
  if (!member || member.firmId !== firmId) return { ...NO_RIGHTS, app };
  return resolveMemberRights(member);
}

/**
 * Whether resolved rights allow one action of a page. The super admin is always allowed.
 *
 * @param rights - Resolved rights.
 * @param pageCode - Page code.
 * @param actionCode - Action code.
 */
export function rightsAllow(rights: EffectiveRights, pageCode: string, actionCode: string): boolean {
  if (rights.app === 'ADMIN') return true;
  return rights.pages[pageCode]?.keys[actionCode] === true;
}
