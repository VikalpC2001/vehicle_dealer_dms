import { prisma } from '../config/prisma';
import type { DealerRole } from '@prisma/client';

/**
 * LEGACY: the old fixed-capability dealer roles. They are only read once, to convert them into
 * access roles (`convertLegacyDealerRoles`); nothing writes them any more. The table stays so a
 * rollback to the previous release still works, and goes away in a later release.
 *
 * @returns Every old dealer role, oldest first.
 */
export async function listAllDealerRoles(): Promise<DealerRole[]> {
  return prisma.dealerRole.findMany({ orderBy: { createdAt: 'asc' } });
}
