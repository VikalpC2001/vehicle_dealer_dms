import api, { refreshSession } from '@/services/api'
import { OTP_PURPOSE } from '@/lib/constants'
import { getErrorMessage } from '@/lib/authErrors'
import { forceAccessPausedSignOut, isAccessPausedError } from '@/lib/accessPaused'
import {
  clearStoredSession,
  getAccessToken,
  readStoredUser,
  storeSession,
  storeTokens,
  storeUser,
} from '@/lib/sessionStore'
import { t } from '@/i18n'

function unwrapData(response) {
  return response?.data?.data ?? response?.data ?? response
}

/**
 * Normalizes login API response across common backend shapes.
 */
function normalizeAuthResponse(data) {
  const payload = data?.data ?? data

  const token =
    payload?.token ??
    payload?.accessToken ??
    payload?.access_token ??
    payload?.jwt

  const refreshToken = payload?.refreshToken ?? payload?.refresh_token

  // Normalize to a stable shape and derive the app role. The backend `user` uses
  // `userId`/`userName`/`emailId` and carries `dealerId`/`agentId` (its workspace link)
  // and `isSuperAdmin` (a real User column, also on the JWT). Super-admin is granted
  // ONLY by `isSuperAdmin` — never by the mere absence of a dealer/agent link, so an
  // agent or unlinked user is not shown the admin UI and then bounced by 403s. The
  // JWT's own `role` is legacy (ADMIN|USER) and is not used for gating.
  const raw = payload?.user ?? payload?.admin ?? payload?.profile ?? payload
  const hasUser = raw?.userId || raw?.id || raw?.emailId || raw?.email
  const dealerId = raw?.dealerId ?? null
  const agentId = raw?.agentId ?? null
  const isSuperAdmin = raw?.isSuperAdmin === true

  const user = hasUser
    ? {
        id: raw.userId ?? raw.id ?? null,
        name: raw.userName ?? raw.name ?? raw.fullName ?? (raw.emailId ?? raw.email)?.split('@')[0],
        email: raw.emailId ?? raw.email ?? null,
        mobileNo: raw.mobileNo ?? null,
        createdAt: raw.createdAt ?? null,
        dealerId,
        agentId,
        isSuperAdmin,
        // Self-registration approval gate of the linked firm (super-admin/unlinked → treated approved).
        approvalStatus: raw.approvalStatus ?? 'APPROVED',
        approvalReason: raw.approvalReason ?? null,
        // super-admin (flag) → dealer (link) → agent (link) → 'none' (no workspace).
        role: isSuperAdmin ? 'super_admin' : dealerId ? 'dealer' : agentId ? 'agent' : 'none',
      }
    : null

  return { token, refreshToken, user }
}

