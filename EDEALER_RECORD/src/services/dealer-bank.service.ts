import { StatusCodes } from 'http-status-codes';
import { Prisma } from '@prisma/client';
import type { DealerBank, PaymentMethod } from '@prisma/client';
import * as dealerBankRepository from '../repositories/dealer-bank.repository';
import * as paymentRepository from '../repositories/process-payment.repository';
import type {
  ProcessForPayments,
  SettlementWithLines,
} from '../repositories/process-payment.repository';
import { AppError } from '../utils/app-error';
import { dateOnlyFromString, dateOnlyToString } from '../utils/business-date';
import { computePosition } from './payment-summary';

/** Loan totals of one bank. */
export interface BankStatsDto {
  /** Financed vehicles (all states). */
  loanCount: number;
  /** Financed vehicles the bank has not fully paid yet. */
  pendingCount: number;
  loanAmount: number;
  received: number;
  pending: number;
}

/** A bank with its totals. */
export interface DealerBankDto {
  bankId: string;
  name: string;
  branch: string | null;
  contactName: string | null;
  contactNumber: string | null;
  note: string | null;
  isActive: boolean;
  createdAt: Date;
  stats: BankStatsDto;
}

/** One financed vehicle on a bank's page. */
export interface BankLoanDto {
  processId: string;
  registrationNumber: string | null;
  vehicle: string | null;
  buyerName: string | null;
  processDate: Date | null;
  /** The day the vehicle was sold (null if it was never marked Sold); the bank page filters by it. */
  soldDate: Date | null;
  salePrice: number | null;
  loanAmount: number;
  received: number;
  pending: number;
  /** PENDING = nothing received yet, PART_PAID = some, SETTLED = the whole loan. */
  state: 'PENDING' | 'PART_PAID' | 'SETTLED';
}

/** One payment from the bank (possibly covering several vehicles). */
export interface BankSettlementDto {
  settlementId: string;
  paidOn: string;
  method: PaymentMethod | null;
  reference: string | null;
  note: string | null;
  total: number;
  createdAt: Date;
  voided: boolean;
  voidedAt: Date | null;
  voidReason: string | null;
  lines: {
    paymentId: string;
    processId: string;
    registrationNumber: string | null;
    amount: number;
  }[];
}

/** A bank's page: the bank, its loans and its payments. */
export interface DealerBankDetailDto extends DealerBankDto {
  loans: BankLoanDto[];
  settlements: BankSettlementDto[];
}

/** Input of {@link createDealerBank} / {@link updateDealerBank}. */
export interface DealerBankInput {
  name?: string;
  branch?: string | null;
  contactName?: string | null;
  contactNumber?: string | null;
  note?: string | null;
  isActive?: boolean;
}

/** Input of {@link createBankSettlement}. */
export interface CreateSettlementInput {
  paidOn: string;
  method?: PaymentMethod | null;
  reference?: string | null;
  note?: string | null;
  lines: { processId: string; amount: number }[];
}

const ZERO = new Prisma.Decimal(0);
const clean = (v: string | null | undefined): string | null | undefined =>
  v === undefined ? undefined : v?.trim() || null;

/** Loads a bank and checks it belongs to `dealerId`. */
async function getOwnedBank(dealerId: string, bankId: string): Promise<DealerBank> {
  const bank = await dealerBankRepository.findDealerBankById(bankId);
  if (!bank || bank.dealerId !== dealerId) {
    throw new AppError('Bank not found', StatusCodes.NOT_FOUND, 4301);
  }
  return bank;
}

