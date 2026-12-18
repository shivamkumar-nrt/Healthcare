/**
 * Client checks for the sign-in screen, matching the backend's staff auth
 * DTOs (backend/src/modules/auth/dto/auth-dto.constants.ts). The server
 * validates again; these only stop a request that cannot succeed.
 */
export const MAX_EMAIL_LENGTH = 254;
export const MAX_PASSWORD_LENGTH = 128;
/** Seconds before another code may be requested, counted from a successful send. */
export const RESEND_COOLDOWN_SECONDS = 30;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_PATTERN = /^\d{6}$/;

/** The first problem with the credentials, or null when they can be sent. */
export function validateCredentials(email: string, password: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return 'Enter your work email.';
  if (trimmed.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(trimmed)) {
    return 'Enter a valid email address.';
  }
  if (!password) return 'Enter your password.';
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

/** One-time and authenticator codes are exactly six digits. */
export function isCompleteOtp(code: string): boolean {
  return OTP_PATTERN.test(code);
}
