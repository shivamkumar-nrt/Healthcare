import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import * as G from "./calendar-grid.styles.ts";
import {
  CALENDAR_END_MINUTES,
  CALENDAR_START_MINUTES,
  buildCalendarSlotFrameStarts,
  buildCalendarTimeLabels,
  formatCalendarGutterLabel,
  formatCalendarNowLabel,
  getCalendarTimePosition,
  isCalendarDateToday,
  isCalendarSlotPast,
  isNowWithinCalendarWindow,
  layoutCalendarSlotFrames,
  resolveCalendarMetrics,
} from "./calendar-grid.geometry.ts";

/**
 * The day/week calendar body, shared by the appointments grid and the procedure
 * grid.
 *
 * Two things are pinned here. The arithmetic, because it is the only part of a
 * calendar that can be wrong by a pixel and still look plausible; and the class
 * strings, because this project renders no React in its tests, so a golden
 * master of the markup is the only way to prove that lifting it out of the OPD
 * calendar — which is the reference design — did not change the screen it came
 * from.
 */

const dir = import.meta.dirname;
const SHELL_STYLES = fs.readFileSync(
  path.join(dir, "../shell/calendar-shell.styles.ts"),
  "utf8",
);
const frontendRoot = path.resolve(dir, "../../../../..");

const read = (relativePath: string) =>
  fs.readFileSync(path.join(frontendRoot, relativePath), "utf8");

const OPD = read("components/tenant/features/schedule/ScheduleCalendarPage.tsx");
const PROCEDURE = read(
  "components/tenant/features/procedures/ProcedureScheduleCalendar.tsx",
);

describe("the grid measures itself from the clinic's text size", () => {
  test("at the browser default it is the geometry OPD has always drawn", () => {
    // 40px rows, 10px of top padding, a 5px gap and 2px between stacked cards.
    // These are the numbers that were inline in the appointments calendar
    // before any of this moved, so nothing shifted for a clinic on 16px.
    assert.deepEqual(resolveCalendarMetrics(16), {
      minSlotHeight: 40,
      topPadding: 10,
      slotGap: 5,
      slotStackGap: 2,
    });
  });

  test("a larger text setting makes a taller grid, not a clipped one", () => {
    const bigger = resolveCalendarMetrics(20);
    assert.equal(bigger.minSlotHeight, 50);
    assert.equal(bigger.topPadding, 13);
    assert.ok(bigger.slotGap >= resolveCalendarMetrics(16).slotGap);
  });

  test("every metric is a whole number of pixels", () => {
    // Half pixels here become blurred hairlines on the rules, since the grid is
    // positioned absolutely rather than laid out.
    for (const size of [12, 14, 16, 18, 20, 24]) {
      for (const value of Object.values(resolveCalendarMetrics(size))) {
        assert.equal(value, Math.round(value), `${size}px produced ${value}`);
      }
    }
  });
});

describe("the gutter reads as a clock", () => {
  test("the hour carries its meridiem and the half hour does not", () => {
    assert.equal(formatCalendarGutterLabel(8 * 60), "8 am");
    assert.equal(formatCalendarGutterLabel(8 * 60 + 30), "8:30");
    assert.equal(formatCalendarGutterLabel(12 * 60), "12 pm");
    assert.equal(formatCalendarGutterLabel(13 * 60), "1 pm");
    assert.equal(formatCalendarGutterLabel(19 * 60 + 30), "7:30");
  });

  test("labels run every half hour across the whole window", () => {
    const labels = buildCalendarTimeLabels();

    assert.equal(labels.length, 24);
    assert.equal(labels[0].totalMinutes, CALENDAR_START_MINUTES);
    assert.equal(labels[0].label, "8 am");
    assert.equal(labels.at(-1)?.label, "7:30");
    // The window's own end never gets a label: 8pm is the edge of the grid, not
    // a row in it.
    assert.ok(labels.every((label) => label.totalMinutes < CALENDAR_END_MINUTES));
  });

  test("a label knows whether it is on the hour, which is what draws a solid rule", () => {
    const labels = buildCalendarTimeLabels();
    assert.equal(labels[0].isHour, true);
    assert.equal(labels[1].isHour, false);
  });

  test("the now-line drops the meridiem, because the line is always today", () => {
    assert.equal(formatCalendarNowLabel(new Date(2026, 8, 9, 17, 5)), "5:05");
    assert.equal(formatCalendarNowLabel(new Date(2026, 8, 9, 0, 0)), "12:00");
  });
});

