import { StatusCodes } from 'http-status-codes';
import type { ReferenceType } from '@prisma/client';
import * as dealerReferenceRepository from '../repositories/dealer-reference.repository';
import * as processReferenceRepository from '../repositories/process-reference.repository';
import { AppError } from '../utils/app-error';

/** Input for linking a dealer reference to a process at start time. */
export interface StartProcessReferenceInput {
  referenceId: string;
  referenceType: ReferenceType;
}

/**
 * Ensures each dealer reference exists and belongs to the given dealer (when scoped).
 *
 * @param dealerId - Dealer starting the process.
 * @param items - Reference links to validate.
 */
export const assertDealerReferencesForProcessStart = async (
  dealerId: string,
  items: StartProcessReferenceInput[],
): Promise<void> => {
  if (items.length === 0) {
    return;
  }

  const seenTypes = new Set<ReferenceType>();
  for (const item of items) {
    if (seenTypes.has(item.referenceType)) {
      throw new AppError(
        `Duplicate process reference type: ${item.referenceType}`,
        StatusCodes.UNPROCESSABLE_ENTITY,
        4228,
      );
    }
    seenTypes.add(item.referenceType);

    const reference = await dealerReferenceRepository.findDealerReferenceById(item.referenceId);
    if (!reference) {
      throw new AppError('Dealer reference not found', StatusCodes.NOT_FOUND, 4057);
    }
    if (reference.dealerId && reference.dealerId !== dealerId) {
      throw new AppError(
        'Dealer reference does not belong to this dealer',
        StatusCodes.FORBIDDEN,
        4035,
      );
    }
  }
};

/** One reference on a process, as the API returns it. */
export interface ProcessReferenceDto {
  processReferenceId: string;
  referenceId: string;
  referenceName: string;
  referenceNumber: string;
  referenceType: ReferenceType;
}

/** Who referred the seller (`SELL`) and the buyer (`BUY`). */
export interface ProcessReferencesDto {
  seller: ProcessReferenceDto | null;
  buyer: ProcessReferenceDto | null;
}

const toReferenceDto = (
  row: processReferenceRepository.ProcessReferenceWithReference | undefined,
): ProcessReferenceDto | null =>
  row && row.referenceId && row.referenceType && row.reference
    ? {
        processReferenceId: row.processReferenceId,
        referenceId: row.referenceId,
        referenceName: row.reference.referenceName,
        referenceNumber: row.reference.referenceNumber,
        referenceType: row.referenceType,
      }
    : null;

/**
 * Sets or removes who referred the seller and the buyer of a process (`undefined` = keep, `null` =
 * remove). Each reference must be one of the dealer's own.
 *
 * @param processId - Vehicle process UUID (already authorized by the caller).
 * @param dealerId - The process's dealer.
 * @param input - New seller / buyer reference ids.
 * @throws AppError 4057 reference not found; 4035 another dealer's reference.
 */
export async function setProcessReferences(
  processId: string,
  dealerId: string,
  input: { sellerReferenceId?: string | null; buyerReferenceId?: string | null },
): Promise<ProcessReferencesDto> {
  const toCheck: StartProcessReferenceInput[] = [];
  if (input.sellerReferenceId)
    toCheck.push({ referenceId: input.sellerReferenceId, referenceType: 'SELL' });
  if (input.buyerReferenceId)
    toCheck.push({ referenceId: input.buyerReferenceId, referenceType: 'BUY' });
  await assertDealerReferencesForProcessStart(dealerId, toCheck);

  const changes: Partial<Record<ReferenceType, string | null>> = {};
  if (input.sellerReferenceId !== undefined) changes.SELL = input.sellerReferenceId;
  if (input.buyerReferenceId !== undefined) changes.BUY = input.buyerReferenceId;
  const rows = await processReferenceRepository.replaceProcessReferences(
    processId,
    dealerId,
    changes,
  );
  return {
    seller: toReferenceDto(rows.find((r) => r.referenceType === 'SELL')),
    buyer: toReferenceDto(rows.find((r) => r.referenceType === 'BUY')),
  };
}
