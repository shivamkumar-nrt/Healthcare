/**
 * An Indian mobile number as the refill endpoints accept it: ten digits
 * starting 6-9, optionally after +91 or 91. Spaces and dashes are ignored.
 * Same rule as the backend's `Matches(/^(\+?91)?[6-9]\d{9}$/)`, so the form
 * says what is wrong before the server does.
 */
export function isIndianMobile(value: string): boolean {
  return /^(\+?91)?[6-9]\d{9}$/.test(value.replace(/[\s-]/g, ""));
}

/** The number as sent: spaces and dashes dropped. */
export function compactMobile(value: string): string {
  return value.replace(/[\s-]/g, "");
}
