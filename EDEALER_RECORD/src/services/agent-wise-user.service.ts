import { StatusCodes } from 'http-status-codes';
import * as agentWiseUserRepository from '../repositories/agent-wise-user.repository';
import type { AgentWiseUserWithUser } from '../repositories/agent-wise-user.repository';
import * as userRepository from '../repositories/user.repository';
import { assertMobileNotTaken, hashPassword } from './password-auth.service';
import { AppError } from '../utils/app-error';

export interface CreateAgentWiseUserWithUserInput {
  agentId: string;
  userName: string;
  emailId: string;
  mobileNo: string;
  password: string;
  /** Defaults true (admin-created logins skip OTP). Self-registration passes false → verify via OTP. */
  emailVerified?: boolean;
  /**
   * Make this login the agent firm's owner (full access, manages roles) — only when the agent has
   * no owner yet; otherwise it is created as staff. Staff logins leave this unset.
   */
  isOwner?: boolean;
}

/**
 * Ensures the agent exists.
 */
const assertAgentExists = async (agentId: string): Promise<void> => {
  const agent = await agentWiseUserRepository.findAgentById(agentId);
  if (!agent) {
    throw new AppError('Agent not found', StatusCodes.NOT_FOUND, 4044);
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
 * Returns an agent-wise user row or throws 404.
 */
export async function getAgentWiseUserById(awuId: string): Promise<AgentWiseUserWithUser> {
  const row = await agentWiseUserRepository.findAgentWiseUserById(awuId);
  if (!row) {
    throw new AppError('Agent user assignment not found', StatusCodes.NOT_FOUND, 4053);
  }
  return row;
}

/**
 * Creates a brand-new verified user and links them to the agent in one step.
 * Validates the agent, rejects a duplicate email (4091), hashes the password,
 * creates the user with `emailVerified = true`, then creates the agent link
 * (rejecting an already-linked user with 4106). The globally-unique `User.emailId`
 * also covers the cross-persona case (a dealer user reusing the email is rejected at 4091).
 *
 * @param input - Agent id plus the new user's profile and plain password.
 * @returns The created assignment row with nested safe `user` fields.
 */
export async function createAgentWiseUserWithUser(
  input: CreateAgentWiseUserWithUserInput,
): Promise<AgentWiseUserWithUser> {
  await assertAgentExists(input.agentId);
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
  const existingLink = await agentWiseUserRepository.findAgentWiseUserByUserId(user.userId);
  if (existingLink) {
    throw new AppError('This user is already linked to an agent', StatusCodes.CONFLICT, 4106);
  }
  const isOwner =
    Boolean(input.isOwner) && !(await agentWiseUserRepository.agentHasOwner(input.agentId));
  return agentWiseUserRepository.createAgentWiseUser({
    agentId: input.agentId,
    userId: user.userId,
    isOwner,
  });
}

/**
 * Lists assignments for an agent (no pagination).
 */
export async function listAgentWiseUsers(agentId: string): Promise<AgentWiseUserWithUser[]> {
  await assertAgentExists(agentId);
  return agentWiseUserRepository.listAgentWiseUsersByAgentId(agentId);
}

/**
 * Deletes an assignment by `awuId`. The firm owner's link and the caller's own link are refused.
 *
 * @param awuId - Assignment to delete.
 * @param actorUserId - The caller's user id (`req.user.sub`).
 * @throws AppError 403/4256 for the owner's link, 403/4260 for the caller's own link.
 */
export async function deleteAgentWiseUser(awuId: string, actorUserId: string): Promise<void> {
  const current = await getAgentWiseUserById(awuId);
  if (current.isOwner) throw ownerCannotBeRemoved();
  if (current.userId === actorUserId) {
    throw new AppError('You cannot remove yourself', StatusCodes.FORBIDDEN, 4260);
  }
  await agentWiseUserRepository.deleteAgentWiseUser(awuId);
}

/**
 * Returns the `agentId` for the user’s single assignment, or `null`.
 */
export async function getPrimaryAgentIdForUser(userId: string): Promise<string | null> {
  return agentWiseUserRepository.findFirstAgentIdByUserId(userId);
}
