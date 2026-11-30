import { StatusCodes } from 'http-status-codes';
import type { Person } from '@prisma/client';
import * as personRepository from '../repositories/person.repository';
import * as vehicleProcessRepository from '../repositories/vehicle-process.repository';
import * as dealerRepository from '../repositories/dealer.repository';
import * as paymentRepository from '../repositories/process-payment.repository';
import { uploadService } from './upload.service';
import { resolvePhotoUrl } from '../utils/upload-url';
import { assertSafeFileKey } from '../utils/file.utils';
import { AppError } from '../utils/app-error';

export interface CreatePersonInput {
  processId: string;
  personName: string;
  address?: string | null;
  mobileNumber: string;
  /** Optional second phone number. */
  alternateMobile?: string | null;
  personType: 'SELLER' | 'BUYER';
  /** Optional flat upload key of the person's ID photo, stored + linked to them on create. */
  idImageName?: string | null;
}

export interface UpdatePersonInput {
  personName: string;
  address?: string | null;
  mobileNumber: string;
  /** Second phone number; omitted = keep the stored one, `null` = remove it. */
  alternateMobile?: string | null;
  personType: 'SELLER' | 'BUYER';
  /** Optional flat upload key of a new ID photo — replaces the person's linked ID on update. */
  idImageName?: string | null;
}

/** New buyer fields + optional flat upload key of their ID photo, for the change-buyer flow. */
export interface ChangeBuyerInput {
  personName: string;
  address?: string | null;
  mobileNumber: string;
  /** Optional second phone number. */
  alternateMobile?: string | null;
  buyerIdImageName?: string | null;
}

/** A buyer's ID-proof photo with a resolved URL. */
export interface PersonPhotoDto {
  processUploadPhotoId: string;
  category: string;
  imageName: string;
  photoUrl: string;
}

/** A person (buyer/seller) with status + linked ID photos, for the persons list. */
export interface PersonDetailDto {
  personId: string;
  personName: string;
  address: string | null;
  mobileNumber: string;
  /** Optional second phone number. */
  alternateMobile: string | null;
  personType: 'SELLER' | 'BUYER';
  status: 'ACTIVE' | 'CANCELLED';
  /** When this person row was created — the add/change date shown in the Seller & Buyer tab. */
  createdAt: Date;
  /** CANCELLED buyers: when they stopped being the buyer (changed or revoked); null otherwise. */
  cancelledAt: Date | null;
  /** CANCELLED buyers: `CHANGED` (replaced by another buyer) or `REVOKED` (vehicle reopened); null for older rows. */
  cancelKind: 'CHANGED' | 'REVOKED' | null;
  /** Revoked buyers: why (optional). */
  cancelReason: string | null;
  /** Revoked buyers: the sale price at the time (the sale is cleared on revoke). */
  cancelledSalePrice: number | null;
  idPhotos: PersonPhotoDto[];
}

/**
 * Ensures the vehicle process exists and belongs to `dealerId`.
 */
const assertProcessOwnedByDealer = async (processId: string, dealerId: string): Promise<void> => {
  const proc = await vehicleProcessRepository.findVehicleProcessById(processId);
  if (!proc) {
    throw new AppError('Vehicle process not found', StatusCodes.NOT_FOUND, 4050);
  }
  if (!proc.dealerId || proc.dealerId !== dealerId) {
    throw new AppError(
      'You do not have access to this vehicle process',
      StatusCodes.FORBIDDEN,
      4034,
    );
  }
};

/**
 * Loads the person and ensures its process belongs to `dealerId`.
 */
const getPersonForDealerOrThrow = async (personId: string, dealerId: string): Promise<Person> => {
  const person = await personRepository.findPersonById(personId);
  if (!person) {
    throw new AppError('Person not found', StatusCodes.NOT_FOUND, 4055);
  }
  await assertProcessOwnedByDealer(person.processId, dealerId);
  return person;
};

/** Category for a person's linked ID photo, by type. Matches change-buyer's 'Buyer ID' write. */
const idCategoryFor = (personType: 'SELLER' | 'BUYER'): string =>
  personType === 'BUYER' ? 'Buyer ID' : 'Seller ID';

/**
 * Relocates a flat ID-upload key into the process's folder (validating it first), so the ID photo
 * lives alongside the process's other documents. Returns the folder-scoped key, or null when no ID
 * was provided. Mirrors the change-buyer relocation.
 */
async function relocateIdPhoto(
  processId: string,
  idImageName: string | null,
): Promise<string | null> {
  if (!idImageName) return null;
  // Reject foldered/foreign/traversal keys before relocate (4008).
  assertSafeFileKey(idImageName);
  const registrationNumber =
    await vehicleProcessRepository.findVehicleRegistrationForProcess(processId);
  return uploadService.relocateToProcessFolder(idImageName, registrationNumber, processId);
}

