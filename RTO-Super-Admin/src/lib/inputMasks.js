import { z } from 'zod'
import { t } from '@/i18n'

/**
 * Input rules shared by every form in the app:
 * - Mobile numbers: exactly 10 digits, nothing else can be typed.
 * - Money: digits with at most one dot and 2 decimals (paise), nothing else can be typed.
 *
 * The `MobileInput` / `MoneyInput` boxes in `components/common` apply the `sanitize…` functions while
 * the user types or pastes; the zod fields below validate on submit.
 */

export const MOBILE_LENGTH = 10
export const MOBILE_PATTERN = /^\d{10}$/
export const MOBILE_MESSAGE = t('Enter a {count}-digit mobile number', { count: MOBILE_LENGTH })

/**
 * A mobile number as 10 digits: drops every non-digit, a leading `91` country code (12 digits) or `0`
 * (11 digits), and anything past 10 digits. Used while typing/pasting and for stored numbers saved in
 * older formats (e.g. `+91 98765 43210` → `9876543210`).
 *
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeMobile(value) {
  let digits = String(value ?? '').replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  return digits.slice(0, MOBILE_LENGTH)
}

/**
 * A login name typed as a mobile number → its 10 digits, or `null` when it is not one. Spaces,
 * dashes, dots, brackets and a leading `+91` / `91` / `0` are allowed (same rule as the API).
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function parseLoginMobile(value) {
  let digits = String(value ?? '').trim().replace(/[\s\-.()]/g, '')
  if (digits.startsWith('+')) digits = digits.slice(1)
  if (!/^\d+$/.test(digits)) return null
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  return MOBILE_PATTERN.test(digits) ? digits : null
}

/** Login name (zod): an email or a 10-digit mobile number. */
export const loginNameField = z
  .string()
  .trim()
  .min(1, t('Enter your email or mobile number'))
  .refine(
    (v) => (v.includes('@') ? z.string().email().safeParse(v).success : parseLoginMobile(v) !== null),
    t('Enter a valid email or 10-digit mobile number')
  )

/** Required mobile number (zod): exactly 10 digits. */
export const mobileField = z
  .string({ required_error: t('Mobile number is required') })
  .trim()
  .min(1, t('Mobile number is required'))
  .regex(MOBILE_PATTERN, MOBILE_MESSAGE)

/** Optional mobile number (zod): empty, or exactly 10 digits. */
export const optionalMobileField = z
  .string()
  .trim()
  .refine((v) => v === '' || MOBILE_PATTERN.test(v), MOBILE_MESSAGE)
  .optional()
  .or(z.literal(''))

/** Most digits before the dot (the API stores up to 999,999,999,999.99). */
const MONEY_INT_DIGITS = 12

/**
 * Money while typing: keeps digits and the first dot, at most 2 digits after it and 12 before it, and
 * drops leading zeros ("007" → "7", "." → "0."). Everything else (letters, "-", "e", spaces, commas) is
 * removed.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function sanitizeMoney(value) {
  const cleaned = String(value ?? '').replace(/[^\d.]/g, '')
  const dot = cleaned.indexOf('.')
  const intRaw = dot === -1 ? cleaned : cleaned.slice(0, dot)
  const int = intRaw.replace(/^0+(?=\d)/, '').slice(0, MONEY_INT_DIGITS)
  if (dot === -1) return int
  const decimals = cleaned.slice(dot + 1).replace(/\./g, '').slice(0, 2)
  return `${int || '0'}.${decimals}`
}

/**
 * {@link sanitizeMoney}, then capped at `max` (when given): typing past the limit stops at the limit.
 *
 * @param {unknown} value
 * @param {number|null|undefined} max
 * @returns {string}
 */
export function sanitizeMoneyWithMax(value, max) {
  const v = sanitizeMoney(value)
  if (max == null || Number.isNaN(Number(max)) || v === '' || v.endsWith('.')) return v
  return Number(v) > Number(max) ? String(Math.round(Number(max) * 100) / 100) : v
}
