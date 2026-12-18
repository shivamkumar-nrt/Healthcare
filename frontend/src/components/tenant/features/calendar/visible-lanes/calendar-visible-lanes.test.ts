import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  buildCalendarVisibleLanesStorageKey,
  isSameLaneIdSet,
  keepAvailableLaneIds,
  readStoredCalendarVisibleLaneIds,
  writeStoredCalendarVisibleLaneIds,
} from "./calendar-visible-lanes.helpers.ts";

/**
 * "Select visible doctors" (OPD) and "Select visible staff" (procedures) are one
 * dialog and one way of remembering the choice (A221).
 *
 * The OPD calendar is the reference: its dialog was lifted out verbatim, so the
 * class strings and wording are pinned here against what it drew before, and
 * the procedure calendar gets the same screen rather than a lookalike.
 */

const dir = import.meta.dirname;
const DIALOG = fs.readFileSync(
  path.join(dir, "CalendarVisibleLanesDialog.tsx"),
  "utf8",
);
const HOOK = fs.readFileSync(
  path.join(dir, "useCalendarVisibleLaneSelection.ts"),
  "utf8",
);
const OPD = fs.readFileSync(
  path.join(dir, "../../schedule/ScheduleCalendarPage.tsx"),
  "utf8",
);

/** A Storage stand-in, since the test runner has no window. */
function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

describe("the choice is remembered per calendar, per user and per branch", () => {
  test("the key carries the prefix, the user and the branch, in OPD's shape", () => {
    assert.equal(
      buildCalendarVisibleLanesStorageKey("kv-test", "branch-1", "user-1"),
      "kv-test:user-1:branch-1",
    );
    // Not signed in yet, or no branch resolved: still one well-formed key.
    assert.equal(
      buildCalendarVisibleLanesStorageKey("kv-test", null, undefined),
      "kv-test:anonymous:all",
    );
  });

  test("another user or another branch is another key", () => {
    const key = buildCalendarVisibleLanesStorageKey("kv-test", "b1", "u1");
    assert.notEqual(
      buildCalendarVisibleLanesStorageKey("kv-test", "b2", "u1"),
      key,
    );
    assert.notEqual(
      buildCalendarVisibleLanesStorageKey("kv-test", "b1", "u2"),
      key,
    );
  });

  test("a stored pick reads back; junk and absence read as no pick", () => {
    const storage = memoryStorage({
      good: JSON.stringify(["a", "b"]),
      mixed: JSON.stringify(["a", 7, null, "c"]),
      notArray: JSON.stringify({ a: 1 }),
      broken: "{not json",
    });
    assert.deepEqual(readStoredCalendarVisibleLaneIds(storage, "good"), [
      "a",
      "b",
    ]);
    assert.deepEqual(readStoredCalendarVisibleLaneIds(storage, "mixed"), [
      "a",
      "c",
    ]);
    assert.deepEqual(readStoredCalendarVisibleLaneIds(storage, "notArray"), []);
    assert.deepEqual(readStoredCalendarVisibleLaneIds(storage, "broken"), []);
    assert.deepEqual(readStoredCalendarVisibleLaneIds(storage, "missing"), []);
    // No storage at all (server render, blocked site data).
    assert.deepEqual(readStoredCalendarVisibleLaneIds(null, "good"), []);
  });

  test("an empty pick removes the key, so the calendar falls back to its default", () => {
    const storage = memoryStorage();
    assert.equal(writeStoredCalendarVisibleLaneIds(storage, "k", ["a", "b"]), true);
    assert.equal(storage.values.get("k"), JSON.stringify(["a", "b"]));
    assert.equal(writeStoredCalendarVisibleLaneIds(storage, "k", []), true);
    assert.equal(storage.values.has("k"), false);
    // No storage: reported, so the caller can still apply the pick.
    assert.equal(writeStoredCalendarVisibleLaneIds(null, "k", ["a"]), false);
  });

  test("a storage that throws costs the memory of the choice, not the page", () => {
    const throwing = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    assert.deepEqual(readStoredCalendarVisibleLaneIds(throwing, "k"), []);
    assert.equal(writeStoredCalendarVisibleLaneIds(throwing, "k", ["a"]), false);
  });
});

describe("a pick is read against the columns there are", () => {
  test("ids no longer on the list are dropped, duplicates once, order kept", () => {
    assert.deepEqual(
      keepAvailableLaneIds(["a", "b", "c"], ["c", "gone", "a", "c"]),
      ["c", "a"],
    );
  });

  test("set equality ignores order and duplicates", () => {
    assert.equal(isSameLaneIdSet(["a", "b"], ["b", "a", "a"]), true);
    assert.equal(isSameLaneIdSet(["a", "b"], ["a"]), false);
    assert.equal(isSameLaneIdSet([], []), true);
  });
});

