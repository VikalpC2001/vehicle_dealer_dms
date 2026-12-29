import api from '@/services/api'

function unwrap(response) {
  return response?.data?.data ?? response?.data ?? response
}

/** Super-admin dashboard numbers (live). */
export const dashboardService = {
  /**
   * GET /platform-stats — dealers, agents, requests, subscriptions, vehicle processes, the last
   * 12 months for the charts and the newest sign-ups. Super-admin only.
   * @returns {Promise<{
   *   dealers: object, agents: object, processes: object,
   *   months: { month: string, dealers: number, agents: number, processes: number, totalDealers: number, totalAgents: number }[],
   *   recentRegistrations: { kind: 'dealer'|'agent', id: string, firmName: string, name: string, city: string|null, approvalStatus: string, createdAt: string }[],
   * }>}
   */
  async getPlatformStats() {
    return unwrap(await api.get('/platform-stats'))
  },
}
