import { TOKEN_KEY, REFRESH_TOKEN_KEY, USER_KEY } from '@/lib/constants'

/**
 * Where the browser keeps a sign-in: the access token, the refresh token and the signed-in profile,
 * always together in ONE storage. "Remember me" puts them in localStorage (shared by every tab, kept
 * after the browser closes); without it they live in sessionStorage (this tab only).
 *
 * A tab's own sessionStorage sign-in wins over the shared one, so a firm signed in with "Remember me"
 * in another tab never replaces the account this tab signed in with.
 */

const SESSION_KEYS = [TOKEN_KEY, REFRESH_TOKEN_KEY, USER_KEY]

/** The storage holding this tab's sign-in (sessionStorage first), or null when signed out. */
export function getSessionArea() {
  for (const storage of [sessionStorage, localStorage]) {
    if (storage.getItem(TOKEN_KEY) || storage.getItem(REFRESH_TOKEN_KEY)) return storage
  }
  return null
}

/** This tab's access token, or null. */
export function getAccessToken() {
  return getSessionArea()?.getItem(TOKEN_KEY) ?? null
}

/** This tab's refresh token, or null. */
export function getRefreshToken() {
  return getSessionArea()?.getItem(REFRESH_TOKEN_KEY) ?? null
}

/** Removes every stored sign-in (tokens and profile) from both storages. */
export function clearStoredSession() {
  for (const storage of [localStorage, sessionStorage]) {
    SESSION_KEYS.forEach((key) => storage.removeItem(key))
  }
}

/**
 * Stores a NEW sign-in. Any earlier sign-in in this browser tab is removed first (from both
 * storages), so the previous firm's tokens can never be sent again.
 *
 * @param {{ token: string, refreshToken?: string, user: object }} session
 * @param {{ remember: boolean }} opts - "Remember me": localStorage instead of sessionStorage.
 */
export function storeSession({ token, refreshToken, user }, { remember }) {
  clearStoredSession()
  const storage = remember ? localStorage : sessionStorage
  storage.setItem(TOKEN_KEY, token)
  if (refreshToken) storage.setItem(REFRESH_TOKEN_KEY, refreshToken)
  storage.setItem(USER_KEY, JSON.stringify(user))
}

/**
 * Replaces the tokens of this tab's sign-in, in the storage it already lives in (the profile stays).
 * Used after a password change, whose response carries a fresh pair because every older token was
 * ended on the server. Does nothing when this tab is no longer signed in.
 *
 * @param {{ token: string, refreshToken?: string }} tokens
 */
export function storeTokens({ token, refreshToken }) {
  const storage = getSessionArea()
  if (!storage || !token) return
  storage.setItem(TOKEN_KEY, token)
  if (refreshToken) storage.setItem(REFRESH_TOKEN_KEY, refreshToken)
}

/** The stored profile (JSON text) of this tab's sign-in. Older sign-ins kept it in localStorage only. */
export function readStoredUser() {
  return getSessionArea()?.getItem(USER_KEY) ?? localStorage.getItem(USER_KEY)
}

/** Replaces the stored profile of this tab's sign-in (e.g. after the approval state changed). */
export function storeUser(user) {
  ;(getSessionArea() ?? localStorage).setItem(USER_KEY, JSON.stringify(user))
}
