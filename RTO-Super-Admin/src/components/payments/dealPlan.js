import { formatMoney, isValidAmount, round2, todayIso } from '@/lib/payments'
import { t } from '@/i18n'

/**
 * The "how is it paid" part of a deal, shared by the create wizard and the Edit deal dialog.
 *
 * A plan holds what the dealer pays or receives RIGHT NOW next to the prices. "Paid now" starts as
 * `null`, which means "the whole amount still pending" — so it follows the price while the dealer
 * types it, and only becomes a fixed number once they edit it.
 *
 * - purchase plan: `{ paidNow, paidOn, method, note }` (`note` = why money is held back)
 * - sale plan: `{ mode, dueDate, bankId, bankName, loanAmount, receivedNow, receivedOn, method }`
 * - `already`: what was recorded before (`{ seller, buyer, bank }`; all 0 in the wizard)
 */

const PRICE_PATTERN = /^\d+(\.\d{1,2})?$/

/**
 * Purchase plan: pay the full amount today — or nothing now (`startEmpty`) when the price was already
 * set before, so re-saving a deal (e.g. to change the sale mode) never records a payment by accident.
 */
export function defaultPurchasePlan(note = '', { startEmpty = false } = {}) {
  return { paidNow: startEmpty ? '' : null, paidOn: todayIso(), method: null, note: note ?? '' }
}

/**
 * Sale plan, starting from the sale's current terms when there are any (Edit deal) or a full payment.
 * The buyer pays the full amount now, or nothing now with `startEmpty` (price already set before).
 * `prefillNow` remembers that choice for when the dealer switches the mode (see {@link nowForMode}).
 *
 * @param {object} [sale] - `summary.sale` from the payments API.
 * @param {{startEmpty?: boolean}} [options]
 */
export function defaultSalePlan(sale, { startEmpty = false } = {}) {
  const mode = sale?.mode ?? 'FULL'
  return {
    mode,
    dueDate: sale?.dueDate ?? '',
    bankId: sale?.finance?.bankId ?? '',
    bankName: sale?.finance?.bankName ?? '',
    loanAmount: sale?.finance ? String(sale.finance.loanAmount) : '',
    receivedNow: mode === 'PARTIAL' || startEmpty ? '' : null,
    receivedOn: todayIso(),
    method: null,
    prefillNow: !startEmpty,
  }
}

/**
 * "Received now" after switching the sale to `mode`: part payment starts empty (the dealer types the
 * part); full payment and finance start at the whole amount, unless the plan started empty.
 */
export function nowForMode(plan, mode) {
  if (mode === 'PARTIAL') return ''
  return plan.prefillNow === false ? '' : null
}

/**
 * The sale's "received now" input as {@link nowAmount} reads it. Full payment has no amount box, only
 * "paid in full now" (`null`) or "not yet" (anything else → nothing now).
 */
export function saleNowInput(sale) {
  if (sale.mode === 'FULL') return sale.receivedNow == null ? null : ''
  return sale.receivedNow
}

/** A typed price: `null` when empty, `NaN` when invalid, else the number. */
export function parsePrice(value) {
  const v = String(value ?? '').trim()
  if (v === '') return null
  return PRICE_PATTERN.test(v) ? Number(v) : NaN
}

/** What is still to pay the seller before any payment now (`null` without a price). */
export function purchasePending(price, alreadyPaid = 0) {
  if (price == null || Number.isNaN(price)) return null
  return Math.max(0, round2(price - (alreadyPaid ?? 0)))
}

/**
 * The buyer's side of a sale under a plan: the loan (finance only), the buyer's share
 * (price − loan) and what the buyer still owes before any payment now.
 */
export function saleNumbers(price, plan, already = {}) {
  const loan = plan.mode === 'FINANCE' && isValidAmount(plan.loanAmount) ? round2(Number(plan.loanAmount)) : 0
  if (price == null || Number.isNaN(price)) return { loan, buyerShare: null, buyerPending: null }
  const buyerShare = round2(price - loan)
  return { loan, buyerShare, buyerPending: Math.max(0, round2(buyerShare - (already.buyer ?? 0))) }
}

/**
 * The amount paid now: `null` (untouched) = the whole pending amount, '' = nothing, else the typed
 * number (`NaN` when invalid).
 */