describe("the day divides into frames", () => {
  test("a ten-minute grid gives seventy-two frames, a fifteen gives forty-eight", () => {
    assert.equal(buildCalendarSlotFrameStarts(10).length, 72);
    assert.equal(buildCalendarSlotFrameStarts(15).length, 48);
  });

  test("frames start at the window and stop before its end", () => {
    const starts = buildCalendarSlotFrameStarts(15);
    assert.equal(starts[0], CALENDAR_START_MINUTES);
    assert.equal(starts.at(-1), CALENDAR_END_MINUTES - 15);
  });

  test("a zero or negative step yields nothing rather than hanging", () => {
    // The step is derived from a doctor's roster, which can be empty or absent.
    assert.deepEqual(buildCalendarSlotFrameStarts(0), []);
    assert.deepEqual(buildCalendarSlotFrameStarts(-15), []);
  });
});

describe("frames grow to hold what is booked into them", () => {
  const frameStarts = buildCalendarSlotFrameStarts(15);

  test("an empty grid is every frame at its minimum, stacked under the padding", () => {
    const layout = layoutCalendarSlotFrames({
      frameStarts,
      frameDurationMinutes: 15,
      minSlotHeight: 40,
      topPadding: 10,
    });

    assert.equal(layout.slotFrameTops.get(CALENDAR_START_MINUTES), 10);
    assert.equal(layout.slotFrameTops.get(CALENDAR_START_MINUTES + 15), 50);
    assert.equal(layout.dynamicTotalHeight, 10 + 48 * 40);
  });

  test("a demand raises every frame it covers, and only those", () => {
    const layout = layoutCalendarSlotFrames({
      frameStarts,
      frameDurationMinutes: 15,
      minSlotHeight: 40,
      topPadding: 10,
      // A 30-minute booking showing three cards.
      demands: [
        { startMinutes: 9 * 60, endMinutes: 9 * 60 + 30, height: 120 },
      ],
    });

    assert.equal(layout.slotFrameHeights.get(9 * 60), 120);
    assert.equal(layout.slotFrameHeights.get(9 * 60 + 15), 120);
    assert.equal(layout.slotFrameHeights.get(9 * 60 + 30), 40);
    assert.equal(layout.slotFrameHeights.get(9 * 60 - 15), 40);
  });

  test("two demands over one frame take the taller, not the sum", () => {
    // The columns are laid out side by side against one set of frames, so a
    // frame has to be as tall as its busiest lane — not as tall as all of them
    // together, which would leave every other column a screen of white space.
    const layout = layoutCalendarSlotFrames({
      frameStarts,
      frameDurationMinutes: 15,
      minSlotHeight: 40,
      topPadding: 10,
      demands: [
        { startMinutes: 9 * 60, endMinutes: 9 * 60 + 15, height: 80 },
        { startMinutes: 9 * 60, endMinutes: 9 * 60 + 15, height: 120 },
      ],
    });

    assert.equal(layout.slotFrameHeights.get(9 * 60), 120);
  });

  test("a demand shorter than the minimum never shrinks a frame", () => {
    const layout = layoutCalendarSlotFrames({
      frameStarts,
      frameDurationMinutes: 15,
      minSlotHeight: 40,
      topPadding: 10,
      demands: [{ startMinutes: 9 * 60, endMinutes: 9 * 60 + 15, height: 12 }],
    });

    assert.equal(layout.slotFrameHeights.get(9 * 60), 40);
  });

  test("an expanded frame pushes everything below it down", () => {
    const layout = layoutCalendarSlotFrames({
      frameStarts,
      frameDurationMinutes: 15,
      minSlotHeight: 40,
      topPadding: 10,
      demands: [{ startMinutes: 8 * 60, endMinutes: 8 * 60 + 15, height: 120 }],
    });

    assert.equal(layout.slotFrameTops.get(8 * 60), 10);
    assert.equal(layout.slotFrameTops.get(8 * 60 + 15), 130);
    assert.equal(layout.dynamicTotalHeight, 10 + 120 + 47 * 40);
  });
});

