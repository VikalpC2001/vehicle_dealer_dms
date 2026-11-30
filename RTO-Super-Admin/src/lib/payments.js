import { formatDate } from '@/lib/utils'
import { localDigits, t } from '@/i18n'

/**
 * Shared helpers for dealer payments (what was paid to sellers / received from buyers and banks)
 * and dealer banks: money formatting, labels, dates and the query keys a payment change refreshes.
 */

/** 2-decimal INR formatter (the shared `formatCurrency` in `lib/utils` is whole-rupee). */
const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/**
 * Formats an amount as INR with 2 decimals (`null`/`undefined` → ₹0.00) — Indian grouping, digits in
 * the current language.
 */
export const formatMoney = (n) => localDigits(inr.format(Number(n ?? 0)))

/** Rounds to whole paise, so float drift (0.1 + 0.2) never leaks into a comparison or a total. */
export const round2 = (n) => Math.round(Number(n ?? 0) * 100) / 100

/** A money amount as typed: positive, at most 2 decimals. */
export const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/

/** True when `value` (a string from an input) is a valid amount greater than zero. */
export function isValidAmount(value) {
  const v = String(value ?? '').trim()
  return AMOUNT_PATTERN.test(v) && Number(v) > 0
}

/** A timestamp (e.g. the sold date) as its LOCAL calendar day `YYYY-MM-DD`; '' when empty or invalid. */
export function localDay(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** A `DATE` column value (`YYYY-MM-DD`, or an ISO string at UTC midnight) as `YYYY-MM-DD`; '' when empty. */
export const dayOf = (value) => (value ? String(value).slice(0, 10) : '')

/** First word of a user name (shown as who recorded a payment); '' when unknown. */
export const firstName = (name) => String(name ?? '').trim().split(/\s+/)[0] ?? ''

/** Today's LOCAL date as `YYYY-MM-DD` (what an `<input type="date">` and the API expect). */
export function todayIso() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Formats a calendar date `YYYY-MM-DD` (e.g. "05 Dec 2026"). It is read as a LOCAL date so the day
 * never shifts with the time zone (`new Date('2026-12-05')` would be UTC midnight). '' when empty.
 */
export function formatDay(iso) {
  if (!iso) return ''
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return ''
  return formatDate(new Date(y, m - 1, d))
}

/** Who a payment is with, from the dealer's side. */
export const PARTY_LABEL = {
  SELLER: t('Paid to seller'),
  BUYER: t('Received from buyer'),
  BANK: t('Received from bank'),
}

/**
 * Which way a party's money moves for the dealer: `'out'` (paid to the seller — a debit, red ↑) or
 * `'in'` (received from the buyer or bank — a credit, green ↓). See `components/payments/MoneyFlow`.
 */
export const partyFlow = (party) => (party === 'SELLER' ? 'out' : 'in')

/** How a payment was made. */
export const PAYMENT_METHODS = [
  { value: 'CASH', label: t('Cash') },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: t('Bank transfer') },
  { value: 'CHEQUE', label: t('Cheque') },
  { value: 'OTHER', label: t('Other') },
]
export const METHOD_LABEL = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.value, m.label]))

/** How the buyer pays for a sale. */
export const SALE_MODES = [
  { value: 'FULL', label: t('Full payment'), description: t('The buyer pays the whole price.') },
  { value: 'PARTIAL', label: t('Part payment'), description: t('Part now, the rest by a due date.') },
  { value: 'FINANCE', label: t('Finance (loan)'), description: t('The buyer pays a down payment, a bank pays the loan.') },
]
export const SALE_MODE_LABEL = Object.fromEntries(SALE_MODES.map((m) => [m.value, m.label]))

/** A vehicle's overall payment state (`NONE` = no prices yet → shows nothing). */
export const PAYMENT_STATUS_META = {
  SETTLED: { label: t('Settled'), variant: 'success' },
  PENDING: { label: t('Pending'), variant: 'warning' },
  OVERDUE: { label: t('Overdue'), variant: 'destructive' },
}

/** How much of a bank loan has come in. */
export const LOAN_STATE_META = {
  PENDING: { label: t('Pending'), variant: 'warning' },
  PART_PAID: { label: t('Part paid'), variant: 'outline', statusColor: 'in_progress' },
  SETTLED: { label: t('Settled'), variant: 'success' },
}

/** Percentage (0–100) of `part` in `whole`, for progress bars. */
export function percentOf(part, whole) {
  const w = Number(whole ?? 0)
  if (!(w > 0)) return 0
  return Math.max(0, Math.min(100, (Number(part ?? 0) / w) * 100))
}

/** Backend code: a bank payment that covers several vehicles must be voided on the bank's page. */
export const MULTI_VEHICLE_BANK_PAYMENT = 4307
/** Backend code: a bank with loans or payments cannot be deleted (deactivate it instead). */
export const BANK_IN_USE = 4311
/** Backend code: bank not found (wrong link or another dealer's bank). */
export const BANK_NOT_FOUND = 4301

/**
 * Refreshes everything a payment, a payment-terms change or a bank change can move: the vehicle's
 * payments (one vehicle, or all of them when a bank payment covers several), the pending lists,
 * the overview totals, the vehicle list's payment badges and the banks.
 *
 * @param {import('@tanstack/react-query').QueryClient} queryClient
 * @param {string} [processId] - Only this vehicle's payments; omit to refresh every vehicle's.
 */
export function invalidatePaymentQueries(queryClient, processId) {
  queryClient.invalidateQueries({ queryKey: processId ? ['process-payments', processId] : ['process-payments'] })
  queryClient.invalidateQueries({ queryKey: ['payments-pending'] })
  queryClient.invalidateQueries({ queryKey: ['payments-overview'] })
  queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
  queryClient.invalidateQueries({ queryKey: ['dealer-banks'] })
}
