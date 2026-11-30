import { StatusCodes } from 'http-status-codes';
import { Prisma } from '@prisma/client';
import type { PaymentMethod, PaymentParty, SalePaymentMode } from '@prisma/client';
import * as paymentRepository from '../repositories/process-payment.repository';
import type {
  PaymentWithSettlement,
  ProcessForPayments,
} from '../repositories/process-payment.repository';
import * as dealerBankRepository from '../repositories/dealer-bank.repository';
import * as userRepository from '../repositories/user.repository';
import { AppError } from '../utils/app-error';
import {
  businessToday,
  dateOnlyFromString,
  dateOnlyToString,
  dayToLocalNoon,
} from '../utils/business-date';
import {
  buildPaymentSummary,
  computePosition,
  pendingFor,
  type PaymentStatus,
  type PaymentSummaryDto,
} from './payment-summary';

/** One payment as the API returns it. */
export interface PaymentDto {
  paymentId: string;
  party: PaymentParty;
  amount: number;
  paidOn: string;
  method: PaymentMethod | null;
  note: string | null;
  createdAt: Date;
  voided: boolean;
  voidedAt: Date | null;
  voidReason: string | null;
  /** The user who recorded it (`name` = their user name; `null` when unknown). */
  createdBy: { userId: string; name: string | null } | null;
  /** BANK payments: the bank payment (settlement) this line belongs to. */
  settlement: {
    settlementId: string;
    reference: string | null;
    bankId: string;
    bankName: string;
    vehicleCount: number;
  } | null;
}

/** A process's money position plus its full payment history. */
export interface ProcessPaymentsDto {
  processId: string;
  summary: PaymentSummaryDto;
  payments: PaymentDto[];
}

/** Input of {@link recordPayment}. */
export interface RecordPaymentInput {
  processId: string;
  party: PaymentParty;
  amount: number;
  paidOn: string;
  method?: PaymentMethod | null;
  note?: string | null;
}

/** Input of {@link updatePaymentTerms} (`undefined` = keep). */
export interface UpdatePaymentTermsInput {
  processId: string;
  purchasePendingNote?: string | null;
  salePaymentMode?: SalePaymentMode | null;
  saleDueDate?: string | null;
  financeBankId?: string | null;
  financeLoanAmount?: number | null;
}

/** Which pending list to return. */
export type PendingKind = 'SELLER' | 'BUYER' | 'BANK';

/** Query of {@link listPendingPayments}. */
export interface PendingQuery {
  party: PendingKind;
  search?: string;
  bankId?: string;
  overdueOnly?: boolean;
  page?: number;
  limit?: number;
}

/** One row of a pending list. */
export interface PendingRowDto {
  processId: string;
  registrationNumber: string | null;
  vehicle: string | null;
  processDate: Date | null;
  status: string | null;
  party: PendingKind;
  /** Seller (SELLER list) or buyer (BUYER and BANK lists). */
  personName: string | null;
  mobileNumber: string | null;
  bank: { bankId: string; name: string } | null;
  /** What is owed in total to / by this party: purchase price, buyer's share, or loan amount. */
  agreed: number;
  /** Paid (SELLER) or received (BUYER, BANK) so far. */
  paid: number;
  pending: number;
  dueDate: string | null;
  overdue: boolean;
  note: string | null;
}

/** Totals over a whole pending list (all pages). */
export interface PendingTotalsDto {
  count: number;
  amount: number;
  overdueCount: number;
  overdueAmount: number;
}

/** Dealer-wide money overview for the dashboard and the Payments page header. */
export interface PaymentOverviewDto {
  toPay: { count: number; amount: number };
  fromBuyers: PendingTotalsDto;
  fromBanks: { count: number; amount: number };
}

const ZERO = new Prisma.Decimal(0);

/** Dealer-facing vehicle label, e.g. "Maruti Swift". */
const vehicleLabel = (p: ProcessForPayments): string | null =>
  [p.vehicle?.make, p.vehicle?.model].filter(Boolean).join(' ') || null;

const personOf = (
  p: ProcessForPayments,
  type: 'SELLER' | 'BUYER',
): ProcessForPayments['persons'][number] | null =>
  p.persons.find((person) => person.personType === type) ?? null;

/**
 * Converts a payment row to its API shape.
 *
 * @param row - Payment with its settlement.
 * @param userNames - User names by user id (who recorded each payment).
 */
