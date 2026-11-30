import { Prisma } from '@prisma/client';
import type {
  BankSettlement,
  PaymentMethod,
  PaymentParty,
  ProcessPayment,
  SalePaymentMode,
} from '@prisma/client';
import { prisma } from '../config/prisma';

/** Sums of the ACTIVE (not voided) payments of one process, per party. */
export interface PartySums {
  SELLER: Prisma.Decimal;
  BUYER: Prisma.Decimal;
  BANK: Prisma.Decimal;
}

/** Fields required to insert one payment row. */
export interface CreatePaymentData {
  processId: string;
  dealerId: string;
  party: PaymentParty;
  amount: number;
  paidOn: Date;
  method: PaymentMethod | null;
  note: string | null;
  settlementId?: string | null;
  createdByUserId: string | null;
}

/** Fields required to insert one bank settlement (its BANK payment lines are inserted with it). */
export interface CreateSettlementData {
  dealerId: string;
  bankId: string;
  paidOn: Date;
  method: PaymentMethod | null;
  reference: string | null;
  note: string | null;
  createdByUserId: string | null;
}

/** One line of a bank settlement: the part of one financed process's loan it pays. */
export interface SettlementLineData {
  processId: string;
  amount: number;
}

/** Mutable payment-term fields on a vehicle process (`undefined` = leave as is). */
export interface UpdatePaymentTermsData {
  purchasePrice?: number | null;
  salePrice?: number | null;
  purchasePendingNote?: string | null;
  salePaymentMode?: SalePaymentMode | null;
  saleDueDate?: Date | null;
  financeBankId?: string | null;
  financeLoanAmount?: number | null;
  /** Day the vehicle was bought (`DATE`). */
  purchaseDate?: Date | null;
  /** Sale day, stored as the sold date (only set on a sold process). */
  soldDate?: Date;
}

/** What the payment features read from a vehicle process. */
export const processForPaymentsSelect = {
  processId: true,
  dealerId: true,
  deletedAt: true,
  processDate: true,
  status: true,
  purchasePrice: true,
  salePrice: true,
  purchaseDate: true,
  soldDate: true,
  purchasePendingNote: true,
  salePaymentMode: true,
  saleDueDate: true,
  financeBankId: true,
  financeLoanAmount: true,
  createdAt: true,
  financeBank: { select: { bankId: true, name: true } },
  vehicle: { select: { registrationNumber: true, make: true, model: true } },
  persons: {
    where: { status: 'ACTIVE' },
    select: { personName: true, personType: true, mobileNumber: true },
  },
} satisfies Prisma.VehicleProcessSelect;

/** A vehicle process as the payment features read it. */
export type ProcessForPayments = Prisma.VehicleProcessGetPayload<{
  select: typeof processForPaymentsSelect;
}>;

/** A payment row with the settlement it belongs to (BANK payments). */
export type PaymentWithSettlement = Prisma.ProcessPaymentGetPayload<{
  include: {
    settlement: {
      select: {
        settlementId: true;
        reference: true;
        bank: { select: { bankId: true; name: true } };
        _count: { select: { payments: true } };
      };
    };
  };
}>;

/** A settlement with its lines and each line's vehicle. */
export type SettlementWithLines = Prisma.BankSettlementGetPayload<{
  include: {
    payments: {
      include: {
        process: { select: { processId: true; vehicle: { select: { registrationNumber: true } } } };
      };
    };
  };
}>;

/** Zero sums for every party. */
export function emptyPartySums(): PartySums {
  return {
    SELLER: new Prisma.Decimal(0),
    BUYER: new Prisma.Decimal(0),
    BANK: new Prisma.Decimal(0),
  };
}

/**
 * Runs `work` inside one transaction that first row-locks the given vehicle processes (in a fixed
 * order, so two settlements touching the same vehicles cannot deadlock). Every pending-amount check
 * done in `work` therefore sees the payments committed before it, and a concurrent payment on the
 * same vehicle waits for this one.
 *
 * @param processIds - Vehicle processes the work will pay against.
 * @param work - The checks and writes, on the transaction client.
 */
export async function withLockedProcesses<T>(
  processIds: string[],
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  const ids = [...new Set(processIds)].sort();
  return prisma.$transaction(async (tx) => {
    if (ids.length > 0) {
      await tx.$queryRaw`SELECT "processId" FROM "vehicle_process" WHERE "processId" = ANY(${ids}::uuid[]) ORDER BY "processId" FOR UPDATE`;
    }
    return work(tx);
  });
}

/**
 * Active-payment sums per process and party, for many processes in one query. Processes without
 * payments get zero sums.
 *
 * @param processIds - Vehicle process UUIDs.
 * @param tx - Optional transaction client (use the one from {@link withLockedProcesses}).
 */
