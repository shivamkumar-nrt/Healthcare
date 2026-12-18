export type PhoneCurrency = "INR" | "USD";

function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

function formatIndianNationalNumber(value: string): string {
  if (!value) {
    return "";
  }

  if (value.length <= 5) {
    return value;
  }

  return `${value.slice(0, 5)} ${value.slice(5, 10)}`.trim();
}

export function getPhoneCurrency(currency?: string | null): PhoneCurrency {
  void currency;
  return "INR";
}

const INDIAN_MOBILE_DIGITS = 10;

/**
 * Splits what was typed or pasted into the country code (if it is really
 * there) and the national digits — every national digit, uncapped, so the
 * caller can tell a number that has grown past ten digits.
 *
 * "91" is the country code only when it is written as one ("+91 …") or the
 * whole thing is exactly a pasted 91 + ten-digit number. A ten-digit mobile
 * that merely starts with 91 (91234 56789) is a national number, and an
 * eleventh keystroke on it is an extra digit, not a country code appearing.
 * A leading 0 on an eleven-digit number is the trunk prefix (098765 43210).
 */
function splitIndianPhone(value: string): {
  hasCountryCode: boolean;
  national: string;
} {
  const digits = onlyDigits(value);
  if (value.trim().startsWith("+91")) {
    return { hasCountryCode: true, national: digits.slice(2) };
  }
  if (digits.length === INDIAN_MOBILE_DIGITS + 2 && digits.startsWith("91")) {
    return { hasCountryCode: true, national: digits.slice(2) };
  }
  if (digits.length === INDIAN_MOBILE_DIGITS + 1 && digits.startsWith("0")) {
    return { hasCountryCode: false, national: digits.slice(1) };
  }
  return { hasCountryCode: false, national: digits };
}

/**
 * Formats a phone field as it is typed: at most ten national digits, the
 * country code kept separate.
 *
 * Extra digits are dropped from the end, never the start. The old rule kept
 * the LAST ten digits of anything longer, so an eleventh keystroke pushed the
 * first digit out and every digit shifted along — the number on screen was
 * silently a different number.
 *
 * Pass the field's current value as `previous` from an onChange handler and a
 * keystroke that would take the number past ten digits is ignored outright,
 * wherever the caret is, so no digit already entered is replaced.
 */
export function formatPhoneForInput(
  value: string | null | undefined,
  currency?: string | null,
  previous?: string | null,
): string {
  void currency;
  const raw = value ?? "";
  if (!onlyDigits(raw)) {
    return "";
  }

  const { hasCountryCode, national } = splitIndianPhone(raw);
  if (national.length > INDIAN_MOBILE_DIGITS && previous != null) {
    return formatPhoneForInput(previous, currency);
  }

  const formatted = formatIndianNationalNumber(
    national.slice(0, INDIAN_MOBILE_DIGITS),
  );
  return hasCountryCode ? `+91 ${formatted}`.trim() : formatted;
}

export function normalizePhoneForApi(
  value: string | null | undefined,
  currency?: string | null,
): string {
  void currency;
  const digits = onlyDigits(value ?? "");
  if (!digits) {
    return "";
  }

  if (digits.length === 10) {
    return `+91${digits}`;
  }

  if (digits.startsWith("91") && digits.length >= 12) {
    return `+${digits.slice(0, 12)}`;
  }

  return `+91${digits.slice(-10)}`;
}

export function normalizeOptionalPhoneForApi(
  value: string | null | undefined,
  currency?: string | null,
): string | undefined {
  const normalized = normalizePhoneForApi(value, currency);
  return normalized || undefined;
}

export function formatPhoneForDisplay(
  value: string | null | undefined,
  currency?: string | null,
): string {
  void currency;
  const normalized = normalizePhoneForApi(value, currency);
  if (!normalized) {
    return "";
  }

  const digits = onlyDigits(normalized);
  return `+91 ${formatIndianNationalNumber(digits.slice(-10))}`;
}

export function isPhoneValidForCurrency(
  value: string | null | undefined,
  currency?: string | null,
): boolean {
  void currency;
  const digits = onlyDigits(value ?? "");
  if (!digits) {
    return false;
  }

  return (
    digits.length === 10 || (digits.startsWith("91") && digits.length === 12)
  );
}

/**
 * A real Indian mobile: starts 6-9. Used for patient registration, where the
 * digit count alone let `00000 00000` through.
 */
export function isIndianMobileNumber(value: string | null | undefined): boolean {
  const digits = onlyDigits(value ?? "");
  const national =
    digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(national);
}

/**
 * A `wa.me` link for this number, with the message prefilled.
 *
 * Lives here rather than beside the other WhatsApp code because it is a phone
 * format — reusing `normalizePhoneForApi` is what keeps it from drifting from
 * the shape the rest of the app stores and validates. `wa.me` wants bare
 * digits, so only the leading `+` is stripped.
 *
 * Returns `null` rather than a broken link when there is no usable number, so
 * callers disable the control instead of opening WhatsApp on nothing.
 */
export function buildWhatsAppShareHref(
  phone: string | null | undefined,
  message?: string | null,
): string | null {
  if (!isPhoneValidForCurrency(phone)) {
    return null;
  }

  const digits = normalizePhoneForApi(phone).replace(/^\+/, "");
  if (!digits) {
    return null;
  }

  const text = (message ?? "").trim();
  return text
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${digits}`;
}

export function isOptionalPhoneValidForCurrency(
  value: string | null | undefined,
  currency?: string | null,
): boolean {
  if (!String(value ?? "").trim()) {
    return true;
  }

  return isPhoneValidForCurrency(value, currency);
}
