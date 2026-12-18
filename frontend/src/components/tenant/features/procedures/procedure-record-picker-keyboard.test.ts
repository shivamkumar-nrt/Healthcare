import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * The Procedure Record plan step's pickers — the catalogue and package search
 * fields, and the interval combobox beside them — use the shared keyboard
 * hook (`src/lib/use-picker-keyboard.ts`, whose key rules are tested there).
 *
 * Reported as "keyboard action not working": the catalogue and package fields
 * listed matches but no key did anything with them, and since the list is
 * portalled to `<body>` Tab skipped past it — so a catalogue procedure could not
 * be picked from the keyboard at all. These guard the wiring on this screen.
 */

describe("both pickers are wired to it", () => {
  const dir = import.meta.dirname;
  const planStep = fs.readFileSync(path.join(dir, "ProcedureRecordPlanStep.tsx"), "utf8");

  const count = (needle: string | RegExp) =>
    typeof needle === "string"
      ? planStep.split(needle).length - 1
      : (planStep.match(new RegExp(needle, "g")) ?? []).length;

  test("the catalogue and the package field both handle keys", () => {
    assert.equal(count("usePickerKeyboard({"), 3, "each picker must call the keyboard hook");
    assert.equal(count("onKeyDown={keyboard.onKeyDown}"), 2, "each field must take its keys");
    // The interval field passes its keys on too, then settles typed text on an
    // Enter that picked no preset.
    assert.equal(count("keyboard.onKeyDown(event);"), 1, "the interval field must take its keys");
    assert.equal(count("{...keyboard.comboboxProps}"), 3, "each field must announce itself as a combobox");
  });

  test("options are real, announceable options that never steal focus", () => {
    assert.equal(count('role="option"'), 3);
    assert.equal(count("aria-selected={index === keyboard.activeIndex}"), 3);
    // One per picker's options, plus the interval field's preset toggle, which
    // is a mouse affordance — the field itself opens the list from the keyboard.
    assert.equal(count("tabIndex={-1}"), 4);
    assert.match(planStep, /role="listbox"/, "the portalled list must be a listbox");
  });

  test("a keyboard pick takes the same path as a click", () => {
    // Two paths would let Enter fill a line differently from a mouse pick —
    // missing the catalogue rate or, worse, the injectable flag.
    assert.match(planStep, /onPick: pickOption,/);
    assert.match(planStep, /onClick=\{\(\) => pickOption\(option\)\}/);
    assert.match(planStep, /onPick: \(option: PackageOption\) => void applyPackage\(option\)/);
    assert.match(planStep, /onClick=\{\(\) => void applyPackage\(option\)\}/);
  });

  test("typing brings the list back after a pick or an Escape", () => {
    assert.equal(count(/setQuery\(event\.target\.value\);[\s\S]{0,200}?setOpen\(true\);/), 2);
  });
});
