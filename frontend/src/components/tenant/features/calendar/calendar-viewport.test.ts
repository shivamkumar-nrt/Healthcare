import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { findSharedLaneClosure } from "./useCalendarClosures.ts";
import type { CalendarLaneClosure } from "../schedule/calendar-closures.ts";

/**
 * The plumbing both day calendars share: what is shut, how wide the screen is,
 * and keeping three scroll boxes moving as one.
 *
 * `findSharedLaneClosure` is the only decision here that can be tested as a
 * function; the hooks around it are React, which this project does not render in
 * tests, so they are pinned as source contracts instead — which is what the rest
 * of this file does.
 */

const dir = import.meta.dirname;
const VIEWPORT = fs.readFileSync(path.join(dir, "useCalendarViewport.ts"), "utf8");
const OPD = fs.readFileSync(
  path.join(dir, "../schedule/ScheduleCalendarPage.tsx"),
  "utf8",
);
const PROCEDURE = fs.readFileSync(
  path.join(dir, "../procedures/ProcedureScheduleCalendar.tsx"),
  "utf8",
);
const CLOSURES = fs.readFileSync(path.join(dir, "useCalendarClosures.ts"), "utf8");

const holiday = (reason: string): CalendarLaneClosure =>
  ({ kind: "holiday", badge: "Holiday", reason }) as CalendarLaneClosure;
const leave = (reason: string): CalendarLaneClosure =>
  ({ kind: "leave", badge: "Leave", reason }) as CalendarLaneClosure;

describe("only a closure every column shares earns the banner", () => {
  const lanes = [
    { id: "a", doctorId: "doc-1" },
    { id: "b", doctorId: "doc-2" },
  ];

  test("a holiday shutting every column is announced once above the grid", () => {
    const closures = new Map([
      ["a", holiday("Diwali")],
      ["b", holiday("Diwali")],
    ]);
    assert.equal(findSharedLaneClosure(lanes, closures)?.reason, "Diwali");
  });

  test("one doctor's leave never speaks for the day", () => {
    // It belongs on that doctor's column and nowhere else; a banner saying the
    // clinic is closed when one surgeon is away is simply wrong.
    const closures = new Map([["a", leave("Annual leave")]]);
    assert.equal(findSharedLaneClosure(lanes, closures), null);
  });

  test("a holiday covering only some columns is not the day's story either", () => {
    const closures = new Map([["a", holiday("Diwali")]]);
    assert.equal(findSharedLaneClosure(lanes, closures), null);
  });

  test("two different holidays across the columns share nothing to announce", () => {
    // The doctor-date view puts a week of dates side by side, so the columns can
    // genuinely be closed for different reasons.
    const closures = new Map([
      ["a", holiday("Diwali")],
      ["b", holiday("Christmas")],
    ]);
    assert.equal(findSharedLaneClosure(lanes, closures), null);
  });

  test("a grid with no columns has nothing to say", () => {
    assert.equal(findSharedLaneClosure([], new Map()), null);
  });
});