function toPaymentDto(row: PaymentWithSettlement, userNames: Map<string, string>): PaymentDto {
  return {
    paymentId: row.paymentId,
    party: row.party,
    amount: row.amount.toNumber(),
    paidOn: dateOnlyToString(row.paidOn) ?? '',
    method: row.method,
    note: row.note,
    createdAt: row.createdAt,
    voided: row.voidedAt !== null,
    voidedAt: row.voidedAt,
    voidReason: row.voidReason,
    createdBy: row.createdByUserId
      ? { userId: row.createdByUserId, name: userNames.get(row.createdByUserId) ?? null }
      : null,
    settlement: row.settlement
      ? {
          settlementId: row.settlement.settlementId,
          reference: row.settlement.reference,
          bankId: row.settlement.bank.bankId,
          bankName: row.settlement.bank.name,
          vehicleCount: row.settlement._count.payments,
        }
      : null,
  };
}

/**
 * Loads an active process and checks it belongs to `dealerId`.
 *
 * @throws AppError 4050 (not found or in the bin), 4034 (another dealer's process).
 */
async function getOwnedProcess(
  dealerId: string,
  processId: string,
  tx?: Prisma.TransactionClient,
): Promise<ProcessForPayments> {
  const process = await paymentRepository.findProcessForPayments(processId, tx);
  if (!process) {
    throw new AppError('Vehicle process not found', StatusCodes.NOT_FOUND, 4050);
  }
  if (process.dealerId !== dealerId) {
    throw new AppError(
      'You do not have access to this vehicle process',
      StatusCodes.FORBIDDEN,
      4034,
    );
  }
  return process;
}