describe("placing a minute on the grid", () => {
  const frameStarts = buildCalendarSlotFrameStarts(15);
  const layout = layoutCalendarSlotFrames({
    frameStarts,
    frameDurationMinutes: 15,
    minSlotHeight: 40,
    topPadding: 10,
  });
  const at = (minutes: number, extra = {}) =>
    getCalendarTimePosition(minutes, layout.slotFrameTops, layout.slotFrameHeights, {
      frameDurationMinutes: 15,
      fallbackSlotHeight: 40,
      totalHeight: layout.dynamicTotalHeight,
      ...extra,
    });

  test("a frame boundary lands on that frame's top", () => {
    assert.equal(at(8 * 60), 10);
    assert.equal(at(8 * 60 + 15), 50);
  });

  test("a time inside a frame is interpolated across it", () => {
    // Five minutes into a 15-minute frame is a third of the way down. Compared
    // loosely because the answer is not representable in binary and the exact
    // bits depend on the order the multiply and divide happen in.
    assert.ok(Math.abs(at(8 * 60 + 5) - (10 + 40 / 3)) < 1e-9);
  });

  test("interpolation follows the frame's real height, not its minimum", () => {
    const stretched = layoutCalendarSlotFrames({
      frameStarts,
      frameDurationMinutes: 15,
      minSlotHeight: 40,
      topPadding: 10,
      demands: [{ startMinutes: 8 * 60, endMinutes: 8 * 60 + 15, height: 120 }],
    });

    const half = getCalendarTimePosition(
      8 * 60 + 7.5,
      stretched.slotFrameTops,
      stretched.slotFrameHeights,
      { frameDurationMinutes: 15, fallbackSlotHeight: 40 },
    );

    // Halfway through a frame that grew to 120px, not halfway through 40.
    assert.equal(half, 10 + 60);
  });

  /**
   * The regression this module was extracted to fix.
   *
   * A slot running to the end of the day asks where 8pm is. There is no 8pm
   * frame — the last one starts at 7:45 — so both private copies of this
   * arithmetic returned 0, which put the slot's foot above its head and left the
   * last row of every column one pixel tall.
   */
  test("the end of the window is the foot of the grid, not the top of it", () => {
    assert.equal(at(CALENDAR_END_MINUTES), layout.dynamicTotalHeight);
    const lastSlotTop = at(CALENDAR_END_MINUTES - 15);
    assert.ok(
      at(CALENDAR_END_MINUTES) - lastSlotTop > 0,
      "the last slot of the day has no height",
    );
    assert.equal(at(CALENDAR_END_MINUTES) - lastSlotTop, 40);
  });

  test("clamping pins a time outside the window to its nearest edge", () => {
    // A procedure can be booked at an hour the grid does not draw; the grid
    // still has to put its card somewhere a person can see it.
    assert.equal(at(6 * 60, { clampToWindow: true }), 10);
    assert.equal(
      at(23 * 60, { clampToWindow: true }),
      layout.dynamicTotalHeight,
    );
  });

  test("without clamping an out-of-window time is not forced onto the grid", () => {
    // OPD does not clamp: everything it draws comes from a session inside the
    // window already, and silently moving a stray entry would hide a bug rather
    // than show it.
    assert.equal(at(6 * 60), 0);
  });

  test("frames can be counted from the window rather than from midnight", () => {
    // Both grids count from the window's start, where the frames are laid.
    // For a step that divides 8:00 the answer is the same either way.
    const anchored = at(8 * 60 + 5, { originMinutes: CALENDAR_START_MINUTES });
    assert.equal(anchored, at(8 * 60 + 5));
  });

  test("an unmeasured grid falls back rather than dividing by nothing", () => {
    const position = getCalendarTimePosition(9 * 60, new Map(), new Map(), {
      frameDurationMinutes: 15,
      fallbackSlotHeight: 40,
    });
    assert.equal(Number.isFinite(position), true);
    assert.equal(position, 0);
  });
});

