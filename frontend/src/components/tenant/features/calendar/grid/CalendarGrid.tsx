"use client";

import * as React from "react";
import { Ban, CalendarClock, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/components/ui/utils";
import { CalendarTooltip } from "../shell/CalendarTooltip";
import { CalendarEmptySlotLabel } from "../shell/CalendarShell";
import type { CalendarLaneClosureSummary } from "../shell/calendar-shell.types";
import * as G from "./calendar-grid.styles";
import {
  CALENDAR_GUTTER_WIDTH,
  CALENDAR_GUTTER_WIDTH_MOBILE,
  CALENDAR_HEADER_ROW_HEIGHT,
  type CalendarTimeLabel,
} from "./calendar-grid.geometry";

/**
 * The body shared by every day/week calendar in the product.
 *
 * The sibling `shell/` module owns the chrome above the grid; this one owns the
 * grid itself. Between them the OPD appointments calendar and the procedure
 * calendar render the same screen from the same source, and each keeps only
 * what is genuinely its own: what a column stands for, what fills a cell, and
 * what happens when one is clicked.
 *
 * Nothing here knows about appointments or procedures. Lanes, cards and the
 * corner control arrive as children or render props.
 */

// ---------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------

/**
 * The two-by-two frame: corner, lane headers, time gutter, body.
 *
 * The three scrolling cells are separate elements rather than one scroll box so
 * the headers can stay put vertically and the gutter horizontally. That only
 * works while their scroll offsets are driven from the body, which is what
 * `useCalendarScrollSync` does.
 */
export function CalendarGridFrame({
  isMobile,
  corner,
  header,
  gutter,
  body,
  overlay,
  headerRef,
  gutterRef,
  bodyRef,
  onBodyScroll,
  laneMinWidth,
}: {
  isMobile: boolean;
  corner: React.ReactNode;
  header: React.ReactNode;
  gutter: React.ReactNode;
  body: React.ReactNode;
  /** The now-line, which spans gutter and body and so sits above both. */
  overlay?: React.ReactNode;
  headerRef: React.RefObject<HTMLDivElement | null>;
  gutterRef: React.RefObject<HTMLDivElement | null>;
  bodyRef: React.RefObject<HTMLDivElement | null>;
  onBodyScroll: React.UIEventHandler<HTMLDivElement>;
  /**
   * How narrow a lane may get before the grid scrolls sideways.
   *
   * Set by the caller because it depends on what a column is: one doctor's day
   * needs room for a name and a badge, where a week's day only has to fit
   * seven of itself on the screen at once.
   */
  laneMinWidth?: string;
}) {
  return (
    <div
      className={G.GRID_FRAME}
      style={{
        display: "grid",
        gridTemplateColumns: `${
          isMobile ? CALENDAR_GUTTER_WIDTH_MOBILE : CALENDAR_GUTTER_WIDTH
        }px 1fr`,
        gridTemplateRows: `${CALENDAR_HEADER_ROW_HEIGHT}px 1fr`,
        [G.LANE_MIN_WIDTH_VAR]: laneMinWidth ?? G.LANE_MIN_WIDTH_DOCTOR,
      } as React.CSSProperties}
    >
      <div className={G.GRID_CORNER}>{corner}</div>
      <div ref={headerRef} className={G.GRID_HEADER_STRIP}>
        <div className="flex h-full">{header}</div>
      </div>
      <div ref={gutterRef} className={G.GRID_GUTTER}>
        {gutter}
      </div>
      <div ref={bodyRef} className={G.GRID_BODY} onScroll={onBodyScroll}>
        {body}
      </div>
      {overlay}
    </div>
  );
}

/**
 * The control in the corner above the gutter.
 *
 * OPD picks which doctors are shown, the procedure calendar which staff — both
 * through `CalendarVisibleLanesDialog`. The badge carries however many columns
 * that choice produced. Without an `onClick` it draws as a plain label.
 */
export function CalendarGridCorner({
  icon,
  title,
  badgeCount,
  onClick,
  disabled = false,
  srLabel,
}: {
  icon: React.ReactNode;
  title: string;
  /**
   * The badge over the icon. Null draws none — which is different from zero,
   * because "no columns to choose from" and "none chosen" are different states
   * and only the first should be silent.
   */
  badgeCount?: number | null;
  onClick?: () => void;
  disabled?: boolean;
  srLabel: string;
}) {
  const badge =
    badgeCount === null || badgeCount === undefined ? null : (
      <span className={G.GRID_CORNER_BADGE}>{badgeCount}</span>
    );
  // Nothing to open: a label, not a button that ignores the click.
  if (!onClick) {
    return (
      <CalendarTooltip label={title} side="right">
        <span className={G.GRID_CORNER_STATIC}>
          {icon}
          {badge}
          <span className="sr-only">{srLabel}</span>
        </span>
      </CalendarTooltip>
    );
  }
  return (
    <CalendarTooltip label={title} side="right" disabled={disabled}>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={onClick}
        disabled={disabled}
        className={G.GRID_CORNER_BUTTON}
      >
        {icon}
        {badge}
        <span className="sr-only">{srLabel}</span>
      </Button>
    </CalendarTooltip>
  );
}

// ---------------------------------------------------------------------------
// Gutter and rules
// ---------------------------------------------------------------------------

/** The half-hourly labels down the left of the grid. */
export function CalendarTimeGutter({
  labels,
  totalHeight,
  getTop,
}: {
  labels: CalendarTimeLabel[];
  totalHeight: number;
  getTop: (totalMinutes: number) => number;
}) {
  return (
    <div className="relative" style={{ height: totalHeight }}>
      {labels.map((label) => (
        <div
          key={label.totalMinutes}
          className={G.GRID_GUTTER_LABEL_ROW}
          style={{ top: getTop(label.totalMinutes) }}
        >
          <span
            className={cn(
              G.GRID_GUTTER_LABEL,
              label.isHour
                ? G.GRID_GUTTER_LABEL_HOUR
                : G.GRID_GUTTER_LABEL_HALF_HOUR,
            )}
          >
            {label.label}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The rules across one lane: solid on the hour, dashed on the half.
 *
 * Drawn per lane rather than once behind them all because each lane is its own
 * positioning context, and a rule painted across the body would sit under the
 * column borders rather than inside them.
 */
export function CalendarLaneRules({
  laneId,
  labels,
  getTop,
}: {
  laneId: string;
  labels: CalendarTimeLabel[];
  getTop: (totalMinutes: number) => number;
}) {
  return (
    <>
      {labels.map((label) => (
        <div
          key={`${laneId}-rule-${label.totalMinutes}`}
          className={cn(
            "absolute w-full border-t",
            label.isHour ? G.LANE_RULE_HOUR : G.LANE_RULE_HALF_HOUR,
          )}
          style={{ top: getTop(label.totalMinutes) }}
        />
      ))}
    </>
  );
}

/** One column of the body, sized to the grid and holding its own cards. */
export function CalendarLaneColumn({
  totalHeight,
  children,
}: {
  totalHeight: number;
  children: React.ReactNode;
}) {
  return (
    <div className={G.LANE_COLUMN} style={{ height: totalHeight }}>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------

/**
 * A bookable cell.
 *
 * A closed cell stays on screen so the day still reads as a day, but it stops
 * being an offer: the booking API refuses the date, so an "Add" here would only
 * lead into a rejection. It carries no label and no reason either — those are
 * stated once in the banner and once per column in the header badge, and
 * repeating them down every row of every column drowns the grid in one
 * sentence. The greying, the missing "Add" and the hover title do the rest.
 */
export function CalendarEmptySlot({
  timeLabel,
  durationMinutes,
  top,
  height,
  closure = null,
  isPast = false,
  isSelected = false,
  onClick,
  canAcceptDrop = false,
  onDropBooking,
}: {
  timeLabel: string;
  durationMinutes: number;
  top: number;
  height: number;
  closure?: CalendarLaneClosureSummary | null;
  /** The slot's time has gone by (or its day has), so it is no longer offered. */
  isPast?: boolean;
  isSelected?: boolean;
  onClick: () => void;
  /**
   * Whether a booking is currently being dragged and this cell could take it.
   *
   * Passed in rather than worked out here: the cell knows nothing about what is
   * being dragged, and asking the drag event on every `dragover` would make
   * every cell in the grid re-decide on every mouse move.
   */
  canAcceptDrop?: boolean;
  /** Given only when the surface supports moving a booking by dragging it. */
  onDropBooking?: () => void;
}) {
  const isClosed = closure !== null;
  const [isDropTarget, setIsDropTarget] = React.useState(false);
  /*
   * A closed cell refuses a drop for the same reason it refuses a click: the
   * API will not book this date, so accepting the gesture only leads to a
   * rejection the desk has to undo.
   */
  const isUnavailable = isClosed || isPast;
  const acceptsDrop = Boolean(onDropBooking) && canAcceptDrop && !isUnavailable;

  return (
    <button
      type="button"
      data-slot-state={isClosed ? "closed" : isPast ? "past" : "empty"}
      disabled={isUnavailable}
      title={
        closure
          ? `${closure.badge} — ${closure.reason}`
          : isPast
            ? "This slot's time has passed"
            : undefined
      }
      className={cn(
        G.EMPTY_SLOT_BASE,
        isClosed
          ? G.EMPTY_SLOT_CLOSED
          : isPast
            ? G.EMPTY_SLOT_PAST
            : isDropTarget
            ? G.EMPTY_SLOT_DROP_TARGET
            : isSelected
              ? G.EMPTY_SLOT_SELECTED
              : G.EMPTY_SLOT_OPEN,
      )}
      style={{ top, height }}
      onClick={onClick}
      onDragOver={
        acceptsDrop
          ? (event) => {
              // Without this the browser treats the cell as a non-target and
              // shows the "no drop" cursor, whatever the drop handler says.
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              setIsDropTarget(true);
            }
          : undefined
      }
      onDragLeave={acceptsDrop ? () => setIsDropTarget(false) : undefined}
      onDrop={
        acceptsDrop
          ? (event) => {
              event.preventDefault();
              setIsDropTarget(false);
              onDropBooking?.();
            }
          : undefined
      }
    >
      <div className={G.EMPTY_SLOT_INNER}>
        <div className="min-w-0">
          {isClosed ? null : (
            <CalendarEmptySlotLabel
              durationMinutes={durationMinutes}
              height={height}
            />
          )}
        </div>
        <div className="text-right">
          <p className={G.EMPTY_SLOT_TIME}>{timeLabel}</p>
          {height >= G.EMPTY_SLOT_ADD_MIN_HEIGHT && !isUnavailable ? (
            <p className={G.EMPTY_SLOT_ADD}>Add</p>
          ) : null}
        </div>
      </div>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Now line
// ---------------------------------------------------------------------------

/**
 * The red rule across the grid at the current time.
 *
 * It is an overlay on the frame rather than a child of the scrolling body so it
 * can cross the gutter too, which means it has to be positioned against the
 * body's scroll offset by hand and clipped where it passes under the header.
 */
export function CalendarNowLine({
  top,
  scrollTop,
  label,
}: {
  /** Position within the scrollable body, from `getCalendarTimePosition`. */
  top: number;
  scrollTop: number;
  label: string;
}) {
  const visualTop = CALENDAR_HEADER_ROW_HEIGHT + top - scrollTop;
  if (
    visualTop < CALENDAR_HEADER_ROW_HEIGHT - G.NOW_LINE_HEADER_BLEED ||
    visualTop > 9999
  ) {
    return null;
  }

  return (
    <div
      className={G.NOW_LINE_WRAPPER}
      style={{
        top: visualTop,
        transform: "translateY(-50%)",
        clipPath: `inset(${Math.max(
          0,
          CALENDAR_HEADER_ROW_HEIGHT - visualTop + G.NOW_LINE_HEADER_BLEED,
        )}px 0 0 0)`,
      }}
    >
      <div className={G.NOW_LINE_RULE} />
      <span
        className={G.NOW_LINE_LABEL}
        style={{
          fontWeight: 600,
          lineHeight: "14px",
          letterSpacing: "0.02em",
        }}
      >
        {label}
      </span>
      <div className={G.NOW_LINE_RULE} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// States before there is anything to draw
// ---------------------------------------------------------------------------

/** Shimmer columns, shaped like the cards they stand in for. */
export function CalendarLaneSkeletons({
  laneCount,
  cardsPerLane = 8,
  keyPrefix,
}: {
  laneCount: number;
  cardsPerLane?: number;
  keyPrefix: string;
}) {
  return (
    <>
      {Array.from({ length: Math.max(1, laneCount) }).map((_, laneIndex) => (
        <div
          key={`${keyPrefix}-lane-${laneIndex}`}
          className={G.LANE_SKELETON_COLUMN}
        >
          {Array.from({ length: cardsPerLane }).map((__, cardIndex) => (
            <div
              key={`${keyPrefix}-card-${laneIndex}-${cardIndex}`}
              className={G.LANE_SKELETON_CARD}
            >
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-2.5 w-16" />
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

/** What the body says when there is nothing to lay out. */
export function CalendarGridEmptyState({ message }: { message: string }) {
  return (
    <div className={G.LANE_EMPTY_STATE}>
      <div className="text-center py-16 px-4">
        <CalendarClock className="w-8 h-8 text-gray-300 dark:text-zinc-700 mx-auto mb-2" />
        <p className="text-xs text-gray-500 dark:text-zinc-500">{message}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Workspace split
// ---------------------------------------------------------------------------

/**
 * The working sidebar beside the grid, at four parts to the grid's eight.
 *
 * Three positions, and only the first is part of the row: pinned it sits beside
 * the grid and takes its share; unpinned it floats over a grid that keeps its
 * full width; on a phone it takes the screen, because a third of a phone is a
 * column neither of them could use.
 *
 * Both calendars render this, so the split is one number in one place rather
 * than a hard-coded width copied into each — which is how they came to disagree
 * about the grid's row height in the first place.
 */
export function CalendarWorkspaceSidebar({
  isMobile,
  isPinned,
  children,
}: {
  isMobile: boolean;
  isPinned: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        G.WORKSPACE_SIDEBAR_BASE,
        isMobile
          ? G.WORKSPACE_SIDEBAR_MOBILE
          : cn(
              G.WORKSPACE_SIDEBAR_WIDTH,
              isPinned
                ? G.WORKSPACE_SIDEBAR_PINNED
                : G.WORKSPACE_SIDEBAR_FLOATING,
            ),
      )}
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Banner and clock
// ---------------------------------------------------------------------------

/**
 * One fact the whole grid shares, stated once above it.
 *
 * Reception needs the reason so they can tell a patient something, which is why
 * the closure is named rather than the day merely being greyed out.
 */
export function CalendarClosedDayBanner({
  reason,
  detail,
}: {
  reason: string;
  /** What this closure means for booking, in the surface's own words. */
  detail: string;
}) {
  return (
    <div className={G.CLOSED_BANNER}>
      <Ban className={G.CLOSED_BANNER_ICON} aria-hidden />
      <p className={G.CLOSED_BANNER_TEXT}>
        <span style={{ fontWeight: 600 }}>Clinic closed — {reason}.</span>{" "}
        {detail}
      </p>
    </div>
  );
}

/**
 * The total and the running clock that trail the narrow-width status row.
 *
 * The clock is here rather than in the toolbar because the toolbar has no room
 * for it on a phone, and a calendar that claims to be live should show that
 * something is still ticking.
 */
export function CalendarMobileStatusTrailing({
  total,
  now,
}: {
  total: number;
  now: Date;
}) {
  return (
    <>
      <div className={G.MOBILE_ROW_DIVIDER} />
      <span className={G.MOBILE_ROW_TOTAL} style={{ fontWeight: 500 }}>
        {total} total
      </span>
      <div className={G.MOBILE_ROW_DIVIDER} />
      <div className={G.LIVE_CLOCK_CHIP}>
        <Clock className="w-2.5 h-2.5 text-gray-400 dark:text-zinc-500" />
        <span className={G.LIVE_CLOCK_TIME} style={{ fontWeight: 600 }}>
          {now.toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: true,
          })}
        </span>
      </div>
    </>
  );
}
