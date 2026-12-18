/**
 * Shared logic for the "add several at once" dialogs on the Buildings, Floors
 * and Wards pages.
 *
 * Rows are saved one request at a time through the ordinary create endpoint, so
 * every row gets exactly the same validation, permission check and branch
 * scoping as a single add. A batch is therefore not all-or-nothing: rows that
 * save are dropped from the dialog and rows that fail stay behind with their
 * error, so the user fixes only what failed and presses Create again.
 */

/** Upper bound for one dialog — enough for a building's floors, small enough to review. */
export const MAX_BATCH_ROWS = 25;

export type BatchFailure = { index: number; message: string };

export type BatchResult = {
  createdCount: number;
  failures: BatchFailure[];
};

export async function createSequentially<T>(
  items: T[],
  create: (item: T) => Promise<unknown>,
): Promise<BatchResult> {
  let createdCount = 0;
  const failures: BatchFailure[] = [];
  for (let index = 0; index < items.length; index += 1) {
    try {
      await create(items[index]);
      createdCount += 1;
    } catch (error) {
      failures.push({
        index,
        message: error instanceof Error ? error.message : "Failed to save",
      });
    }
  }
  return { createdCount, failures };
}

/**
 * Indexes of rows whose key repeats an earlier row in the same batch.
 *
 * The backend would reject the second one anyway; catching it here means the
 * first one is not saved alone while the user is told about the clash.
 * Rows with an empty key are skipped — "required" is reported separately.
 */
export function findDuplicateRowIndexes<T>(
  items: T[],
  keyOf: (item: T) => string,
): number[] {
  const seen = new Set<string>();
  const duplicates: number[] = [];
  items.forEach((item, index) => {
    const key = keyOf(item).trim().toLowerCase();
    if (!key || key.endsWith("|")) return;
    if (seen.has(key)) {
      duplicates.push(index);
    } else {
      seen.add(key);
    }
  });
  return duplicates;
}

/**
 * The bed number that naturally follows `previous`:
 * "B3" → "B4", "101" → "102", "ICU-09" → "ICU-10" (zero padding kept),
 * "101-A" → "101-B". Anything else gives "" so the user types it.
 */
export function nextBedNumber(previous: string): string {
  const value = previous.trim();
  const digits = /^(.*?)(\d+)$/.exec(value);
  if (digits) {
    const [, prefix, number] = digits;
    const next = String(Number(number) + 1);
    return prefix + next.padStart(number.length, "0");
  }
  // A lone letter suffix only ("101-A", "12A", "A") — never the end of a word ("Window").
  const letter = /^(|.*[\d\s\-_/])([A-Ya-y])$/.exec(value);
  if (letter) {
    const [, prefix, char] = letter;
    return prefix + String.fromCharCode(char.charCodeAt(0) + 1);
  }
  return "";
}

/**
 * Next free bed number after `start`, skipping anything in `taken`
 * (compared case-insensitively). "" when no sequence can be inferred.
 */
export function nextFreeBedNumber(start: string, taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, (item) => item.trim().toLowerCase()));
  let candidate = nextBedNumber(start);
  for (let guard = 0; candidate && used.has(candidate.toLowerCase()) && guard < 500; guard += 1) {
    candidate = nextBedNumber(candidate);
  }
  return candidate && !used.has(candidate.toLowerCase()) ? candidate : "";
}

/** The highest existing bed number in a room, comparing embedded numbers naturally ("B10" > "B9"). */
export function lastBedNumber(existing: string[]): string {
  const sorted = [...existing].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
  );
  return sorted[sorted.length - 1] ?? "";
}

export function summarizeBatch(result: BatchResult, singular: string, plural: string): string {
  const { createdCount, failures } = result;
  const noun = (count: number) => (count === 1 ? singular : plural);
  if (failures.length === 0) {
    return `${createdCount} ${noun(createdCount)} created`;
  }
  if (createdCount === 0) {
    return `No ${plural} created — ${failures.length} ${failures.length === 1 ? "row needs" : "rows need"} attention`;
  }
  return `${createdCount} ${noun(createdCount)} created, ${failures.length} ${failures.length === 1 ? "row needs" : "rows need"} attention`;
}

/**
 * In-patients are admitted only to beds in a ward room: the ward gives the
 * daily bed charge and the nursing station, roster and infection reports work
 * by ward. A bed in a room with no ward (OPD, day care, recovery) is kept for
 * that room's own use, and the screens say so instead of leaving it to look
 * like a missing bed when IPD can't offer it.
 */
export const WARDLESS_ROOM_BED_NOTE =
  "This room is in no ward, so its beds are not offered for IPD admission. To admit patients here, edit the room and put it in a ward on its floor.";

export const WARDLESS_BED_TAG = "No ward · not for admission";

/** Whether a bed or room can take an IPD admission (it has to sit in a ward). */
export function isAdmissibleLocation(location: { wardId?: string | null }): boolean {
  return Boolean(location.wardId);
}
