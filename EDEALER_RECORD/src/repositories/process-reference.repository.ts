import { prisma } from '../config/prisma';
import type { DealerReference, ProcessReference, ReferenceType } from '@prisma/client';

/** Insert one process reference row. */
export interface CreateProcessReferenceData {
  processId: string;
  referenceId: string;
  dealerId: string;
  referenceType: ReferenceType;
}

/**
 * Inserts many process reference rows in one transaction.
 *
 * @param rows - Process reference rows to create.
 */
export async function createManyProcessReferences(
  rows: CreateProcessReferenceData[],
): Promise<ProcessReference[]> {
  if (rows.length === 0) {
    return [];
  }

  return prisma.$transaction(
    rows.map((row) =>
      prisma.processReference.create({
        data: {
          processId: row.processId,
          referenceId: row.referenceId,
          dealerId: row.dealerId,
          referenceType: row.referenceType,
        },
      }),
    ),
  );
}

/**
 * Lists process references for a vehicle process, oldest first.
 *
 * @param processId - Vehicle process UUID.
 */
export async function listProcessReferencesByProcessId(
  processId: string,
): Promise<ProcessReference[]> {
  return prisma.processReference.findMany({
    where: { processId },
    orderBy: { createdAt: 'asc' },
  });
}

/** A process reference with its dealer reference (name + number). */
export type ProcessReferenceWithReference = ProcessReference & {
  reference: DealerReference | null;
};

/**
 * Sets or removes a process's reference of each given type, atomically: for every type in
 * `changes`, the existing row(s) of that type are removed and, when an id is given, a new row is
 * added. Types not in `changes` are left as they are. Returns all the process's references after.
 *
 * @param processId - Vehicle process UUID.
 * @param dealerId - Owning dealer (stored on the row).
 * @param changes - New dealer reference id per type (`null` = remove).
 */
export async function replaceProcessReferences(
  processId: string,
  dealerId: string,
  changes: Partial<Record<ReferenceType, string | null>>,
): Promise<ProcessReferenceWithReference[]> {
  return prisma.$transaction(async (tx) => {
    for (const [type, referenceId] of Object.entries(changes) as [ReferenceType, string | null][]) {
      await tx.processReference.deleteMany({ where: { processId, referenceType: type } });
      if (referenceId) {
        await tx.processReference.create({
          data: { processId, referenceId, dealerId, referenceType: type },
        });
      }
    }
    return tx.processReference.findMany({
      where: { processId },
      orderBy: { createdAt: 'asc' },
      include: { reference: true },
    });
  });
}