/**
 * Creates a person under a vehicle process scoped to the dealer, optionally storing their ID photo
 * (linked to them, so it shows in the Documents grid while they're active).
 *
 * @param dealerId - Resolved dealer from JWT / admin body.
 * @param input - `processId`, person fields, and an optional flat ID-photo upload key.
 */
export async function createPerson(dealerId: string, input: CreatePersonInput): Promise<Person> {
  await assertProcessOwnedByDealer(input.processId, dealerId);

  const originalKey = input.idImageName?.trim() || null;
  const relocatedKey = await relocateIdPhoto(input.processId, originalKey);
  const idCategory = idCategoryFor(input.personType);

  try {
    // Only one ACTIVE buyer per process — replacing one goes through "change buyer" (cancel + add).
    // The check-and-insert is done atomically (advisory lock) to avoid a TOCTOU where two concurrent
    // requests both pass the check and insert a second ACTIVE buyer.
    if (input.personType === 'BUYER') {
      const buyer = await personRepository.createBuyerIfNoneTx({
        processId: input.processId,
        personName: input.personName,
        address: input.address ?? null,
        mobileNumber: input.mobileNumber,
        alternateMobile: input.alternateMobile,
        personType: input.personType,
        idImageName: relocatedKey,
        idCategory,
      });
      if (!buyer) {
        throw new AppError(
          'This process already has an active buyer. Use "Change buyer" to replace them.',
          StatusCodes.UNPROCESSABLE_ENTITY,
          4064,
        );
      }
      return buyer;
    }
    return await personRepository.createPerson({
      processId: input.processId,
      personName: input.personName,
      address: input.address ?? null,
      mobileNumber: input.mobileNumber,
      alternateMobile: input.alternateMobile,
      personType: input.personType,
      idImageName: relocatedKey,
      idCategory,
    });
  } catch (err) {
    // Roll the ID-photo move back to its flat key so a retry finds the bytes if the write failed.
    if (relocatedKey && originalKey && relocatedKey !== originalKey) {
      await uploadService.tryMove(relocatedKey, originalKey);
    }
    throw err;
  }
}

/**
 * Replaces the process's active buyer: cancels the current buyer (kept for history with their ID
 * photo) and creates a new ACTIVE buyer, optionally attaching a new ID photo linked to them. Atomic.
 *
 * @param dealerId - Resolved dealer scope.
 * @param processId - Vehicle process UUID.
 * @param input - New buyer fields + optional flat upload key of the new buyer's ID photo.
 */
export async function changeBuyer(
  dealerId: string,
  processId: string,
  input: ChangeBuyerInput,
): Promise<Person> {
  await assertProcessOwnedByDealer(processId, dealerId);

  const originalKey = input.buyerIdImageName?.trim() || null;
  let relocatedKey: string | null = null;
  if (originalKey) {
    // Reject foldered/foreign/traversal keys before relocate — a key with a '/' would otherwise be
    // treated as already-scoped and stored verbatim (could reference another process's file). 4008.
    assertSafeFileKey(originalKey);
    const registrationNumber =
      await vehicleProcessRepository.findVehicleRegistrationForProcess(processId);
    relocatedKey = await uploadService.relocateToProcessFolder(
      originalKey,
      registrationNumber,
      processId,
    );
  }

  try {
    return await personRepository.changeBuyerTx({
      processId,
      newBuyer: {
        personName: input.personName,
        address: input.address ?? null,
        mobileNumber: input.mobileNumber,
        alternateMobile: input.alternateMobile,
      },
      buyerIdImageName: relocatedKey,
    });
  } catch (err) {
    // Roll the ID-photo move back to its flat key so a retry finds the bytes if the write failed.
    if (relocatedKey && originalKey && relocatedKey !== originalKey) {
      await uploadService.tryMove(relocatedKey, originalKey);
    }
    throw err;
  }
}

/**
 * Lists all persons for a vehicle process (dealer-scoped).
 *
 * @param dealerId - Resolved dealer from JWT / admin query.
 * @param processId - Vehicle process UUID.
 */
export async function listPersonsByProcess(
  dealerId: string,
  processId: string,
  publicOrigin?: string,
): Promise<PersonDetailDto[]> {
  await assertProcessOwnedByDealer(processId, dealerId);
  const persons = await personRepository.listPersonsByProcessId(processId);
  return persons.map((p) => ({
    personId: p.personId,
    personName: p.personName,
    address: p.address,
    mobileNumber: p.mobileNumber,
    alternateMobile: p.alternateMobile,
    personType: p.personType,
    status: p.status,
    createdAt: p.createdAt,
    cancelledAt: p.cancelledAt,
    cancelKind: p.cancelKind,
    cancelReason: p.cancelReason,
    cancelledSalePrice: p.cancelledSalePrice ? p.cancelledSalePrice.toNumber() : null,
    idPhotos: p.uploadPhotos.map((ph) => ({
      processUploadPhotoId: ph.processUploadPhotoId,
      category: ph.category,
      imageName: ph.imageName,
      photoUrl: resolvePhotoUrl(ph.imageName, publicOrigin),
    })),
  }));
}

