import { z } from 'zod';

/**
 * Money amount: positive, at most 2 decimal places, within Decimal(14,2). The decimal-place check is
 * on the string form (shortest round-trippable): `Math.round(v*100)===v*100` gives float false
 * negatives (19.99*100 = 1998.9999…) that would reject valid rupee amounts.
 */
export const moneyAmountField = z.coerce
  .number()
  .positive('Amount must be greater than zero')
  .max(999_999_999_999.99, 'Amount is too large')
  .refine(
    (v) => Number.isFinite(v) && /^\d+(\.\d{1,2})?$/.test(v.toString()),
    'At most 2 decimal places',
  );

/** A real calendar date `YYYY-MM-DD` (rejects 2026-02-30), between 2000 and 2100. */
export const calendarDateField = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'Not a valid date')
  .refine((v) => v >= '2000-01-01' && v <= '2100-12-31', 'Date is out of range');

/** How a payment was made. */
export const paymentMethodField = z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']);

/** Optional dealer scope (super-admin only; dealers are taken from their session). */
export const dealerScopeField = z.string().uuid('Invalid dealer ID').optional();