export const authService = {
  /**
   * POST /auth/login. `identifier` is the email or the 10-digit mobile number (`email` still works
   * for older callers).
   */
  async login({ identifier, email, password, rememberMe = false }) {
    const loginName = (identifier ?? email ?? '').trim()
    const { data } = await api.post('/auth/login', { identifier: loginName, password })
    const { token, refreshToken, user } = normalizeAuthResponse(data)

    if (!token) {
      throw new Error(t('Invalid response from server. No token received.'))
    }

    // Fall back to a no-access profile if the server omitted `user`: without the
    // `isSuperAdmin` flag we cannot grant the admin UI, so route to /no-access.
    const userProfile = user ?? {
      email: loginName.includes('@') ? loginName : '',
      name: loginName.split('@')[0],
      dealerId: null,
      agentId: null,
      isSuperAdmin: false,
      role: 'none',
    }
    // Replaces any earlier sign-in in this browser (e.g. another firm that never logged out).
    storeSession({ token, refreshToken, user: userProfile }, { remember: rememberMe })

    return { user: userProfile, token, refreshToken }
  },

  async register(formData) {
    const { data } = await api.post('/auth/register', formData)
    return data
  },

  /**
   * GET /auth/session — heartbeat. Resolves while the session still works; a turned-off login
   * (403/4023), a paused firm (403/4022) or an ended session (401) is handled by the interceptor.
   */
  async checkSession() {
    await api.get('/auth/session')
  },

  /** GET /auth/me — current user with a fresh (DB-read) approval state. Allowed while pending. */
  async getMe() {
    const { data } = await api.get('/auth/me')
    const { user } = normalizeAuthResponse(data)
    return user
  },

  /**
   * PATCH /auth/me — the signed-in user edits their own name and/or mobile number (email is fixed).
   * Stores and returns the updated user.
   *
   * @param {{ userName?: string, mobileNo?: string }} fields
   */
  async updateMe(fields) {
    const { data } = await api.patch('/auth/me', fields)
    const { user } = normalizeAuthResponse(data)
    if (user) storeUser(user)
    return user
  },

  /**
   * POST /auth/me/email/code — emails a 6-digit code to the new sign-in email. Errors: 400/4271 it is
   * already your email, 409/4091 another login uses it, 429/4266 asked again within 30 seconds.
   *
   * @param {string} emailId - The new email.
   * @returns {Promise<{ emailId: string, expiresInMinutes: number }>}
   */
  async sendEmailChangeCode(emailId) {
    const response = await api.post('/auth/me/email/code', { emailId })
    return unwrapData(response)
  },

  /**
   * POST /auth/me/email/verify — the code from the new inbox. A right code makes it the sign-in email;
   * the updated user is stored and returned. Errors: 400/4006 wrong or expired code, 400/4267 after 5
   * wrong codes, 409/4091 the email was taken meanwhile.
   *
   * @param {{ emailId: string, code: string }} body
   */
  async verifyEmailChange(body) {
    const { data } = await api.post('/auth/me/email/verify', body)
    const { user } = normalizeAuthResponse(data)
    if (user) storeUser(user)
    return user
  },

  /**
   * POST /auth/change-password — needs the current password. Errors: 400/4018 wrong current password,
   * 400/4019 new password same as current.
   *
   * The server signs out every other session (all devices) and returns a fresh token pair for this
   * one, which is stored right away so this tab stays signed in.
   *
   * @param {{ currentPassword: string, newPassword: string }} body
   */
  async changePassword(body) {
    const response = await api.post('/auth/change-password', body)
    const data = unwrapData(response)
    storeTokens({
      token: data?.token ?? data?.accessToken,
      refreshToken: data?.refreshToken ?? data?.refresh_token,
    })
  },

  /**
   * Re-reads approval state (and, once APPROVED, rotates the access token so app routes unlock).
   * Updates the stored user. Returns the fresh user (or null if the session is gone).
   */
  async refreshApproval() {
    const me = await this.getMe()
    if (!me) return null
    if (me.approvalStatus === 'APPROVED') {
      try {
        await refreshSession()
      } catch (err) {
        // Paused in the meantime: wipe the session with the popup — and don't re-store the user.
        if (isAccessPausedError(err)) {
          forceAccessPausedSignOut(err.response?.data?.message)
          throw err
        }
        // otherwise keep the current token; app routes will retry via the 401 interceptor
      }
    }
    storeUser(me)
    return me
  },

  /**
   * Hydrates a session from an already-issued token bundle (e.g. the response of agent-invitation
   * acceptance, which logs the new agent straight in). Mirrors `login`'s storage side effects but
   * skips the /auth/login call. Returns the normalized `{ user, token, refreshToken }`.
   *
   * @param {object} data - The raw API response body carrying `{ token, refreshToken, user }`.
   * @param {{ rememberMe?: boolean }} [opts]
   */
  setSession(data, { rememberMe = true } = {}) {
    const { token, refreshToken, user } = normalizeAuthResponse(data)
    if (!token) {
      throw new Error(t('Invalid response from server. No token received.'))
    }
    const userProfile = user ?? {
      name: null,
      email: null,
      dealerId: null,
      agentId: null,
      isSuperAdmin: false,
      role: 'none',
    }
    // Replaces any earlier sign-in in this browser.
    storeSession({ token, refreshToken, user: userProfile }, { remember: rememberMe })
    return { user: userProfile, token, refreshToken }
  },

  async forgotPassword(email) {
    const { data } = await api.post('/auth/forgot-password', { email })
    return {
      message: data?.message ?? t('If an account exists for this email, a reset code has been sent.'),
      data: unwrapData(data),
    }
  },

  async verifyOtp({ email, otp, purpose = OTP_PURPOSE.PASSWORD_RESET }) {
    const { data } = await api.post('/auth/verify-otp', { email, otp, purpose })
    const payload = unwrapData(data)
    const resetToken = payload?.resetToken

    if (!resetToken) {
      throw new Error(t('Invalid response from server. No reset token received.'))
    }

    return {
      message: data?.message ?? t('Code verified.'),
      resetToken,
    }
  },

  async resendOtp({ email, purpose = OTP_PURPOSE.PASSWORD_RESET }) {
    const { data } = await api.post('/auth/resend-otp', { email, purpose })
    return {
      message: data?.message ?? t('If applicable, a code has been sent to your email.'),
    }
  },

  async resetPassword(password, resetToken) {
    const { data } = await api.post(
      '/auth/reset-password',
      { password },
      { headers: { Authorization: `Bearer ${resetToken}` } }
    )
    return {
      message: data?.message ?? t('Password has been reset. You can log in with your new password.'),
    }
  },

  /** Signs out of this browser. The API keeps no server-side session (tokens are stateless JWTs). */
  async logout() {
    clearStoredSession()
  },

  getCurrentUser() {
    const stored = readStoredUser()
    if (stored) {
      try {
        const user = JSON.parse(stored)
        // Backfill role for sessions stored before role-gating existed, so the
        // route guards resolve a role instead of looping. Sessions predating the
        // `isSuperAdmin` flag with no dealer/agent link resolve to 'none' → they
        // must re-login to obtain a token/flag that unlocks the admin UI anyway.
        if (user && !user.role) {
          user.role = user.isSuperAdmin
            ? 'super_admin'
            : user.dealerId
              ? 'dealer'
              : user.agentId
                ? 'agent'
                : 'none'
        }
        return user
      } catch {
        return null
      }
    }
    return null
  },

  isAuthenticated() {
    return Boolean(getAccessToken())
  },

  getErrorMessage,
}
