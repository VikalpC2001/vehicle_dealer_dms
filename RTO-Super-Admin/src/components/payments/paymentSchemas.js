import { z } from 'zod'
import { isValidAmount } from '@/lib/payments'
import { optionalMobileField } from '@/lib/inputMasks'
import { t } from '@/i18n'

/**
 * Zod schemas + default values of the payment / bank forms in this folder. They live in their own
 * module (not inside the form components) so the component files export components only — Vite
 * fast refresh (`react-refresh/only-export-components`) breaks on mixed exports. Field names match
 * the API body, so server field errors (`parseValidationErrors`) map straight onto the inputs.
 */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const amountField = z
  .string()
  .trim()
  .min(1, t('Enter the amount'))
  .refine(isValidAmount, t('Enter a valid amount (more than {min}, up to {places} decimals)', { min: 0, places: 2 }))
const dateField = z.string().regex(DATE_PATTERN, t('Choose a date'))

// ---- One payment to the seller / from the buyer / from the bank ----

export const paymentSchema = z.object({
  amount: amountField,
  paidOn: dateField,
  method: z.string().optional(),
  note: z.string().trim().max(500, t('Keep the note under {count} characters', { count: 500 })).optional(),
})

export const defaultPaymentValues = { amount: '', paidOn: '', method: '', note: '' }

// ---- Void (payment or bank payment) ----

export const voidSchema = z.object({
  reason: z.string().trim().min(1, t('Give a reason')).max(255, t('Keep the reason under {count} characters', { count: 255 })),
})

export const defaultVoidValues = { reason: '' }

// ---- Bank (add / edit) ----

export const bankSchema = z.object({
  name: z.string().trim().min(1, t('Bank name is required')).max(150, t('Keep the name under {count} characters', { count: 150 })),
  branch: z.string().trim().max(150, t('Keep the branch under {count} characters', { count: 150 })).optional(),
  contactName: z.string().trim().max(150, t('Keep the name under {count} characters', { count: 150 })).optional(),
  contactNumber: optionalMobileField,
  note: z.string().trim().max(500, t('Keep the note under {count} characters', { count: 500 })).optional(),
})

export const defaultBankValues = { name: '', branch: '', contactName: '', contactNumber: '', note: '' }

// ---- One bank payment covering one or more financed vehicles ----

export const settlementSchema = z.object({
  paidOn: dateField,
  method: z.string().optional(),
  reference: z.string().trim().max(100, t('Keep the reference under {count} characters', { count: 100 })).optional(),
  note: z.string().trim().max(500, t('Keep the note under {count} characters', { count: 500 })).optional(),
  lines: z
    .array(z.object({ processId: z.string().min(1), amount: amountField }))
    .min(1, t('Choose at least one vehicle'))
    .max(100, t('At most {count} vehicles in one bank payment', { count: 100 })),
})

export const defaultSettlementValues = { paidOn: '', method: '', reference: '', note: '', lines: [] }
