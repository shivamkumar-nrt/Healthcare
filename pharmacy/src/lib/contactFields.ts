/**
 * The checks a contact field gets before it is sent: a phone number, an email
 * address, a name. Each mirrors the API's own rule (`@IsIndiaPhoneNumber`,
 * `@IsEmail`, the name's `@Matches`), so the form says what the server would
 * refuse instead of a toast saying "could not save".
 */
import { isIndiaPhoneNumber } from './adminUserForm';

export { isIndiaPhoneNumber };

/** The most digits a phone field takes: 91 and a 10-digit number. */
export const PHONE_MAX_DIGITS = 12;

/** What a phone field keeps as it is typed: digits only, at most twelve. */
export function phoneDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, PHONE_MAX_DIGITS);
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmailAddress(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

/** A name that says something: two characters or more, one a letter or digit. */
export function isMeaningfulName(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length >= 2 && /[\p{L}\p{N}]/u.test(trimmed);
}

/** Blank is allowed (the field is optional); anything typed must be a number. */
export function phoneError(value: string, label = 'Phone'): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return isIndiaPhoneNumber(trimmed)
    ? null
    : `${label} must be a 10-digit mobile number, or 12 digits starting with 91.`;
}

/** Blank is allowed (the field is optional); anything typed must be an address. */
export function emailError(value: string, label = 'Email'): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return isEmailAddress(trimmed) ? null : `${label} must be a valid email address, like name@example.com.`;
}

/**
 * Which contact field an API refusal is about, sentence by sentence: "Supplier
 * email … is already used by …" goes under Email, a phone sentence under Phone.
 * A message about neither maps to nothing and stays a toast.
 */
export function contactErrorsFromServer(message: string): { email?: string; phone?: string } {
  const errors: { email?: string; phone?: string } = {};
  let current: 'email' | 'phone' | null = null;
  for (const sentence of message.split(/(?<=\.)\s+/)) {
    const lowered = sentence.toLowerCase();
    const field = lowered.includes('email') ? 'email' : lowered.includes('phone') ? 'phone' : null;
    if (field) {
      current = errors[field] === undefined ? field : null;
      if (current) errors[current] = sentence.trim();
    } else if (current) {
      // A name with a full stop in it ("Dr. Reddy's") split the sentence.
      errors[current] = `${errors[current]} ${sentence.trim()}`;
    }
  }
  return errors;
}
