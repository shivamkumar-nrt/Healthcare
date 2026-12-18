import assert from "node:assert/strict";
import test from "node:test";

import * as S from "./calendar-shell.styles.ts";
import {
  laneHeaderClass,
  liveToggleClass,
  segmentedButtonClass,
  segmentedButtonStyle,
  shouldShowLaneClosureReason,
  shouldShowSlotDuration,
  statusPillMobileClass,
} from "./calendar-shell.helpers.ts";

/**
 * These assertions are a golden master of the OPD appointments calendar's
 * chrome, taken before its markup moved into the shared shell. They exist to
 * catch the one regression that matters here: the shared component quietly
 * rendering something a pixel different from the screen it was lifted from.
 */

test("the toolbar row is a step taller than the chrome elsewhere", () => {
  // Choosing the day is this screen's main control rather than a filter on
  // it, so its controls and their labels are larger than the app's default
  // and need the room. 48px, not the 40px a plain toolbar takes.
  assert.equal(S.TOOLBAR_ROW, "h-12 flex items-stretch");
  assert.doesNotMatch(S.TOOLBAR_ROW, /\bpx-/);
  assert.match(S.TOOLBAR_MAIN, /\bpl-2 md:pl-3\b/);
  assert.match(S.TOOLBAR_MAIN, /\bpr-2 md:pr-3\b/);
});

/**
 * The toolbar spans the calendar column only. The add, branch and list
 * controls sit at the right end of that row, over the grid, and the day's list
 * is a full-height column beside it — so there is no region above the list
 * any more, and its counters sit at the very top.
 */
test("the trailing controls end the calendar's own row; there is no region over the list", () => {
  assert.equal("TOOLBAR_ASIDE_GROUP" in S, false);
  assert.match(S.TOOLBAR_MAIN, /\bflex-1\b/);
  assert.match(S.TOOLBAR_RIGHT_GROUP, /\bshrink-0\b/);
  // On desktop the centre group's `flex-1` pushes them to the far edge; on a
  // phone the spacer does.
  assert.match(S.TOOLBAR_CENTER_GROUP, /\bflex-1\b/);
  assert.match(S.TOOLBAR_MOBILE_SPACER, /\bflex-1 md:hidden\b/);
});

test("the centre group never shrinks below its content, so the date does not wrap", () => {
  assert.equal(
    S.TOOLBAR_CENTER_GROUP,
    "hidden md:flex flex-1 items-center justify-center gap-1.5",
  );
  // `min-w-0` here squeezes the group until its label breaks over two lines,
  // which is exactly what it did when this constant was first written.
  assert.doesNotMatch(S.TOOLBAR_CENTER_GROUP, /\bmin-w-0\b/);
});

test("segment buttons are readable, not the procedure calendar's denser ones", () => {
  // The procedure calendar once had px-2 py-0.5 text-[0.6875rem] of its own.
  // There is one size now, and it is a step up from where OPD started.
  assert.equal(
    S.SEGMENTED_BUTTON_BASE,
    "px-3 py-1.5 rounded text-[0.8125rem] transition-colors cursor-pointer",
  );
});

test("the selected segment is white text on the clinic's brand colour", () => {
  assert.equal(segmentedButtonClass(true), `${S.SEGMENTED_BUTTON_BASE} text-white`);
  assert.deepEqual(segmentedButtonStyle(true), {
    backgroundColor: "var(--brand-primary)",
    fontWeight: 600,
  });
});

test("an unselected segment carries no inline colour at all", () => {
  assert.equal(segmentedButtonStyle(false), undefined);
  // gray-600, not 500: on the toggle's own gray-100 track the lighter grey was
  // 4.4:1, which is under AA at the size these controls were grown to.
  assert.match(segmentedButtonClass(false), /text-gray-600/);
  // Bare `text-white`, not the `dark:hover:text-white` the inactive state has.
  assert.doesNotMatch(segmentedButtonClass(false), /(^|\s)text-white(\s|$)/);
});

test("the total count reads at the same size as the controls beside it", () => {
  assert.equal(
    S.TOTAL_COUNT,
    "hidden md:inline text-[0.8125rem] text-gray-600 dark:text-zinc-400 ml-1.5",
  );
});

/**
 * One size across the control panel.
 *
 * The row was a patchwork of 11px, 12px and 24px-tall controls, which is what
 * made it read as chrome rather than as the screen's main control. Pinning
 * them together is what stops one of them drifting back on its own.
 */