const formatInr = (d: Prisma.Decimal): string =>
  `₹${d.toNumber().toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Checks `amount` against what is still pending for `party` (the caller holds the process lock).
 *
 * @throws AppError 4303 (nothing agreed for this party yet), 4304 (more than pending).
 */
function assertWithinPending(
  process: ProcessForPayments,
  sums: paymentRepository.PartySums,
  party: PaymentParty,
  amount: number,
): void {
  const pending = pendingFor(computePosition(process, sums), party);
  if (pending === null) {
    const what =
      party === 'SELLER'
        ? 'Set the purchase price before recording a payment to the seller'
        : party === 'BUYER'
          ? 'Set the sale price before recording a payment from the buyer'
          : 'Set the sale as financed by a bank before recording a bank payment';
    throw new AppError(what, StatusCodes.BAD_REQUEST, 4303);
  }
  if (new Prisma.Decimal(amount).gt(pending)) {
    throw new AppError(
      `Amount is more than the pending ${formatInr(pending)}`,
      StatusCodes.BAD_REQUEST,
      4304,
    );
  }
}

/**
 * A process's money position and its payment history (newest first, voided ones included).
 *
 * @param dealerId - Resolved dealer.
 * @param processId - Vehicle process UUID.
 */
export async function getProcessPayments(
  dealerId: string,
  processId: string,
): Promise<ProcessPaymentsDto> {
  const process = await getOwnedProcess(dealerId, processId);
  const [sumsById, rows] = await Promise.all([
    paymentRepository.sumActivePaymentsByProcess([processId]),
    paymentRepository.listPaymentsByProcess(processId),
  ]);
  const userNames = await userRepository.findUserNamesByIds(
    rows.flatMap((r) => (r.createdByUserId ? [r.createdByUserId] : [])),
  );
  return {
    processId,
    summary: buildPaymentSummary(
      process,
      sumsById.get(processId) ?? paymentRepository.emptyPartySums(),
      businessToday(),
    ),
    payments: rows.map((row) => toPaymentDto(row, userNames)),
  };
}

/**
 * Records one payment: to the seller, from the buyer, or from the finance bank (a BANK payment is
 * stored as a one-vehicle bank settlement, so it also shows on the bank's page). Refuses more than
 * what is pending. Row-locks the process, so concurrent payments cannot over-pay together.
 *
 * @param dealerId - Resolved dealer.
 * @param userId - Who records it.
 * @param input - Payment fields.
 */
export async function recordPayment(
  dealerId: string,
  userId: string | null,
  input: RecordPaymentInput,
): Promise<ProcessPaymentsDto> {
  await paymentRepository.withLockedProcesses([input.processId], async (tx) => {
    const process = await getOwnedProcess(dealerId, input.processId, tx);
    const sums =
      (await paymentRepository.sumActivePaymentsByProcess([input.processId], tx)).get(
        input.processId,
      ) ?? paymentRepository.emptyPartySums();
    assertWithinPending(process, sums, input.party, input.amount);
    const paidOn = dateOnlyFromString(input.paidOn);
    const method = input.method ?? null;
    const note = input.note?.trim() || null;
    if (input.party === 'BANK') {
      if (!process.financeBankId) {
        throw new AppError('This sale has no finance bank', StatusCodes.BAD_REQUEST, 4305);
      }
      await paymentRepository.createSettlementWithLinesOnTx(
        tx,
        {
          dealerId,
          bankId: process.financeBankId,
          paidOn,
          method,
          reference: null,
          note,
          createdByUserId: userId,
        },
        [{ processId: input.processId, amount: input.amount }],
      );
      return;
    }
    await paymentRepository.createPayment(
      {
        processId: input.processId,
        dealerId,
        party: input.party,
        amount: input.amount,
        paidOn,
        method,
        note,
        createdByUserId: userId,
      },
      tx,
    );
  });
  return getProcessPayments(dealerId, input.processId);
}

/**
 * Voids one payment (it stays in the history but leaves every total). A bank payment that covers
 * several vehicles can only be voided as a whole, on the bank's page.
 *
 * @param dealerId - Resolved dealer.
 * @param userId - Who voids it.
 * @param paymentId - Payment UUID.
 * @param reason - Why it is voided.
 * @throws AppError 4300 (not found), 4306 (already voided), 4307 (part of a multi-vehicle bank payment).
 */
export async function voidProcessPayment(
  dealerId: string,
  userId: string | null,
  paymentId: string,
  reason: string,
): Promise<ProcessPaymentsDto> {
  const payment = await paymentRepository.findPaymentById(paymentId);
  if (!payment || payment.dealerId !== dealerId) {
    throw new AppError('Payment not found', StatusCodes.NOT_FOUND, 4300);
  }
  await getOwnedProcess(dealerId, payment.processId);
  if (payment.voidedAt) {
    throw new AppError('This payment is already voided', StatusCodes.CONFLICT, 4306);
  }
  if (payment.settlementId) {
    const settlement = await paymentRepository.findSettlementById(payment.settlementId);
    if (settlement && settlement.payments.length > 1) {
      throw new AppError(
        `This bank payment covers ${settlement.payments.length} vehicles; void it on the bank's page`,
        StatusCodes.CONFLICT,
        4307,
      );
    }
    await paymentRepository.voidSettlement(payment.settlementId, userId, reason);
  } else {
    const changed = await paymentRepository.voidPayment(paymentId, userId, reason);
    if (changed === 0) {
      throw new AppError('This payment is already voided', StatusCodes.CONFLICT, 4306);
    }
  }
  return getProcessPayments(dealerId, payment.processId);
}

/** A payment recorded as part of a deal save ("paid now"). */
export interface DealPaymentInput {
  amount: number;
  paidOn: string;
  method?: PaymentMethod | null;
  note?: string | null;
}

/** Input of {@link saveDeal}: prices, terms and optional paid-now payments (`undefined` = keep). */
export interface SaveDealInput extends UpdatePaymentTermsInput {
  purchasePrice?: number | null;
  salePrice?: number | null;
  /** Day the vehicle was bought, `YYYY-MM-DD` (`null` clears it). */
  purchaseDate?: string | null;
  /** Sale day, `YYYY-MM-DD` — saved as the sold date, so only on a process already marked Sold. */
  saleDate?: string;
  /** Paid to the seller now. */
  sellerPayment?: DealPaymentInput | null;
  /** Received from the buyer now (the down payment of a financed sale). */
  buyerPayment?: DealPaymentInput | null;
}

const toDecimal = (v: number | null): Prisma.Decimal | null =>
  v === null ? null : new Prisma.Decimal(v);
const sameDecimal = (a: Prisma.Decimal | null, b: Prisma.Decimal | null): boolean =>
  a === null || b === null ? a === b : a.eq(b);

