import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

/**
 * "Card should be separate": the day's appointment list in the OPD and
 * procedure calendars showed its cards edge to edge, so a run of bookings in
 * the same status merged into one solid block.
 */

const dir = path.join(process.cwd(), "src/components/tenant/features/calendar/sidebar");
const STYLES = fs.readFileSync(path.join(dir, "calendar-sidebar.styles.ts"), "utf8");
const SIDEBAR = fs.readFileSync(path.join(dir, "CalendarSidebar.tsx"), "utf8");

const token = (name: string) => {
  const match = STYLES.match(new RegExp(`export const ${name} =\\s*"([^"]*)"`));
  assert.ok(match, `${name} is defined`);
  return match[1].split(/\s+/);
};

describe("calendar sidebar cards are separate", () => {
  it("the list lays its cards out with a gap between them", () => {
    const stack = token("LIST_STACK");
    assert.ok(stack.some((cls) => /^gap-[1-9]/.test(cls)), stack.join(" "));
    assert.match(SIDEBAR, /<div className=\{S\.LIST_STACK\}>\{children\}<\/div>/);
  });

  it("each card is its own rounded box, not a row divided by a hairline", () => {
    const card = token("CARD");
    assert.ok(card.some((cls) => /^rounded-/.test(cls)), card.join(" "));
    assert.ok(!card.includes("border-b"), card.join(" "));
  });
});
