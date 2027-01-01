import type { Request, RequestHandler } from 'express';
import { StatusCodes } from 'http-status-codes';
import { AppError } from '../utils/app-error';
import { catalogHas, type AccessApp } from '../config/access-catalog';
import type { ListChanges } from '../utils/list-changes';
import {
  resolveRightsForUser,
  rightsAllow,
  type EffectiveRights,
} from '../services/access-rights.service';

/** One permission: `[pageCode, actionCode]`, e.g. `['vehicles', 'create']`. */
export type AccessRef = readonly [pageCode: string, actionCode: string];

/** Per-app permissions: the dealer app and the agent app may need different actions. */
export type AppAccessRefs = Partial<Record<AccessApp, AccessRef | readonly AccessRef[]>>;

/** Works out the needed permission(s) from the request; `null` = no check (e.g. row not found). */
export type AccessResolver = (req: Request) => Promise<AppAccessRefs | AccessRef | null>;

const rightsByRequest = new WeakMap<Request, Promise<EffectiveRights>>();

/**
 * The caller's resolved rights, worked out once per request however many gates or field checks use
 * them. Requires `authenticate` to have run.
 *
 * @param req - The authenticated request.
 */
export function getRequestRights(req: Request): Promise<EffectiveRights> {
  const cached = rightsByRequest.get(req);
  if (cached) return cached;
  const pending = resolveRightsForUser(req.user);
  rightsByRequest.set(req, pending);
  return pending;
}

/**
 * Whether the caller may use one action (or see one money field). The super admin always may.
 *
 * @param req - The authenticated request.
 * @param pageCode - Page code.
 * @param actionCode - Action or field code.
 */
export async function requestCan(
  req: Request,
  pageCode: string,
  actionCode: string,
): Promise<boolean> {
  return rightsAllow(await getRequestRights(req), pageCode, actionCode);
}

const toList = (refs: AccessRef | readonly AccessRef[]): readonly AccessRef[] =>
  typeof refs[0] === 'string' ? [refs as AccessRef] : (refs as readonly AccessRef[]);

/** Fails fast at start-up on a gate that names a page/action the code catalog does not have. */
function assertKnown(app: AccessApp, refs: readonly AccessRef[]): void {
  for (const [page, action] of refs) {
    if (!catalogHas(app, page, action)) {
      throw new Error(`Access gate names unknown action ${app}:${page}.${action}`);
    }
  }
}

/** Both apps get the same refs; each ref must exist in at least one app. */
function sameForBothApps(refs: readonly AccessRef[]): AppAccessRefs {
  for (const [page, action] of refs) {
    if (!catalogHas('DEALER', page, action) && !catalogHas('AGENT', page, action)) {
      throw new Error(`Access gate names unknown action ${page}.${action}`);
    }
  }
  return { DEALER: refs, AGENT: refs };
}

/**
 * The 403/4250 refusal every access gate throws. Exported so a controller that refuses the same
 * thing in code (e.g. an agent writing a real dealer's money) gives the same message.
 */
export const accessDenied = (): AppError =>
  new AppError(
    'You do not have permission to do this. Ask your firm owner to allow it.',
    StatusCodes.FORBIDDEN,
    4250,
  );

/** Passes when the caller's app has any of its refs allowed (super admin always passes). */
async function check(req: Request, byApp: AppAccessRefs): Promise<void> {
  const rights = await getRequestRights(req);
  if (rights.app === 'ADMIN') return;
  const refs = rights.app ? byApp[rights.app] : undefined;
  if (refs && toList(refs).some(([page, action]) => rightsAllow(rights, page, action))) return;
  throw accessDenied();
}

const middleware =
  (run: (req: Request) => Promise<void>): RequestHandler =>
  (req, _res, next) => {
    run(req).then(() => next(), next);
  };

/**
 * Gates a route on one action. The same page/action code is checked in whichever app the caller
 * belongs to (dealer employee or agent staff); a code missing from the caller's app denies.
 * Owners pass for every switched-on action; the super admin always passes.
 *
 * @param pageCode - Page code.
 * @param actionCode - Action code.
 * @throws AppError 403/4250 when not allowed.
 */
export function requireAccess(pageCode: string, actionCode: string): RequestHandler {
  const byApp = sameForBothApps([[pageCode, actionCode]]);
  return middleware((req) => check(req, byApp));
}

/**
 * Gates a route on any one of several actions (the same operation reached from different pages).
 *
 * @param refs - Allowed `[page, action]` pairs.
 */
export function requireAnyAccess(...refs: readonly AccessRef[]): RequestHandler {
  const byApp = sameForBothApps(refs);
  return middleware((req) => check(req, byApp));
}

/**
 * Gates a route on different actions per app (e.g. dealer `task-board.create`, agent
 * `vehicle-tasks.create`). An app left out is denied.
 *
 * @param byApp - Refs per app.
 */
export function requireAppAccess(byApp: AppAccessRefs): RequestHandler {
  for (const app of Object.keys(byApp) as AccessApp[]) {
    const refs = byApp[app];
    if (refs) assertKnown(app, toList(refs));
  }
  return middleware((req) => check(req, byApp));
}

/**
 * Gates a route on actions worked out from the request (e.g. a document vs a vehicle photo). The
 * resolver returning `null` skips the check (the controller answers 404 for a missing row).
 *
 * @param resolve - Works out the refs.
 */
export function requireAccessBy(resolve: AccessResolver): RequestHandler {
  return middleware(async (req) => {
    const needed = await resolve(req);
    if (needed === null) return;
    const byApp =
      typeof (needed as AccessRef)[0] === 'string'
        ? { DEALER: needed as AccessRef, AGENT: needed as AccessRef }
        : (needed as AppAccessRefs);
    await check(req, byApp);
  });
}

/**
 * Only a firm owner or the super admin passes: the firm's own details (name, address, contact).
 * Other team members see and edit only their own login details.
 *
 * @throws AppError 403/4270 for anyone else.
 */
export function requireFirmOwner(): RequestHandler {
  return middleware(async (req) => {
    const rights = await getRequestRights(req);
    if (rights.app === 'ADMIN' || rights.member?.isOwner) return;
    throw new AppError(
      'Only a firm owner can change the firm details.',
      StatusCodes.FORBIDDEN,
      4270,
    );
  });
}

/**
 * Checks each kind of change in a whole-list save against its own action on the page: `create`
 * for new rows, `update` for edited or moved rows, `delete` for removed rows.
 *
 * @param req - The authenticated request.
 * @param pageCode - The list's page (e.g. `task-statuses`).
 * @param changes - From `diffListSave`.
 * @throws AppError 403/4250 when one of them is not allowed.
 */
export async function assertListChangesAllowed(
  req: Request,
  pageCode: string,
  changes: ListChanges,
): Promise<void> {
  const needed = [
    ...(changes.added ? ['create'] : []),
    ...(changes.edited ? ['update'] : []),
    ...(changes.removed ? ['delete'] : []),
  ];
  for (const action of needed) {
    if (!(await requestCan(req, pageCode, action))) throw accessDenied();
  }
}