/**
 * Returns a single person if its process belongs to the dealer.
 *
 * @param dealerId - Resolved dealer scope.
 * @param personId - Person UUID.
 */
export async function getPersonById(dealerId: string, personId: string): Promise<Person> {
  return getPersonForDealerOrThrow(personId, dealerId);
}

/**
 * Updates a person (dealer-scoped via parent process).
 *
 * @param dealerId - Resolved dealer scope.
 * @param personId - Person UUID.
 * @param input - Replacement field values.
 */
export async function updatePerson(
  dealerId: string,
  personId: string,
  input: UpdatePersonInput,
): Promise<Person> {
  const person = await getPersonForDealerOrThrow(personId, dealerId);

  const originalKey = input.idImageName?.trim() || null;
  // No new ID photo → plain scalar update (leaves any existing linked ID untouched).
  if (!originalKey) {
    return personRepository.updatePerson(personId, {
      personName: input.personName,
      address: input.address ?? null,
      mobileNumber: input.mobileNumber,
      alternateMobile: input.alternateMobile,
      personType: input.personType,
    });
  }

  const relocatedKey = await relocateIdPhoto(person.processId, originalKey);
  try {
    return await personRepository.updatePersonWithIdPhoto(personId, {
      personName: input.personName,
      address: input.address ?? null,
      mobileNumber: input.mobileNumber,
      alternateMobile: input.alternateMobile,
      personType: input.personType,
      processId: person.processId,
      idImageName: relocatedKey as string,
      idCategory: idCategoryFor(input.personType),
    });
  } catch (err) {
    if (relocatedKey && relocatedKey !== originalKey) {
      await uploadService.tryMove(relocatedKey, originalKey);
    }
    throw err;
  }
}

/**
 * Deletes a person (dealer-scoped via parent process).
 *
 * @param dealerId - Resolved dealer scope.
 * @param personId - Person UUID.
 */
export async function deletePerson(dealerId: string, personId: string): Promise<void> {
  await getPersonForDealerOrThrow(personId, dealerId);
  await personRepository.deletePerson(personId);
}

/**
 * Revokes the process's active buyer and reopens the process. The buyer is kept in the history
 * (CANCELLED, with the date, the optional reason and the sale price at the time, and their ID docs);
 * the process goes back to OPEN with no sold date and the sale cleared (price, payment mode, due
 * date, finance) — the purchase side is untouched. Runs under the process row lock that payments use,
 * so no payment can be recorded half-way.
 *
 * @param dealerId - Resolved dealer scope.
 * @param processId - Vehicle process UUID.
 * @param reason - Why the buyer was revoked (optional).
 * @throws AppError 4116 money was received from the buyer or their bank (void those payments first);
 *   4118 the process has no active buyer; 4113 another OPEN process exists for the vehicle.
 */
export async function revokeBuyer(
  dealerId: string,
  processId: string,
  reason?: string | null,
): Promise<void> {
  await assertProcessOwnedByDealer(processId, dealerId);
  const process = await vehicleProcessRepository.findVehicleProcessById(processId);
  if (!process) {
    throw new AppError('Vehicle process not found', StatusCodes.NOT_FOUND, 4050);
  }
  // Reopening must keep "at most one OPEN process per vehicle" for real dealers (as setting the status).
  if (process.status !== null && process.vehicleId) {
    const dealer = await dealerRepository.findDealerById(dealerId);
    if (!dealer?.isPlaceholder) {
      const open = await vehicleProcessRepository.findOpenProcessForVehicle(
        dealerId,
        process.vehicleId,
        processId,
      );
      if (open) {
        throw new AppError(
          'Another open process exists for this vehicle — set its status first, then revoke the buyer.',
          StatusCodes.CONFLICT,
          4113,
        );
      }
    }
  }

  await paymentRepository.withLockedProcesses([processId], async (tx) => {
    const sums =
      (await paymentRepository.sumActivePaymentsByProcess([processId], tx)).get(processId) ??
      paymentRepository.emptyPartySums();
    if (sums.BUYER.gt(0) || sums.BANK.gt(0)) {
      throw new AppError(
        'Money was received from this buyer or their bank. Void those payments on the Payments tab first.',
        StatusCodes.CONFLICT,
        4116,
      );
    }
    const locked = await paymentRepository.findProcessForPayments(processId, tx);
    const revoked = await personRepository.revokeActiveBuyerOnTx(tx, {
      processId,
      reason: reason?.trim() || null,
      cancelledSalePrice: locked?.salePrice ?? null,
    });
    if (!revoked) {
      throw new AppError('This vehicle has no buyer to revoke.', StatusCodes.CONFLICT, 4118);
    }
    await vehicleProcessRepository.reopenAfterBuyerRevokeOnTx(tx, processId);
  });
}
