"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import {
  getCalendarPreferenceStorage,
  parseStoredCalendarVisibleLaneIds,
  readStoredCalendarVisibleLaneValue,
  writeStoredCalendarVisibleLaneIds,
} from "./calendar-visible-lanes.helpers";

/** Fired on this tab after a pick is saved; `storage` covers other tabs. */
const VISIBLE_LANES_CHANGE_EVENT = "kv-calendar-visible-lanes-change";

function subscribeToStoredPicks(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(VISIBLE_LANES_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(VISIBLE_LANES_CHANGE_EVENT, onChange);
  };
}

/** The server has no storage: it renders the default, as a first visit does. */
function readNoStoredPick() {
  return null;
}

/**
 * The columns somebody picked on a calendar, remembered under `storageKey`.
 *
 * The pick is handed back as stored; the caller reads it against the columns it
 * actually has. Storage is read as an external store, keyed by the very key
 * asked for, and written only when someone applies a choice — never from an
 * effect. OPD's calendar lost saved picks twice to effects that wrote before
 * their inputs had arrived (an empty roster, a key not yet resolved); a reader
 * with no write path and a writer that only runs on a click cannot repeat
 * either mistake.
 */
export function useCalendarVisibleLaneSelection(storageKey: string) {
  const readStoredPick = useCallback(
    () =>
      readStoredCalendarVisibleLaneValue(
        getCalendarPreferenceStorage(),
        storageKey,
      ),
    [storageKey],
  );
  const storedValue = useSyncExternalStore(
    subscribeToStoredPicks,
    readStoredPick,
    readNoStoredPick,
  );
  const storedIds = useMemo(
    () => parseStoredCalendarVisibleLaneIds(storedValue),
    [storedValue],
  );

  /*
   * A pick that could not be stored (blocked or full storage) still applies for
   * this visit. Held with its key, so it never answers for another branch or
   * user.
   */
  const [unsavedPick, setUnsavedPick] = useState<{
    key: string;
    ids: string[];
  } | null>(null);

  const pickedIds =
    unsavedPick?.key === storageKey ? unsavedPick.ids : storedIds;

  const savePickedIds = useCallback(
    (ids: string[]) => {
      const isStored = writeStoredCalendarVisibleLaneIds(
        getCalendarPreferenceStorage(),
        storageKey,
        ids,
      );
      setUnsavedPick(isStored ? null : { key: storageKey, ids });
      if (isStored) {
        window.dispatchEvent(new Event(VISIBLE_LANES_CHANGE_EVENT));
      }
    },
    [storageKey],
  );

  return { pickedIds, savePickedIds };
}