/** One financed process → its loan row. */
function toLoan(process: ProcessForPayments, sums: paymentRepository.PartySums): BankLoanDto {
  const position = computePosition(process, sums);
  const loan = position.loanAmount ?? ZERO;
  const received = position.bankReceived;
  const pending = position.bankPending ?? ZERO;
  return {
    processId: process.processId,
    registrationNumber: process.vehicle?.registrationNumber ?? null,
    vehicle: [process.vehicle?.make, process.vehicle?.model].filter(Boolean).join(' ') || null,
    buyerName: process.persons.find((p) => p.personType === 'BUYER')?.personName ?? null,
    processDate: process.processDate,
    soldDate: process.soldDate,
    salePrice: process.salePrice?.toNumber() ?? null,
    loanAmount: loan.toNumber(),
    received: received.toNumber(),
    pending: pending.toNumber(),
    state: pending.isZero() ? 'SETTLED' : received.gt(0) ? 'PART_PAID' : 'PENDING',
  };
}

/** Totals over a bank's loan rows. */
function statsOf(loans: BankLoanDto[]): BankStatsDto {
  let loanAmount = ZERO;
  let received = ZERO;
  let pending = ZERO;
  for (const loan of loans) {
    loanAmount = loanAmount.plus(loan.loanAmount);
    received = received.plus(loan.received);
    pending = pending.plus(loan.pending);
  }
  return {
    loanCount: loans.length,
    pendingCount: loans.filter((l) => l.state !== 'SETTLED').length,
    loanAmount: loanAmount.toNumber(),
    received: received.toNumber(),
    pending: pending.toNumber(),
  };
}

function toBankDto(bank: DealerBank, loans: BankLoanDto[]): DealerBankDto {
  return {
    bankId: bank.bankId,
    name: bank.name,
    branch: bank.branch,
    contactName: bank.contactName,
    contactNumber: bank.contactNumber,
    note: bank.note,
    isActive: bank.isActive,
    createdAt: bank.createdAt,
    stats: statsOf(loans),
  };
}

function toSettlementDto(s: SettlementWithLines): BankSettlementDto {
  const total = s.payments.reduce((sum, line) => sum.plus(line.amount), ZERO);
  return {
    settlementId: s.settlementId,
    paidOn: dateOnlyToString(s.paidOn) ?? '',
    method: s.method,
    reference: s.reference,
    note: s.note,
    total: total.toNumber(),
    createdAt: s.createdAt,
    voided: s.voidedAt !== null,
    voidedAt: s.voidedAt,
    voidReason: s.voidReason,
    lines: s.payments.map((line) => ({
      paymentId: line.paymentId,
      processId: line.processId,
      registrationNumber: line.process.vehicle?.registrationNumber ?? null,
      amount: line.amount.toNumber(),
    })),
  };
}

/**
 * A dealer's banks with their loan totals (active ones by default).
 *
 * @param dealerId - Resolved dealer.
 * @param includeInactive - Also list deactivated banks.
 */
export async function listDealerBanks(
  dealerId: string,
  includeInactive: boolean,
): Promise<DealerBankDto[]> {
  const [banks, financed] = await Promise.all([
    dealerBankRepository.listDealerBanks(dealerId, includeInactive),
    paymentRepository.listDealerFinancedProcesses(dealerId),
  ]);
  const sumsById = await paymentRepository.sumActivePaymentsByProcess(
    financed.map((p) => p.processId),
  );
  const loansByBank = new Map<string, BankLoanDto[]>();
  for (const process of financed) {
    if (!process.financeBankId) continue;
    const list = loansByBank.get(process.financeBankId) ?? [];
    list.push(
      toLoan(process, sumsById.get(process.processId) ?? paymentRepository.emptyPartySums()),
    );
    loansByBank.set(process.financeBankId, list);
  }
  return banks.map((bank) => toBankDto(bank, loansByBank.get(bank.bankId) ?? []));
}

/**
 * Active banks as `{ bankId, name }` for pickers.
 *
 * @param dealerId - Resolved dealer.
 */
export async function listDealerBanksDdl(
  dealerId: string,
): Promise<{ bankId: string; name: string }[]> {
  const banks = await dealerBankRepository.listDealerBanks(dealerId, false);
  return banks.map((b) => ({ bankId: b.bankId, name: b.name }));
}

