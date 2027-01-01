import { prisma } from '../config/prisma';
import type { User } from '@prisma/client';

/**
 * Data required to create a new user. Maps to User table columns (excluding auto-generated).
 */
export interface CreateUserData {
  emailId: string;
  password: string;
  userName: string;
  mobileNo: string;
  gender: string | null;
  /** Optional verified flag; omitted preserves the schema default (`false`). */
  emailVerified?: boolean;
}

/**
 * User including passkeys relation. Used for WebAuthn flows.
 */
export type UserWithPasskeys = User & {
  passkeys: Array<{
    id: string;
    credentialId: string;
    transports: string | null;
  }>;
};

/**
 * Creates a new user in the database.
 */
export async function createUser(data: CreateUserData): Promise<User> {
  return prisma.user.create({
    data: {
      emailId: data.emailId,
      password: data.password,
      userName: data.userName,
      mobileNo: data.mobileNo,
      gender: data.gender,
      emailVerified: data.emailVerified,
    },
  });
}

/**
 * Finds a user by email (emailId). Returns null if not found.
 */
export async function findUserByEmail(email: string): Promise<User | null> {
  return prisma.user.findUnique({
    where: { emailId: email },
  });
}

/**
 * Deletes a user (cascades their dealer/agent link rows). Used to discard an abandoned, unverified
 * self-registration so the same email can be re-registered.
 *
 * @param userId - Primary key.
 */
export async function deleteUser(userId: string): Promise<User> {
  return prisma.user.delete({ where: { userId } });
}

/**
 * Names of the given users, keyed by user id (unknown ids are left out). Used to show who recorded a
 * payment without loading whole user rows.
 *
 * @param userIds - User UUIDs (duplicates are fine).
 */
export async function findUserNamesByIds(userIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { userId: { in: ids } },
    select: { userId: true, userName: true },
  });
  return new Map(users.map((u) => [u.userId, u.userName]));
}

/**
 * Finds a user by ID. Returns null if not found.
 */
export async function findUserById(userId: string): Promise<User | null> {
  return prisma.user.findUnique({
    where: { userId },
  });
}

/**
 * Finds a user by ID including their passkeys. Used for passkey registration options.
 */
export async function findUserByIdWithPasskeys(userId: string): Promise<UserWithPasskeys | null> {
  return prisma.user.findUnique({
    where: { userId },
    include: { passkeys: true },
  }) as Promise<UserWithPasskeys | null>;
}

/**
 * Finds a user by email including their passkeys. Used for passkey login options.
 */
export async function findUserByEmailWithPasskeys(email: string): Promise<UserWithPasskeys | null> {
  return prisma.user.findUnique({
    where: { emailId: email },
    include: { passkeys: true },
  }) as Promise<UserWithPasskeys | null>;
}

/**
 * Finds a user by email, ignoring upper/lower case (so a new email cannot differ from a taken one
 * only in case).
 *
 * @param email - Email address.
 */
export async function findUserByEmailIgnoringCase(email: string): Promise<User | null> {
  return prisma.user.findFirst({
    where: { emailId: { equals: email.trim(), mode: 'insensitive' } },
  });
}

/**
 * Sets a user's sign-in email after they confirmed the new address with a code.
 *
 * @param userId - User id.
 * @param emailId - The new, checked email.
 */
export async function updateUserEmail(userId: string, emailId: string): Promise<User> {
  return prisma.user.update({
    where: { userId },
    data: { emailId, emailVerified: true },
  });
}

/**
 * Fields a signed-in user may change on their own account with PATCH /auth/me (the email changes
 * only through the email-change code, {@link updateUserEmail}).
 */
export interface UpdateUserProfileData {
  userName?: string;
  mobileNo?: string;
}

/**
 * Updates the user's own name and/or mobile number.
 *
 * @param userId - User id.
 * @param data - Fields to change (absent = unchanged).
 */
export async function updateUserProfile(
  userId: string,
  data: UpdateUserProfileData,
): Promise<User> {
  return prisma.user.update({
    where: { userId },
    data,
  });
}

/** What `authenticate` needs to know about a user on every request. */
export interface UserSessionState {
  /** `User.tokenVersion`: a token with an older `tv` claim is no longer valid. */
  tokenVersion: number;
  /** False when the user's firm login (dealer employee or agent staff) has its access turned off. */
  memberActive: boolean;
}

/**
 * Reads the user's session version and whether their firm login's access is on; `null` when the
 * user doesn't exist. Used by `authenticate` on every request (through a short-lived cache) and,
 * read fresh, by sign-in and token refresh.
 *
 * @param userId - User id.
 */
export async function findUserSessionState(userId: string): Promise<UserSessionState | null> {
  const row = await prisma.user.findUnique({
    where: { userId },
    select: {
      tokenVersion: true,
      dealerWiseUsers: { select: { isActive: true } },
      agentWiseUsers: { select: { isActive: true } },
    },
  });
  if (!row) return null;
  const links = [...row.dealerWiseUsers, ...row.agentWiseUsers];
  return { tokenVersion: row.tokenVersion, memberActive: links.every((link) => link.isActive) };
}

/**
 * Finds the users whose stored mobile number is this 10-digit number. Stored numbers are compared
 * with their spaces, dashes and `+` removed, and a leading `91` or `0` is allowed, so older
 * numbers saved as `+91 98765 43210` still match.
 *
 * @param mobile10 - A 10-digit mobile number (see `normalizeMobile`).
 * @param limit - The most users to return.
 */
export async function findUsersByMobile(mobile10: string, limit = 5): Promise<User[]> {
  const rows = await prisma.$queryRaw<Array<{ user_id: string }>>`
    SELECT "user_id" FROM "users"
    WHERE regexp_replace("mobile_no", '[^0-9]', '', 'g') IN (${mobile10}, ${'91' + mobile10}, ${'0' + mobile10})
    ORDER BY "creation_date" ASC
    LIMIT ${limit}`;
  if (rows.length === 0) return [];
  return prisma.user.findMany({
    where: { userId: { in: rows.map((r) => r.user_id) } },
    orderBy: { creationDate: 'asc' },
  });
}

/**
 * Sets a new password hash AND bumps the session version in one update, which ends every session
 * issued before (all devices). Returns the updated user (with the new `tokenVersion`).
 *
 * @param userId - User id.
 * @param hashedPassword - Bcrypt hash of the new password.
 */
export async function updateUserPasswordAndEndSessions(
  userId: string,
  hashedPassword: string,
): Promise<User> {
  return prisma.user.update({
    where: { userId },
    data: { password: hashedPassword, tokenVersion: { increment: 1 } },
  });
}

/**
 * Sets email verified flag.
 *
 * @param userId - User id.
 * @param emailVerified - New value.
 */
export async function setUserEmailVerified(userId: string, emailVerified: boolean): Promise<User> {
  return prisma.user.update({
    where: { userId },
    data: { emailVerified },
  });
}