/**
 * Validates and saves a process's prices and payment terms on the caller's locked transaction — the
 * one place their rules live:
 * - a purchase price needs an active seller, a sale price an active buyer (4315);
 * - a price can't go below money already recorded against it, nor be cleared while payments or
 *   finance depend on it (4308);
 * - FINANCE needs the sale price, an active bank of this dealer and a loan ≤ the sale price
 *   (4309/4301/4312), and can't drop below money already received from the bank or move away from
 *   that bank (4308); the buyer's share can't drop below what the buyer already paid (4308).
 * A mode other than FINANCE clears the bank and loan.
 */
async function applyDealOnTx(
  tx: Prisma.TransactionClient,
  dealerId: string,
  current: ProcessForPayments,
  input: SaveDealInput,
): Promise<void> {
  const purchase =
    input.purchasePrice !== undefined ? toDecimal(input.purchasePrice) : current.purchasePrice;
  const sale = input.salePrice !== undefined ? toDecimal(input.salePrice) : current.salePrice;
  const purchaseChanged = !sameDecimal(purchase, current.purchasePrice);
  const saleChanged = !sameDecimal(sale, current.salePrice);
  const hasPerson = (type: 'SELLER' | 'BUYER'): boolean =>
    current.persons.some((p) => p.personType === type);
  if (purchaseChanged && purchase !== null && !hasPerson('SELLER')) {
    throw new AppError(
      'Add the seller before setting the purchase price',
      StatusCodes.BAD_REQUEST,
      4315,
    );
  }
  if (saleChanged && sale !== null && !hasPerson('BUYER')) {
    throw new AppError(
      'Add the buyer before setting the sale price',
      StatusCodes.BAD_REQUEST,
      4315,
    );
  }

  const mode =
    input.salePaymentMode !== undefined ? input.salePaymentMode : current.salePaymentMode;
  const isFinance = mode === 'FINANCE';
  const bankId = isFinance
    ? input.financeBankId !== undefined
      ? input.financeBankId
      : current.financeBankId
    : null;
  const loanAmount = isFinance
    ? input.financeLoanAmount !== undefined
      ? toDecimal(input.financeLoanAmount)
      : current.financeLoanAmount
    : null;

  if (isFinance) {
    if (sale === null) {
      throw new AppError(
        'Set the sale price before choosing finance',
        StatusCodes.BAD_REQUEST,
        4309,
      );
    }
    if (!bankId) {
      throw new AppError('Choose the finance bank', StatusCodes.BAD_REQUEST, 4309);
    }
    if (loanAmount === null || !loanAmount.gt(0)) {
      throw new AppError('Enter the loan amount', StatusCodes.BAD_REQUEST, 4309);
    }
    if (loanAmount.gt(sale)) {
      throw new AppError(
        'The loan amount cannot be more than the sale price',
        StatusCodes.BAD_REQUEST,
        4309,
      );
    }
    const bank = await dealerBankRepository.findDealerBankById(bankId);
    if (!bank || bank.dealerId !== dealerId) {
      throw new AppError('Bank not found', StatusCodes.NOT_FOUND, 4301);
    }
    if (!bank.isActive && bankId !== current.financeBankId) {
      throw new AppError('This bank is deactivated', StatusCodes.BAD_REQUEST, 4312);
    }
  }

  const sums =
    (await paymentRepository.sumActivePaymentsByProcess([current.processId], tx)).get(
      current.processId,
    ) ?? paymentRepository.emptyPartySums();
  if (purchaseChanged && sums.SELLER.gt(0) && (purchase === null || purchase.lt(sums.SELLER))) {
    throw new AppError(
      `${formatInr(sums.SELLER)} was already paid to the seller; the purchase price cannot go below it`,
      StatusCodes.CONFLICT,
      4308,
    );
  }
  if (sale === null && (sums.BUYER.gt(0) || sums.BANK.gt(0))) {
    throw new AppError(
      'Payments depend on the sale price; void them before clearing it',
      StatusCodes.CONFLICT,
      4308,
    );
  }
  if (sums.BANK.gt(0) && (!isFinance || bankId !== current.financeBankId)) {
    throw new AppError(
      `${formatInr(sums.BANK)} was already received from the bank; void those bank payments first`,
      StatusCodes.CONFLICT,
      4308,
    );
  }
  if (loanAmount !== null && loanAmount.lt(sums.BANK)) {
    throw new AppError(
      `The loan cannot be less than the ${formatInr(sums.BANK)} already received from the bank`,
      StatusCodes.CONFLICT,
      4308,
    );
  }
  if (sale !== null) {
    const buyerShare = sale.minus(loanAmount ?? ZERO);
    if (buyerShare.lt(sums.BUYER)) {
      throw new AppError(
        `The buyer has already paid ${formatInr(sums.BUYER)}, more than the buyer's share of ${formatInr(buyerShare)}`,
        StatusCodes.CONFLICT,
        4308,
      );
    }
  }

  // The sale day is the sold date, which exists only while the process is Sold (or Complete).
  if (input.saleDate && current.soldDate === null) {
    throw new AppError(
      'Mark the vehicle as Sold before setting its sale date',
      StatusCodes.CONFLICT,
      4115,
    );
  }

  await paymentRepository.updatePaymentTerms(
    current.processId,
    {
      purchasePrice: purchaseChanged ? (purchase === null ? null : purchase.toNumber()) : undefined,
      salePrice: saleChanged ? (sale === null ? null : sale.toNumber()) : undefined,
      purchasePendingNote:
        input.purchasePendingNote !== undefined
          ? input.purchasePendingNote?.trim() || null
          : undefined,
      salePaymentMode: mode,
      saleDueDate:
        input.saleDueDate !== undefined
          ? input.saleDueDate
            ? dateOnlyFromString(input.saleDueDate)
            : null
          : undefined,
      financeBankId: bankId,
      financeLoanAmount: loanAmount === null ? null : loanAmount.toNumber(),
      purchaseDate:
        input.purchaseDate !== undefined
          ? input.purchaseDate
            ? dateOnlyFromString(input.purchaseDate)
            : null
          : undefined,
      soldDate: input.saleDate ? dayToLocalNoon(input.saleDate) : undefined,
    },
    tx,
  );
}