/**
 * A bank's page: its totals, every financed vehicle (unsettled first) and its payments.
 *
 * @param dealerId - Resolved dealer.
 * @param bankId - Bank UUID.
 */
export async function getDealerBankDetail(
  dealerId: string,
  bankId: string,
): Promise<DealerBankDetailDto> {
  const bank = await getOwnedBank(dealerId, bankId);
  const [financed, settlements] = await Promise.all([
    paymentRepository.listFinancedProcessesByBank(bankId),
    paymentRepository.listSettlementsByBank(bankId),
  ]);
  const sumsById = await paymentRepository.sumActivePaymentsByProcess(
    financed.map((p) => p.processId),
  );
  const loans = financed
    .filter((p) => p.dealerId === dealerId)
    .map((p) => toLoan(p, sumsById.get(p.processId) ?? paymentRepository.emptyPartySums()));
  const order = { PENDING: 0, PART_PAID: 0, SETTLED: 1 } as const;
  loans.sort((a, b) => order[a.state] - order[b.state]);
  return {
    ...toBankDto(bank, loans),
    loans,
    settlements: settlements.map(toSettlementDto),
  };
}

/**
 * Adds a bank. Names are unique per dealer, ignoring letter case.
 *
 * @param dealerId - Resolved dealer.
 * @param input - Bank fields (`name` required).
 * @throws AppError 4310 (name already used).
 */
export async function createDealerBank(
  dealerId: string,
  input: DealerBankInput & { name: string },
): Promise<DealerBankDto> {
  const name = input.name.trim();
  if (await dealerBankRepository.findDealerBankByName(dealerId, name)) {
    throw new AppError('A bank with this name already exists', StatusCodes.CONFLICT, 4310);
  }
  const bank = await dealerBankRepository.createDealerBank({
    dealerId,
    name,
    branch: clean(input.branch) ?? null,
    contactName: clean(input.contactName) ?? null,
    contactNumber: clean(input.contactNumber) ?? null,
    note: clean(input.note) ?? null,
  });
  return toBankDto(bank, []);
}

/**
 * Edits a bank, or (de)activates it with `isActive`. A deactivated bank keeps its loans and payments
 * but can no longer be chosen for a new financed sale.
 *
 * @param dealerId - Resolved dealer.
 * @param bankId - Bank UUID.
 * @param input - Fields to change.
 * @throws AppError 4301 (not found), 4310 (name already used).
 */
export async function updateDealerBank(
  dealerId: string,
  bankId: string,
  input: DealerBankInput,
): Promise<DealerBankDetailDto> {
  await getOwnedBank(dealerId, bankId);
  const name = input.name?.trim();
  if (name) {
    const clash = await dealerBankRepository.findDealerBankByName(dealerId, name);
    if (clash && clash.bankId !== bankId) {
      throw new AppError('A bank with this name already exists', StatusCodes.CONFLICT, 4310);
    }
  }
  await dealerBankRepository.updateDealerBank(bankId, {
    name: name || undefined,
    branch: clean(input.branch),
    contactName: clean(input.contactName),
    contactNumber: clean(input.contactNumber),
    note: clean(input.note),
    isActive: input.isActive,
  });
  return getDealerBankDetail(dealerId, bankId);
}

/**
 * Deletes a bank that was never used. A bank with loans or payments must be deactivated instead.
 *
 * @param dealerId - Resolved dealer.
 * @param bankId - Bank UUID.
 * @throws AppError 4301 (not found), 4311 (in use).
 */
export async function deleteDealerBank(dealerId: string, bankId: string): Promise<void> {
  await getOwnedBank(dealerId, bankId);
  if (await paymentRepository.isBankInUse(bankId)) {
    throw new AppError(
      'This bank has loans or payments; deactivate it instead',
      StatusCodes.CONFLICT,
      4311,
    );
  }
  await dealerBankRepository.deleteDealerBank(bankId);
}

