import { StatusCodes } from 'http-status-codes';
import type { ProcessPhotoKind, ProcessUploadPhoto, ProcessUploadPhotoBin } from '@prisma/client';
import * as processUploadPhotoRepository from '../repositories/process-upload-photo.repository';
import * as processUploadPhotoBinRepository from '../repositories/process-upload-photo-bin.repository';
import { assertProcessOwnedByDealer, MAX_VEHICLE_PHOTOS } from './process-upload-photo.service';
import { BIN_RETENTION_DAYS } from './vehicle-process.service';
import { uploadService } from './upload.service';
import { AppError } from '../utils/app-error';
import { resolvePhotoUrl } from '../utils/upload-url';
import { logUnknownError } from '../utils/logger';

/**
 * The per-process photo Bin. Deleting a document or vehicle photo moves it here (see
 * `deleteProcessUploadPhoto`); it can be restored for {@link BIN_RETENTION_DAYS} days, after which it is
 * purged together with its file — lazily on every Bin view and by the daily server sweep.
 */

/** Milliseconds in one day. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** One photo in a process's Bin, as the Bin tab shows it. */
export interface PhotoBinItemDto {
  processUploadPhotoId: string;
  processId: string;
  /** The document name (or the vehicle photo's name) it had when it was deleted. */
  category: string;
  imageName: string;
  photoUrl: string;
  kind: ProcessPhotoKind;
  deletedAt: Date;
  /** When it is deleted for good (`deletedAt` + {@link BIN_RETENTION_DAYS} days). */
  purgeAt: Date;
  /** Whole days until it is deleted for good (0 on the last day). */
  daysLeft: number;
}

/** Rows deleted at or before this moment are past the retention window. */
const binCutoff = (): Date => new Date(Date.now() - BIN_RETENTION_DAYS * DAY_MS);

/** Case/space-insensitive form of a document name, for the "name already used" check. */
const normalizeName = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** Error for a photo that is no longer in the Bin (restored, purged or deleted for good). */
const notInBinError = (): AppError =>
  new AppError('This photo is no longer in the Bin', StatusCodes.NOT_FOUND, 4120);

const toBinItemDto = (row: ProcessUploadPhotoBin, publicOrigin?: string): PhotoBinItemDto => {
  const purgeAt = new Date(row.deletedAt.getTime() + BIN_RETENTION_DAYS * DAY_MS);
  return {
    processUploadPhotoId: row.processUploadPhotoId,
    processId: row.processId,
    category: row.category,
    imageName: row.imageName,
    photoUrl: resolvePhotoUrl(row.imageName, publicOrigin),
    kind: row.kind,
    deletedAt: row.deletedAt,
    purgeAt,
    daysLeft: Math.max(0, Math.ceil((purgeAt.getTime() - Date.now()) / DAY_MS)),
  };
};

/**
 * Loads a bin row and checks the caller's dealer owns its (live) process. Expired rows count as gone.
 * Throws 404/4120 when it is not in the Bin, 404/4050 / 403/4034 from the process check.
 */
const getBinPhotoForDealerOrThrow = async (
  processUploadPhotoId: string,
  dealerId: string,
): Promise<ProcessUploadPhotoBin> => {
  const row = await processUploadPhotoBinRepository.findBinPhotoById(processUploadPhotoId);
  if (!row || row.deletedAt <= binCutoff()) {
    throw notInBinError();
  }
  await assertProcessOwnedByDealer(row.processId, dealerId);
  return row;
};

/** Removes a file once no live or binned photo row points at it any more. Never throws. */
const deleteFileIfUnreferenced = async (imageName: string): Promise<void> => {
  const stillReferenced = await processUploadPhotoRepository.countByImageName(imageName);
  if (stillReferenced === 0) {
    await uploadService.deleteFile(imageName);
  }
};

/**
 * Deletes every bin photo older than {@link BIN_RETENTION_DAYS} days, and its file when nothing else
 * uses it. Each row is deleted with a "still expired?" guard so a photo restored mid-sweep survives.
 * Runs on every Bin view and on the daily server sweep, so it NEVER throws — failures are logged.
 *
 * @returns How many bin photos were purged (0 on failure).
 */