test("every control in the panel is 32px tall and 13px of text", () => {
  for (const [name, value] of [
    ["search", S.SEARCH_BUTTON],
    ["live badge", S.LIVE_TOGGLE_BASE],
  ] as const) {
    assert.match(value, /\bh-8\b/, `${name} is not 32px tall`);
    assert.match(value, /text-\[0\.8125rem\]/, `${name} is not 13px text`);
  }
  assert.match(S.SIDEBAR_TOGGLE, /\bh-8 w-8\b/);
  assert.match(S.TOTAL_COUNT, /text-\[0\.8125rem\]/);
  assert.match(S.SEGMENTED_BUTTON_BASE, /text-\[0\.8125rem\]/);
});

test("an active status card gets a ring and drops the hover treatment", () => {
  assert.match(S.STATUS_CARD_ACTIVE, /ring-2/);
  assert.doesNotMatch(S.STATUS_CARD_ACTIVE, /hover:brightness-95/);
  assert.match(S.STATUS_CARD_INACTIVE, /hover:brightness-95/);
  assert.doesNotMatch(S.STATUS_CARD_INACTIVE, /ring-2/);
});

test("the cards share one row equally, however many there are", () => {
  // Equal columns in a single row, so neither calendar has to know how many its
  // own status vocabulary produces — OPD's seven stay on one line.
  assert.match(S.STATUS_CARDS_ROW, /\bgrid-flow-col\b/);
  assert.match(S.STATUS_CARDS_ROW, /\bauto-cols-fr\b/);
  assert.match(S.STATUS_CARD_BASE, /\bmin-w-0\b/);
  assert.match(S.STATUS_CARD_COUNT, /\btabular-nums\b/);
});

test("a status chip always carries the colours its surface chose", () => {
  const chip = { badgeClassName: "border-amber-200 text-amber-700" };
  assert.match(statusPillMobileClass(chip, true), /border-amber-200 text-amber-700/);
});

test("the mobile status row scrolls sideways instead of wrapping", () => {
  // This is what lets the duplicate status dropdown be removed: the pills stay
  // reachable on a narrow screen without a second control.
  assert.match(S.STATUS_ROW_MOBILE, /overflow-x-auto/);
  assert.match(S.STATUS_ROW_MOBILE_INNER, /w-max/);
});

test("a closed column reads as closed even when it is the viewer's own", () => {
  const closure = { badge: "Leave", reason: "On leave" };

  assert.match(laneHeaderClass({ isSelf: true }, closure), /bg-amber-50\/70/);
  assert.doesNotMatch(
    laneHeaderClass({ isSelf: true }, closure),
    /brand-primary\)\]\/5/,
  );
});

test("the viewer's own column is highlighted when nothing has closed it", () => {
  assert.match(laneHeaderClass({ isSelf: true }, null), /brand-primary/);
  assert.equal(laneHeaderClass({ isSelf: false }, null), S.LANE_HEADER_BASE);
});

test("every lane header reserves room for a colour dot", () => {
  assert.equal(S.LANE_DOT, "h-2 w-2 shrink-0 rounded-full");
});

test("a column's own closure reason is always printed under its title", () => {
  const closure = { badge: "Leave", reason: "Dr Sharma on leave" };

  assert.equal(shouldShowLaneClosureReason(closure, null), true);
  assert.equal(
    shouldShowLaneClosureReason(
      closure,
      { kind: "holiday", reason: "Diwali" },
      "leave",
    ),
    true,
  );
});

test("a reason the banner is already carrying is not repeated per column", () => {
  const closure = { badge: "Holiday", reason: "Diwali" };

  assert.equal(
    shouldShowLaneClosureReason(
      closure,
      { kind: "holiday", reason: "Diwali" },
      "holiday",
    ),
    false,
  );
});

test("no closure means no reason line", () => {
  assert.equal(shouldShowLaneClosureReason(null, null), false);
  assert.equal(shouldShowLaneClosureReason(undefined, null), false);
});

test("a short slot drops its duration line rather than clipping it", () => {
  assert.equal(shouldShowSlotDuration(27), false);
  assert.equal(shouldShowSlotDuration(28), true);
  assert.equal(shouldShowSlotDuration(40), true);
});

test("the live toggle turns green only while it is actually refreshing", () => {
  assert.match(liveToggleClass(true), /green/);
  assert.doesNotMatch(liveToggleClass(false), /green/);
});

test("a chip may carry a lighter treatment for the narrow row", () => {
  const chip = {
    badgeClassName: "border-blue-400 text-blue-700",
    mobileBadgeClassName: "border-blue-300 text-blue-600",
  };

  assert.match(
    statusPillMobileClass(chip, false),
    /border-blue-300 text-blue-600/,
  );
});

test("a chip without a mobile override uses the same colours on both rows", () => {
  const chip = { badgeClassName: "border-green-200 text-green-700" };
  assert.match(
    statusPillMobileClass(chip, false),
    /border-green-200 text-green-700/,
  );
});
