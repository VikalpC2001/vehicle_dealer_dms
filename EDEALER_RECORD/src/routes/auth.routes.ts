import { Router } from 'express';
import { asyncHandler } from '../utils/async-handler';
import { validate } from '../middlewares/validate.middleware';
import { authenticate, authenticatePasswordReset } from '../middlewares/auth.middleware';
import {
  register,
  login,
  me,
  sessionCheck,
  updateMe,
  requestEmailChangeCode,
  verifyEmailChange,
  changePassword,
  refreshAccessToken,
  verifyOtp,
  resendOtp,
  forgotPassword,
  resetPassword,
  passkeyRegisterOptions,
  passkeyRegisterVerify,
  passkeyLoginOptions,
  passkeyLoginVerify,
} from '../controllers/auth.controller';
import {
  registerBodySchema,
  loginBodySchema,
  refreshBodySchema,
  verifyOtpBodySchema,
  resendOtpBodySchema,
  forgotPasswordBodySchema,
  resetPasswordBodySchema,
  updateMeBodySchema,
  emailChangeCodeBodySchema,
  emailChangeVerifyBodySchema,
  changePasswordBodySchema,
  passkeyRegisterOptionsBodySchema,
  passkeyRegisterVerifyBodySchema,
  passkeyLoginOptionsBodySchema,
  passkeyLoginVerifyBodySchema,
} from '../validations/auth.validation';

const router = Router();

/** Password registration */
router.post(
  '/register',
  validate(registerBodySchema),
  asyncHandler(register),
);

/** Password login */
router.post(
  '/login',
  validate(loginBodySchema),
  asyncHandler(login),
);

/** Current user with fresh approval state (pending screen polls this). Allowed even when unapproved. */
router.get('/me', authenticate, asyncHandler(me));

/**
 * Heartbeat: an open screen asks every few seconds whether its session still works. `authenticate`
 * does all the checks (password changed 401/4014, access turned off 403/4023, firm paused 403/4022).
 */
router.get('/session', authenticate, asyncHandler(sessionCheck));

/** The signed-in user edits their own name / mobile number (the email changes with a code, below). */
router.patch('/me', authenticate, validate(updateMeBodySchema), asyncHandler(updateMe));

/**
 * The signed-in user changes their sign-in email: a code goes to the new address, and the email
 * changes only when that code comes back.
 */
router.post(
  '/me/email/code',
  authenticate,
  validate(emailChangeCodeBodySchema),
  asyncHandler(requestEmailChangeCode),
);
router.post(
  '/me/email/verify',
  authenticate,
  validate(emailChangeVerifyBodySchema),
  asyncHandler(verifyEmailChange),
);

/** The signed-in user changes their password (current password required). */
router.post(
  '/change-password',
  authenticate,
  validate(changePasswordBodySchema),
  asyncHandler(changePassword),
);

/** Refresh: exchange a valid refresh token for a new access token (+ rotated refresh token) */
router.post(
  '/refresh',
  validate(refreshBodySchema),
  asyncHandler(refreshAccessToken),
);

/** Email OTP verification & password reset (no auth) */
router.post(
  '/verify-otp',
  validate(verifyOtpBodySchema),
  asyncHandler(verifyOtp),
);

router.post(
  '/resend-otp',
  validate(resendOtpBodySchema),
  asyncHandler(resendOtp),
);

router.post(
  '/forgot-password',
  validate(forgotPasswordBodySchema),
  asyncHandler(forgotPassword),
);

router.post(
  '/reset-password',
  authenticatePasswordReset,
  validate(resetPasswordBodySchema),
  asyncHandler(resetPassword),
);

/** Passkey registration (requires prior auth) */
router.post(
  '/passkey/register/options',
  authenticate,
  validate(passkeyRegisterOptionsBodySchema),
  asyncHandler(passkeyRegisterOptions),
);

router.post(
  '/passkey/register/verify',
  authenticate,
  validate(passkeyRegisterVerifyBodySchema),
  asyncHandler(passkeyRegisterVerify),
);

/** Passkey login (no prior auth) */
router.post(
  '/passkey/login/options',
  validate(passkeyLoginOptionsBodySchema),
  asyncHandler(passkeyLoginOptions),
);

router.post(
  '/passkey/login/verify',
  validate(passkeyLoginVerifyBodySchema),
  asyncHandler(passkeyLoginVerify),
);

export default router;