describe("slot lengths that do not divide the window's start", () => {
  // 35-minute slots: frames run 8:00, 8:35, 9:10 … and a sitting starting at
  // 9:00 never starts on one. This is the length that blanked Dr Vishwas's
  // OPD column on npm (21-10-2026).
  const frameStarts = buildCalendarSlotFrameStarts(35);
  const layout = layoutCalendarSlotFrames({
    frameStarts,
    frameDurationMinutes: 35,
    minSlotHeight: 40,
    topPadding: 10,
  });
  const at = (minutes: number) =>
    getCalendarTimePosition(
      minutes,
      layout.slotFrameTops,
      layout.slotFrameHeights,
      {
        frameDurationMinutes: 35,
        fallbackSlotHeight: 40,
        originMinutes: CALENDAR_START_MINUTES,
        totalHeight: layout.dynamicTotalHeight,
      },
    );

  test("counted from the window, every time finds its frame and moves down the day", () => {
    const nine = at(9 * 60);
    const nineThirtyFive = at(9 * 60 + 35);
    const noon = at(12 * 60);
    assert.ok(nine > 10, "9:00 is below the first frame");
    assert.equal(nineThirtyFive - nine, 40, "one slot is one frame high");
    assert.ok(noon > nineThirtyFive);
  });

  test("counted from midnight, nothing finds a frame — the old blank column", () => {
    const fromMidnight = (minutes: number) =>
      getCalendarTimePosition(
        minutes,
        layout.slotFrameTops,
        layout.slotFrameHeights,
        { frameDurationMinutes: 35, fallbackSlotHeight: 40 },
      );
    assert.equal(fromMidnight(9 * 60), 0);
    assert.equal(fromMidnight(12 * 60), 0);
  });

  test("a booking off the frame boundaries still grows the frames under it", () => {
    const grown = layoutCalendarSlotFrames({
      frameStarts,
      frameDurationMinutes: 35,
      minSlotHeight: 40,
      topPadding: 10,
      // Two cards in the 9:00–9:35 slot, which straddles 8:35 and 9:10.
      demands: [
        { startMinutes: 9 * 60, endMinutes: 9 * 60 + 35, height: 80 },
      ],
    });
    assert.equal(grown.slotFrameHeights.get(8 * 60 + 35), 80);
    assert.equal(grown.slotFrameHeights.get(9 * 60 + 10), 80);
    assert.equal(grown.slotFrameHeights.get(8 * 60), 40);
    assert.equal(grown.slotFrameHeights.get(9 * 60 + 45), 40);
    // No phantom frames outside the grid.
    assert.equal(grown.slotFrameHeights.size, frameStarts.length);
  });
});

describe("the now-line only appears where it means something", () => {
  test("today is today in local time, not UTC", () => {
    const now = new Date(2026, 8, 9, 23, 30);
    assert.equal(isCalendarDateToday(new Date(2026, 8, 9), now), true);
    assert.equal(isCalendarDateToday(new Date(2026, 8, 10), now), false);
    assert.equal(isCalendarDateToday(new Date(2025, 8, 9), now), false);
  });

  test("the clock has to be inside the drawn window", () => {
    assert.equal(isNowWithinCalendarWindow(CALENDAR_START_MINUTES), true);
    assert.equal(isNowWithinCalendarWindow(CALENDAR_START_MINUTES - 1), false);
    // 8pm exactly is the edge, and the edge is past the last row.
    assert.equal(isNowWithinCalendarWindow(CALENDAR_END_MINUTES), false);
    assert.equal(isNowWithinCalendarWindow(CALENDAR_END_MINUTES - 1), true);
  });
});

