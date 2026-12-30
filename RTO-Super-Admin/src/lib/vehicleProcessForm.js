/**
 * Shared react-hook-form schema + defaults for the create-vehicle-process wizard.
 * Lifted out of the (now split) StepVerifyDetails so the wizard can own ONE form that
 * spans steps 2–5 (Vehicle → Seller & Buyer → References & Price → Status) via FormProvider.
 * No React or network code here so it stays easy to reason about and reuse.
 */
import { z } from 'zod'
import { mobileField, optionalMobileField } from '@/lib/inputMasks'
import { SAME_AS_MOBILE_MESSAGE, isSameAsMobile } from '@/lib/vehicleProcess'
import { t } from '@/i18n'

/** Optional money string: empty OR a non-negative number with ≤2 decimals. */
const priceField = z
  .string()
  .refine((v) => v === '' || /^\d+(\.\d{1,2})?$/.test(v), t('Enter a valid amount (up to 2 decimals)'))
  .optional()
  .or(z.literal(''))

export const vehicleProcessSchema = z
  .object({
    registrationNumber: z.string().min(1, t('Registration number is required')).max(50),
    chassisNumber: z.string().max(100).optional().or(z.literal('')),
    engineNumber: z.string().max(100).optional().or(z.literal('')),
    vehicleType: z.string().max(50).optional().or(z.literal('')),
    make: z.string().max(100).optional().or(z.literal('')),
    model: z.string().max(100).optional().or(z.literal('')),
    registrationDate: z.string().optional().or(z.literal('')),
    manufactureMonth: z.string().optional().or(z.literal('')),
    manufactureYear: z.string().optional().or(z.literal('')),
    sellerName: z.string().min(1, t('Seller name is required')).max(255),
    // Required — the RC book has no phone, so the dealer must enter the seller's mobile (10 digits).
    sellerMobile: mobileField,
    // Optional second phone ("Other number"): empty or 10 digits, never the same as sellerMobile.
    sellerAlternateMobile: optionalMobileField,
    sellerAddress: z.string().optional().or(z.literal('')),
    sellerReferenceId: z.string().optional().or(z.literal('')),
    purchasePrice: priceField,
    addBuyer: z.boolean().optional(),
    buyerName: z.string().max(255).optional().or(z.literal('')),
    // Optional on its own (empty or 10 digits); the superRefine below requires it once a buyer name is set.
    buyerMobile: optionalMobileField,
    buyerAlternateMobile: optionalMobileField,
    buyerAddress: z.string().optional().or(z.literal('')),
    buyerReferenceId: z.string().optional().or(z.literal('')),
    salePrice: priceField,
    // The day the vehicle was bought / sold (date inputs, YYYY-MM-DD; '' = not set). The created date
    // is separate and set automatically. The sale day is saved as the sold date (Sold/Complete only).
    purchaseDate: z.string().optional().or(z.literal('')),
    saleDate: z.string().optional().or(z.literal('')),
    // Fixed lifecycle status chosen at creation; null = OPEN (status-less). Deal number is optional free text.
    status: z.enum(['SOLD', 'COMPLETE', 'SCRAP']).nullable().optional(),
    // UI-only flag: true once the user explicitly picks a status card, so the buyer-derived default
    // (SOLD when a buyer exists) stops steering it. Not sent to the API (assembleStartPayload ignores it).
    statusTouched: z.boolean().optional(),
    dealNumber: z.string().max(100, t('Deal number is too long')).optional().or(z.literal('')),
  })
  .superRefine((val, ctx) => {
    if (val.addBuyer && val.purchaseDate && val.saleDate && val.saleDate < val.purchaseDate) {
      ctx.addIssue({ code: 'custom', path: ['saleDate'], message: t('The sale date is before the purchase date') })
    }
    if (val.addBuyer) {
      const name = (val.buyerName ?? '').trim()
      const mobile = (val.buyerMobile ?? '').trim()
      // An "Other number" alone also counts as starting a buyer, so it is never silently dropped.
      const alternate = (val.buyerAlternateMobile ?? '').trim()
      if (name || mobile || alternate) {
        if (!name) ctx.addIssue({ code: 'custom', path: ['buyerName'], message: t('Buyer name is required') })
        if (!mobile) ctx.addIssue({ code: 'custom', path: ['buyerMobile'], message: t('Buyer mobile is required') })
      }
    }
    if (isSameAsMobile(val.sellerMobile, val.sellerAlternateMobile)) {
      ctx.addIssue({ code: 'custom', path: ['sellerAlternateMobile'], message: SAME_AS_MOBILE_MESSAGE })
    }
    if (isSameAsMobile(val.buyerMobile, val.buyerAlternateMobile)) {
      ctx.addIssue({ code: 'custom', path: ['buyerAlternateMobile'], message: SAME_AS_MOBILE_MESSAGE })
    }
  })

export const defaultVehicleProcessValues = {
  registrationNumber: '',
  chassisNumber: '',
  engineNumber: '',
  vehicleType: '',
  make: '',
  model: '',
  registrationDate: '',
  manufactureMonth: '',
  manufactureYear: '',
  sellerName: '',
  sellerMobile: '',
  sellerAlternateMobile: '',
  sellerAddress: '',
  sellerReferenceId: '',
  purchasePrice: '',
  addBuyer: false,
  buyerName: '',
  buyerMobile: '',
  buyerAlternateMobile: '',
  buyerAddress: '',
  buyerReferenceId: '',
  salePrice: '',
  purchaseDate: '',
  saleDate: '',
  status: null,
  statusTouched: false,
  dealNumber: '',
}

/** Price fields of the wizard form, and the money switch each one needs. */
const PRICE_FIELDS = { purchasePrice: 'purchase', salePrice: 'sale' }

/**
 * The wizard values with the prices the user may not see blanked out, so a hidden price is never
 * shown on the review step or sent with the create call (the server ignores it anyway).
 *
 * @param {object} values - Wizard form values.
 * @param {{purchase: boolean, sale: boolean}} money - Which prices the user may see.
 * @returns {object} The same values, with each hidden price set to `''`.
 */
export function withoutHiddenPrices(values, money) {
  const out = { ...values }
  Object.entries(PRICE_FIELDS).forEach(([field, flag]) => {
    if (!money?.[flag]) out[field] = ''
  })
  return out
}

/**
 * Drops the price fields the user may not see from a list of fields to validate.
 *
 * @param {string[]} fields - Form field names.
 * @param {{purchase: boolean, sale: boolean}} money - Which prices the user may see.
 * @returns {string[]}
 */
export function visiblePriceFields(fields, money) {
  return fields.filter((field) => !(field in PRICE_FIELDS) || money?.[PRICE_FIELDS[field]])
}
