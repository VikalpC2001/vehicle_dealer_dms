/**
 * Mobile numbers as login names. The app stores 10-digit Indian mobile numbers; people may type
 * them with spaces, dashes or a `+91` / `0` in front.
 */

/**
 * Turns what a person typed into the 10-digit number, or `null` when it is not a mobile number.
 * Spaces, dashes, dots and brackets are ignored; a leading `+91`, `91` (12 digits) or `0`
 * (11 digits) is dropped.
 *
 * @example normalizeMobile('+91 98765-43210') // '9876543210'
 * @param value - The typed text.
 */
export function normalizeMobile(value: string | null | undefined): string | null {
  if (!value) return null;
  let digits = value.trim().replace(/[\s\-.()]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^\d{10}$/.test(digits) ? digits : null;
}

/**
 * Whether a login name looks like an email (it has an `@`). Anything else is read as a mobile number.
 *
 * @param value - The typed login name.
 */
export function looksLikeEmail(value: string): boolean {
  return value.includes('@');
}
