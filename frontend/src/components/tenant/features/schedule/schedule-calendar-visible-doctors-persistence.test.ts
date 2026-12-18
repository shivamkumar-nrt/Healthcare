import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  buildVisibleDoctorIds,
  getDefaultVisibleDoctorIds,
  sanitizeVisibleDoctorIds,
} from "./ScheduleCalendarVisibleDoctors.helpers.ts";

/**
 * "Select visible doctors" saved, and was gone again on the next page load.
 *
 * Two independent bugs, both of them the same mistake in different clothes:
 * treating a value that has not arrived yet as a value that is empty.
 *
 * 1. The doctor roster is fetched, so it is `[]` for the first few frames. The
 *    effect that drops picks for doctors who have left ran against that empty
 *    roster, filtered every stored id away, and left the selection looking like
 *    "nobody has chosen" — at which point the effect that persists it deleted
 *    the key.
 *
 * 2. The storage key is built from the signed-in user and the calendar's
 *    branch, and both resolve after the first render. When the key changed, the
 *    reader and the writer ran in the same flush, so the writer was already
 *    pointing at the new key while still holding the previous key's selection —
 *    which on a first load is the empty initial state, and so it erased the
 *    very picks the reader was about to load.
 *
 * The first is checked against the real helper. The second is a rule about how
 * the two effects are ordered, so it is checked against the source.
 */

const SOURCE = fs.readFileSync(
  path.join(import.meta.dirname, "ScheduleCalendarPage.tsx"),
  "utf8",
);

const doctor = (doctorId: string) => ({ doctorId });

describe("a preference is not erased by a roster that has not arrived", () => {
  test("sanitising against an empty roster drops everything — which is why it must not run", () => {
    /*
     * The helper is right to do this: given a real roster, an id that is not on
     * it is a doctor who has gone. It is the caller's job not to ask the
     * question before there is a roster to answer it against, so this pins the
     * behaviour the caller has to defend against rather than changing it.
     */
    assert.deepEqual(sanitizeVisibleDoctorIds([], ["doc-1", "doc-2"]), []);
  });

  test("the calendar waits for a roster before dropping anyone", () => {
    assert.match(
      SOURCE,
      /if \(allSelectableDoctors\.length === 0\) \{\s*return;\s*\}/,
      "the sanitise effect must return early while the roster is empty",
    );
    // And the guard has to sit inside the effect that sanitises, not somewhere
    // else that happens to mention the same list.
    const effect = SOURCE.slice(
      SOURCE.indexOf("setSelectedVisibleDoctorIds((currentDoctorIds) => {") - 1600,
      SOURCE.indexOf("setSelectedVisibleDoctorIds((currentDoctorIds) => {"),
    );
    assert.match(effect, /if \(allSelectableDoctors\.length === 0\) \{/);
  });

  test("a real roster still drops a doctor who has gone", () => {
    // The guard must not turn into "never sanitise": a stored pick for someone
    // taken off the roster has to stop asking for a column.
    assert.deepEqual(
      sanitizeVisibleDoctorIds([doctor("doc-1")], ["doc-1", "gone"]),
      ["doc-1"],
    );
  });
});

describe("a preference is not erased by a key that has not resolved", () => {
  test("the writer holds the key its selection was read for", () => {
    // A boolean "has loaded" cannot express this: it is true from the first
    // read onwards, including during the flush where the key has moved on.
    assert.match(
      SOURCE,
      /const \[loadedVisibleDoctorsKey, setLoadedVisibleDoctorsKey\]/,
    );
    assert.doesNotMatch(SOURCE, /hasLoadedVisibleDoctorPreference/);
  });

  test("the writer sits out any flush where the two disagree", () => {
    assert.match(
      SOURCE,
      /if \(loadedVisibleDoctorsKey !== visibleDoctorsPreferenceKey\) \{\s*\n\s*return;/,
    );
  });

  test("the reader records the key it read, in the same effect", () => {
    const reader = SOURCE.slice(
      SOURCE.indexOf("readStoredVisibleDoctorIds(visibleDoctorsPreferenceKey)"),
    );
    assert.match(
      reader.slice(0, 200),
      /setLoadedVisibleDoctorsKey\(visibleDoctorsPreferenceKey\)/,
      "the key must be recorded alongside the selection it belongs to",
    );
  });

  test("the key is per user and per branch, which is why it resolves late", () => {
    assert.match(
      SOURCE,
      /\$\{VISIBLE_DOCTOR_STORAGE_KEY_PREFIX\}:\$\{userId \?\? "anonymous"\}:\$\{branchId \?\? "all"\}/,
    );
  });
});

describe("what the calendar shows when nobody has chosen", () => {
  test("an empty pick falls back to the default columns rather than to none", () => {
    const roster = [doctor("doc-1"), doctor("doc-2")];
    assert.deepEqual(buildVisibleDoctorIds(roster, []), [
      "doc-1",
      "doc-2",
    ]);
    assert.deepEqual(getDefaultVisibleDoctorIds(roster), ["doc-1", "doc-2"]);
  });

  test("a pick is kept in roster order, not in the order it was clicked", () => {
    const roster = [doctor("doc-1"), doctor("doc-2"), doctor("doc-3")];
    assert.deepEqual(buildVisibleDoctorIds(roster, ["doc-3", "doc-1"]), [
      "doc-1",
      "doc-3",
    ]);
  });
});
