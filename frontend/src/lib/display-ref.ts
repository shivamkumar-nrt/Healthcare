/**
 * Database ids are UUIDs and must never be shown to people. These helpers sit
 * between a record and the screen: readable codes (INV-…, LAB-…, patient
 * numbers) pass through, anything UUID-shaped is dropped.
 */
const UUID_SOURCE =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const UUID_EXACT = new RegExp(`^${UUID_SOURCE}$`, "i");
const UUID_ANYWHERE = new RegExp(UUID_SOURCE, "gi");
/** Tags the backend writes into notes to link a record, e.g. `[source:procedure:<id>]`. */
const SOURCE_TAG = /\[source:[^\]]*\]/gi;

type RefValue = string | number | null | undefined;

export function isUuid(value: unknown): boolean {
  return typeof value === "string" && UUID_EXACT.test(value.trim());
}

/** The first candidate that is a readable reference, or null when there is none. */
export function displayRef(...candidates: RefValue[]): string | null {
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined) continue;
    const text = String(candidate).trim();
    if (text && !isUuid(text)) return text;
  }
  return null;
}

/** Joins the readable parts with " · ", leaving out hidden ids and blanks. */
export function joinRefs(parts: RefValue[], separator = " · "): string {
  return parts
    .map((part) => displayRef(part))
    .filter((part): part is string => part !== null)
    .join(separator);
}

/** Free text with internal source tags and stray UUIDs taken out. */
export function stripInternalRefs(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(SOURCE_TAG, "")
    .replace(UUID_ANYWHERE, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
