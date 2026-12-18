import type * as React from "react";

/**
 * One column of a day/week calendar.
 *
 * The OPD calendar's columns are doctors and the procedure calendar's are rooms
 * (or doctors, when it is grouped that way), so the shell is told only what a
 * column looks like — a title, an optional second line, a colour and a count —
 * and never what the column stands for.
 */
export interface CalendarLane {
  id: string;
  title: string;
  subtitle?: string;
  count: number;
  /** Drives the header dot and the count badge. */
  color: string;
  /** Highlights the signed-in user's own column, where a surface has one. */
  isSelf?: boolean;
}

/** A closure covering one column — a doctor's leave, or a room out of service. */
export interface CalendarLaneClosureSummary {
  /** Short chip shown beside the column title, e.g. "Leave". */
  badge: string;
  /** The sentence reception can repeat to a patient. */
  reason: string;
}

/**
 * A status counter in the toolbar. Colours arrive as class strings because each
 * surface owns its own status vocabulary — OPD counts Scheduled through Done,
 * procedures count Pre-Op and In Progress — and the shell should not know
 * either list.
 */
export interface CalendarStatusChip {
  key: string;
  label: string;
  count: number;
  /**
   * The status's own colour, as a CSS value.
   *
   * Given one, the counter is drawn solid — the colour itself, exactly as set
   * in Settings › Appearance, as the ground — rather than as a tenth of it
   * behind coloured text. Its text is white or black by `calendarChipInk`,
   * whichever reads on that colour, so every colour a clinic can choose clears
   * AA without the counter having to show a darker copy of it.
   *
   * `badgeClassName` is still the fallback, and still the only answer for a
   * counter that has no colour of its own — OPD's dashed "Not Confirmed" call
   * list is a mark, not a status.
   */
  color?: string;
  /** Border, background and text classes for the chip. */
  badgeClassName: string;
  /**
   * Overrides `badgeClassName` on the narrow-width row, where a chip sometimes
   * needs a lighter treatment to stay legible at half the size.
   */
  mobileBadgeClassName?: string;
  /**
   * Class for the dot on the narrow-width row, which is the only place one is
   * drawn — there the pill carries no label, so the colour is all there is to
   * tell one filter from the next. The full-width pill says it in words and in
   * its own background, and the room a dot would take is the room the last
   * filter needs to stay inside the sidebar's width.
   */
  dotClassName?: string;
  /**
   * A mark with meaning of its own, as OPD's "Not Confirmed" chip has. Unlike
   * the dot this is drawn at both widths, because it says something the label
   * and the colour do not.
   */
  icon?: React.ReactNode;
  title?: string;
  /**
   * An exception rather than a stage of the day — cancelled, no-show, not yet
   * confirmed. These drop out of the card row and into the summary line under
   * it, so the cards stay the states reception is actually working through.
   * The narrow-width row keeps them all, since it has no cards to crowd.
   */
  isSecondary?: boolean;
}

export interface CalendarSegmentOption<T extends string = string> {
  value: T;
  label: string;
  title?: string;
}