describe("the body's markup is the appointments calendar's, unchanged", () => {
  test("the gutter keeps the width and the header the height OPD renders", () => {
    // A222: the badge used to sit 4px above the button, which put its top on
    // the toolbar's edge where the frame clipped it. It stays inside now.
    assert.equal(G.GRID_CORNER_BADGE.includes("-top-0.5 -right-1.5"), true);
    assert.equal(
      G.GRID_GUTTER_LABEL_ROW,
      "absolute w-full flex justify-end pr-1.5 md:pr-2 -translate-y-[7px]",
    );
    // The label shrinks on a phone, where the gutter is 44px rather than 58.
    assert.equal(G.GRID_GUTTER_LABEL, "text-[0.5625rem] md:text-[0.625rem]");
  });

  test("a lane column keeps its minimum widths on both breakpoints", () => {
    // The desktop minimum is a variable the grid frame sets, because it depends
    // on what a column is: one doctor's day needs room for a name and a badge,
    // where a week's day only has to fit seven of itself on the screen. The
    // fallback in the class is the doctor width, so a caller that sets nothing
    // gets exactly what this used to be. A phone keeps its own 160px either way.
    const MIN = /min-w-\[160px\] md:min-w-\[var\(--cal-lane-min-width,240px\)\]/;
    assert.match(G.LANE_COLUMN, MIN);
    assert.match(G.LANE_SKELETON_COLUMN, MIN);
    assert.match(G.LANE_EMPTY_STATE, MIN);
    // The header above the column takes the same variable, or the two would
    // scroll out of step.
    assert.match(SHELL_STYLES, MIN);

    assert.equal(G.LANE_MIN_WIDTH_VAR, "--cal-lane-min-width");
    assert.equal(G.LANE_MIN_WIDTH_DOCTOR, "240px");
    // Narrow enough that seven fit side by side down to about a 1,050px grid.
    assert.equal(G.LANE_MIN_WIDTH_DAY, "140px");
  });

  test("an empty cell's three states are distinct and only one is clickable", () => {
    assert.match(G.EMPTY_SLOT_CLOSED, /cursor-not-allowed/);
    assert.match(G.EMPTY_SLOT_OPEN, /cursor-pointer/);
    assert.match(G.EMPTY_SLOT_SELECTED, /cursor-pointer/);
    // The selected cell lifts above its neighbours; the other two sit under the
    // booked cards, which are z-10.
    assert.match(G.EMPTY_SLOT_SELECTED, /z-20/);
    assert.match(G.EMPTY_SLOT_OPEN, /z-\[5\]/);
    assert.match(G.EMPTY_SLOT_CLOSED, /z-\[5\]/);
  });

  test("the now-line is drawn over the grid without catching the pointer", () => {
    assert.match(G.NOW_LINE_WRAPPER, /pointer-events-none/);
    assert.match(G.NOW_LINE_WRAPPER, /z-20/);
    assert.equal(G.NOW_LINE_HEADER_BLEED, 8);
  });

  test("the scrollbar hides itself again after a beat", () => {
    assert.equal(G.GRID_SCROLL_IDLE_MS, 1200);
  });
});

