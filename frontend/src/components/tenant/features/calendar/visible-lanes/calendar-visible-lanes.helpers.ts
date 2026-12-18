/**
 * Where a calendar remembers which columns somebody chose to see.
 *
 * One key per calendar, per signed-in user and per branch: the same person
 * wants different columns at different sites, and two people sharing a desk
 * should not inherit each other's picks. The OPD calendar has always stored its
 * "Select visible doctors" choice in this shape; the procedure calendar's
 * "Select visible staff" uses the same shape under its own prefix, so neither
 * choice overwrites the other.
 */

/** The part of `Storage` these helpers use, so tests can hand in a stand-in. */
export type CalendarPreferenceStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

export function buildCalendarVisibleLanesStorageKey(
  prefix: string,
  branchId: string | null | undefined,
  userId: string | null | undefined,
): string {
  return `${prefix}:${userId ?? "anonymous"}:${branchId ?? "all"}`;
}

/**
 * The browser's localStorage, or null where there is none.
 *
 * Merely reading `window.localStorage` throws when site data is blocked, so the
 * lookup is guarded rather than assumed.
 */
export function getCalendarPreferenceStorage(): CalendarPreferenceStorage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The raw stored value under the key, or null.
 *
 * Returned as the string it is stored as so a subscriber can compare two reads
 * by value: the same pick read twice is the same string, and so not a change.
 */
export function readStoredCalendarVisibleLaneValue(
  storage: CalendarPreferenceStorage | null,
  storageKey: string,
): string | null {
  if (!storage) {
    return null;
  }
  try {
    return storage.getItem(storageKey);
  } catch {
    return null;
  }
}

/** A stored value as a pick; anything unusable reads as no pick. */
export function parseStoredCalendarVisibleLaneIds(
  storedValue: string | null,
): string[] {
  if (!storedValue) {
    return [];
  }
  try {
    const parsedValue: unknown = JSON.parse(storedValue);
    if (!Array.isArray(parsedValue)) {
      return [];
    }
    return parsedValue.filter(
      (laneId): laneId is string => typeof laneId === "string",
    );
  } catch {
    return [];
  }
}

/** The stored pick, or none when there is nothing usable under the key. */
export function readStoredCalendarVisibleLaneIds(
  storage: CalendarPreferenceStorage | null,
  storageKey: string,
): string[] {
  return parseStoredCalendarVisibleLaneIds(
    readStoredCalendarVisibleLaneValue(storage, storageKey),
  );
}

/**
 * Remembers a pick. An empty one removes the key, which is how "nobody has
 * chosen" is stored: the calendar then shows its default columns.
 *
 * Returns whether it was stored. A full or blocked storage loses the memory of
 * the choice, not the choice: the caller still applies it for this visit.
 */
export function writeStoredCalendarVisibleLaneIds(
  storage: CalendarPreferenceStorage | null,
  storageKey: string,
  laneIds: string[],
): boolean {
  if (!storage) {
    return false;
  }
  try {
    if (laneIds.length === 0) {
      storage.removeItem(storageKey);
    } else {
      storage.setItem(storageKey, JSON.stringify(laneIds));
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * The ids in `laneIds` that are still columns, once each, in the order given.
 *
 * A pick can name someone since taken off the list; they no longer ask for a
 * column, but the stored pick is left alone in case they come back.
 */
export function keepAvailableLaneIds(
  availableLaneIds: readonly string[],
  laneIds: readonly string[],
): string[] {
  const available = new Set(availableLaneIds);
  return laneIds.filter(
    (laneId, index) =>
      available.has(laneId) && laneIds.indexOf(laneId) === index,
  );
}

/** Whether two picks name the same columns, whatever their order. */
export function isSameLaneIdSet(
  left: readonly string[],
  right: readonly string[],
): boolean {
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  return (
    leftSet.size === rightSet.size &&
    [...leftSet].every((laneId) => rightSet.has(laneId))
  );
}
