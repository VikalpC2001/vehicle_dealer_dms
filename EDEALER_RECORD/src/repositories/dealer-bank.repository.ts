import type { DealerBank } from '@prisma/client';
import { prisma } from '../config/prisma';

/** Fields required to insert a dealer bank. */
export interface CreateDealerBankData {
  dealerId: string;
  name: string;
  branch: string | null;
  contactName: string | null;
  contactNumber: string | null;
  note: string | null;
}

/** Mutable fields of a dealer bank (`undefined` = keep). */
export interface UpdateDealerBankData {
  name?: string;
  branch?: string | null;
  contactName?: string | null;
  contactNumber?: string | null;
  note?: string | null;
  isActive?: boolean;
}

/**
 * Inserts a dealer bank.
 *
 * @param data - Bank fields.
 */
export async function createDealerBank(data: CreateDealerBankData): Promise<DealerBank> {
  return prisma.dealerBank.create({ data });
}

/**
 * Finds a bank by id, or `null`.
 *
 * @param bankId - Bank UUID.
 */
export async function findDealerBankById(bankId: string): Promise<DealerBank | null> {
  return prisma.dealerBank.findUnique({ where: { bankId } });
}

/**
 * Finds a dealer's bank by name, ignoring letter case (for the duplicate-name check).
 *
 * @param dealerId - Owning dealer.
 * @param name - Bank name.
 */
export async function findDealerBankByName(
  dealerId: string,
  name: string,
): Promise<DealerBank | null> {
  return prisma.dealerBank.findFirst({
    where: { dealerId, name: { equals: name, mode: 'insensitive' } },
  });
}

/**
 * Lists a dealer's banks by name; inactive ones only when asked.
 *
 * @param dealerId - Owning dealer.
 * @param includeInactive - Also return deactivated banks.
 */
export async function listDealerBanks(
  dealerId: string,
  includeInactive: boolean,
): Promise<DealerBank[]> {
  return prisma.dealerBank.findMany({
    where: { dealerId, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: { name: 'asc' },
  });
}

/**
 * Updates a dealer bank.
 *
 * @param bankId - Bank UUID.
 * @param data - Fields to change.
 */
export async function updateDealerBank(
  bankId: string,
  data: UpdateDealerBankData,
): Promise<DealerBank> {
  return prisma.dealerBank.update({ where: { bankId }, data });
}

/**
 * Deletes a dealer bank (only call when it is not in use).
 *
 * @param bankId - Bank UUID.
 */
export async function deleteDealerBank(bankId: string): Promise<void> {
  await prisma.dealerBank.delete({ where: { bankId } });
}
