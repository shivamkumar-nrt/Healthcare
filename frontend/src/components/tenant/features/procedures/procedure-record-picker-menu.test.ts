import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * The plan step's two search fields must be able to show what they found.
 *
 * Both lists used to be positioned inside the field, and both fields sit under
 * ancestors that clip: the procedure lines live in a table wrapped for
 * horizontal scrolling — which makes a browser clip vertically as well — and
 * every step of the wizard is a card that hides its overflow. So a search that
 * worked perfectly looked like it had matched nothing: the results were drawn
 * and then cut off at the row that owned them.
 *
 * Read from source rather than rendered: the regression is someone writing the
 * next dropdown the ordinary way, `absolute` under its input, which is the
 * right shape everywhere in this app except inside these two boxes.
 */

const PROCEDURES_DIR = import.meta.dirname;
const PLAN_STEP = path.join(PROCEDURES_DIR, "ProcedureRecordPlanStep.tsx");
const RECORD_UI = path.join(PROCEDURES_DIR, "procedure-record-ui.tsx");

const source = fs.readFileSync(PLAN_STEP, "utf8");

test("the ancestors that made this necessary still clip", () => {
  // If either of these stops being true the portal is merely harmless, but the
  // reason recorded above would have gone stale — say so rather than drift.
  assert.match(
    source,
    /className="mt-4 overflow-x-auto"/,
    "the plan table no longer scrolls; re-read whether the menu must escape it",
  );
  assert.match(
    fs.readFileSync(RECORD_UI, "utf8"),
    /<section className="overflow-hidden/,
    "the step card no longer hides its overflow; re-read the same question",
  );
});

test("the picker menu escapes every clipping ancestor", () => {
  assert.match(
    source,
    /createPortal\(/,
    "a menu rendered in place is clipped by the table and the card",
  );
  assert.match(
    source,
    /document\.body,/,
    "the portal must land outside the wizard, not in another clipped box",
  );
  assert.match(
    source,
    /className="pointer-events-auto fixed z-50 overflow-auto/,
    "a portalled menu is positioned against the viewport, not its parent",
  );
});

test("the menu still works with the record screen hosted in a modal", () => {
  // `ScheduledProceduresPage` opens this same screen inside a Radix dialog,
  // which switches pointer events off on the body and locks scrolling outside
  // itself. A body-level list has to opt back in to both or it is drawn,
  // unclickable and unscrollable — the clipping bug wearing a new face.
  const host = fs.readFileSync(
    path.join(PROCEDURES_DIR, "ScheduledProceduresPage.tsx"),
    "utf8",
  );
  assert.match(
    host,
    /<ProcedureRecordPage\s+layoutMode="modal"/,
    "the record screen is no longer hosted in a dialog; re-read the two " +
      "escapes below, which exist only for that host",
  );

  assert.match(
    source,
    /pointer-events-auto/,
    "inside the dialog the list would be visible and dead to the click",
  );
  assert.match(
    source,
    /onWheel=\{\(event\) => \{/,
    "inside the dialog the list could not scroll to its own last option",
  );
});

test("neither picker still hangs its list inside the field", () => {
  const stranded = source.split("absolute left-0 right-0 top-full").length - 1;
  assert.equal(
    stranded,
    0,
    `${stranded} dropdown(s) are still positioned inside a clipped ancestor`,
  );

  const menus = source.split("<PickerMenu").length - 1;
  assert.equal(
    menus,
    3,
    "the catalogue, package and interval pickers should each open a PickerMenu",
  );
});

test("the catalogue answers an empty query", () => {
  // Typing was gated behind two characters, so focusing the field — the desk
  // asking what the catalogue holds — showed nothing at all.
  assert.doesNotMatch(
    source,
    /trimmed\.length < 2/,
    "the catalogue search is gated behind a minimum length again",
  );
  assert.match(
    source,
    /search: term \|\| undefined/,
    "an empty search term must list the catalogue, not filter it to nothing",
  );
});

test("a search that matches nothing says so", () => {
  // Silence is indistinguishable from the clipping bug this file exists for.
  assert.match(
    source,
    /No catalogue procedure matches/,
    "an empty result must be reported, not left as an empty field",
  );
});
