import * as S from "./calendar-shell.styles";
import type {
  CalendarLane,
  CalendarLaneClosureSummary,
  CalendarStatusChip,
} from "./calendar-shell.types";

/**
 * Class composition for the calendar chrome.
 *
 * These are functions rather than inline expressions so the rules can be tested
 * — this project renders no React in its test suite, so a pure function is the
 * only place a "the selected segment is white on brand" rule can be pinned.
 */

const join = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(" ");

export function segmentedButtonClass(isActive: boolean): string {
  return join(
    S.SEGMENTED_BUTTON_BASE,
    isActive ? S.SEGMENTED_BUTTON_ACTIVE : S.SEGMENTED_BUTTON_INACTIVE,
  );
}

export function segmentedButtonStyle(
  isActive: boolean,
): { backgroundColor: string; fontWeight: number } | undefined {
  // The active segment takes the clinic's brand colour, which is a CSS variable
  // rather than a class, so it cannot live in the class string.
  return isActive
    ? { backgroundColor: "var(--brand-primary)", fontWeight: 600 }
    : undefined;
}

export function statusPillMobileClass(
  chip: Pick<CalendarStatusChip, "badgeClassName" | "mobileBadgeClassName">,
  isActive: boolean,
): string {
  return join(
    S.STATUS_PILL_MOBILE_BASE,
    chip.mobileBadgeClassName ?? chip.badgeClassName,
    isActive ? S.STATUS_PILL_MOBILE_ACTIVE : "",
  );
}

export function laneHeaderClass(
  lane: Pick<CalendarLane, "isSelf">,
  closure: CalendarLaneClosureSummary | null | undefined,
): string {
  // A closure wins over the self highlight: which columns are shut is more
  // urgent to reception than which column happens to be their own.
  return join(
    S.LANE_HEADER_BASE,
    closure ? S.LANE_HEADER_CLOSED : lane.isSelf ? S.LANE_HEADER_SELF : "",
  );
}

export function liveToggleClass(isLive: boolean): string {
  return join(
    S.LIVE_TOGGLE_BASE,
    isLive ? S.LIVE_TOGGLE_ON : S.LIVE_TOGGLE_OFF,
  );
}

/**
 * Whether a slot cell is tall enough to carry its duration line.
 *
 * Below the threshold the line is dropped rather than clipped, so a dense grid
 * degrades to just "Empty Slot" instead of to half a line of text.
 */
export function shouldShowSlotDuration(height: number): boolean {
  return height >= S.SLOT_DURATION_MIN_HEIGHT;
}

/**
 * Whether a column's closure reason should be printed under its title.
 *
 * It is suppressed only when the banner above the grid is already carrying the
 * same sentence, which is the case for a closure covering the whole clinic. A
 * single column's own closure always prints here, because the banner never
 * speaks for one column.
 */
export function shouldShowLaneClosureReason(
  closure: CalendarLaneClosureSummary | null | undefined,
  banner: { kind?: string; reason: string } | null | undefined,
  closureKind?: string,
): boolean {
  if (!closure) {
    return false;
  }
  if (!banner) {
    return true;
  }
  return !(banner.kind === closureKind && banner.reason === closure.reason);
}