/**
 * Sets the payment terms of a process: why money is held back from the seller, how the sale is paid
 * (FULL / PARTIAL / FINANCE), the buyer's due date, and for FINANCE the bank and loan amount. Rules:
 * see {@link applyDealOnTx}.
 *
 * @param dealerId - Resolved dealer.
 * @param input - Fields to change.
 */
export async function updatePaymentTerms(
  dealerId: string,
  input: UpdatePaymentTermsInput,
): Promise<ProcessPaymentsDto> {
  await paymentRepository.withLockedProcesses([input.processId], async (tx) => {
    const current = await getOwnedProcess(dealerId, input.processId, tx);
    await applyDealOnTx(tx, dealerId, current, input);
  });
  return getProcessPayments(dealerId, input.processId);
}

/**
 * Saves a whole deal at once — prices, payment terms and what was paid / received right now — in one
 * locked transaction: either all of it is stored or none of it. Price and term rules: see
 * {@link applyDealOnTx}; the paid-now amounts are then checked against what the NEW terms leave
 * pending (4303/4304).
 *
 * @param dealerId - Resolved dealer.
 * @param userId - Who saves it.
 * @param input - Prices, terms and optional seller / buyer payments.
 */
export async function saveDeal(
  dealerId: string,
  userId: string | null,
  input: SaveDealInput,
): Promise<ProcessPaymentsDto> {
  await paymentRepository.withLockedProcesses([input.processId], async (tx) => {
    const current = await getOwnedProcess(dealerId, input.processId, tx);
    await applyDealOnTx(tx, dealerId, current, input);
    const updated = await getOwnedProcess(dealerId, input.processId, tx);
    const sums =
      (await paymentRepository.sumActivePaymentsByProcess([input.processId], tx)).get(
        input.processId,
      ) ?? paymentRepository.emptyPartySums();
    const payments: [PaymentParty, DealPaymentInput | null | undefined][] = [
      ['SELLER', input.sellerPayment],
      ['BUYER', input.buyerPayment],
    ];
    for (const [party, payment] of payments) {
      if (!payment) continue;
      assertWithinPending(updated, sums, party, payment.amount);
      await paymentRepository.createPayment(
        {
          processId: input.processId,
          dealerId,
          party,
          amount: payment.amount,
          paidOn: dateOnlyFromString(payment.paidOn),
          method: payment.method ?? null,
          note: payment.note?.trim() || null,
          createdByUserId: userId,
        },
        tx,
      );
    }
  });
  return getProcessPayments(dealerId, input.processId);
}

