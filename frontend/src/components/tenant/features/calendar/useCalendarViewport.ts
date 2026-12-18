"use client";

import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { GRID_SCROLL_IDLE_MS } from "./grid/calendar-grid.styles";

/**
 * The browser-facing plumbing every day/week calendar needs and neither of them
 * should own privately: how wide the screen is, what time it is, and keeping
 * three scroll boxes moving as one.
 */

/**
 * The breakpoint at which the calendar stops being a desktop grid.
 *
 * Most of the grid is responsive through `md:` classes, but the time gutter's
 * width, the sidebar's width and whether an unpinned sidebar dims the page
 * behind it are set in inline styles or computed layout, so a class cannot
 * express them. This is Tailwind's own `md`, read in JavaScript.
 */
export const CALENDAR_MOBILE_BREAKPOINT = 768;

/** Whether the viewport is narrower than the calendar's desktop layout needs. */
export function useCalendarIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const check = () =>
      setIsMobile(window.innerWidth < CALENDAR_MOBILE_BREAKPOINT);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  return isMobile;
}

export interface CalendarSidebarState {
  isOpen: boolean;
  setIsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isPinned: boolean;
  setIsPinned: React.Dispatch<React.SetStateAction<boolean>>;
  /** True while the sidebar is a sheet over the grid rather than a column. */
  isMobile: boolean;
}

/**
 * Whether the day's list is showing, and what it is showing *as*.
 *
 * Above the breakpoint the sidebar is a column beside the grid and open is the
 * right default: both are visible at once. Below it there is no room for two
 * columns, so it becomes a full-screen sheet — and an open sheet is the whole
 * screen, with the calendar completely behind it. A calendar that opens showing
 * no calendar is what this exists to prevent.
 *
 * The two calendars each had their own answer and both were wrong. The
 * appointments page read `window.innerWidth` once, in a `useState` initialiser,
 * so it was right on load and never again — narrow the window and the sheet
 * stayed open over the grid. The procedure calendar hardcoded `true`, so it
 * covered its own grid at every narrow width, load included.
 *
 * Reacting to the *crossing* rather than clamping the value is what keeps this
 * from fighting the person using it: opening the sheet deliberately on a phone
 * leaves it open, because nothing has crossed the breakpoint since.
 */
export function useCalendarSidebarState(): CalendarSidebarState {
  const isMobile = useCalendarIsMobile();
  const [isOpen, setIsOpen] = useState(true);
  const [isPinned, setIsPinned] = useState(true);
  // Adjusted during render rather than in an effect. React re-runs the
  // component immediately on a set made this way, before anything is painted,
  // where an effect would let the wrong state reach the screen for a frame —
  // and on this screen that frame is a sheet flashing over the calendar.
  const [previousIsMobile, setPreviousIsMobile] = useState(isMobile);

  if (previousIsMobile !== isMobile) {
    setPreviousIsMobile(isMobile);
    // Narrow: the column became a sheet, so get it off the grid. Wide: there is
    // room for both again, so put the column back.
    setIsOpen(!isMobile);
  }

  return { isOpen, setIsOpen, isPinned, setIsPinned, isMobile };
}

/**
 * A clock that ticks once a second.
 *
 * Once a second rather than once a minute because the toolbar shows seconds; the
 * now-line only needs the minute and re-renders harmlessly alongside it.
 */
export function useCalendarClock(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return now;
}

export interface CalendarScrollSync {
  bodyRef: React.RefObject<HTMLDivElement | null>;
  headerRef: React.RefObject<HTMLDivElement | null>;
  gutterRef: React.RefObject<HTMLDivElement | null>;
  /** The body's vertical offset, which the now-line overlay is drawn against. */
  scrollTop: number;
  onBodyScroll: React.UIEventHandler<HTMLDivElement>;
  /** Jump the body to a pixel offset and keep the overlay with it. */
  scrollBodyTo: (top: number) => void;
}

/**
 * Keep the lane headers and the time gutter with the body they belong to.
 *
 * The body is the only cell with a scrollbar; the header follows it sideways
 * and the gutter follows it down. The bar itself is hidden until it is used —
 * an `is-scrolling` class that expires after a beat — so a column that is
 * already narrow on a phone does not carry a permanent stripe.
 */
export function useCalendarScrollSync(): CalendarScrollSync {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scrollTop, setScrollTop] = useState(0);

  useEffect(
    () => () => {
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
      }
    },
    [],
  );

  const onBodyScroll = useCallback<React.UIEventHandler<HTMLDivElement>>(
    (event) => {
      const target = event.currentTarget;

      if (headerRef.current) {
        headerRef.current.scrollLeft = target.scrollLeft;
      }
      if (gutterRef.current) {
        gutterRef.current.scrollTop = target.scrollTop;
      }

      target.classList.add("is-scrolling");
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
      }
      idleTimerRef.current = setTimeout(() => {
        target.classList.remove("is-scrolling");
      }, GRID_SCROLL_IDLE_MS);

      setScrollTop(target.scrollTop);
    },
    [],
  );

  const scrollBodyTo = useCallback((top: number) => {
    const container = bodyRef.current;
    if (!container) {
      return;
    }
    container.scrollTop = top;
    if (gutterRef.current) {
      gutterRef.current.scrollTop = top;
    }
    // The overlay is positioned from state, not from the DOM, so it has to be
    // told separately — and after paint, or it is drawn against the old offset.
    requestAnimationFrame(() => setScrollTop(top));
  }, []);

  return { bodyRef, headerRef, gutterRef, scrollTop, onBodyScroll, scrollBodyTo };
}
