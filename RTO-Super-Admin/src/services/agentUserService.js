import api from '@/services/api'

function unwrap(response) {
  return response?.data?.data ?? response?.data ?? response
}

export const agentUserService = {
  /**
   * GET /agent-wise-users — users linked to the agent (the agent's staff).
   * Returns [{ awuId, userId, agentId, user: { userId, userName, emailId, mobileNo } }].
   */
  async getAll() {
    const { data } = await api.get('/agent-wise-users')
    const result = unwrap(data)
    return Array.isArray(result) ? result : []
  },

  /** DELETE /agent-wise-users/:id — unlink a user from the agent (by awuId). */
  async remove(awuId) {
    const { data } = await api.delete(`/agent-wise-users/${awuId}`)
    return unwrap(data)
  },
}