export function nowAmount(value, pending) {
  if (value == null) return pending ?? 0
  const v = String(value).trim()
  if (v === '') return 0
  return PRICE_PATTERN.test(v) ? Number(v) : NaN
}

function checkNow(errors, key, amount, pending, dateKey, date) {
  if (Number.isNaN(amount)) errors[key] = t('Enter a valid amount (up to {places} decimals)', { places: 2 })
  else if (round2(amount) > round2(pending)) errors[key] = t('Cannot be more than {amount}', { amount: formatMoney(pending) })
  else if (amount > 0 && !date) errors[dateKey] = t('Choose the date')
}

/**
 * Checks a plan against its prices. Keys: `purchase.<field>` / `sale.<field>`; empty object = valid.
 *
 * @param {object} args
 * @param {number|null} args.purchasePrice
 * @param {number|null} args.salePrice
 * @param {object} args.purchase - Purchase plan.
 * @param {object} args.sale - Sale plan.
 * @param {{seller?:number,buyer?:number,bank?:number}} [args.already]
 */
export function validateDealPlan({ purchasePrice, salePrice, purchase, sale, already = {} }) {
  const errors = {}
  if (purchasePrice > 0) {
    const pending = purchasePending(purchasePrice, already.seller)
    checkNow(errors, 'purchase.paidNow', nowAmount(purchase.paidNow, pending), pending, 'purchase.paidOn', purchase.paidOn)
  }
  if (salePrice > 0) {
    if (sale.mode === 'FINANCE') {
      if (!sale.bankId) errors['sale.bankId'] = t('Choose the bank')
      if (!isValidAmount(sale.loanAmount)) errors['sale.loanAmount'] = t('Enter the loan amount')
      else if (round2(sale.loanAmount) > round2(salePrice)) errors['sale.loanAmount'] = t('The loan cannot be more than the sale price')
      else if (round2(sale.loanAmount) < round2(already.bank ?? 0))
        errors['sale.loanAmount'] = t('The bank already paid {amount}', { amount: formatMoney(already.bank) })
    }
    const { buyerShare, buyerPending } = saleNumbers(salePrice, sale, already)
    if (buyerShare != null && buyerShare < round2(already.buyer ?? 0)) {
      errors['sale.loanAmount'] = t('The buyer already paid {amount}; lower the loan', { amount: formatMoney(already.buyer) })
    } else {
      checkNow(errors, 'sale.receivedNow', nowAmount(saleNowInput(sale), buyerPending), buyerPending, 'sale.receivedOn', sale.receivedOn)
    }
  }
  return errors
}

/**
 * Builds the `PUT /process-payments/deal` body: prices (when `includePrices`), payment terms and the
 * paid-now payments (only amounts above 0). A fully paid purchase clears the hold-back reason.
 *
 * @param {object} args - As {@link validateDealPlan}, plus `processId` and `includePrices`.
 */
export function buildDealBody({ processId, purchasePrice, salePrice, purchase, sale, already = {}, includePrices }) {
  const body = { processId }
  if (includePrices) {
    body.purchasePrice = purchasePrice
    body.salePrice = salePrice
  }
  if (purchasePrice > 0) {
    const pending = purchasePending(purchasePrice, already.seller)
    const now = round2(nowAmount(purchase.paidNow, pending))
    if (now > 0) body.sellerPayment = { amount: now, paidOn: purchase.paidOn, method: purchase.method || null }
    body.purchasePendingNote = round2(pending - now) > 0 ? purchase.note?.trim() || null : null
  }
  if (salePrice > 0) {
    body.salePaymentMode = sale.mode
    body.saleDueDate = sale.dueDate || null
    if (sale.mode === 'FINANCE') {
      body.financeBankId = sale.bankId
      body.financeLoanAmount = round2(sale.loanAmount)
    }
    const { buyerPending } = saleNumbers(salePrice, sale, already)
    const now = round2(nowAmount(saleNowInput(sale), buyerPending))
    if (now > 0) body.buyerPayment = { amount: now, paidOn: sale.receivedOn, method: sale.method || null }
  } else if (includePrices && salePrice == null) {
    body.salePaymentMode = null
    body.saleDueDate = null
  }
  return body
}

/** Whether a body carries anything beyond `processId` (the wizard skips the call otherwise). */
export function dealBodyHasPayments(body) {
  return Object.keys(body).some((k) => k !== 'processId' && k !== 'purchasePrice' && k !== 'salePrice')
}