describe("the hook only writes when somebody applies a choice", () => {
  test("it reads storage as an external store, under the key asked for", () => {
    assert.match(HOOK, /useSyncExternalStore\(/);
    assert.match(
      HOOK,
      /readStoredCalendarVisibleLaneValue\(\s*getCalendarPreferenceStorage\(\),\s*storageKey,?\s*\)/,
    );
    // The server renders the default, so the first paint never mismatches.
    assert.match(HOOK, /function readNoStoredPick\(\) \{\s*return null;/);
  });

  test("no effect at all: a late roster or key cannot erase a pick", () => {
    assert.doesNotMatch(HOOK, /useEffect\(/);
    assert.equal(
      HOOK.split("writeStoredCalendarVisibleLaneIds(").length,
      2,
      "storage is written in exactly one place",
    );
    const save = HOOK.slice(HOOK.indexOf("const savePickedIds = useCallback("));
    assert.match(save, /writeStoredCalendarVisibleLaneIds\(/);
  });

  test("a pick that could not be stored still applies, for its own key only", () => {
    assert.match(
      HOOK,
      /unsavedPick\?\.key === storageKey \? unsavedPick\.ids : storedIds/,
    );
  });
});

describe("one dialog, lifted from OPD", () => {
  test("OPD renders the shared dialog with its own wording", () => {
    assert.match(OPD, /<CalendarVisibleLanesDialog\b/);
    const opdDialog = OPD.slice(OPD.indexOf("<CalendarVisibleLanesDialog"));
    assert.match(opdDialog, /title="Select visible doctors"/);
    assert.match(opdDialog, /searchPlaceholder="Search doctors\.\.\."/);
    assert.match(opdDialog, /noun="doctors"/);
    assert.match(
      opdDialog,
      /minSelectionMessage="Select at least one doctor to show in the calendar\."/,
    );
    assert.match(opdDialog, /emptyTitle="No doctors found"/);
    // The OPD copy is gone, so the two cannot drift apart again.
    assert.doesNotMatch(OPD, /<DialogTitle>Select visible doctors<\/DialogTitle>/);
    assert.doesNotMatch(OPD, /const visibleDoctorsSchema/);
  });

  test("OPD's search still covers name, department and specialisation", () => {
    assert.match(
      OPD,
      /searchText: `\$\{doctor\.doctorName\} \$\{doctor\.department\} \$\{doctor\.specialization\}`/,
    );
    // And "currently visible" stays off in the week, where columns are days.
    assert.match(
      OPD,
      /currentlyVisibleCount=\{\s*isDoctorDateColumnsMode \? null : visibleDoctors\.length\s*\}/,
    );
  });

  test("the dialog keeps OPD's layout, class for class", () => {
    for (const fragment of [
      'className="sm:max-w-[560px] bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800"',
      'className="h-9 flex-1 border-gray-200 dark:border-zinc-800"',
      'className="h-9 border-gray-200 dark:border-zinc-800"',
      'className="flex items-center justify-between text-[0.6875rem] text-gray-500 dark:text-zinc-400"',
      'className="h-[320px] rounded-lg border border-gray-200 dark:border-zinc-800"',
      'className="divide-y divide-gray-100 dark:divide-zinc-800"',
      'className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/60"',
      'className="inline-block w-2 h-2 rounded-full shrink-0"',
      'className="truncate text-sm text-gray-900 dark:text-white"',
      'className="truncate text-xs text-gray-500 dark:text-zinc-400 mt-1"',
      'className="text-[0.6875rem] px-2 py-1 rounded-full bg-gray-100 text-gray-600 dark:bg-zinc-900 dark:text-zinc-300"',
      'className="w-5 h-5 text-gray-300 dark:text-zinc-700 mx-auto mb-2"',
      'className="text-xs text-red-500"',
    ]) {
      assert.ok(DIALOG.includes(fragment), `missing: ${fragment}`);
    }
    for (const label of [">Select all<", ">Default view<", ">Cancel<", ">Apply<"]) {
      assert.ok(
        DIALOG.replace(/\s+/g, "").includes(label.replace(/\s+/g, "")),
        `missing button ${label}`,
      );
    }
    assert.match(DIALOG, /\{noun\} selected/);
    assert.match(DIALOG, /currently visible/);
  });

  test("it is a React Hook Form + Zod form with at least one pick required", () => {
    assert.match(DIALOG, /useForm<VisibleLanesFormValues>\(/);
    assert.match(DIALOG, /resolver: zodResolver\(schema\)/);
    assert.match(DIALOG, /\.min\(1, minSelectionMessage\)/);
    assert.match(DIALOG, /<Checkbox\b/);
  });

  test("the form opens on the columns on screen, every time it opens", () => {
    // It mounts inside the dialog content, which unmounts on close, so a reopen
    // starts from what is visible and a live refresh does not wipe the ticks.
    assert.match(DIALOG, /defaultValues: \{ laneIds: visibleIds \}/);
    assert.match(DIALOG, /<DialogContent[\s\S]*<VisibleLanesForm/);
  });
});
