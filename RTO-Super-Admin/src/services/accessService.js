import api from '@/services/api'

function unwrap(response) {
  return response?.data?.data ?? response?.data ?? response
}

/**
 * Roles & permissions (`/access`). The backend works out the caller's firm (dealer or agent) from
 * the token, so no dealerId / agentId is sent.
 */
export const accessService = {
  /**
   * GET /access/me — the signed-in user's rights:
   * `{ app, fullAccess, version, member, routes: string[], pages: { [pageCode]: { label, route, keys: { [actionCode]: boolean }, grantedByRole } } }`.
   */
  async getMe() {
    const { data } = await api.get('/access/me')
    return unwrap(data)
  },

  /** GET /access/catalog — the firm's catalog (modules → pages → actions) for the editors. */
  async getCatalog() {
    const { data } = await api.get('/access/catalog')
    const result = unwrap(data)
    return Array.isArray(result) ? result : []
  },

  /** GET /access/roles — the firm's roles (the built-in role included). */
  async listRoles() {
    const { data } = await api.get('/access/roles')
    const result = unwrap(data)
    return Array.isArray(result) ? result : []
  },

  /** GET /access/roles/:id — one role with its matrix `{ ...summary, pages: [{ pageId, canAccess, actions: [{ actionId, allowed }] }] }`. */
  async getRole(roleId) {
    const { data } = await api.get(`/access/roles/${roleId}`)
    return unwrap(data)
  },

  /** POST /access/roles — `{ roleName, description?, copyFromRoleId? }`. */
  async createRole(payload) {
    const { data } = await api.post('/access/roles', payload)
    return unwrap(data)
  },

  /** PATCH /access/roles/:id — `{ roleName?, description?, isActive? }`. */
  async updateRole(roleId, payload) {
    const { data } = await api.patch(`/access/roles/${roleId}`, payload)
    return unwrap(data)
  },

  /** DELETE /access/roles/:id — refused for the built-in role and while members hold it. */
  async deleteRole(roleId) {
    const { data } = await api.delete(`/access/roles/${roleId}`)
    return unwrap(data)
  },

  /** PUT /access/roles/:id/matrix — `{ version, pages }`; a stale version answers 409 / 4251. */
  async saveRoleMatrix(roleId, payload) {
    const { data } = await api.put(`/access/roles/${roleId}/matrix`, payload)
    return unwrap(data)
  },

  /** GET /access/members — the firm's team with each member's role. */
  async listMembers() {
    const { data } = await api.get('/access/members')
    const result = unwrap(data)
    return Array.isArray(result) ? result : []
  },

  /** GET /access/members/:memberId — `{ member, overrides: [{ actionId, allowed }], effective }`. */
  async getMember(memberId) {
    const { data } = await api.get(`/access/members/${memberId}`)
    return unwrap(data)
  },

  /** PUT /access/members/:memberId/role — `roleId` null = the built-in role. Clears one-off changes. */
  async setMemberRole(memberId, roleId) {
    const { data } = await api.put(`/access/members/${memberId}/role`, { roleId })
    return unwrap(data)
  },

  /** PUT /access/members/:memberId/overrides — a diff: `[{ actionId, allowed: true | false | null }]`. */
  async saveMemberOverrides(memberId, overrides) {
    const { data } = await api.put(`/access/members/${memberId}/overrides`, { overrides })
    return unwrap(data)
  },

  /**
   * POST /access/members/email-code — email a 6-digit code to a new member's address (step 1 of
   * adding a member). Also used by the super admin. 409/4091 = a login with this email exists.
   */
  async sendMemberEmailCode(emailId) {
    const { data } = await api.post('/access/members/email-code', { emailId })
    return unwrap(data)
  },

  /** POST /access/members/email-code/verify — `{ emailId, code }` → `{ emailId, emailToken, expiresInMinutes }`. */
  async verifyMemberEmailCode(emailId, code) {
    const { data } = await api.post('/access/members/email-code/verify', { emailId, code })
    return unwrap(data)
  },

  /**
   * POST /access/members — add a member to the caller's firm:
   * `{ userName, emailId, mobileNo, password, emailToken, roleId?, isOwner? }` (roleId null = built-in role).
   */
  async addMember(payload) {
    const { data } = await api.post('/access/members', payload)
    return unwrap(data)
  },

  /** PUT /access/members/:memberId/owner — owners only: make a member an owner, or take it away. */
  async setMemberOwner(memberId, isOwner) {
    const { data } = await api.put(`/access/members/${memberId}/owner`, { isOwner })
    return unwrap(data)
  },

  /**
   * PUT /access/members/:memberId/active — owners only: turn a member's access off (signed out on
   * every device, cannot log in) or back on.
   */
  async setMemberActive(memberId, isActive) {
    const { data } = await api.put(`/access/members/${memberId}/active`, { isActive })
    return unwrap(data)
  },

  /** GET /access/admin/firms/:kind/:firmId/members — super admin: a firm's logins (`kind` dealer | agent). */
  async adminListFirmMembers(kind, firmId) {
    const { data } = await api.get(`/access/admin/firms/${kind}/${firmId}/members`)
    const result = unwrap(data)
    return Array.isArray(result) ? result : []
  },

  /** POST /access/admin/firms/:kind/:firmId/members — super admin: add a login (owner, or built-in role). */
  async adminAddFirmMember(kind, firmId, payload) {
    const { data } = await api.post(`/access/admin/firms/${kind}/${firmId}/members`, payload)
    return unwrap(data)
  },

  /** PUT /access/admin/firms/:kind/:firmId/members/:memberId/owner — super admin: owner on/off. */
  async adminSetFirmMemberOwner(kind, firmId, memberId, isOwner) {
    const { data } = await api.put(`/access/admin/firms/${kind}/${firmId}/members/${memberId}/owner`, { isOwner })
    return unwrap(data)
  },

  /** PUT /access/admin/firms/:kind/:firmId/members/:memberId/active — super admin: access off/on. */
  async adminSetFirmMemberActive(kind, firmId, memberId, isActive) {
    const { data } = await api.put(`/access/admin/firms/${kind}/${firmId}/members/${memberId}/active`, { isActive })
    return unwrap(data)
  },

  /** GET /access/admin/catalog?app= — super admin: the whole catalog with switches and role counts. */
  async getAdminCatalog(app) {
    const { data } = await api.get('/access/admin/catalog', { params: { app } })
    const result = unwrap(data)
    return Array.isArray(result) ? result : []
  },

  /** PATCH /access/admin/catalog/:kind/:id — super admin: `{ label?, isActive? }` (label null = default). */
  async updateCatalogRow(kind, id, payload) {
    const { data } = await api.patch(`/access/admin/catalog/${kind}/${id}`, payload)
    return unwrap(data)
  },
}
