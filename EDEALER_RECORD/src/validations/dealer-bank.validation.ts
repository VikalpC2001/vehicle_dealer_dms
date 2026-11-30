import { z } from 'zod';
import {
  calendarDateField,
  dealerScopeField,
  moneyAmountField,
  paymentMethodField,
} from './money.validation';

const bankFields = {
  branch: z.string().trim().max(150).nullish(),
  contactName: z.string().trim().max(150).nullish(),
  contactNumber: z.string().trim().max(20).nullish(),
  note: z.string().trim().max(500).nullish(),
};

export const listDealerBanksSchema = z.object({
  query: z.object({
    dealerId: dealerScopeField,
    includeInactive: z.enum(['true', 'false']).optional(),
  }),
});

export const dealerScopeQuerySchema = z.object({
  query: z.object({ dealerId: dealerScopeField }),
});

export const dealerBankIdSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid bank ID') }),
  query: z.object({ dealerId: dealerScopeField }),
});

export const createDealerBankSchema = z.object({
  body: z.object({
    dealerId: dealerScopeField,
    name: z.string().trim().min(1, 'Bank name is required').max(150),
    ...bankFields,
  }),
});

export const updateDealerBankSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid bank ID') }),
  body: z.object({
    dealerId: dealerScopeField,
    name: z.string().trim().min(1, 'Bank name is required').max(150).optional(),
    ...bankFields,
    isActive: z.boolean().optional(),
  }),
});

export const createBankSettlementSchema = z.object({
  params: z.object({ id: z.string().uuid('Invalid bank ID') }),
  body: z.object({
    dealerId: dealerScopeField,
    paidOn: calendarDateField,
    method: paymentMethodField.nullish(),
    reference: z.string().trim().max(100).nullish(),
    note: z.string().trim().max(500).nullish(),
    lines: z
      .array(
        z.object({
          processId: z.string().uuid('Invalid process ID'),
          amount: moneyAmountField,
        }),
      )
      .min(1, 'Choose at least one vehicle')
      .max(100, 'At most 100 vehicles in one bank payment'),
  }),
});

export const voidBankSettlementSchema = z.object({
  params: z.object({ settlementId: z.string().uuid('Invalid bank payment ID') }),
  body: z.object({
    dealerId: dealerScopeField,
    reason: z.string().trim().min(1, 'Give a reason').max(255),
  }),
});

export type CreateDealerBankBody = z.infer<typeof createDealerBankSchema>['body'];
export type UpdateDealerBankBody = z.infer<typeof updateDealerBankSchema>['body'];
export type DealerBankIdParams = z.infer<typeof dealerBankIdSchema>['params'];
export type CreateBankSettlementBody = z.infer<typeof createBankSettlementSchema>['body'];
export type VoidBankSettlementBody = z.infer<typeof voidBankSettlementSchema>['body'];
export type VoidBankSettlementParams = z.infer<typeof voidBankSettlementSchema>['params'];