export async function sumActivePaymentsByProcess(
  processIds: string[],
  tx?: Prisma.TransactionClient,
): Promise<Map<string, PartySums>> {
  const result = new Map<string, PartySums>();
  for (const id of processIds) result.set(id, emptyPartySums());
  if (processIds.length === 0) return result;
  const rows = await (tx ?? prisma).processPayment.groupBy({
    by: ['processId', 'party'],
    where: { processId: { in: processIds }, voidedAt: null },
    _sum: { amount: true },
  });
  for (const row of rows) {
    const sums = result.get(row.processId) ?? emptyPartySums();
    sums[row.party] = row._sum.amount ?? new Prisma.Decimal(0);
    result.set(row.processId, sums);
  }
  return result;
}

/**
 * Loads one ACTIVE (not binned) vehicle process with everything the payment features need, or `null`.
 *
 * @param processId - Vehicle process UUID.
 * @param tx - Optional transaction client.
 */
export async function findProcessForPayments(
  processId: string,
  tx?: Prisma.TransactionClient,
): Promise<ProcessForPayments | null> {
  return (tx ?? prisma).vehicleProcess.findFirst({
    where: { processId, deletedAt: null },
    select: processForPaymentsSelect,
  });
}

/**
 * Loads many ACTIVE processes of one dealer (for a bank settlement's lines).
 *
 * @param dealerId - Owning dealer.
 * @param processIds - Vehicle process UUIDs.
 * @param tx - Optional transaction client.
 */
export async function findProcessesForPayments(
  dealerId: string,
  processIds: string[],
  tx?: Prisma.TransactionClient,
): Promise<ProcessForPayments[]> {
  if (processIds.length === 0) return [];
  return (tx ?? prisma).vehicleProcess.findMany({
    where: { processId: { in: processIds }, dealerId, deletedAt: null },
    select: processForPaymentsSelect,
  });
}

/**
 * Every ACTIVE process of a dealer that has a price or finance terms, i.e. can have money pending.
 * Optional `search` matches the registration number or an active seller/buyer name or mobile.
 *
 * @param dealerId - Owning dealer.
 * @param search - Optional free-text filter.
 */
export async function listDealerProcessesForPayments(
  dealerId: string,
  search?: string,
): Promise<ProcessForPayments[]> {
  const term = search?.trim();
  return prisma.vehicleProcess.findMany({
    where: {
      dealerId,
      deletedAt: null,
      OR: [
        { purchasePrice: { not: null } },
        { salePrice: { not: null } },
        { salePaymentMode: 'FINANCE' },
      ],
      ...(term
        ? {
            AND: [
              {
                OR: [
                  { vehicle: { registrationNumber: { contains: term, mode: 'insensitive' } } },
                  {
                    persons: {
                      some: {
                        status: 'ACTIVE',
                        OR: [
                          { personName: { contains: term, mode: 'insensitive' } },
                          { mobileNumber: { contains: term } },
                        ],
                      },
                    },
                  },
                ],
              },
            ],
          }
        : {}),
    },
    select: processForPaymentsSelect,
    orderBy: [{ processDate: 'desc' }, { createdAt: 'desc' }],
  });
}

/**
 * Every ACTIVE financed process whose loan is with `bankId` (newest first).
 *
 * @param bankId - Dealer bank UUID.
 */
export async function listFinancedProcessesByBank(bankId: string): Promise<ProcessForPayments[]> {
  return prisma.vehicleProcess.findMany({
    where: { financeBankId: bankId, deletedAt: null, salePaymentMode: 'FINANCE' },
    select: processForPaymentsSelect,
    orderBy: [{ processDate: 'desc' }, { createdAt: 'desc' }],
  });
}

/**
 * Every ACTIVE financed process of a dealer (any bank), for the per-bank totals.
 *
 * @param dealerId - Owning dealer.
 */
export async function listDealerFinancedProcesses(dealerId: string): Promise<ProcessForPayments[]> {
  return prisma.vehicleProcess.findMany({
    where: { dealerId, deletedAt: null, salePaymentMode: 'FINANCE', financeBankId: { not: null } },
    select: processForPaymentsSelect,
  });
}

/**
 * Updates the deal of a process: its prices and payment terms.
 *
 * @param processId - Vehicle process UUID.
 * @param data - Fields to change (`undefined` = keep).
 * @param tx - Optional transaction client.
 */
export async function updatePaymentTerms(
  processId: string,
  data: UpdatePaymentTermsData,
  tx?: Prisma.TransactionClient,
): Promise<void> {
  await (tx ?? prisma).vehicleProcess.update({
    where: { processId },
    data: {
      purchasePrice: data.purchasePrice,
      salePrice: data.salePrice,
      purchasePendingNote: data.purchasePendingNote,
      salePaymentMode: data.salePaymentMode,
      saleDueDate: data.saleDueDate,
      financeBankId: data.financeBankId,
      financeLoanAmount: data.financeLoanAmount,
      purchaseDate: data.purchaseDate,
      soldDate: data.soldDate,
    },
  });
}

/**
 * Inserts one payment row.
 *
 * @param data - Payment fields.
 * @param tx - Optional transaction client.
 */
