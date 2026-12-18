/**
 * The class strings the day/week calendar *body* is built from.
 *
 * The sibling `calendar-shell.styles` file holds the chrome — toolbar, pills,
 * lane headers. This one holds everything below it: the two-by-two frame, the
 * time gutter, the rules across a lane, the empty cell, the now-line and the
 * two states a grid can be in before it has anything to draw.
 *
 * They are lifted verbatim out of the OPD appointments calendar, which is the
 * reference design, and kept as constants rather than inline in JSX for one
 * reason: there are no React rendering tests in this project, so pinning the
 * strings is the only way to prove that moving the markup into a shared
 * component did not change a pixel of the screen it came from.
 */

/** The scroll container that holds gutter, header and body as one grid. */
export const GRID_FRAME = "flex-1 overflow-hidden relative";

/** [0,0] — the square where the gutter meets the header row. */
export const GRID_CORNER =
  "border-r border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950 flex items-center justify-center";

export const GRID_CORNER_BUTTON =
  "relative h-7 w-7 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-zinc-900 disabled:opacity-50";

/**
 * The same control when it has nothing to open: the icon and count as a
 * label, so it does not offer a click that does nothing.
 */
export const GRID_CORNER_STATIC =
  "relative inline-flex h-7 w-7 items-center justify-center text-gray-500 dark:text-zinc-400 cursor-default";

/*
 * Kept inside the 37px header cell: 4px above the button put the badge on the
 * toolbar's edge, where the grid frame clipped its top.
 */
export const GRID_CORNER_BADGE =
  "absolute -top-0.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-[var(--brand-primary)] text-white text-[0.5625rem] leading-4";

/** [0,1] — the lane header strip, which scrolls sideways with the body. */
export const GRID_HEADER_STRIP =
  "overflow-hidden border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950";

/** [1,0] — the time gutter, which scrolls vertically with the body. */
export const GRID_GUTTER =
  "overflow-hidden border-r border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950 relative";

export const GRID_GUTTER_LABEL_ROW =
  "absolute w-full flex justify-end pr-1.5 md:pr-2 -translate-y-[7px]";

export const GRID_GUTTER_LABEL = "text-[0.5625rem] md:text-[0.625rem]";

export const GRID_GUTTER_LABEL_HOUR = "text-gray-600 dark:text-zinc-400";

export const GRID_GUTTER_LABEL_HALF_HOUR = "text-gray-500 dark:text-zinc-500";

/** [1,1] — the body, which is the only cell with a scrollbar. */
export const GRID_BODY =
  "overflow-auto custom-scrollbar bg-gray-100/70 dark:bg-zinc-900/70";

export const GRID_BODY_INNER = "flex relative";

/**
 * How long the scrollbar stays visible after the last scroll event.
 *
 * The bar is hidden by default and revealed by an `is-scrolling` class, so this
 * grid does not carry a permanent 12px stripe down a column that is already
 * narrow on a phone.
 */
export const GRID_SCROLL_IDLE_MS = 1200;

// ---------------------------------------------------------------------------
// Lanes
// ---------------------------------------------------------------------------

/**
 * How narrow a column may get, as a variable the grid frame sets.
 *
 * 240px is right for a doctor's column: it carries a name, a badge and cards
 * with patients' names on them, and the day view shows as many as fit. It is
 * wrong for the week, where seven columns have to be on screen at once and 7 ×
 * 240 plus the gutter overflows every laptop — six days showed and the seventh
 * was off to the right, which is not a week.
 *
 * A CSS variable rather than a prop threaded through four components: the
 * minimum is read by the body column, the header, the skeleton and the empty
 * state, and Tailwind can only see class names it finds written out, so each of
 * those would otherwise need its own literal pair.
 */
export const LANE_MIN_WIDTH_VAR = "--cal-lane-min-width";

/** Wide enough for a doctor's name and a badge. The day view's columns. */
export const LANE_MIN_WIDTH_DOCTOR = "240px";

/**
 * Narrow enough that seven fit side by side, down to about a 1,050px grid.
 * The week's columns, whose cards carry a patient and a short doctor chip.
 */
export const LANE_MIN_WIDTH_DAY = "140px";

/** The minimum itself, on every part of a column. Phones keep their own. */
const LANE_MIN = "min-w-[160px] md:min-w-[var(--cal-lane-min-width,240px)]";

/** One column of the body. Matches the lane header's own minimum widths. */
export const LANE_COLUMN = `${LANE_MIN} flex-1 border-r border-gray-200 dark:border-zinc-800 relative`;

export const LANE_RULE_HOUR = "border-gray-200 dark:border-zinc-800";

export const LANE_RULE_HALF_HOUR =
  "border-dashed border-gray-100 dark:border-zinc-800/50";

export const LANE_SKELETON_COLUMN = `${LANE_MIN} flex-1 border-r border-gray-200 dark:border-zinc-800 px-2 md:px-3 py-2 space-y-3`;

export const LANE_SKELETON_CARD =
  "rounded-md border border-gray-200/80 dark:border-zinc-800 bg-white/80 dark:bg-zinc-950/80 p-2 space-y-1.5";

export const LANE_EMPTY_STATE = `${LANE_MIN} flex-1 flex items-center justify-center`;

// ---------------------------------------------------------------------------
// Empty slot cell
// ---------------------------------------------------------------------------

export const EMPTY_SLOT_BASE =
  "absolute left-1 right-1 md:left-2 md:right-2 rounded-md border border-dashed text-left transition-all";

