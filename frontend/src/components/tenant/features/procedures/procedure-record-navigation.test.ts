import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * The way on and the way back, at the foot of each wizard step.
 *
 * Both of the problems pinned here were reported from the screen rather than
 * found by a test: the row sat sixteen pixels from the fold at the end of a
 * 3,700px scroll and read as cut off, and its labels carried arrow glyphs that
 * a screen reader announces as words.
 */

const dir = import.meta.dirname;
const read = (file: string) => fs.readFileSync(path.join(dir, file), "utf8");

const PAGE = read("ProcedureRecordPage.tsx");
const STEPS = {
  "sessions step": read("ProcedureRecordSessionsStep.tsx"),
  "consult step": read("ProcedureRecordConsultStep.tsx"),
  "plan step": read("ProcedureRecordPlanStep.tsx"),
} as const;

describe("the last row of the wizard clears the fold", () => {
  test("the content has real room under it, not the header's padding mirrored", () => {
    // `py-4` put the step navigation 16px from the bottom of a very long
    // scroll, which is what made it look clipped. The foot needs more than the
    // head here — the floating help widget also sits in that band.
    assert.match(PAGE, /px-4 pt-4 pb-20/);
    assert.doesNotMatch(
      PAGE,
      /className="min-h-full shrink-0 bg-background px-4 py-4"/,
      "the wrapper went back to equal top and bottom padding",
    );
  });
});

describe("the step buttons say where they go in words, not glyphs", () => {
  /*
   * `← Consultation` reads as "left arrow Consultation" to a screen reader,
   * because the glyph is part of the button's accessible name. An icon marked
   * `aria-hidden` keeps the direction visible and leaves the name clean.
   */
  const sources = { "record page": PAGE, ...STEPS };

  test("no arrow characters survive inside a label", () => {
    for (const [name, source] of Object.entries(sources)) {
      // Only inside JSX text, so prose and comments elsewhere are left alone.
      assert.doesNotMatch(
        source,
        /^\s*(?:←|→)\s|\s(?:←|→)\s*$/m,
        `${name} still puts an arrow glyph in a button label`,
      );
    }
  });

  test("the direction is carried by an icon that is hidden from the name", () => {
    for (const [name, source] of Object.entries(sources)) {
      assert.match(
        source,
        /<Arrow(?:Left|Right) className="h-4 w-4" aria-hidden="true" \/>/,
        `${name} lost its direction icon`,
      );
    }
  });

  test("every direction icon is hidden, so none of them is ever announced", () => {
    for (const [name, source] of Object.entries(sources)) {
      const icons = source.match(/<Arrow(?:Left|Right)[^/]*\/>/g) ?? [];
      assert.ok(icons.length > 0, `${name} has no direction icons`);
      for (const icon of icons) {
        assert.match(icon, /aria-hidden="true"/, `${name}: ${icon}`);
      }
    }
  });
});
