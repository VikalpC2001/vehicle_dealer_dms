import { z } from 'zod';
import {
  calendarDateField,
  dealerScopeField,
  moneyAmountField,
  paymentMethodField,
} from './money.validation';

const reasonField = z.string().trim().min(1, 'Give a reason').max(255);

export const listProcessPaymentsSchema = z.object({
  query: z.object({
    processId: z.string().uuid('Invalid process ID'),
    dealerId: dealerScopeField,
  }),
});

export const recordPaymentSchema = z.object({
  body: z.object({
    processId: z.string().uuid('Invalid process ID'),
    dealerId: dealerScopeField,
    party: z.enum(['SELLER', 'BUYER', 'BANK']),
    amount: moneyAmountField,
    paidOn: calendarDateField,
    method: paymentMethodField.nullish(),
    note: z.string().trim().max(500).nullish(),
  }),
});

export const voidPaymentSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid payment ID') }),
  body: z.object({ dealerId: dealerScopeField, reason: reasonField }),
});

export const updatePaymentTermsSchema = z.object({
  body: z.object({
    processId: z.string().uuid('Invalid process ID'),
    dealerId: dealerScopeField,
    purchasePendingNote: z.string().trim().max(255).nullish(),
    salePaymentMode: z.enum(['FULL', 'PARTIAL', 'FINANCE']).nullish(),
    saleDueDate: calendarDateField.nullish(),
    financeBankId: z.string().uuid('Invalid bank ID').nullish(),
    financeLoanAmount: moneyAmountField.nullish(),
  }),
});

const dealPaymentSchema = z.object({
  amount: moneyAmountField,
  paidOn: calendarDateField,
  method: paymentMethodField.nullish(),
  note: z.string().trim().max(500).nullish(),
});

/** Price: a non-negative money amount, or null to clear it (0 is allowed as "no price"). */
const priceField = z.coerce
  .number()
  .min(0, 'Price cannot be negative')
  .max(999_999_999_999.99, 'Price is too large')
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v.toString()), 'At most 2 decimal places');

export const saveDealSchema = z.object({
  body: z.object({
    processId: z.string().uuid('Invalid process ID'),
    dealerId: dealerScopeField,
    purchasePrice: priceField.nullish(),
    salePrice: priceField.nullish(),
    /** Day the vehicle was bought; null clears it. */
    purchaseDate: calendarDateField.nullish(),
    /** Sale day (the sold date) — only on a process already marked Sold (else 409/4115). */
    saleDate: calendarDateField.optional(),
    purchasePendingNote: z.string().trim().max(255).nullish(),
    salePaymentMode: z.enum(['FULL', 'PARTIAL', 'FINANCE']).nullish(),
    saleDueDate: calendarDateField.nullish(),
    financeBankId: z.string().uuid('Invalid bank ID').nullish(),
    financeLoanAmount: moneyAmountField.nullish(),
    sellerPayment: dealPaymentSchema.nullish(),
    buyerPayment: dealPaymentSchema.nullish(),
  }),
});

export const listPendingPaymentsSchema = z.object({
  query: z.object({
    party: z.enum(['SELLER', 'BUYER', 'BANK']),
    dealerId: dealerScopeField,
    search: z.string().trim().max(100).optional(),
    bankId: z.string().uuid('Invalid bank ID').optional(),
    overdueOnly: z.enum(['true', 'false']).optional(),
    page: z.coerce.number().optional(),
    limit: z.coerce.number().optional(),
  }),
});

export const paymentOverviewSchema = z.object({
  query: z.object({ dealerId: dealerScopeField }),
});

export type RecordPaymentBody = z.infer<typeof recordPaymentSchema>['body'];
export type VoidPaymentBody = z.infer<typeof voidPaymentSchema>['body'];
export type VoidPaymentParams = z.infer<typeof voidPaymentSchema>['params'];
export type UpdatePaymentTermsBody = z.infer<typeof updatePaymentTermsSchema>['body'];
export type SaveDealBody = z.infer<typeof saveDealSchema>['body'];
export type ListProcessPaymentsQuery = z.infer<typeof listProcessPaymentsSchema>['query'];
export type ListPendingPaymentsQuery = z.infer<typeof listPendingPaymentsSchema>['query'];
export type PaymentOverviewQuery = z.infer<typeof paymentOverviewSchema>['query'];
