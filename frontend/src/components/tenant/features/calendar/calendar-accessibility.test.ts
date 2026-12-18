import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import * as GRID from "./grid/calendar-grid.styles.ts";
import * as SHELL from "./shell/calendar-shell.styles.ts";
import { calendarBadgeBackground, CALENDAR_BADGE_DEPTH } from "@/lib/appearance";

/**
 * What an audit of the two calendars turned up, so it cannot come back.
 *
 * Run against the running app rather than read for: every interactive element
 * measured for an accessible name and a target size, and every text node's
 * contrast computed against its real composited background. The findings were
 * concrete — icon buttons announcing as "button", 18px targets, a now-marker at
 * 2.4:1, and a time gutter at 1.4:1, which is the smallest type on the screen
 * and the only thing saying what hour a booking sits at.
 *
 * These are the fixes, pinned. Contrast figures are for the light theme on the
 * ground each element actually sits on.
 */

const dir = import.meta.dirname;
const read = (relative: string) =>
  fs.readFileSync(path.join(dir, relative), "utf8");

const SHELL_TSX = read("shell/CalendarShell.tsx");
const OPD = read("../schedule/ScheduleCalendarPage.tsx");
const PROCEDURE = read("../procedures/ProcedureScheduleCalendar.tsx");
const SIDEBAR = read("sidebar/CalendarSidebar.tsx");
const SIDEBAR_STYLES = read("sidebar/calendar-sidebar.styles.ts");
const LAYOUT = read("../../dashboard/shell/TenantDashboardLayout.tsx");
const TOP_BAR_MODULES = read("../../dashboard/shell/TopBarModuleNav.tsx");

