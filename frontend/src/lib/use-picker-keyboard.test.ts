import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { resolvePickerKey } from "./use-picker-keyboard.ts";

/**
 * The key rules shared by every search field with a list of matches under it —
 * the Procedure Record catalogue and package pickers, and the Appointment
 * Booking patient search. All three were reported mouse-only: ↓/↑ did not move,
 * Enter did not choose, Escape did not close.
 */

const open = (activeIndex: number, optionCount = 3) => ({
  open: true,
  activeIndex,
  optionCount,
});
const closed = { open: false, activeIndex: -1, optionCount: 3 };

describe("which key does what", () => {
  test("↓ opens a closed list rather than moving through nothing", () => {
    assert.deepEqual(resolvePickerKey("ArrowDown", closed), { type: "open" });
  });

  test("↓ moves to the first option, then down, then wraps to the top", () => {
    assert.deepEqual(resolvePickerKey("ArrowDown", open(-1)), { type: "move", index: 0 });
    assert.deepEqual(resolvePickerKey("ArrowDown", open(0)), { type: "move", index: 1 });
    assert.deepEqual(resolvePickerKey("ArrowDown", open(2)), { type: "move", index: 0 });
  });

  test("↑ moves up, and from the top or from nothing goes to the last", () => {
    assert.deepEqual(resolvePickerKey("ArrowUp", open(2)), { type: "move", index: 1 });
    assert.deepEqual(resolvePickerKey("ArrowUp", open(0)), { type: "move", index: 2 });
    assert.deepEqual(resolvePickerKey("ArrowUp", open(-1)), { type: "move", index: 2 });
  });

  test("arrows do nothing while there is nothing to choose — searching or no match", () => {
    assert.deepEqual(resolvePickerKey("ArrowDown", open(-1, 0)), { type: "none" });
    assert.deepEqual(resolvePickerKey("ArrowUp", open(-1, 0)), { type: "none" });
  });

  test("Enter picks the highlighted option", () => {
    assert.deepEqual(resolvePickerKey("Enter", open(1)), { type: "pick", index: 1 });
  });

  // Both fields accept free text that is "advised as typed"; Enter must not
  // swap what the desk typed for whatever happened to match first.
  test("Enter with nothing highlighted leaves the typed text alone", () => {
    assert.deepEqual(resolvePickerKey("Enter", open(-1)), { type: "none" });
    assert.deepEqual(resolvePickerKey("Enter", closed), { type: "none" });
  });

  test("Enter never picks a highlight that fell off the end of a shorter list", () => {
    assert.deepEqual(resolvePickerKey("Enter", open(5)), { type: "none" });
  });

  test("Escape closes an open list, and is left alone when there is none", () => {
    assert.deepEqual(resolvePickerKey("Escape", open(0)), {
      type: "close",
      preventDefault: true,
    });
    assert.deepEqual(resolvePickerKey("Escape", closed), { type: "none" });
  });

  test("Tab closes the list without stopping focus moving on", () => {
    assert.deepEqual(resolvePickerKey("Tab", open(0)), {
      type: "close",
      preventDefault: false,
    });
  });

  test("ordinary typing is not intercepted", () => {
    for (const key of ["a", "Backspace", "Home", "End", " "]) {
      assert.deepEqual(resolvePickerKey(key, open(0)), { type: "none" }, key);
    }
  });
});

describe("the hook itself", () => {
  const hook = fs.readFileSync(path.join(import.meta.dirname, "use-picker-keyboard.ts"), "utf8");

  /*
   * Radix dialogs take Escape on `document` in the capture phase, before the
   * field. The booking wizard is hosted in dialogs that honour Escape, so without
   * this an Escape meant for the patient list closed the whole booking form.
   */
  test("claims Escape for an open list before a surrounding dialog can", () => {
    assert.match(hook, /window\.addEventListener\("keydown", onEscape, true\)/);
    assert.match(hook, /event\.stopPropagation\(\);/);
    assert.match(hook, /if \(!open \|\| inline \|\| !setOpen\) return;/, "only while a dropdown list is open, so Escape still closes the dialog otherwise");
    assert.match(hook, /getAttribute\?\.\("aria-controls"\) !== listboxId/, "only for Escape pressed in this field");
  });

  /*
   * The Add service sheet shows its matches all the time. There is no list to
   * close there, so Escape must reach the sheet and close it, as it always has.
   */
  test("an inline list leaves Escape and Tab to its host", () => {
    assert.match(hook, /case "close":\s+if \(inline\) return;/);
    assert.match(hook, /case "open":\s+if \(inline\) return;/);
  });
});
