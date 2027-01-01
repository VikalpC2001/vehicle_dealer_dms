import { getErrorCode } from '@/lib/authErrors'
import { t } from '@/i18n'

/**
 * React Query keys of the roles & permissions screens. Every key starts with `'access'`, so one
 * `invalidateQueries({ queryKey: ACCESS_KEYS.all })` refreshes all of them, including the signed-in
 * user's own rights (`['access', 'me']` from `useAccess`).
 */
export const ACCESS_KEYS = {
  all: ['access'],
  catalog: ['access', 'catalog'],
  roles: ['access', 'roles'],
  role: (roleId) => ['access', 'roles', roleId],
  members: ['access', 'members'],
  member: (memberId) => ['access', 'members', memberId],
  adminCatalog: (app) => ['access', 'admin-catalog', app],
  adminFirmMembers: (kind, firmId) => ['access', 'admin-firm-members', kind, firmId],
}

/** API error codes the screens react to (see EDEALER_RECORD access services). */
export const ACCESS_ERRORS = {
  STALE_ROLE: 4251, // someone else saved the role matrix first
  ROLE_HAS_MEMBERS: 4252, // delete refused while members hold the role
  ROLE_NOT_FOUND: 4254,
  MEMBER_NOT_FOUND: 4257,
  NOT_YOURSELF: 4260, // a member cannot change their own role / permissions
  WRONG_CODE: 4006, // a wrong or expired email code
  EMAIL_TAKEN: 4091, // a login with this email already exists
  MOBILE_TAKEN: 4096, // another login has this mobile number (it is also a login name)
  EMAIL_NOT_CHECKED: 4265, // the email check expired: confirm the email again
  TOO_MANY_CODES: 4267, // too many wrong codes: ask for a new one
  SAME_EMAIL: 4271, // the new sign-in email is the one you already have
}

/**
 * The team words of each app: a dealer firm has employees, an agent firm has staff.
 *
 * @param {'DEALER' | 'AGENT'} app
 */
export function teamWords(app) {
  return app === 'AGENT'
    ? { member: t('Staff member'), add: t('Add Staff'), builtIn: t('Staff') }
    : { member: t('Employee'), add: t('Add Employee'), builtIn: t('Employee') }
}

/** Limits from `access.validation.ts`. */
export const ROLE_NAME_MAX = 255
export const ROLE_DESCRIPTION_MAX = 1000
export const CATALOG_LABEL_MAX = 255

/**
 * Route prefix of the signed-in firm user's app.
 *
 * @param {string} [role] - `useAuth().user.role`.
 * @returns {'/agent' | '/dealer'}
 */
export function accessBasePath(role) {
  return role === 'agent' ? '/agent' : '/dealer'
}

/**
 * Shown label of a catalog row (module, page or action). A label from the code catalog is one of a
 * known set and is translated; a super-admin rename is shown exactly as typed.
 *
 * @param {{ label?: string, defaultLabel?: string }} row
 * @returns {string}
 */
export function catalogLabel(row) {
  if (!row?.label) return ''
  return !row.defaultLabel || row.label === row.defaultLabel ? t(row.label) : row.label
}

/** True when a request failed because the record does not exist (or is not in the caller's firm). */
export function isNotFound(error, code) {
  return getErrorCode(error) === code || error?.response?.status === 404
}

/** Every page of a catalog tree, in catalog order. */
export function catalogPages(catalog) {
  return (catalog ?? []).flatMap((module) => module.pages ?? [])
}