describe("every control says what it is", () => {
  test("the calendar's sidebar toggle is named, not just an icon", () => {
    // It announced as "button". A tooltip is not an accessible name: it renders
    // on hover, which a screen reader never does.
    assert.match(SHELL_TSX, /const label = isOpen \? "Hide the day's list"/);
    assert.match(SHELL_TSX, /aria-label=\{label\}\s*aria-expanded/);
    assert.match(SHELL_TSX, /aria-expanded=\{isOpen\}/);
    assert.match(SHELL_TSX, /<PanelRightClose[^>]*aria-hidden="true"/s);
  });

  test("the branch chip's trigger names the branch and the action", () => {
    // Its visible label is a code like "PLOT3", which says nothing on its own
    // about what pressing it does.
    assert.match(SHELL_TSX, /aria-label=\{`Calendar branch: \$\{/);
    assert.match(SHELL_TSX, /Change the branch shown on this calendar only/);
  });

  test("the header's icon buttons are named, the unread count included", () => {
    // Five of them had no name at all: search, notifications, the rail toggle,
    // the layout toggle and the theme toggle — all tooltip-only. The theme
    // toggle was removed 05-11-2026; the rail and layout toggles went with the
    // rail on 11-11-2026, when its module icons moved into the header, where
    // each is named after its module. Since 12-11-2026 the modules show their
    // names (`TopBarModuleNav`); a shortened name still announces in full.
    assert.match(LAYOUT, /aria-label="Search"/);
    assert.match(LAYOUT, /Notifications, \$\{unreadNotificationCount\} unread/);
    assert.match(TOP_BAR_MODULES, /aria-label=\{module\.label\}/);
  });

  test("each calendar names itself in the document, not only in the tab", () => {
    // These screens fill the window and have no visible page title, so there
    // was no h1 at all and heading navigation had nowhere to go.
    assert.match(SHELL_TSX, /<h1 className="sr-only">\{heading\}<\/h1>/);
    assert.match(OPD, /heading=\{`Appointments calendar/);
    assert.match(PROCEDURE, /heading=\{`Procedure calendar/);
  });
});

describe("targets are big enough to hit", () => {
  test("a sidebar row's actions clear the 24px minimum, on both calendars", () => {
    // They were 18px squares crushed against the right edge of the doctor's
    // line, on a row that opens the quick view — so a near miss did the wrong
    // thing. Both calendars now render the shared 32px control in an even grid
    // across the card, which is both the target size and the alignment.
    assert.doesNotMatch(PROCEDURE, /h-\[18px\] w-\[18px\]/);
    assert.doesNotMatch(PROCEDURE, /h-6 w-6 shrink-0 flex items-center/);
    assert.match(
      SIDEBAR_STYLES,
      /export const ACTION_BUTTON =\s*\n\s*"flex h-8 items-center/,
    );
    assert.match(SIDEBAR_STYLES, /export const ACTIONS_ROW = "mt-2 grid gap-1"/);
    assert.match(SIDEBAR, /<CalendarSidebarActionButton key=\{action\.key\}/);
    for (const source of [PROCEDURE, OPD]) {
      assert.match(source, /<CalendarSidebarCard/);
    }
  });

  test("a status chip on a card is tall enough to press", () => {
    // It opens the status menu, and it was 19px. The card's own threshold rose
    // with it, so a short card drops the row rather than clipping the control.
    assert.match(PROCEDURE, /const CARD_CONTROL =\s*\n\s*"inline-flex min-h-6 items-center rounded/);
    assert.match(PROCEDURE, /\{cardHeight >= 34 \?/);
  });

  test("a control on a deep card is white on the card, not a second colour", () => {
    /*
     * The card is the status colour now, so a control tinted with that same
     * status said the fact twice and did it in a shade that fought its own
     * ground. Both calendars put white at low alpha on the card instead, which
     * is also the only treatment that stays legible whatever a clinic sets its
     * statuses to in Settings › Appearance.
     */
    assert.match(PROCEDURE, /const CARD_CONTROL =[^;]*border-white\/25 bg-white\/15[^;]*text-white/);
    assert.match(SIDEBAR_STYLES, /export const STATUS_TRIGGER =[^;]*border-white\/25 bg-white\/15[^;]*text-white/);
    assert.match(SIDEBAR_STYLES, /export const ACTION_BUTTON =[^;]*bg-white\/15[^;]*text-white/);
  });
});

describe("text on these calendars is readable", () => {
  test("the time gutter is not the palest thing on the screen", () => {
    // It was gray-400 and gray-300 on a gray-50 gutter: 2.5:1 and 1.4:1, at
    // 10px. The hour stays a step darker than the half-hour, so the hierarchy
    // survives; both now clear 4.5:1.
    assert.match(GRID.GRID_GUTTER_LABEL_HOUR, /text-gray-600/);
    assert.match(GRID.GRID_GUTTER_LABEL_HALF_HOUR, /text-gray-500/);
  });

  test("an empty cell fades its border, not its own label", () => {
    // `opacity-50` on the cell halved the contrast of the text inside it, so
    // "9:15 AM" read at 2.6:1. The cell still recedes — through its border and
    // ground, which is what makes it a cell.
    assert.doesNotMatch(GRID.EMPTY_SLOT_OPEN, /opacity-50/);
    assert.doesNotMatch(GRID.EMPTY_SLOT_SELECTED, /opacity-50/);
    assert.match(GRID.EMPTY_SLOT_OPEN, /border-gray-200\/70/);
    assert.match(SHELL.EMPTY_SLOT_DURATION, /text-gray-500/);
  });

  test("the now marker is a solid pill, not red on red", () => {
    // red-500 on a 30% red-500 wash is 2.4:1 — the one label saying where "now"
    // is, in the palest thing on the grid.
    assert.match(GRID.NOW_LINE_LABEL, /bg-red-600 text-white/);
    assert.doesNotMatch(GRID.NOW_LINE_LABEL, /text-red-500/);
  });

  test("a count badge deepens its doctor colour before printing white on it", () => {
    // The palette has light entries: white on the lime one was 2.0:1. A badge
    // deepens further than a booking card does, because it is a 9px numeral
    // rather than a block of colour carrying 11px text.
    assert.match(SHELL_TSX, /calendarBadgeBackground\(lane\.color\)/);
    assert.ok(
      CALENDAR_BADGE_DEPTH < 1 && CALENDAR_BADGE_DEPTH > 0,
      "the badge depth is a fraction of the doctor's colour",
    );
    assert.match(
      calendarBadgeBackground("#84cc16"),
      /color-mix\(in oklab, #84cc16 55%, #000000\)/,
    );
    // The dot beside the title keeps the raw colour: it carries no text, and
    // matching the doctor's swatch is its whole job.
    assert.match(SHELL_TSX, /className=\{S\.LANE_DOT\}\s*\n\s*style=\{\{ backgroundColor: lane\.color \}\}/);
  });
});