export async function createPayment(
  data: CreatePaymentData,
  tx?: Prisma.TransactionClient,
): Promise<ProcessPayment> {
  return (tx ?? prisma).processPayment.create({
    data: {
      processId: data.processId,
      dealerId: data.dealerId,
      party: data.party,
      amount: data.amount,
      paidOn: data.paidOn,
      method: data.method,
      note: data.note,
      settlementId: data.settlementId ?? null,
      createdByUserId: data.createdByUserId,
    },
  });
}

/**
 * Inserts a bank settlement and one BANK payment line per vehicle, on the caller's transaction.
 *
 * @param tx - Transaction client (from {@link withLockedProcesses}).
 * @param data - Settlement fields.
 * @param lines - One line per financed process.
 */
export async function createSettlementWithLinesOnTx(
  tx: Prisma.TransactionClient,
  data: CreateSettlementData,
  lines: SettlementLineData[],
): Promise<BankSettlement> {
  const settlement = await tx.bankSettlement.create({
    data: {
      dealerId: data.dealerId,
      bankId: data.bankId,
      paidOn: data.paidOn,
      method: data.method,
      reference: data.reference,
      note: data.note,
      createdByUserId: data.createdByUserId,
    },
  });
  await tx.processPayment.createMany({
    data: lines.map((line) => ({
      processId: line.processId,
      dealerId: data.dealerId,
      party: 'BANK' as const,
      amount: line.amount,
      paidOn: data.paidOn,
      method: data.method,
      note: data.note,
      settlementId: settlement.settlementId,
      createdByUserId: data.createdByUserId,
    })),
  });
  return settlement;
}

/**
 * Finds one payment by id, or `null`.
 *
 * @param paymentId - Payment UUID.
 */
export async function findPaymentById(paymentId: string): Promise<ProcessPayment | null> {
  return prisma.processPayment.findUnique({ where: { paymentId } });
}

/**
 * Every payment of a process (active and voided), newest first, with its settlement (BANK lines).
 *
 * @param processId - Vehicle process UUID.
 */
export async function listPaymentsByProcess(processId: string): Promise<PaymentWithSettlement[]> {
  return prisma.processPayment.findMany({
    where: { processId },
    include: {
      settlement: {
        select: {
          settlementId: true,
          reference: true,
          bank: { select: { bankId: true, name: true } },
          _count: { select: { payments: true } },
        },
      },
    },
    orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
  });
}

/**
 * Voids one payment (keeps the row; it drops out of every total). No-op guard: only an active row is
 * changed, and the returned count says whether it was.
 *
 * @param paymentId - Payment UUID.
 * @param userId - Who voided it.
 * @param reason - Why.
 */
export async function voidPayment(
  paymentId: string,
  userId: string | null,
  reason: string,
): Promise<number> {
  const result = await prisma.processPayment.updateMany({
    where: { paymentId, voidedAt: null },
    data: { voidedAt: new Date(), voidedByUserId: userId, voidReason: reason },
  });
  return result.count;
}

/**
 * Finds one settlement with its lines, or `null`.
 *
 * @param settlementId - Settlement UUID.
 */
export async function findSettlementById(
  settlementId: string,
): Promise<SettlementWithLines | null> {
  return prisma.bankSettlement.findUnique({
    where: { settlementId },
    include: {
      payments: {
        include: {
          process: {
            select: { processId: true, vehicle: { select: { registrationNumber: true } } },
          },
        },
      },
    },
  });
}

/**
 * Every settlement of a bank (active and voided), newest first, with its lines.
 *
 * @param bankId - Dealer bank UUID.
 */
export async function listSettlementsByBank(bankId: string): Promise<SettlementWithLines[]> {
  return prisma.bankSettlement.findMany({
    where: { bankId },
    include: {
      payments: {
        include: {
          process: {
            select: { processId: true, vehicle: { select: { registrationNumber: true } } },
          },
        },
      },
    },
    orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
  });
}

/**
 * Voids a settlement and every still-active line of it, atomically. Returns how many settlement rows
 * changed (0 = it was already voided).
 *
 * @param settlementId - Settlement UUID.
 * @param userId - Who voided it.
 * @param reason - Why.
 */
export async function voidSettlement(
  settlementId: string,
  userId: string | null,
  reason: string,
): Promise<number> {
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const result = await tx.bankSettlement.updateMany({
      where: { settlementId, voidedAt: null },
      data: { voidedAt: now, voidedByUserId: userId, voidReason: reason },
    });
    if (result.count > 0) {
      await tx.processPayment.updateMany({
        where: { settlementId, voidedAt: null },
        data: { voidedAt: now, voidedByUserId: userId, voidReason: reason },
      });
    }
    return result.count;
  });
}

/**
 * Whether a bank is referenced by any process or settlement (then it cannot be deleted).
 *
 * @param bankId - Dealer bank UUID.
 */
export async function isBankInUse(bankId: string): Promise<boolean> {
  const [processes, settlements] = await Promise.all([
    prisma.vehicleProcess.count({ where: { financeBankId: bankId } }),
    prisma.bankSettlement.count({ where: { bankId } }),
  ]);
  return processes > 0 || settlements > 0;
}
