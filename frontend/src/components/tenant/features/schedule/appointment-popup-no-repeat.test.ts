import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * The appointment popup no longer offers Repeat (07-12-2026): no "Set up
 * repeat" action and no Repeat row.
 */
const source = fs.readFileSync(
  path.join(
    process.cwd(),
    "src",
    "components",
    "tenant",
    "features",
    "schedule",
    "ScheduleCalendarPage.tsx",
  ),
  "utf8",
);

describe("the appointment popup", () => {
  test("has no Repeat row", () => {
    assert.doesNotMatch(source, /Set up repeat/);
    assert.doesNotMatch(source, />Repeat<\/label>/);
  });

  test("keeps no repeat-course state behind it", () => {
    assert.doesNotMatch(source, /isRepeatOpen|repeatDraft|handleCreateRepeat/);
  });
});
