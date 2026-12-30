import axios from 'axios'
import { TOKEN_KEY, REFRESH_TOKEN_KEY } from '@/lib/constants'
import { getErrorCode } from '@/lib/authErrors'
import {
  isForcedSignOutCode,
  isAccessPausedError,
  isAccessPausedPending,
  announceAccessPaused,
  forceAccessPausedSignOut,
} from '@/lib/accessPaused'
import { clearStoredSession, getAccessToken, getSessionArea } from '@/lib/sessionStore'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://192.168.0.119:4002/api/v1'

const AUTH_PUBLIC_PATHS = [
  '/auth/login',
  '/auth/forgot-password',
  '/auth/verify-otp',
  '/auth/reset-password',
  '/auth/resend-otp',
  // Public agent-onboarding: prefill + accept an invitation without a session.
  '/agent-invitations/accept',
]

function isAuthPublicPath(url) {
  return AUTH_PUBLIC_PATHS.some((path) => url?.includes(path))
}

// A failed `responseType: 'blob'` request (the export download) carries its JSON error envelope as
// a Blob, which hides the app `code` — read it back so a paused / turned-off export is recognised
// too. Returns `{ message, code }` for a forced sign-out, else null.
async function readForcedSignOutBlob(error) {
  const body = error?.response?.data
  if (error?.response?.status !== 403 || !(body instanceof Blob)) return null
  try {
    const parsed = JSON.parse(await body.text())
    return isForcedSignOutCode(parsed?.code) ? { message: parsed?.message, code: parsed.code } : null
  } catch {
    return null
  }
}

/** Marks a refresh failure that ends the sign-in (no refresh token, or the server refused it). */
function sessionEndedError(cause) {
  const error = new Error('Session ended')
  error.sessionEnded = true
  error.cause = cause
  return error
}

// The refresh call in flight, shared by every request that got a 401 meanwhile.
let refreshInFlight = null

/**
 * Exchanges this tab's refresh token for a new access + refresh token and stores them where the
 * sign-in lives. Requests that fail together share ONE refresh call (one 401 burst = one refresh).
 *
 * Rejects with `sessionEnded: true` when there is no refresh token or the server refuses it (400/401):
 * the sign-in is over. A paused firm rejects with the API's 403/4022 error. Any other failure (offline,
 * timeout, the API restarting during a deploy) rejects with that error and KEEPS the sign-in, so a
 * short outage never logs anyone out.
 *
 * @returns {Promise<string>} the new access token
 */
export function refreshSession() {
  if (refreshInFlight) return refreshInFlight
  refreshInFlight = (async () => {
    const storage = getSessionArea()
    const refreshToken = storage?.getItem(REFRESH_TOKEN_KEY)
    if (!refreshToken) throw sessionEndedError()

    let data
    try {
      ;({ data } = await axios.post(`${API_BASE_URL}/auth/refresh`, { refreshToken }, { timeout: 15000 }))
    } catch (err) {
      const status = err?.response?.status
      if (status === 400 || status === 401) {
        // New tokens were stored while this call was out (a password change on this tab ends the
        // old refresh token and hands back a new pair, or another sign-in happened): keep those.
        const current = getAccessToken()
        if (storage.getItem(REFRESH_TOKEN_KEY) !== refreshToken && current) return current
        throw sessionEndedError(err)
      }
      throw err
    }
    const payload = data?.data ?? data
    const token = payload?.token ?? payload?.accessToken ?? payload?.access_token
    if (!token) throw new Error('No access token in the refresh response')

    // Signed out, or another account signed in, while this call was out: never write the old
    // account's tokens over the new sign-in.
    if (storage.getItem(REFRESH_TOKEN_KEY) !== refreshToken) {
      const current = getAccessToken()
      if (current) return current
      throw sessionEndedError()
    }
    storage.setItem(TOKEN_KEY, token)
    const nextRefreshToken = payload?.refreshToken ?? payload?.refresh_token
    if (nextRefreshToken) storage.setItem(REFRESH_TOKEN_KEY, nextRefreshToken)
    return token
  })().finally(() => {
    refreshInFlight = null
  })
  return refreshInFlight
}

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
})

api.interceptors.request.use(
  (config) => {
    // The "Access paused" popup is waiting for OK: the page stays on screen behind it but its
    // session is gone, so a request could only fail — and its 401 would hard-redirect to /login
    // before the user has confirmed.
    if (isAccessPausedPending() && !isAuthPublicPath(config.url)) {
      return Promise.reject(new axios.CanceledError('Access paused'))
    }
    if (!config.headers.Authorization) {
      const token = getAccessToken()
      if (token) config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => Promise.reject(error)
)

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config

    // The caller's firm was paused by the super admin (403/4022) or their own access was turned off
    // (403/4023): wipe the session and raise the popup. Checked before the public-path return so a
    // refused login is caught too — but a refused sign-in only raises the popup: it says nothing
    // about the session stored here.
    const blobNotice = isAccessPausedError(error) ? null : await readForcedSignOutBlob(error)
    if (isAccessPausedError(error) || blobNotice) {
      const message = blobNotice?.message ?? error.response.data?.message
      const code = blobNotice?.code ?? getErrorCode(error)
      if (isAuthPublicPath(originalRequest?.url)) announceAccessPaused(message, code)
      else forceAccessPausedSignOut(message, { code })
      return Promise.reject(error)
    }

    if (isAuthPublicPath(originalRequest?.url)) {
      return Promise.reject(error)
    }

    // A request that was already in flight when the pause landed: leave the redirect to the popup.
    if (error.response?.status === 401 && isAccessPausedPending()) {
      return Promise.reject(error)
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true
      const sentToken = String(originalRequest.headers?.Authorization ?? '').replace(/^Bearer\s+/i, '')
      try {
        // Another request's refresh already replaced the token this one was sent with: just retry
        // with the stored token. Otherwise refresh (shared with every other request waiting on it).
        const stored = getAccessToken()
        const token = stored && stored !== sentToken ? stored : await refreshSession()
        originalRequest.headers.Authorization = `Bearer ${token}`
        return api(originalRequest)
      } catch (refreshError) {
        // The refresh itself was refused because the firm is paused: sign out with the popup
        // instead of a silent hard redirect.
        if (isAccessPausedError(refreshError)) {
          forceAccessPausedSignOut(refreshError.response.data?.message, {
            code: getErrorCode(refreshError),
          })
          return Promise.reject(refreshError)
        }
        // Only a refused (or missing) refresh token ends the sign-in. Offline, a timeout or the API
        // restarting keeps it: this request fails, and the next one tries again.
        if (refreshError?.sessionEnded) {
          clearStoredSession()
          window.location.href = '/login'
        }
      }
    }
    return Promise.reject(error)
  }
)

export default api