/**
 * Guard for the deal-price edit: refuses a new purchase/sale price below money already recorded
 * against it (a price can also not be cleared while payments or finance depend on it). Prices that do
 * not change are always allowed.
 *
 * @param processId - Vehicle process UUID.
 * @param purchasePrice - New purchase price (`null` = cleared).
 * @param salePrice - New sale price (`null` = cleared).
 * @throws AppError 4308.
 */
export async function assertPriceChangeAllowed(
  processId: string,
  purchasePrice: number | null,
  salePrice: number | null,
): Promise<void> {
  const process = await paymentRepository.findProcessForPayments(processId);
  if (!process) return;
  const sums =
    (await paymentRepository.sumActivePaymentsByProcess([processId])).get(processId) ??
    paymentRepository.emptyPartySums();
  const newPurchase = purchasePrice === null ? null : new Prisma.Decimal(purchasePrice);
  const newSale = salePrice === null ? null : new Prisma.Decimal(salePrice);

  const purchaseChanged =
    (process.purchasePrice === null) !== (newPurchase === null) ||
    (newPurchase !== null &&
      process.purchasePrice !== null &&
      !newPurchase.eq(process.purchasePrice));
  if (
    purchaseChanged &&
    sums.SELLER.gt(0) &&
    (newPurchase === null || newPurchase.lt(sums.SELLER))
  ) {
    throw new AppError(
      `${formatInr(sums.SELLER)} was already paid to the seller; the purchase price cannot go below it`,
      StatusCodes.CONFLICT,
      4308,
    );
  }

  const saleChanged =
    (process.salePrice === null) !== (newSale === null) ||
    (newSale !== null && process.salePrice !== null && !newSale.eq(process.salePrice));
  if (!saleChanged) return;
  const loan = process.salePaymentMode === 'FINANCE' ? (process.financeLoanAmount ?? ZERO) : ZERO;
  if (newSale === null) {
    if (sums.BUYER.gt(0) || sums.BANK.gt(0) || process.salePaymentMode === 'FINANCE') {
      throw new AppError(
        'Payments or finance terms depend on the sale price; remove them before clearing it',
        StatusCodes.CONFLICT,
        4308,
      );
    }
    return;
  }
  if (newSale.lt(loan)) {
    throw new AppError(
      `The sale price cannot be less than the ${formatInr(loan)} loan; change the loan first`,
      StatusCodes.CONFLICT,
      4308,
    );
  }
  if (newSale.minus(loan).lt(sums.BUYER)) {
    throw new AppError(
      `The buyer has already paid ${formatInr(sums.BUYER)}; the sale price cannot go below what is already received`,
      StatusCodes.CONFLICT,
      4308,
    );
  }
}

/** Builds the pending rows of one kind from processes and their sums (no paging). */
function buildPendingRows(
  processes: ProcessForPayments[],
  sumsById: Map<string, paymentRepository.PartySums>,
  party: PendingKind,
  today: string,
): PendingRowDto[] {
  const rows: PendingRowDto[] = [];
  for (const process of processes) {
    const sums = sumsById.get(process.processId) ?? paymentRepository.emptyPartySums();
    const position = computePosition(process, sums);
    const pending = pendingFor(position, party);
    if (pending === null || !pending.gt(0)) continue;
    const agreed =
      party === 'SELLER'
        ? position.sellerAgreed
        : party === 'BUYER'
          ? position.buyerDue
          : position.loanAmount;
    const paid =
      party === 'SELLER'
        ? position.sellerPaid
        : party === 'BUYER'
          ? position.buyerReceived
          : position.bankReceived;
    const person = personOf(process, party === 'SELLER' ? 'SELLER' : 'BUYER');
    const dueDate = party === 'BUYER' ? dateOnlyToString(process.saleDueDate) : null;
    rows.push({
      processId: process.processId,
      registrationNumber: process.vehicle?.registrationNumber ?? null,
      vehicle: vehicleLabel(process),
      processDate: process.processDate,
      status: process.status,
      party,
      personName: person?.personName ?? null,
      mobileNumber: person?.mobileNumber ?? null,
      bank:
        party === 'BANK' && process.financeBank
          ? { bankId: process.financeBank.bankId, name: process.financeBank.name }
          : null,
      agreed: (agreed ?? ZERO).toNumber(),
      paid: paid.toNumber(),
      pending: pending.toNumber(),
      dueDate,
      overdue: dueDate !== null && dueDate < today,
      note: party === 'SELLER' ? process.purchasePendingNote : null,
    });
  }
  return rows;
}

