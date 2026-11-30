import api from '@/services/api'
import { normalizePaginatedResponse } from '@/lib/pagination'

/** Unwraps the `{ statusCode, message, data }` API envelope. */
function unwrap(response) {
  return response?.data?.data ?? response?.data ?? response
}

/** The bank endpoints answer with plain arrays; stay tolerant of a paged envelope too. */
function normalizeList(body) {
  return normalizePaginatedResponse(body, 'banks', 100).items
}

/** Resolves a bank id across possible key shapes. */
export function getBankId(bank) {
  return bank?.bankId ?? bank?.id
}

/**
 * Dealer banks and finance companies (financed sales): each with its loans and the payments
 * received from it. Same capabilities as payments (`payments.view` / `payments.manage`).
 */
export const bankService = {
  /** GET /dealer-banks — banks with their `stats`, by name. */
  async getAll({ includeInactive = false } = {}) {
    const { data } = await api.get('/dealer-banks', {
      params: includeInactive ? { includeInactive: 'true' } : undefined,
    })
    return normalizeList(data)
  },

  /** GET /dealer-banks/ddl — active banks for pickers: `[{ bankId, name }]`. */
  async getDdl() {
    const { data } = await api.get('/dealer-banks/ddl')
    return normalizeList(data)
  },

  /** GET /dealer-banks/:id — the bank + `loans` + `settlements`. */
  async getById(id) {
    const { data } = await api.get(`/dealer-banks/${id}`)
    return unwrap(data)
  },

  /** POST /dealer-banks — `{ name, branch?, contactName?, contactNumber?, note? }`. */
  async create(payload) {
    const { data } = await api.post('/dealer-banks', payload)
    return unwrap(data)
  },

  /** PATCH /dealer-banks/:id — edit fields, or `{ isActive }` to (de)activate. */
  async update(id, payload) {
    const { data } = await api.patch(`/dealer-banks/${id}`, payload)
    return unwrap(data)
  },

  /** DELETE /dealer-banks/:id — only a bank that was never used (else 409/4311). */
  async delete(id) {
    const { data } = await api.delete(`/dealer-banks/${id}`)
    return unwrap(data)
  },

  /**
   * POST /dealer-banks/:id/settlements — one payment from the bank covering one or more vehicles.
   * @param {string} bankId
   * @param {{ paidOn: string, method?: string|null, reference?: string|null, note?: string|null, lines: Array<{ processId: string, amount: number }> }} payload
   */
  async createSettlement(bankId, payload) {
    const { data } = await api.post(`/dealer-banks/${bankId}/settlements`, payload)
    return unwrap(data)
  },

  /** POST /dealer-banks/settlements/:settlementId/void — voids the bank payment and all its lines. */
  async voidSettlement(settlementId, reason) {
    const { data } = await api.post(`/dealer-banks/settlements/${settlementId}/void`, { reason })
    return unwrap(data)
  },
}