/**
 * Records one payment received from a bank, covering one or more of its financed vehicles — the
 * whole remaining loan of each, or part of it. Every line is checked against that vehicle's pending
 * loan amount under a row lock, so the bank can never be credited more than the loan.
 *
 * @param dealerId - Resolved dealer.
 * @param userId - Who records it.
 * @param bankId - Bank UUID.
 * @param input - Date, method, reference, note and the per-vehicle lines.
 * @throws AppError 4301 (bank not found), 4050 (vehicle not found), 4305 (vehicle not financed by
 *   this bank), 4304 (more than pending), 4313 (a vehicle listed twice).
 */
export async function createBankSettlement(
  dealerId: string,
  userId: string | null,
  bankId: string,
  input: CreateSettlementInput,
): Promise<DealerBankDetailDto> {
  await getOwnedBank(dealerId, bankId);
  const ids = input.lines.map((l) => l.processId);
  if (new Set(ids).size !== ids.length) {
    throw new AppError('A vehicle is listed twice', StatusCodes.BAD_REQUEST, 4313);
  }
  await paymentRepository.withLockedProcesses(ids, async (tx) => {
    const processes = await paymentRepository.findProcessesForPayments(dealerId, ids, tx);
    const byId = new Map(processes.map((p) => [p.processId, p]));
    const sumsById = await paymentRepository.sumActivePaymentsByProcess(ids, tx);
    for (const line of input.lines) {
      const process = byId.get(line.processId);
      if (!process) {
        throw new AppError('Vehicle process not found', StatusCodes.NOT_FOUND, 4050);
      }
      const label = process.vehicle?.registrationNumber ?? 'This vehicle';
      if (process.salePaymentMode !== 'FINANCE' || process.financeBankId !== bankId) {
        throw new AppError(`${label} is not financed by this bank`, StatusCodes.BAD_REQUEST, 4305);
      }
      const position = computePosition(
        process,
        sumsById.get(line.processId) ?? paymentRepository.emptyPartySums(),
      );
      const pending = position.bankPending ?? ZERO;
      if (new Prisma.Decimal(line.amount).gt(pending)) {
        throw new AppError(
          `${label}: amount is more than the pending ₹${pending.toNumber().toLocaleString('en-IN')}`,
          StatusCodes.BAD_REQUEST,
          4304,
        );
      }
    }
    await paymentRepository.createSettlementWithLinesOnTx(
      tx,
      {
        dealerId,
        bankId,
        paidOn: dateOnlyFromString(input.paidOn),
        method: input.method ?? null,
        reference: input.reference?.trim() || null,
        note: input.note?.trim() || null,
        createdByUserId: userId,
      },
      input.lines,
    );
  });
  return getDealerBankDetail(dealerId, bankId);
}

/**
 * Voids a bank payment and every vehicle line in it (they stay in the history, out of the totals).
 *
 * @param dealerId - Resolved dealer.
 * @param userId - Who voids it.
 * @param settlementId - Settlement UUID.
 * @param reason - Why it is voided.
 * @throws AppError 4302 (not found), 4314 (already voided).
 */
export async function voidBankSettlement(
  dealerId: string,
  userId: string | null,
  settlementId: string,
  reason: string,
): Promise<DealerBankDetailDto> {
  const settlement = await paymentRepository.findSettlementById(settlementId);
  if (!settlement || settlement.dealerId !== dealerId) {
    throw new AppError('Bank payment not found', StatusCodes.NOT_FOUND, 4302);
  }
  const changed = await paymentRepository.voidSettlement(settlementId, userId, reason);
  if (changed === 0) {
    throw new AppError('This bank payment is already voided', StatusCodes.CONFLICT, 4314);
  }
  return getDealerBankDetail(dealerId, settlement.bankId);
}