describe("closures are loaded once, for whichever calendar is asking", () => {
  test("both sources are read, and neither failure takes the calendar down", () => {
    // A role that cannot read closures should still get a working calendar; it
    // is no worse off than it was before any of this existed.
    assert.match(CLOSURES, /Promise\.allSettled\(\[/);
    assert.match(CLOSURES, /clinicHolidaysService\.listHolidays/);
    assert.match(CLOSURES, /schedulesService\.getScheduleLeaves/);
    assert.match(CLOSURES, /holidayResult\.status === "fulfilled"/);
    assert.match(CLOSURES, /leaveResult\.status === "fulfilled"/);
  });

  test("the load is abandoned rather than applied after unmount", () => {
    assert.match(CLOSURES, /let active = true;/);
    assert.match(CLOSURES, /if \(!active\) \{/);
  });

  test("it reloads when the branch changes, since closures are branch-scoped", () => {
    assert.match(CLOSURES, /\}, \[branchId\]\);/);
  });

  test("a column can carry its own date, for a grid whose columns are dates", () => {
    // Without this the doctor-date view would resolve every column against the
    // date in view and close a whole week for one day's holiday.
    assert.match(CLOSURES, /dateKey: lane\.dateKey \?\? dateKey/);
  });
});

describe("the viewport is one answer, not one per calendar", () => {
  test("small is Tailwind's own md, read in JavaScript", () => {
    assert.match(VIEWPORT, /CALENDAR_MOBILE_BREAKPOINT = 768/);
    assert.match(VIEWPORT, /window\.innerWidth < CALENDAR_MOBILE_BREAKPOINT/);
  });

  test("the resize listener is removed, or every mount leaks a handler", () => {
    assert.match(VIEWPORT, /removeEventListener\("resize", check\)/);
  });

  test("the clock ticks every second, because the toolbar shows seconds", () => {
    assert.match(VIEWPORT, /setInterval\(\(\) => setNow\(new Date\(\)\), 1000\)/);
    assert.match(VIEWPORT, /clearInterval\(timer\)/);
  });

  test("the header follows the body sideways and the gutter follows it down", () => {
    assert.match(VIEWPORT, /headerRef\.current\.scrollLeft = target\.scrollLeft/);
    assert.match(VIEWPORT, /gutterRef\.current\.scrollTop = target\.scrollTop/);
  });

  test("the scrollbar is revealed on use and hidden again after a beat", () => {
    assert.match(VIEWPORT, /classList\.add\("is-scrolling"\)/);
    assert.match(VIEWPORT, /classList\.remove\("is-scrolling"\)/);
    assert.match(VIEWPORT, /GRID_SCROLL_IDLE_MS/);
  });

  test("the idle timer is cleared on unmount", () => {
    // It fires against a node that is gone otherwise, once per scroll gesture.
    assert.match(VIEWPORT, /clearTimeout\(idleTimerRef\.current\)/);
  });

  test("a programmatic scroll also moves the gutter and the overlay with it", () => {
    // The now-line is positioned from state rather than from the DOM, so a jump
    // that only set scrollTop would leave the line behind at the old offset.
    assert.match(VIEWPORT, /const scrollBodyTo = useCallback/);
    assert.match(VIEWPORT, /requestAnimationFrame\(\(\) => setScrollTop\(top\)\)/);
  });
});

describe("a narrow screen does not open the sidebar on top of the grid", () => {
  /*
   * Below the breakpoint the sidebar is a full-screen sheet rather than a
   * column, so an open one is the whole screen with the calendar behind it —
   * the procedure calendar opened at 476px showing no calendar at all.
   *
   * The two screens each had their own answer and both were wrong: the
   * appointments page read `window.innerWidth` once in a `useState`
   * initialiser, right on load and never again, so narrowing the window left
   * the sheet over the grid; the procedure calendar hardcoded `true`, so it
   * covered its own grid at every narrow width. One hook now, for both.
   */
  test("both calendars take their sidebar state from the shared hook", () => {
    assert.match(VIEWPORT, /export function useCalendarSidebarState/);
    assert.match(OPD, /useCalendarSidebarState\(\)/);
    assert.match(PROCEDURE, /useCalendarSidebarState\(\)/);
    // Neither keeps a private answer that can drift from the other's.
    assert.doesNotMatch(OPD, /window\.innerWidth >= 768/);
    assert.doesNotMatch(PROCEDURE, /const \[sidebarOpen, setSidebarOpen\] = useState\(true\)/);
  });

  test("it reacts to crossing the breakpoint, not just to the first render", () => {
    const hook = VIEWPORT.slice(
      VIEWPORT.indexOf("export function useCalendarSidebarState"),
      VIEWPORT.indexOf("A clock that ticks once a second"),
    );
    // Closed on the way down, reopened on the way back up.
    assert.match(hook, /setIsOpen\(!isMobile\)/);
    // Adjusted during render, not in an effect: React re-runs the component
    // before painting, where an effect would let a sheet flash over the
    // calendar for a frame. It is also what the lint rule asks for.
    assert.match(hook, /if \(previousIsMobile !== isMobile\)/);
    assert.doesNotMatch(hook, /useEffect/);
  });

  test("opening it deliberately on a phone leaves it open", () => {
    // A clamp would slam it shut again on the next render; only a crossing
    // moves it, and the previous value is what makes that a crossing.
    const hook = VIEWPORT.slice(
      VIEWPORT.indexOf("export function useCalendarSidebarState"),
      VIEWPORT.indexOf("A clock that ticks once a second"),
    );
    assert.match(hook, /const \[previousIsMobile, setPreviousIsMobile\] = useState\(isMobile\)/);
    assert.match(hook, /setPreviousIsMobile\(isMobile\)/);
  });
});