/** Totals over a list of pending rows. */
function totalsOf(rows: PendingRowDto[]): PendingTotalsDto {
  let amount = ZERO;
  let overdueAmount = ZERO;
  let overdueCount = 0;
  for (const row of rows) {
    amount = amount.plus(row.pending);
    if (row.overdue) {
      overdueCount += 1;
      overdueAmount = overdueAmount.plus(row.pending);
    }
  }
  return {
    count: rows.length,
    amount: amount.toNumber(),
    overdueCount,
    overdueAmount: overdueAmount.toNumber(),
  };
}

/** Overdue first, then the earliest due date, then the oldest deal. */
const comparePending = (a: PendingRowDto, b: PendingRowDto): number => {
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  const ad = a.processDate?.getTime() ?? 0;
  const bd = b.processDate?.getTime() ?? 0;
  return ad - bd;
};

/** Loads every money-bearing process of a dealer with its payment sums. */
async function loadDealerPositions(
  dealerId: string,
  search?: string,
): Promise<{
  processes: ProcessForPayments[];
  sumsById: Map<string, paymentRepository.PartySums>;
}> {
  const processes = await paymentRepository.listDealerProcessesForPayments(dealerId, search);
  const sumsById = await paymentRepository.sumActivePaymentsByProcess(
    processes.map((p) => p.processId),
  );
  return { processes, sumsById };
}

/**
 * One pending list of a dealer — money to pay sellers, to receive from buyers, or to receive from
 * banks — sorted overdue first, then by due date, then oldest deal; paged, with totals over the whole
 * filtered list.
 *
 * @param dealerId - Resolved dealer.
 * @param query - Which list, filters and page.
 */
export async function listPendingPayments(
  dealerId: string,
  query: PendingQuery,
): Promise<{ items: PendingRowDto[]; total: number; totals: PendingTotalsDto }> {
  const { processes, sumsById } = await loadDealerPositions(dealerId, query.search);
  let rows = buildPendingRows(processes, sumsById, query.party, businessToday());
  if (query.party === 'BANK' && query.bankId) {
    rows = rows.filter((r) => r.bank?.bankId === query.bankId);
  }
  if (query.overdueOnly) rows = rows.filter((r) => r.overdue);
  rows.sort(comparePending);
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 10));
  return {
    items: rows.slice((page - 1) * limit, page * limit),
    total: rows.length,
    totals: totalsOf(rows),
  };
}

/**
 * Dealer-wide totals: money to pay sellers, to receive from buyers (with overdue), and from banks.
 *
 * @param dealerId - Resolved dealer.
 */
export async function getPaymentOverview(dealerId: string): Promise<PaymentOverviewDto> {
  const { processes, sumsById } = await loadDealerPositions(dealerId);
  const today = businessToday();
  const seller = totalsOf(buildPendingRows(processes, sumsById, 'SELLER', today));
  const buyer = totalsOf(buildPendingRows(processes, sumsById, 'BUYER', today));
  const bank = totalsOf(buildPendingRows(processes, sumsById, 'BANK', today));
  return {
    toPay: { count: seller.count, amount: seller.amount },
    fromBuyers: buyer,
    fromBanks: { count: bank.count, amount: bank.amount },
  };
}

/**
 * Payment status per process, for list badges (two queries for the whole page).
 *
 * @param dealerId - The dealer the processes belong to.
 * @param processIds - Vehicle process UUIDs.
 */
export async function getPaymentStatuses(
  dealerId: string,
  processIds: string[],
): Promise<Map<string, PaymentStatus>> {
  const result = new Map<string, PaymentStatus>();
  if (processIds.length === 0) return result;
  const [processes, sumsById] = await Promise.all([
    paymentRepository.findProcessesForPayments(dealerId, processIds),
    paymentRepository.sumActivePaymentsByProcess(processIds),
  ]);
  const today = businessToday();
  for (const process of processes) {
    const sums = sumsById.get(process.processId) ?? paymentRepository.emptyPartySums();
    result.set(process.processId, buildPaymentSummary(process, sums, today).status);
  }
  return result;
}
