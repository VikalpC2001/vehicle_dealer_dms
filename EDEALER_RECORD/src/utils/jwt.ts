import jwt, { type SignOptions } from 'jsonwebtoken';
import { config } from '../config';
import type { JwtPayload } from '../types';

/**
 * Signs a JWT access token for the given payload (`purpose: ACCESS`).
 *
 * @param payload - The data to encode in the token.
 * @returns A signed JWT string.
 */
export const signAccessToken = (
  payload: Omit<JwtPayload, 'iat' | 'exp' | 'purpose'>,
): string => {
  const full: JwtPayload = { ...payload, purpose: 'ACCESS' };
  const options: SignOptions = { expiresIn: config.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'] };
  return jwt.sign(full, config.JWT_SECRET, options);
};

/**
 * Signs a short-lived JWT used only to authorize `POST /auth/reset-password` after OTP verification.
 *
 * @param payload - User claims (without `purpose`; it is set to `PASSWORD_RESET`).
 * @returns A signed JWT string.
 */
export const signPasswordResetToken = (
  payload: Omit<JwtPayload, 'iat' | 'exp' | 'purpose'>,
): string => {
  const full: JwtPayload = { ...payload, purpose: 'PASSWORD_RESET' };
  const options: SignOptions = {
    expiresIn: config.JWT_PASSWORD_RESET_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign(full, config.JWT_SECRET, options);
};

/**
 * Signs a JWT refresh token for the given subject.
 *
 * @param sub - The user ID to embed as the subject claim.
 * @param tokenVersion - The user's current session version (`User.tokenVersion`), as the `tv` claim.
 * @returns A signed JWT refresh token string.
 */
export const signRefreshToken = (sub: string, tokenVersion: number): string => {
  const options: SignOptions = { expiresIn: config.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'] };
  // `purpose: REFRESH` lets `authenticate` reject it as an access token and `/auth/refresh` accept only it.
  return jwt.sign({ sub, purpose: 'REFRESH', tv: tokenVersion }, config.JWT_SECRET, options);
};

/**
 * Verifies and decodes a JWT token.
 *
 * @param token - The JWT string to verify.
 * @returns The decoded `JwtPayload`.
 * @throws `JsonWebTokenError` if the token is invalid or expired.
 */
export const verifyToken = (token: string): JwtPayload => {
  return jwt.verify(token, config.JWT_SECRET) as JwtPayload;
};

/** Claims of a member-email token: who checked the email, and which email. */
export interface MemberEmailTokenPayload {
  /** The user who entered the code (the owner or super admin adding the member). */
  sub: string;
  /** The checked email (lower case). */
  email: string;
  purpose: 'MEMBER_EMAIL';
}

/** Minutes a checked email stays usable for adding the member. */
export const MEMBER_EMAIL_TOKEN_MINUTES = 30;

// Signed with its own key, so `authenticate` (which verifies with JWT_SECRET) can never take it as a
// login token, and a login token can never pass as one of these.
const memberEmailSecret = (): string => `${config.JWT_SECRET}:member-email`;

/**
 * Signs the short-lived proof that `sub` confirmed `email` with a code (adding a team member).
 *
 * @param sub - The user who entered the code.
 * @param email - The checked email (lower case).
 * @returns A signed token, valid for {@link MEMBER_EMAIL_TOKEN_MINUTES} minutes.
 */
export const signMemberEmailToken = (sub: string, email: string): string => {
  const payload: MemberEmailTokenPayload = { sub, email, purpose: 'MEMBER_EMAIL' };
  return jwt.sign(payload, memberEmailSecret(), { expiresIn: `${MEMBER_EMAIL_TOKEN_MINUTES}m` });
};

/**
 * Verifies a member-email token.
 *
 * @param token - The token from `POST /access/members/email-code/verify`.
 * @returns The claims, or `null` when the token is invalid, expired or not a member-email token.
 */
export const verifyMemberEmailToken = (token: string): MemberEmailTokenPayload | null => {
  try {
    const payload = jwt.verify(token, memberEmailSecret()) as Partial<MemberEmailTokenPayload>;
    if (payload.purpose !== 'MEMBER_EMAIL' || !payload.sub || !payload.email) return null;
    return { sub: payload.sub, email: payload.email, purpose: 'MEMBER_EMAIL' };
  } catch {
    return null;
  }
};
