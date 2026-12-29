import { prisma } from '../config/prisma';
import type { ProcessUploadPhoto, ProcessUploadPhotoBin } from '@prisma/client';

/**
 * The per-process Bin for deleted photos (documents and vehicle photos). A row keeps everything needed
 * to put the photo back: the same id, category, file key, kind, owner person and original `createdAt`.
 * The file itself is never moved — it stays at `imageName` until the row is purged.
 */

/** An expired bin row picked by the purge sweep (just what the delete + file cleanup need). */
export interface ExpiredBinPhoto {
  processUploadPhotoId: string;
  imageName: string;
}

/**
 * Moves a photo into the Bin in ONE transaction: the bin row is written and the live row deleted
 * together, so a photo is never in both places (or in neither).
 *
 * @param photo - The live photo row being deleted.
 * @returns The new bin row.
 */
export async function movePhotoToBin(photo: ProcessUploadPhoto): Promise<ProcessUploadPhotoBin> {
  const [binned] = await prisma.$transaction([
    prisma.processUploadPhotoBin.create({
      data: {
        processUploadPhotoId: photo.processUploadPhotoId,
        processId: photo.processId,
        category: photo.category,
        imageName: photo.imageName,
        kind: photo.kind,
        personId: photo.personId,
        originalCreatedAt: photo.createdAt,
      },
    }),
    prisma.processUploadPhoto.delete({
      where: { processUploadPhotoId: photo.processUploadPhotoId },
    }),
  ]);
  return binned;
}

/**
 * Lists one process's binned photos deleted after `since` (older ones are due for purge), newest
 * deletion first.
 *
 * @param processId - Vehicle process UUID.
 * @param since - Only rows deleted after this moment.
 */
export async function listBinPhotosForProcess(
  processId: string,
  since: Date,
): Promise<ProcessUploadPhotoBin[]> {
  return prisma.processUploadPhotoBin.findMany({
    where: { processId, deletedAt: { gt: since } },
    orderBy: [{ deletedAt: 'desc' }, { processUploadPhotoId: 'asc' }],
  });
}

/**
 * Finds a binned photo by its (original) photo id.
 *
 * @param processUploadPhotoId - UUID.
 */
export async function findBinPhotoById(
  processUploadPhotoId: string,
): Promise<ProcessUploadPhotoBin | null> {
  return prisma.processUploadPhotoBin.findUnique({ where: { processUploadPhotoId } });
}

/**
 * Restores a binned photo in ONE transaction: the bin row is removed first (a concurrent restore or
 * purge that got there first leaves nothing to remove → `null`), then the live row is recreated with
 * the same id, its original `createdAt` and the given `category`. Never starred — the caller re-runs
 * the one-star reconcile for vehicle photos.
 *
 * @param processUploadPhotoId - UUID of the binned photo.
 * @param category - The name to restore it under (the old one, or a new one on a name clash).
 * @returns The restored live row, or `null` when the photo is no longer in the Bin.
 */
export async function restoreBinPhoto(
  processUploadPhotoId: string,
  category: string,
): Promise<ProcessUploadPhoto | null> {
  return prisma.$transaction(async (tx) => {
    const binned = await tx.processUploadPhotoBin.findUnique({ where: { processUploadPhotoId } });
    if (!binned) {
      return null;
    }
    const removed = await tx.processUploadPhotoBin.deleteMany({ where: { processUploadPhotoId } });
    if (removed.count === 0) {
      return null;
    }
    return tx.processUploadPhoto.create({
      data: {
        processUploadPhotoId: binned.processUploadPhotoId,
        processId: binned.processId,
        category,
        imageName: binned.imageName,
        kind: binned.kind,
        personId: binned.personId,
        createdAt: binned.originalCreatedAt,
      },
    });
  });
}

/**
 * Deletes one binned photo for good (the row only — the caller removes the file).
 *
 * @param processUploadPhotoId - UUID.
 * @returns How many rows were deleted (0 when it was already gone).
 */
export async function deleteBinPhoto(processUploadPhotoId: string): Promise<number> {
  const { count } = await prisma.processUploadPhotoBin.deleteMany({
    where: { processUploadPhotoId },
  });
  return count;
}

/**
 * Bin rows deleted on or before `cutoff` — due for the purge.
 *
 * @param cutoff - Rows deleted at or before this moment are expired.
 */
export async function findExpiredBinPhotos(cutoff: Date): Promise<ExpiredBinPhoto[]> {
  return prisma.processUploadPhotoBin.findMany({
    where: { deletedAt: { lte: cutoff } },
    select: { processUploadPhotoId: true, imageName: true },
  });
}

/**
 * Deletes one bin row ONLY if it is still expired — so a photo restored between the purge scan and
 * this delete is left alone (closes the scan-then-delete race).
 *
 * @param processUploadPhotoId - UUID.
 * @param cutoff - Same cutoff the scan used.
 * @returns 1 when purged, 0 when it was restored or already gone.
 */
export async function deleteExpiredBinPhotoById(
  processUploadPhotoId: string,
  cutoff: Date,
): Promise<number> {
  const { count } = await prisma.processUploadPhotoBin.deleteMany({
    where: { processUploadPhotoId, deletedAt: { lte: cutoff } },
  });
  return count;
}

/**
 * Counts bin rows pointing at a file key — a binned photo still owns its file.
 *
 * @param imageName - Stored object key.
 */
export async function countBinByImageName(imageName: string): Promise<number> {
  return prisma.processUploadPhotoBin.count({ where: { imageName } });
}

/** Every file key held by a binned photo (for the orphan-upload sweep's referenced-key set). */
export async function findAllBinImageNames(): Promise<string[]> {
  const rows = await prisma.processUploadPhotoBin.findMany({ select: { imageName: true } });
  return rows.map((row) => row.imageName);
}
