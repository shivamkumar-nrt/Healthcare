import type { PharmacyMedicine } from "@/services/pharmacy.service";

/**
 * Finding an item at the counter.
 *
 * The counter used to hold one page of the catalogue in memory and filter that
 * array. On a clinic with more than a hundred SKUs the rest of the catalogue
 * was unreachable — and unreachable *silently*, because an item that is not in
 * the array looks exactly like an item that does not exist. §14.1 asks for
 * search "by brand, salt or short-code", so the short-code and the salt are
 * matched here too; neither was before.
 *
 * The pieces are pure so the matching rules can be tested without a browser,
 * and so the component is left holding only the debounce and the request.
 */

/** Below this, a query matches too much to be worth a round trip. */
export const COUNTER_SEARCH_MIN_CHARS = 2;

/** Long enough to swallow a fast typist's next keystroke, short enough not to feel laggy. */
export const COUNTER_SEARCH_DEBOUNCE_MS = 250;

/** One page is plenty on screen; the server ranks, we do not re-rank. */
export const COUNTER_SEARCH_LIMIT = 50;

/** The fields a pharmacist actually types at the counter. */
type SearchableMedicine = Pick<
  PharmacyMedicine,
  | "name"
  | "genericName"
  | "composition"
  | "code"
  | "barcode"
  | "batchNo"
  | "manufacturer"
>;

const normalise = (value: string | null | undefined): string =>
  String(value ?? "")
    .trim()
    .toLowerCase();

/**
 * Does this medicine answer to what was typed?
 *
 * Used for the locally-held rows so results appear on the first keystroke
 * rather than after the round trip. The server applies its own — broader —
 * rule; this one only has to avoid hiding something the server would return.
 */
export function matchesMedicineQuery(
  medicine: SearchableMedicine,
  query: string,
): boolean {
  const q = normalise(query);
  if (!q) {
    return true;
  }

  return [
    medicine.name,
    medicine.genericName,
    medicine.composition,
    medicine.code,
    medicine.barcode,
    medicine.batchNo,
    medicine.manufacturer,
  ].some((field) => normalise(field).includes(q));
}

/**
 * Fold freshly-fetched rows into the catalogue the counter already holds.
 *
 * Incoming rows win on conflict: they carry the newer stock figure, and a
 * stale quantity at a till is worse than a missing one. Order is preserved so
 * a list the pharmacist is looking at does not reshuffle under the cursor —
 * rows already present keep their position and genuinely new rows append.
 */
export function mergeMedicines(
  existing: readonly PharmacyMedicine[],
  incoming: readonly PharmacyMedicine[],
): PharmacyMedicine[] {
  if (incoming.length === 0) {
    return existing as PharmacyMedicine[];
  }

  const incomingById = new Map(incoming.map((item) => [item.id, item]));
  const merged = existing.map((item) => incomingById.get(item.id) ?? item);
  const known = new Set(existing.map((item) => item.id));

  for (const item of incoming) {
    if (!known.has(item.id)) {
      merged.push(item);
    }
  }

  return merged;
}

/**
 * What the product list shows for the current query.
 *
 * Local matches lead because they are on screen already; server rows that the
 * counter had not seen follow. Deduplicated by id, so an item held locally and
 * returned by the server appears once.
 */
export function buildCounterResults(input: {
  local: readonly PharmacyMedicine[];
  remote: readonly PharmacyMedicine[];
  query: string;
  category: string | null;
}): PharmacyMedicine[] {
  const query = input.query.trim();
  const active = input.local.filter((item) => item.isActive);

  const base = query
    ? mergeMedicines(
        active.filter((item) => matchesMedicineQuery(item, query)),
        input.remote.filter((item) => item.isActive),
      )
    : active;

  return input.category
    ? base.filter((item) => item.category === input.category)
    : base;
}
