import { StatusCodes } from 'http-status-codes';
import * as dealerRepository from '../repositories/dealer.repository';
import * as dealerWiseUserRepository from '../repositories/dealer-wise-user.repository';
import type { DealerWiseUserWithUser } from '../repositories/dealer-wise-user.repository';
import * as userRepository from '../repositories/user.repository';
import { assertMobileNotTaken, hashPassword } from './password-auth.service';
import { AppError } from '../utils/app-error';

export interface CreateDealerWiseUserWithUserInput {
  dealerId: string;
  userName: string;
  emailId: string;
  mobileNo: string;
  password: string;
  /** Defaults true (admin-created logins skip OTP). Self-registration passes false → verify via OTP. */
  emailVerified?: boolean;
  /**
   * Marks this link as the dealership OWNER (full access, manages roles). Only the registration flow
   * passes true; employees created through the normal endpoint stay false (read-only default).
   */
  isOwner?: boolean;
}

/**
 * Ensures the dealer exists.
 */
const assertDealerExists = async (dealerId: string): Promise<void> => {
  const dealer = await dealerRepository.findDealerById(dealerId);
  if (!dealer) {
    throw new AppError('Dealer not found', StatusCodes.NOT_FOUND, 4043);
  }
};

/** An owner's link is never removed: take away their owner access first (403/4256). */
const ownerCannotBeRemoved = (): AppError =>
  new AppError(
    'An owner cannot be removed. Take away their owner access first.',
    StatusCodes.FORBIDDEN,
    4256,
  );

/**
 * Returns a dealer-wise user row or throws 404.
 */
export async function getDealerWiseUserById(dwuId: string): Promise<DealerWiseUserWithUser> {
  const row = await dealerWiseUserRepository.findDealerWiseUserById(dwuId);
  if (!row) {
    throw new AppError('Dealer user assignment not found', StatusCodes.NOT_FOUND, 4053);
  }
  return row;
}

/**
 * Creates a brand-new verified user and links them to the dealer in one step.
 * Validates the dealer, rejects a duplicate email (4091), hashes the password,
 * creates the user with `emailVerified = true`, then creates the dealer link
 * (rejecting an already-linked user with 4106).
 *
 * @param input - Dealer id plus the new user's profile and plain password.
 * @returns The created assignment row with nested safe `user` fields.
 */
export async function createDealerWiseUserWithUser(
  input: CreateDealerWiseUserWithUserInput,
): Promise<DealerWiseUserWithUser> {
  await assertDealerExists(input.dealerId);
  const existingUser = await userRepository.findUserByEmail(input.emailId);
  if (existingUser) {
    throw new AppError('An account with this email already exists', StatusCodes.CONFLICT, 4091);
  }
  await assertMobileNotTaken(input.mobileNo);
  const hashedPassword = await hashPassword(input.password);
  const user = await userRepository.createUser({
    emailId: input.emailId,
    password: hashedPassword,
    userName: input.userName,
    mobileNo: input.mobileNo,
    gender: null,
    emailVerified: input.emailVerified ?? true,
  });
  const existingLink = await dealerWiseUserRepository.findDealerWiseUserByUserId(user.userId);
  if (existingLink) {
    throw new AppError('This user is already linked to a dealer', StatusCodes.CONFLICT, 4106);
  }
  return dealerWiseUserRepository.createDealerWiseUser({
    dealerId: input.dealerId,
    userId: user.userId,
    isOwner: input.isOwner ?? false,
  });
}

/**
 * Lists assignments for a dealer (no pagination).
 */
export async function listDealerWiseUsers(dealerId: string): Promise<DealerWiseUserWithUser[]> {
  await assertDealerExists(dealerId);
  return dealerWiseUserRepository.listDealerWiseUsersByDealerId(dealerId);
}

/**
 * Deletes an assignment by `dwuId`. The firm owner's link and the caller's own link are refused.
 *
 * @param dwuId - Assignment to delete.
 * @param actorUserId - The caller's user id (`req.user.sub`).
 * @throws AppError 403/4256 for the owner's link, 403/4260 for the caller's own link.
 */
export async function deleteDealerWiseUser(dwuId: string, actorUserId: string): Promise<void> {
  const current = await getDealerWiseUserById(dwuId);
  if (current.isOwner) throw ownerCannotBeRemoved();
  if (current.userId === actorUserId) {
    throw new AppError('You cannot remove yourself', StatusCodes.FORBIDDEN, 4260);
  }
  await dealerWiseUserRepository.deleteDealerWiseUser(dwuId);
}

/**
 * Returns the `dealerId` for the user’s single assignment, or `null`.
 */
export async function getPrimaryDealerIdForUser(userId: string): Promise<string | null> {
  return dealerWiseUserRepository.findFirstDealerIdByUserId(userId);
}

/**
 * Returns whether the user's dealer link is the dealership OWNER. False when the user is not linked
 * to a dealer (agents, unlinked signups, super-admins).
 */
export async function isDealerOwnerUser(userId: string): Promise<boolean> {
  const auth = await dealerWiseUserRepository.findDealerWiseUserAuthByUserId(userId);
  return auth?.isOwner ?? false;
}