describe("both calendars draw the body from here, rather than each their own", () => {
  /**
   * The point of the exercise. The two grids had drifted — different row
   * heights, different gaps, one of them ignoring the clinic's text size — and
   * nothing could see it, because each screen's tests only read that screen.
   */
  test("each renders the shared frame, gutter, cell and now-line", () => {
    for (const [name, source] of [
      ["appointments calendar", OPD],
      ["procedure calendar", PROCEDURE],
    ] as const) {
      for (const component of [
        "CalendarGridFrame",
        "CalendarTimeGutter",
        "CalendarLaneColumn",
        "CalendarLaneRules",
        "CalendarEmptySlot",
        "CalendarNowLine",
        "CalendarLaneSkeletons",
        "CalendarGridEmptyState",
        "CalendarClosedDayBanner",
      ]) {
        assert.match(
          source,
          new RegExp(`<${component}\\b`),
          `the ${name} must render ${component} from the shared grid`,
        );
      }
    }
  });

  test("neither keeps a private copy of the arithmetic", () => {
    for (const [name, source] of [
      ["appointments calendar", OPD],
      ["procedure calendar", PROCEDURE],
    ] as const) {
      assert.match(source, /getCalendarTimePosition\(/, name);
      assert.match(source, /layoutCalendarSlotFrames\(/, name);
      assert.doesNotMatch(
        source,
        /function getTimePosition\(/,
        `the ${name} kept its own copy of the position arithmetic`,
      );
      assert.doesNotMatch(
        source,
        /const CALENDAR_START_HOUR = \d+;/,
        `the ${name} kept its own copy of the window`,
      );
    }
  });

  test("neither keeps a private copy of the closure load or the viewport", () => {
    for (const [name, source] of [
      ["appointments calendar", OPD],
      ["procedure calendar", PROCEDURE],
    ] as const) {
      assert.match(source, /useCalendarClosures\(/, name);
      assert.match(source, /useCalendarIsMobile\(\)/, name);
      assert.match(source, /useCalendarClock\(\)/, name);
      assert.match(source, /useCalendarScrollSync\(\)/, name);
      assert.doesNotMatch(
        source,
        /clinicHolidaysService\.listHolidays/,
        `the ${name} still loads closures itself`,
      );
      assert.doesNotMatch(
        source,
        /window\.innerWidth < 768/,
        `the ${name} still decides on its own what a small screen is`,
      );
    }
  });
});

describe("a slot whose time has gone is no longer offered", () => {
  const now = new Date(2026, 9, 16, 10, 30);

  test("every slot on an earlier day is past", () => {
    assert.equal(isCalendarSlotPast("2026-10-15", 20 * 60, now), true);
  });

  test("today, a slot is past once its start time has gone", () => {
    assert.equal(isCalendarSlotPast("2026-10-16", 10 * 60 + 25, now), true);
    // The slot starting this very minute is still offered.
    assert.equal(isCalendarSlotPast("2026-10-16", 10 * 60 + 30, now), false);
    assert.equal(isCalendarSlotPast("2026-10-16", 10 * 60 + 35, now), false);
  });

  test("a later day is never past", () => {
    assert.equal(isCalendarSlotPast("2026-10-17", 9 * 60, now), false);
  });
});

// A221: the procedure calendar's corner looked like a button and did nothing.
// A corner with nothing to open still reads as a label; the procedure
// calendar's now opens "Select visible staff", OPD's dialog for its people.
describe("a corner without an action is not a button", () => {
  const grid = fs.readFileSync(path.join(dir, "CalendarGrid.tsx"), "utf8");

  test("CalendarGridCorner renders a plain label when it has no onClick", () => {
    assert.match(grid, /if \(!onClick\) \{/);
    assert.match(grid, /<span className=\{G\.GRID_CORNER_STATIC\}>/);
    assert.doesNotMatch(G.GRID_CORNER_STATIC, /hover:|cursor-pointer/);
    assert.match(G.GRID_CORNER_STATIC, /cursor-default/);
  });

  test("both calendars' corners open their visible-columns dialog", () => {
    const procedures = fs.readFileSync(
      path.join(dir, "../../procedures/ProcedureScheduleCalendar.tsx"),
      "utf8",
    );
    const opd = fs.readFileSync(
      path.join(dir, "../../schedule/ScheduleCalendarPage.tsx"),
      "utf8",
    );
    // Up to the element's own closing "/>", on a line of its own.
    const corner = (source: string) =>
      /<CalendarGridCorner[\s\S]*?\n\s*\/>/.exec(source)?.[0] ?? "";
    assert.match(
      corner(procedures),
      /onClick=\{\(\) => setIsVisibleStaffDialogOpen\(true\)\}/,
    );
    assert.match(
      corner(opd),
      /onClick=\{\(\) => setIsVisibleDoctorsDialogOpen\(true\)\}/,
    );
  });
});
