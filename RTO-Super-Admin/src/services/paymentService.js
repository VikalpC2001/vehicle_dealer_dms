import api from '@/services/api'
import { normalizePaginatedResponse } from '@/lib/pagination'

/** Unwraps the `{ statusCode, message, data }` API envelope. */
function unwrap(response) {
  return response?.data?.data ?? response?.data ?? response
}

/**
 * The pending-list envelope is `{ data: { data: Row[], meta, totals } }`: the usual paged shape plus
 * `totals`, which cover the whole filtered list (all pages).
 */
function normalizePendingResponse(body) {
  const n = normalizePaginatedResponse(body, 'data', 10)
  const totals = body?.data?.totals ?? body?.totals ?? {}
  return {
    rows: n.items,
    page: n.page,
    limit: n.limit,
    total: n.total,
    totalPages: n.totalPages,
    totals: {
      count: totals.count ?? 0,
      amount: totals.amount ?? 0,
      overdueCount: totals.overdueCount ?? 0,
      overdueAmount: totals.overdueAmount ?? 0,
    },
  }
}

/** Resolves a payment id across possible key shapes. */
export function getPaymentId(payment) {
  return payment?.paymentId ?? payment?.id
}

/**
 * Process payments: what was paid to the seller and received from the buyer / finance bank for each
 * vehicle process, and what is still pending (`payments.view` reads, `payments.manage` writes).
 * Every per-vehicle call answers with the same `{ processId, summary, payments }` shape.
 */
export const paymentService = {
  /** GET /process-payments?processId= — `{ processId, summary, payments }` (payments newest first). */
  async getByProcess(processId) {
    const { data } = await api.get('/process-payments', { params: { processId } })
    return unwrap(data)
  },

  /**
   * POST /process-payments — records one payment.
   * @param {{ processId: string, party: 'SELLER'|'BUYER'|'BANK', amount: number, paidOn: string, method?: string|null, note?: string|null }} payload
   */
  async create(payload) {
    const { data } = await api.post('/process-payments', payload)
    return unwrap(data)
  },

  /** POST /process-payments/:id/void — `{ reason }`; the payment stays in the history. */
  async voidPayment(paymentId, reason) {
    const { data } = await api.post(`/process-payments/${paymentId}/void`, { reason })
    return unwrap(data)
  },

  /**
   * PATCH /process-payments/terms — send only what changes.
   * @param {{ processId: string, purchasePendingNote?: string|null, salePaymentMode?: string|null, saleDueDate?: string|null, financeBankId?: string|null, financeLoanAmount?: number|null }} payload
   */
  /**
   * Saves prices, payment terms and the paid-now payments in one go (all or nothing):
   * `PUT /process-payments/deal`.
   */
  async saveDeal(payload) {
    const { data } = await api.put('/process-payments/deal', payload)
    return unwrap(data)
  },

  async updateTerms(payload) {
    const { data } = await api.patch('/process-payments/terms', payload)
    return unwrap(data)
  },

  /**
   * GET /process-payments/pending — one pending list (`SELLER` = I have to pay, `BUYER` / `BANK` =
   * they have to pay), paged, with totals over the whole list.
   */
  async getPending({ party, page = 1, limit = 10, search, bankId, overdueOnly } = {}) {
    const params = { party, page, limit }
    if (search) params.search = search
    if (bankId) params.bankId = bankId
    if (overdueOnly) params.overdueOnly = 'true'
    const { data } = await api.get('/process-payments/pending', { params })
    return normalizePendingResponse(data)
  },

  /** GET /process-payments/overview — `{ toPay, fromBuyers, fromBanks }` dealer-wide totals. */
  async getOverview() {
    const { data } = await api.get('/process-payments/overview')
    return unwrap(data)
  },
}