export async function purgeExpiredPhotoBin(): Promise<number> {
  let purged = 0;
  try {
    const cutoff = binCutoff();
    const expired = await processUploadPhotoBinRepository.findExpiredBinPhotos(cutoff);
    for (const { processUploadPhotoId, imageName } of expired) {
      try {
        const n = await processUploadPhotoBinRepository.deleteExpiredBinPhotoById(
          processUploadPhotoId,
          cutoff,
        );
        if (n > 0) {
          await deleteFileIfUnreferenced(imageName);
          purged += n;
        }
      } catch (err) {
        logUnknownError('Failed to purge an expired bin photo', err);
      }
    }
  } catch (err) {
    logUnknownError('Failed to purge expired bin photos', err);
  }
  return purged;
}

/**
 * Lists a process's Bin (dealer-scoped), newest deletion first. Expired photos are purged first, so
 * the list never shows one that is already due.
 *
 * @param dealerId - Resolved dealer scope.
 * @param processId - Vehicle process UUID.
 * @param publicOrigin - Origin for local upload URLs.
 */
export async function listPhotoBin(
  dealerId: string,
  processId: string,
  publicOrigin?: string,
): Promise<PhotoBinItemDto[]> {
  await assertProcessOwnedByDealer(processId, dealerId);
  await purgeExpiredPhotoBin();
  const rows = await processUploadPhotoBinRepository.listBinPhotosForProcess(
    processId,
    binCutoff(),
  );
  return rows.map((row) => toBinItemDto(row, publicOrigin));
}

/**
 * Restores a photo from the Bin back into Documents / Vehicle Photos (dealer-scoped), with the same id
 * and its original position.
 *
 * - A document whose name is already used by another document on the process is refused with
 *   409/4119 — the client asks for a new name and calls again with `category`.
 * - A vehicle photo is refused with 409/4114 while the process already has the maximum number.
 * - A vehicle photo comes back unstarred; the one-star reconcile then stars it only if no vehicle
 *   photo is starred.
 *
 * @param dealerId - Resolved dealer scope.
 * @param processUploadPhotoId - The binned photo.
 * @param newCategory - Optional new name to restore it under.
 * @returns The restored photo row.
 */
export async function restorePhotoFromBin(
  dealerId: string,
  processUploadPhotoId: string,
  newCategory?: string,
): Promise<ProcessUploadPhoto> {
  const binned = await getBinPhotoForDealerOrThrow(processUploadPhotoId, dealerId);
  const category = (newCategory ?? binned.category).trim();

  if (binned.kind === 'VEHICLE') {
    const count = await processUploadPhotoRepository.countVehiclePhotos(binned.processId);
    if (count >= MAX_VEHICLE_PHOTOS) {
      throw new AppError('A vehicle can have at most 5 photos.', StatusCodes.CONFLICT, 4114);
    }
  } else {
    const taken = await processUploadPhotoRepository.findVisibleDocumentNames(binned.processId);
    const wanted = normalizeName(category);
    if (taken.some((name) => normalizeName(name) === wanted)) {
      throw new AppError(
        'A document with this name already exists. Give it a new name to restore it.',
        StatusCodes.CONFLICT,
        4119,
      );
    }
  }

  const restored = await processUploadPhotoBinRepository.restoreBinPhoto(
    processUploadPhotoId,
    category,
  );
  if (!restored) {
    throw notInBinError();
  }
  if (restored.kind === 'VEHICLE') {
    await processUploadPhotoRepository.ensureStarredVehiclePhoto(restored.processId);
  }
  return restored;
}

/**
 * Deletes a photo from the Bin for good (dealer-scoped), and its file when nothing else uses it.
 *
 * @param dealerId - Resolved dealer scope.
 * @param processUploadPhotoId - The binned photo.
 */
export async function deletePhotoFromBin(
  dealerId: string,
  processUploadPhotoId: string,
): Promise<void> {
  const binned = await getBinPhotoForDealerOrThrow(processUploadPhotoId, dealerId);
  const deleted = await processUploadPhotoBinRepository.deleteBinPhoto(processUploadPhotoId);
  if (deleted === 0) {
    throw notInBinError();
  }
  await deleteFileIfUnreferenced(binned.imageName);
}
