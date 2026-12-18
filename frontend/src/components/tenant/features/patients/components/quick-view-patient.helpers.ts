/**
 * Text for the patient quick view's optional fields.
 *
 * A patient registered without an address or emergency contact showed ", , -"
 * under Address and "()" under Emergency Contact: the panel glued the parts
 * together with their punctuation whether or not there was anything to join.
 * These build the line from the parts that exist and say "—" when none do.
 */

export const EMPTY_FIELD = "—";

const clean = (value: string | null | undefined) =>
  typeof value === "string" ? value.trim() : "";

/** "12 MG Road, Pune, Maharashtra - 411001", from whichever parts are present. */
export function formatPatientAddress(parts: {
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
}): string {
  const place = [parts.address, parts.city, parts.state]
    .map(clean)
    .filter(Boolean)
    .join(", ");
  const pincode = clean(parts.pincode);
  if (place && pincode) return `${place} - ${pincode}`;
  return place || pincode || EMPTY_FIELD;
}

/** "Ramesh (Father)", "Ramesh", or "—"; never "()". */
export function formatEmergencyContact(
  name: string | null | undefined,
  relationship: string | null | undefined,
): string {
  const contact = clean(name);
  const relation = clean(relationship);
  if (contact && relation) return `${contact} (${relation})`;
  return contact || relation || EMPTY_FIELD;
}

/** A date of birth as "12 Dec 2012", or "—" when missing or unreadable. */
export function formatPatientDateOfBirth(value: string | null | undefined): string {
  const raw = clean(value);
  if (!raw) return EMPTY_FIELD;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  // A bare date is read from its parts, so it cannot slip a day west of UTC.
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(raw);
  if (Number.isNaN(date.getTime())) return EMPTY_FIELD;
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
