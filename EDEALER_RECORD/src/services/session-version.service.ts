import { StatusCodes } from 'http-status-codes';
import { findUserTokenVersion } from '../repositories/user.repository';
import { AppError } from '../utils/app-error';

/**
 * "Sign out everywhere". Every token carries the user's session version (`tv` claim, from
 * `User.tokenVersion`); a password change or reset bumps it, so every token issued before that is
 * rejected — access tokens by `authenticate`, refresh tokens by `POST /auth/refresh`.
 *
 * Tokens issued before this feature have no `tv` claim and count as version 0 (the column default),
 * so they stay valid until the user's first password change.
 */

/** Message for a session ended by a password change (HTTP 401). */
export const SESSION_ENDED_MESSAGE = 'Your session has ended. Please sign in again.';

/** App error code for a session ended by a password change (HTTP 401). */
export const SESSION_ENDED_CODE = 4014;

/**
 * How long a user's version is served from memory before `authenticate` re-reads it. On this
 * instance a bump is written straight into the cache, so it applies on the very next request.
 */
export const SESSION_VERSION_CACHE_TTL_MS = 5_000;

interface CachedVersion {
  /** `null` = the user no longer exists. */
  version: number | null;
  expiresAt: number;
}

/** userId → last known version. One small entry per user with a live session. */
const versionCache = new Map<string, CachedVersion>();

/** userId → lookup already running, so a burst of parallel requests shares one query. */
const pendingLookups = new Map<string, Promise<number | null>>();

/** userId → number of bumps written on this instance (a lookup started earlier must not win). */
const writeCounts = new Map<string, number>();

function cacheVersion(userId: string, version: number | null): void {
  versionCache.set(userId, { version, expiresAt: Date.now() + SESSION_VERSION_CACHE_TTL_MS });
}

/**
 * The user's current session version: from the short-lived cache while fresh, otherwise a live
 * lookup. `null` when the user no longer exists.
 *
 * @param userId - User id (the token's `sub`).
 */
export async function getSessionVersion(userId: string): Promise<number | null> {
  const cached = versionCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.version;
  const pending = pendingLookups.get(userId);
  if (pending) return pending;

  const writesAtStart = writeCounts.get(userId) ?? 0;
  const lookup: Promise<number | null> = findUserTokenVersion(userId)
    .then((version) => {
      if ((writeCounts.get(userId) ?? 0) === writesAtStart) cacheVersion(userId, version);
      return version;
    })
    .finally(() => {
      if (pendingLookups.get(userId) === lookup) pendingLookups.delete(userId);
    });
  pendingLookups.set(userId, lookup);
  return lookup;
}

/**
 * Records a new version right after it was written to the database, so this instance rejects the
 * older tokens (and accepts the newly issued ones) on the very next request.
 *
 * @param userId - User id.
 * @param version - The version now stored in `User.tokenVersion`.
 */
export function recordSessionVersion(userId: string, version: number): void {
  writeCounts.set(userId, (writeCounts.get(userId) ?? 0) + 1);
  pendingLookups.delete(userId);
  cacheVersion(userId, version);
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
