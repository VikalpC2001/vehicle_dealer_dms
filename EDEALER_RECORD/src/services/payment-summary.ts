import { Prisma } from '@prisma/client';
import type { PaymentParty, SalePaymentMode } from '@prisma/client';
import type { PartySums, ProcessForPayments } from '../repositories/process-payment.repository';
import { dateOnlyToString } from '../utils/business-date';

/**
 * The money position of one vehicle process, derived — never stored — from its agreed prices, its
 * payment terms and the sums of its ACTIVE payments:
 *
 * - purchase: agreed = purchasePrice; paid = Σ SELLER; pending = agreed − paid.
 * - sale: price = salePrice (the FULL price; profit uses it). For FINANCE the bank owes the loan
 *   amount and the buyer owes price − loan (the down payment); otherwise the buyer owes the price.
 *   received = Σ BUYER + Σ BANK.
 * - overdue: the sale due date is before today and the buyer still owes money.
 *
 * Pending amounts never go below zero (writes refuse to over-pay; this only guards odd old data).
 */

const ZERO = new Prisma.Decimal(0);

/** Overall payment state of a process, for list badges. */
export type PaymentStatus = 'NONE' | 'SETTLED' | 'PENDING' | 'OVERDUE';

/** The finance part of a sale. */
export interface FinanceSummaryDto {
  bankId: string;
  bankName: string;
  loanAmount: number;
  received: number;
  pending: number;
}

/** The full money position of one process (API shape). */
export interface PaymentSummaryDto {
  purchase: {
    agreed: number | null;
    paid: number;
    pending: number | null;
    note: string | null;
  };
  sale: {
    price: number | null;
    mode: SalePaymentMode | null;
    dueDate: string | null;
    overdue: boolean;
    buyerDue: number | null;
    buyerReceived: number;
    buyerPending: number | null;
    finance: FinanceSummaryDto | null;
    received: number;
    pending: number | null;
  };
  totals: { toPay: number; toReceive: number };
  status: PaymentStatus;
}

/** The same position kept as Decimals, for the write-side checks. */
export interface PaymentPosition {
  sellerAgreed: Prisma.Decimal | null;
  sellerPaid: Prisma.Decimal;
  sellerPending: Prisma.Decimal | null;
  buyerDue: Prisma.Decimal | null;
  buyerReceived: Prisma.Decimal;
  buyerPending: Prisma.Decimal | null;
  loanAmount: Prisma.Decimal | null;
  bankReceived: Prisma.Decimal;
  bankPending: Prisma.Decimal | null;
}

const nonNegative = (d: Prisma.Decimal): Prisma.Decimal => (d.isNegative() ? ZERO : d);
const num = (d: Prisma.Decimal | null): number | null => (d === null ? null : d.toNumber());

/** The terms a position is computed from (a process row, possibly with terms about to change). */
export type PaymentTerms = Pick<
  ProcessForPayments,
  'purchasePrice' | 'salePrice' | 'salePaymentMode' | 'financeLoanAmount'
>;

/**
 * Computes the Decimal money position of a process.
 *
 * @param terms - Prices and terms.
 * @param sums - Active payment sums per party.
 */
export function computePosition(terms: PaymentTerms, sums: PartySums): PaymentPosition {
  const sellerAgreed = terms.purchasePrice ?? null;
  const loanAmount = terms.salePaymentMode === 'FINANCE' ? (terms.financeLoanAmount ?? null) : null;
  const buyerDue = terms.salePrice === null ? null : terms.salePrice.minus(loanAmount ?? ZERO);
  return {
    sellerAgreed,
    sellerPaid: sums.SELLER,
    sellerPending: sellerAgreed === null ? null : nonNegative(sellerAgreed.minus(sums.SELLER)),
    buyerDue,
    buyerReceived: sums.BUYER,
    buyerPending: buyerDue === null ? null : nonNegative(buyerDue.minus(sums.BUYER)),
    loanAmount,
    bankReceived: sums.BANK,
    bankPending: loanAmount === null ? null : nonNegative(loanAmount.minus(sums.BANK)),
  };
}

/**
 * How much may still be paid to / received from `party` (null = nothing agreed yet).
 *
 * @param position - Position from {@link computePosition}.
 * @param party - Who the payment is with.
 */
export function pendingFor(position: PaymentPosition, party: PaymentParty): Prisma.Decimal | null {
  if (party === 'SELLER') return position.sellerPending;
  if (party === 'BUYER') return position.buyerPending;
  return position.bankPending;
}

/**
 * Builds the API summary of one process.
 *
 * @param process - The process with its terms and finance bank.
 * @param sums - Active payment sums per party.
 * @param today - Business date `YYYY-MM-DD` (see `businessToday`).
 */
export function buildPaymentSummary(
  process: ProcessForPayments,
  sums: PartySums,
  today: string,
): PaymentSummaryDto {
  const p = computePosition(process, sums);
  const dueDate = dateOnlyToString(process.saleDueDate);
  const overdue =
    dueDate !== null && dueDate < today && p.buyerPending !== null && p.buyerPending.gt(0);
  const finance: FinanceSummaryDto | null =
    process.salePaymentMode === 'FINANCE' && process.financeBank && p.loanAmount
      ? {
          bankId: process.financeBank.bankId,
          bankName: process.financeBank.name,
          loanAmount: p.loanAmount.toNumber(),
          received: p.bankReceived.toNumber(),
          pending: (p.bankPending ?? ZERO).toNumber(),
        }
      : null;
  const received = p.buyerReceived.plus(p.bankReceived);
  const salePending =
    p.buyerPending === null && p.bankPending === null
      ? null
      : (p.buyerPending ?? ZERO).plus(p.bankPending ?? ZERO);
  const toPay = p.sellerPending ?? ZERO;
  const toReceive = salePending ?? ZERO;

  let status: PaymentStatus;
  if (process.purchasePrice === null && process.salePrice === null) status = 'NONE';
  else if (overdue) status = 'OVERDUE';
  else if (toPay.gt(0) || toReceive.gt(0)) status = 'PENDING';
  else status = 'SETTLED';

  return {
    purchase: {
      agreed: num(p.sellerAgreed),
      paid: p.sellerPaid.toNumber(),
      pending: num(p.sellerPending),
      note: process.purchasePendingNote,
    },
    sale: {
      price: num(process.salePrice),
      mode: process.salePaymentMode,
      dueDate,
      overdue,
      buyerDue: num(p.buyerDue),
      buyerReceived: p.buyerReceived.toNumber(),
      buyerPending: num(p.buyerPending),
      finance,
      received: received.toNumber(),
      pending: num(salePending),
    },
    totals: { toPay: toPay.toNumber(), toReceive: toReceive.toNumber() },
    status,
  };
}
