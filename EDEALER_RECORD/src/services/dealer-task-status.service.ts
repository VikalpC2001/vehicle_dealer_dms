import { StatusCodes } from 'http-status-codes';
import type { DealerTaskStatus } from '@prisma/client';
import * as dealerTaskStatusRepository from '../repositories/dealer-task-status.repository';
import { AppError } from '../utils/app-error';
import { diffListSave, type ListChanges } from '../utils/list-changes';

/**
 * Input item for syncing dealer task statuses.
 */
export interface DealerTaskStatusSyncItem {
  statusId?: string;
  statusName: string;
  colour?: string;
  isDone?: boolean;
}

/**
 * Input for syncing all task statuses for a dealer.
 */
export interface SyncDealerTaskStatusesInput {
  dealerId: string;
  statusData: DealerTaskStatusSyncItem[];
}

/**
 * Input for updating statusRank for multiple task statuses for a dealer.
 */
export interface UpdateDealerTaskStatusOrderItem {
  statusId: string;
  statusRank: number;
}

export interface UpdateDealerTaskStatusOrderInput {
  dealerId: string;
  items: UpdateDealerTaskStatusOrderItem[];
}

/**
 * Syncs all task statuses for a dealer based on the provided array.
 *
 * For the given dealerId:
 * - Updates existing statuses whose statusId appears in the payload (statusName, colour, statusRank, isDone).
 * - Creates new statuses for items without statusId.
 * - Deletes any existing statuses for that dealer that are not present in the payload.
 *
 * The order of the payload defines statusRank (1, 2, 3, ...).
 */
export async function syncDealerTaskStatuses(
  input: SyncDealerTaskStatusesInput,
): Promise<DealerTaskStatus[]> {
  if (input.statusData.length === 0) {
    throw new AppError(
      'At least one status is required',
      StatusCodes.UNPROCESSABLE_ENTITY,
      4221,
    );
  }

  // Basic uniqueness guard for statusName within the payload for this dealer.
  const names = input.statusData.map((s) => s.statusName);
  if (new Set(names).size !== names.length) {
    throw new AppError(
      'Duplicate statusName in payload for this dealer',
      StatusCodes.UNPROCESSABLE_ENTITY,
      4222,
    );
  }

  return dealerTaskStatusRepository.syncDealerTaskStatusesForDealer(
    input.dealerId,
    withSingleDoneColumn(input.statusData),
  );
}

/**
 * At most ONE column may be the "Done" column. Keeps the first `isDone` and clears the rest, so the
 * rule holds no matter what the client sends.
 */
function withSingleDoneColumn(
  items: DealerTaskStatusSyncItem[],
): Array<DealerTaskStatusSyncItem & { isDone: boolean }> {
  let doneUsed = false;
  return items.map((s) => {
    const isDone = Boolean(s.isDone) && !doneUsed;
    if (isDone) doneUsed = true;
    return { ...s, isDone };
  });
}

/**
 * What saving this list would change for the dealer: new columns, edited or moved columns, removed
 * columns. Each needs its own permission (`task-statuses` create / update / delete).
 *
 * @param dealerId - The dealer whose board columns are saved.
 * @param statusData - The full list being saved.
 */
export async function getDealerTaskStatusSaveChanges(
  dealerId: string,
  statusData: DealerTaskStatusSyncItem[],
): Promise<ListChanges> {
  const current = await getDealerTaskStatusesByDealerId(dealerId);
  return diffListSave(current, withSingleDoneColumn(statusData), {
    currentId: (s) => s.statusId,
    incomingId: (s) => s.statusId,
    same: (saved, next) =>
      saved.statusName === next.statusName &&
      (saved.colour ?? null) === (next.colour ?? null) &&
      saved.isDone === next.isDone,
  });
}

/**
 * Returns all task statuses for a dealer ordered by statusRank ascending.
 */
export async function getDealerTaskStatusesByDealerId(
  dealerId: string,
): Promise<DealerTaskStatus[]> {
  const { items } = await dealerTaskStatusRepository.listDealerTaskStatuses(
    0,
    Number.MAX_SAFE_INTEGER,
    dealerId,
  );
  return items;
}

/**
 * Updates statusRank for multiple task statuses for a dealer.
 * Ensures all statusIds belong to the given dealer before updating.
 */
export async function updateDealerTaskStatusOrder(
  input: UpdateDealerTaskStatusOrderInput,
): Promise<DealerTaskStatus[]> {
  if (input.items.length === 0) {
    throw new AppError(
      'At least one status is required',
      StatusCodes.UNPROCESSABLE_ENTITY,
      4221,
    );
  }

  const current = await dealerTaskStatusRepository.listDealerTaskStatuses(
    0,
    Number.MAX_SAFE_INTEGER,
    input.dealerId,
  );
  const currentIds = new Set(current.items.map((s) => s.statusId));

  for (const item of input.items) {
    if (!currentIds.has(item.statusId)) {
      throw new AppError(
        'One or more statuses do not belong to this dealer',
        StatusCodes.UNPROCESSABLE_ENTITY,
        4223,
      );
    }
  }

  await dealerTaskStatusRepository.updateDealerTaskStatusRanks(input.items);
  return getDealerTaskStatusesByDealerId(input.dealerId);
}
