import { StatusCodes } from 'http-status-codes';
import { findUserSessionState } from '../repositories/user.repository';
import { AppError } from '../utils/app-error';

/**
 * "Sign out everywhere". Every token carries the user's session version (`tv` claim, from
 * `User.tokenVersion`); a password change or reset bumps it, so every token issued before that is
 * rejected — access tokens by `authenticate`, refresh tokens by `POST /auth/refresh`.
 *
 * Tokens issued before this feature have no `tv` claim and count as version 0 (the column default),
 * so they stay valid until the user's first password change.
 *
 * The same lookup also says whether the user's firm login has its access turned off by an owner
 * (`DealerWiseUser.isActive` / `AgentWiseUser.isActive`). Turning it off bumps the version too, so
 * those sessions stay ended after the access is turned back on.
 */

/** Message for a session ended by a password change (HTTP 401). */
export const SESSION_ENDED_MESSAGE = 'Your session has ended. Please sign in again.';

/** App error code for a session ended by a password change (HTTP 401). */
export const SESSION_ENDED_CODE = 4014;

/** Message for a login whose access an owner (or the super admin) turned off (HTTP 403). */
export const MEMBER_ACCESS_OFF_MESSAGE =
  'Your access has been turned off. Please contact your firm owner.';

/** App error code for a login whose access is turned off (HTTP 403). The frontend signs out on it. */
export const MEMBER_ACCESS_OFF_CODE = 4023;

/**
 * How long a user's state is served from memory before `authenticate` re-reads it. On this
 * instance a change is written straight into the cache, so it applies on the very next request.
 */
export const SESSION_VERSION_CACHE_TTL_MS = 5_000;

/** A user's live session state. */
export interface SessionState {
  /** `User.tokenVersion`. */
  version: number;
  /** False when the user's firm login has its access turned off. */
  memberActive: boolean;
}

interface CachedState {
  /** `null` = the user no longer exists. */
  state: SessionState | null;
  expiresAt: number;
}

/** userId → last known state. One small entry per user with a live session. */
const stateCache = new Map<string, CachedState>();

/** userId → lookup already running, so a burst of parallel requests shares one query. */
const pendingLookups = new Map<string, Promise<SessionState | null>>();

/** userId → number of changes written on this instance (a lookup started earlier must not win). */
const writeCounts = new Map<string, number>();

function cacheState(userId: string, state: SessionState | null): void {
  stateCache.set(userId, { state, expiresAt: Date.now() + SESSION_VERSION_CACHE_TTL_MS });
}

/** Marks a change: an older lookup may no longer fill the cache, and new requests start a new one. */
function noteWrite(userId: string): void {
  writeCounts.set(userId, (writeCounts.get(userId) ?? 0) + 1);
  pendingLookups.delete(userId);
}

async function loadState(userId: string): Promise<SessionState | null> {
  const row = await findUserSessionState(userId);
  return row ? { version: row.tokenVersion, memberActive: row.memberActive } : null;
}

/**
 * The user's current session state: from the short-lived cache while fresh, otherwise a live
 * lookup. `null` when the user no longer exists.
 *
 * @param userId - User id (the token's `sub`).
 */
export async function getSessionState(userId: string): Promise<SessionState | null> {
  const cached = stateCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.state;
  const pending = pendingLookups.get(userId);
  if (pending) return pending;

  const writesAtStart = writeCounts.get(userId) ?? 0;
  const lookup: Promise<SessionState | null> = loadState(userId)
    .then((state) => {
      if ((writeCounts.get(userId) ?? 0) === writesAtStart) cacheState(userId, state);
      return state;
    })
    .finally(() => {
      if (pendingLookups.get(userId) === lookup) pendingLookups.delete(userId);
    });
  pendingLookups.set(userId, lookup);
  return lookup;
}

/**
 * Records a new version right after a password change or reset wrote it, so this instance rejects
 * the older tokens (and accepts the newly issued ones) on the very next request.
 *
 * @param userId - User id.
 * @param version - The version now stored in `User.tokenVersion`.
 */
export function recordSessionVersion(userId: string, version: number): void {
  const cached = stateCache.get(userId);
  noteWrite(userId);
  if (cached?.state && cached.expiresAt > Date.now()) {
    cacheState(userId, { version, memberActive: cached.state.memberActive });
  } else {
    // Nothing fresh to keep the access flag from: the next request reads both from the database.
    stateCache.delete(userId);
  }
}

/**
 * Records a user's whole state right after it was written (access turned off or on), so it applies
 * on this instance's very next request.
 *
 * @param userId - User id.
 * @param state - The version and access flag now stored.
 */
export function recordSessionState(userId: string, state: SessionState): void {
  noteWrite(userId);
  cacheState(userId, state);
}

/**
 * Whether a token's `tv` claim is still current (a missing claim counts as 0).
 *
 * @param tokenVersion - The token's `tv` claim.
 * @param currentVersion - The user's current version (`null` = user gone → never current).
 */
export function isSessionVersionCurrent(
  tokenVersion: number | undefined,
  currentVersion: number | null,
): boolean {
  return currentVersion !== null && (tokenVersion ?? 0) === currentVersion;
}

/**
 * Builds the "session ended" error (401 / 4014) for a token older than the user's last password
 * change. Clients treat it like any 401: try a refresh, which is refused too, then sign out.
 */
export function buildSessionEndedError(): AppError {
  return new AppError(SESSION_ENDED_MESSAGE, StatusCodes.UNAUTHORIZED, SESSION_ENDED_CODE);
}

/** Builds the "access turned off" error (403 / 4023). */
export function buildMemberAccessOffError(): AppError {
  return new AppError(MEMBER_ACCESS_OFF_MESSAGE, StatusCodes.FORBIDDEN, MEMBER_ACCESS_OFF_CODE);
}

/**
 * Refuses a sign-in or token refresh for a login whose access is turned off. Reads the database,
 * not the cache.
 *
 * @param userId - User id.
 * @throws AppError 403 (4023) when the user's firm login has its access turned off.
 */
export async function assertMemberAccessOn(userId: string): Promise<void> {
  const state = await findUserSessionState(userId);
  if (state && !state.memberActive) throw buildMemberAccessOffError();
}