export const EMPTY_SLOT_CLOSED =
  "z-[5] cursor-not-allowed border-gray-200 bg-gray-100 opacity-40 dark:border-zinc-800 dark:bg-zinc-900";

/**
 * An empty cell a booking is being dragged over.
 *
 * Deliberately louder than the selected state: selection persists and should sit
 * quietly, while this lasts only as long as the pointer is over the cell and has
 * to be findable at a glance from wherever the card started.
 */
/** A slot whose time has gone by: still drawn, no longer offered. */
export const EMPTY_SLOT_PAST =
  "z-[5] cursor-not-allowed border-gray-200/70 bg-gray-50 opacity-50 dark:border-zinc-800/70 dark:bg-zinc-900";

export const EMPTY_SLOT_DROP_TARGET =
  "border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 ring-2 ring-inset ring-[var(--brand-primary)]";

export const EMPTY_SLOT_SELECTED =
  "z-20 cursor-pointer border-[var(--brand-primary)]/60 bg-white shadow-sm dark:bg-zinc-950";

export const EMPTY_SLOT_OPEN =
  "z-[5] cursor-pointer border-gray-200/70 bg-white hover:border-[var(--brand-primary)]/45 dark:border-zinc-800/70 dark:bg-zinc-950";

export const EMPTY_SLOT_INNER =
  "flex h-full items-center justify-between px-2 py-1 overflow-hidden";

export const EMPTY_SLOT_TIME = "text-[0.625rem] text-gray-600 dark:text-zinc-300";

export const EMPTY_SLOT_ADD = "text-[0.5625rem] text-[var(--brand-primary)]";

/**
 * Below this height a cell has room for its label but not for the "Add" hint
 * under the time, so the hint is dropped rather than clipped.
 */
export const EMPTY_SLOT_ADD_MIN_HEIGHT = 24;

// ---------------------------------------------------------------------------
// Now line
// ---------------------------------------------------------------------------

export const NOW_LINE_WRAPPER =
  "absolute left-0 right-0 z-20 pointer-events-none flex items-center";

export const NOW_LINE_RULE = "flex-1 h-[1.5px] bg-red-500/70";

export const NOW_LINE_LABEL =
  "shrink-0 px-2.5 py-[1px] rounded-full bg-red-600 text-white text-[0.5625rem]";

/**
 * How far above the header row the line may creep before it is dropped.
 *
 * The overlay spans gutter and body together so the line reads as one rule
 * across the whole grid, which means it has to be clipped by hand where it
 * passes under the header rather than by an ancestor's overflow.
 */
export const NOW_LINE_HEADER_BLEED = 8;

// ---------------------------------------------------------------------------
// Closed-day banner
// ---------------------------------------------------------------------------

export const CLOSED_BANNER =
  "flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-500/30 dark:bg-amber-500/10";

export const CLOSED_BANNER_ICON =
  "mt-px h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400";

export const CLOSED_BANNER_TEXT = "text-xs text-amber-800 dark:text-amber-300";

// ---------------------------------------------------------------------------
// Workspace split
// ---------------------------------------------------------------------------

/*
 * The calendar workspace is nine parts grid to three parts sidebar.
 *
 * The sidebar used to be a flat 280px, which is enough to list a patient name
 * and a time and not much else. A share of the screen rather than a fixed width
 * means the split holds on a laptop and on a wide monitor, instead of the
 * sidebar shrinking into irrelevance beside a growing grid.
 *
 * Three parts, not four: at four the sidebar was wider than its own content
 * needed and the doctor columns — 240px each before they start scrolling — were
 * paying for it. A quarter leaves the sidebar comfortably wider than the 280px
 * it replaced while giving the grid back most of what the change cost it.
 *
 * The grid takes the other nine parts through its own `flex-1`; nothing here
 * has to state that, and stating it in two places is how the two drift.
 */
export const WORKSPACE_SIDEBAR_BASE =
  "overflow-x-hidden bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 flex flex-col";

/** Three of the twelve parts, whatever twelve happens to be worth today. */
export const WORKSPACE_SIDEBAR_WIDTH = "w-1/4";

/** Pinned: in the flex row, holding its share against the grid beside it. */
export const WORKSPACE_SIDEBAR_PINNED = "relative shrink-0";

/** Unpinned: over the grid, which keeps its full width underneath. */
export const WORKSPACE_SIDEBAR_FLOATING =
  "absolute right-0 top-0 bottom-0 z-30 shadow-xl";

/**
 * On a phone the split is off: a third of 390px is a column neither the grid
 * nor the sidebar can use, so the sidebar takes the screen and the grid waits
 * behind it.
 */
export const WORKSPACE_SIDEBAR_MOBILE = "absolute inset-0 z-30 w-full";

// ---------------------------------------------------------------------------
// Live clock, on the narrow-width status row
// ---------------------------------------------------------------------------

export const LIVE_CLOCK_CHIP =
  "flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-gray-100 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 shrink-0";

export const LIVE_CLOCK_TIME =
  "text-xs text-gray-700 dark:text-zinc-200 tabular-nums whitespace-nowrap";

export const MOBILE_ROW_DIVIDER = "w-px h-3 bg-gray-200 dark:bg-zinc-800";

export const MOBILE_ROW_TOTAL =
  "text-xs text-gray-600 dark:text-zinc-400 whitespace-nowrap";
