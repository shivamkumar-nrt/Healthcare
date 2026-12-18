/**
 * The catalogue the counter keeps a copy of, so a bill can still be raised
 * when the network is not there (§14.2).
 *
 * The offline *queue* already existed and was the harder half: bills are
 * written locally and replayed, and invoice numbers stay the server's to issue
 * so the statutory series never gets a hole. What it could not survive was a
 * page reload — the medicine list lived in memory, so a refresh during an
 * outage left the counter with a queue it could not add anything to.
 *
 * Three decisions, all following from what an outage actually looks like at a
 * counter:
 *
 *  - **A snapshot, never a source of truth.** Every cached row carries the
 *    moment it was taken, and the UI says how old it is. Prices and stock
 *    move; a cache that presents itself as current is worse than no cache,
 *    because the operator stops checking.
 *  - **Stock counts are cached but marked stale on read.** They were true
 *    when taken and are the best guess available; the checkout still
 *    re-resolves batches server-side when it syncs, so a stale count cannot
 *    dispense stock that is not there.
 *  - **Bounded and pruned.** A catalogue of ten thousand items would blow the
 *    ~5MB `localStorage` budget and take the queue down with it — and losing
 *    queued bills to save a cached price list is the wrong trade in every
 *    direction.
 */

export interface CachedMedicine {
  id: string;
  code: string;
  name: string;
  strength: string | null;
  genericName: string | null;
  sellingPrice: number;
  gstPercent: number;
  stockQty: number;
  prescriptionRequired: boolean;
  schedule: string | null;
  salesUnitLabel: string | null;
}

export interface CatalogueSnapshot {
  takenAt: string;
  medicines: CachedMedicine[];
}

/**
 * How many items are worth keeping.
 *
 * A busy retail pharmacy runs about 2,000 live SKUs; 3,000 covers that with
 * room and still fits the storage budget alongside a full bill queue.
 */
export const MAX_CACHED_MEDICINES = 3000;

/**
 * When a snapshot stops being worth trusting without saying so loudly.
 *
 * Twelve hours, which is roughly one trading day: a cache taken this morning
 * is fine for this afternoon, and one from last week is a price list nobody
 * should be reading off.
 */
export const CATALOGUE_STALE_AFTER_HOURS = 12;

export const CATALOGUE_STORAGE_KEY = "klinivate.pharmacy.catalogue.v1";

/** Trim to the cache budget, keeping the items a counter reaches for. */
export function trimCatalogue(
  medicines: readonly CachedMedicine[],
): CachedMedicine[] {
  if (medicines.length <= MAX_CACHED_MEDICINES) {
    return [...medicines];
  }
  // In-stock items first. Cached rows for things the shelf does not have
  // cannot be sold offline anyway, so they are the first to go.
  return [...medicines]
    .sort((a, b) => Number(b.stockQty > 0) - Number(a.stockQty > 0))
    .slice(0, MAX_CACHED_MEDICINES);
}

export function buildSnapshot(
  medicines: readonly CachedMedicine[],
  takenAt: string,
): CatalogueSnapshot {
  return { takenAt, medicines: trimCatalogue(medicines) };
}

/**
 * How old a snapshot is, in whole hours.
 *
 * Returns null for a snapshot with no readable timestamp — which is treated as
 * unusable rather than as fresh, because an undated price list is the one a
 * counter should not be quoting from.
 */
export function snapshotAgeHours(
  snapshot: CatalogueSnapshot | null,
  now: number,
): number | null {
  const takenAt = Date.parse(String(snapshot?.takenAt ?? ""));
  if (!snapshot || Number.isNaN(takenAt)) {
    return null;
  }
  return Math.max(0, Math.floor((now - takenAt) / 3_600_000));
}

export function isSnapshotStale(
  snapshot: CatalogueSnapshot | null,
  now: number,
): boolean {
  const age = snapshotAgeHours(snapshot, now);
  return age === null || age >= CATALOGUE_STALE_AFTER_HOURS;
}

/** "taken 3 hours ago", in the words a counter would use. */
export function describeSnapshotAge(
  snapshot: CatalogueSnapshot | null,
  now: number,
): string {
  const age = snapshotAgeHours(snapshot, now);
  if (age === null) {
    return "no offline copy";
  }
  if (age < 1) {
    return "offline copy from the last hour";
  }
  if (age < 24) {
    return `offline copy taken ${age} hour${age === 1 ? "" : "s"} ago`;
  }
  const days = Math.floor(age / 24);
  return `offline copy taken ${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * Read the snapshot back.
 *
 * Every failure path returns null rather than throwing: a private window, a
 * cleared store, a half-written value from a tab that was closed mid-save. The
 * counter is already having a bad day if it is reading this at all, and a
 * thrown exception here would take the till down with the network.
 */
export function readSnapshot(
  storage: Pick<Storage, "getItem"> | null | undefined,
): CatalogueSnapshot | null {
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(CATALOGUE_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as CatalogueSnapshot;
    if (!parsed || !Array.isArray(parsed.medicines)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Write the snapshot, and give up quietly if there is no room.
 *
 * A failed catalogue write must never surface as an error, because the thing
 * sharing this storage is the queue of bills that have not reached the server
 * yet. Losing a cached price list is an inconvenience; losing a queued bill is
 * money and a patient's paperwork.
 */
export function writeSnapshot(
  storage: Pick<Storage, "setItem" | "removeItem"> | null | undefined,
  snapshot: CatalogueSnapshot,
): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.setItem(CATALOGUE_STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    // Out of room. Drop the cache rather than leaving a truncated one behind,
    // and let the counter run online-only.
    try {
      storage.removeItem(CATALOGUE_STORAGE_KEY);
    } catch {
      // Nothing further to try.
    }
    return false;
  }
}
