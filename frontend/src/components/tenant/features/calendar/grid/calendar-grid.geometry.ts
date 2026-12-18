/**
 * The vertical arithmetic every day/week calendar in the product runs on.
 *
 * The OPD appointments calendar and the procedure calendar both draw an
 * absolutely-positioned grid: a fixed window of hours, a column of time frames
 * down the left, and cards placed by pixel offsets this code computes rather
 * than by anything the browser lays out. Both of them used to own a private
 * copy of that arithmetic, and the copies had drifted — different row heights,
 * different gaps, and only one of them following the clinic's text size.
 *
 * Everything here is pure and takes its numbers as arguments, so the two
 * surfaces share the mechanism while keeping their own frame size, their own
 * density rules and their own idea of what fills a row.
 */

/** The window every calendar draws. */
export const CALENDAR_START_HOUR = 8;
export const CALENDAR_END_HOUR = 20;

export const CALENDAR_START_MINUTES = CALENDAR_START_HOUR * 60;
export const CALENDAR_END_MINUTES = CALENDAR_END_HOUR * 60;

/**
 * The grid's vertical geometry, as multiples of the root font size.
 *
 * This grid is laid out in absolute pixels — every slot frame, card height and
 * the "now" line are numbers this module computes, not CSS the browser
 * resolves. That is why raising the clinic's text size used to clip a booking:
 * the text inside a card grew and the 40px frame around it did not.
 *
 * Expressing them as ratios and multiplying by the size actually in force keeps
 * the arithmetic exactly as it was while letting the whole grid breathe with
 * the type. At the 16px default these resolve to the 40px, 10px, 5px and 2px
 * they have always been, so nothing moves for a clinic that has not changed it.
 */
export const MIN_SLOT_HEIGHT_REM = 2.5;
export const CALENDAR_TOP_PAD_REM = 0.625;
export const SLOT_GAP_REM = 0.3125;
export const SLOT_STACK_GAP_REM = 0.125;

/** The header row that carries the lane titles, and the gutter beside it. */
export const CALENDAR_HEADER_ROW_HEIGHT = 37;
export const CALENDAR_GUTTER_WIDTH = 58;
export const CALENDAR_GUTTER_WIDTH_MOBILE = 44;

/** The gutter prints a label every half hour. */
export const CALENDAR_LABEL_STEP_MINUTES = 30;

export interface CalendarMetrics {
  /** The height of one unexpanded time frame. */
  minSlotHeight: number;
  /** Padding above the first frame, so its label is not clipped. */
  topPadding: number;
  /** Breathing room taken out of a slot, half at the head and half at the foot. */
  slotGap: number;
  /** The space between two cards stacked inside one frame. */
  slotStackGap: number;
}

/**
 * Resolve the grid's pixel geometry from the text size actually in force.
 *
 * Callers pass the root font size from the appearance provider, so a clinic
 * that has asked for larger type gets a taller grid rather than a clipped one.
 */
export function resolveCalendarMetrics(rootFontSize: number): CalendarMetrics {
  return {
    minSlotHeight: Math.round(MIN_SLOT_HEIGHT_REM * rootFontSize),
    topPadding: Math.round(CALENDAR_TOP_PAD_REM * rootFontSize),
    slotGap: Math.round(SLOT_GAP_REM * rootFontSize),
    slotStackGap: Math.round(SLOT_STACK_GAP_REM * rootFontSize),
  };
}

export interface CalendarTimeLabel {
  /** Minutes from midnight, which is the unit the whole grid speaks in. */
  totalMinutes: number;
  hour: number;
  minute: number;
  label: string;
  /** On the hour draws a solid rule; off it draws a dashed one. */
  isHour: boolean;
}

/**
 * "8 am", "8:30" — the gutter's own shorthand.
 *
 * The hour carries its meridiem and the half hour does not, because the half
 * hour is read off the hour above it and the suffix only adds width to a
 * column that is 44px wide on a phone.
 */
export function formatCalendarGutterLabel(totalMinutes: number): string {
  const hour = Math.floor(totalMinutes / 60);
  const minute = totalMinutes % 60;
  const meridiem = hour >= 12 ? "pm" : "am";
  const hour12 = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;

  return minute === 0
    ? `${hour12} ${meridiem}`
    : `${hour12}:${String(minute).padStart(2, "0")}`;
}

/** The clock beside the now-line: no meridiem, because the line is always today. */
export function formatCalendarNowLabel(date: Date): string {
  const hour = date.getHours();
  const hour12 = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  return `${hour12}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** Every label the gutter prints, and every rule the lanes draw across. */
export function buildCalendarTimeLabels(): CalendarTimeLabel[] {
  const labels: CalendarTimeLabel[] = [];
  for (
    let totalMinutes = CALENDAR_START_MINUTES;
    totalMinutes < CALENDAR_END_MINUTES;
    totalMinutes += CALENDAR_LABEL_STEP_MINUTES
  ) {
    const minute = totalMinutes % 60;
    labels.push({
      totalMinutes,
      hour: Math.floor(totalMinutes / 60),
      minute,
      label: formatCalendarGutterLabel(totalMinutes),
      isHour: minute === 0,
    });
  }
  return labels;
}

/**
 * The frames the day is divided into.
 *
 * The step is the surface's own: OPD uses the shortest slot any rostered doctor
 * offers, so the grid is fine enough to hold every one of them, while the
 * procedure grid uses a flat ten minutes.
 */
export function buildCalendarSlotFrameStarts(
  frameDurationMinutes: number,
): number[] {
  const starts: number[] = [];
  if (frameDurationMinutes <= 0) {
    return starts;
  }
  for (
    let totalMinutes = CALENDAR_START_MINUTES;
    totalMinutes < CALENDAR_END_MINUTES;
    totalMinutes += frameDurationMinutes
  ) {
    starts.push(totalMinutes);
  }
  return starts;
}

/**
 * A claim on vertical space made by something booked into the grid.
 *
 * A frame ends up as tall as the tallest claim over it, which is how a slot
 * holding three bookings grows to three cards' worth while the empty frame
 * beside it stays one row high.
 */
export interface CalendarFrameDemand {
  startMinutes: number;
  endMinutes: number;
  /** The height this content needs across every frame it covers. */
  height: number;
}

export interface CalendarSlotLayout {
  slotFrameHeights: Map<number, number>;
  slotFrameTops: Map<number, number>;
  /** The height of the scrollable body, padding included. */
  dynamicTotalHeight: number;
}

/**
 * Size every frame, then stack them.
 *
 * Two passes rather than one: a demand can cover several frames, so nothing can
 * be positioned until every frame's final height is known.
 */
export function layoutCalendarSlotFrames({
  frameStarts,
  frameDurationMinutes,
  minSlotHeight,
  topPadding,
  demands = [],
}: {
  frameStarts: number[];
  frameDurationMinutes: number;
  minSlotHeight: number;
  topPadding: number;
  demands?: Iterable<CalendarFrameDemand>;
}): CalendarSlotLayout {
  const slotFrameHeights = new Map<number, number>();
  frameStarts.forEach((frameStart) => {
    slotFrameHeights.set(frameStart, minSlotHeight);
  });

  if (frameDurationMinutes > 0) {
    for (const demand of demands) {
      /*
       * Every frame the demand overlaps, not only frames starting on its own
       * start time. A slot length that does not divide the window's start (a
       * 35-minute sitting at 9:00 on a grid of 8:00, 8:35, 9:10 …) never starts
       * on a frame, so stepping from its start grew frames that do not exist
       * and the bookings in it overflowed their slot.
       */
      for (const frameStart of frameStarts) {
        if (
          frameStart < demand.endMinutes &&
          frameStart + frameDurationMinutes > demand.startMinutes
        ) {
          slotFrameHeights.set(
            frameStart,
            Math.max(
              slotFrameHeights.get(frameStart) ?? minSlotHeight,
              demand.height,
            ),
          );
        }
      }
    }
  }

  const slotFrameTops = new Map<number, number>();
  let cumulative = topPadding;
  frameStarts.forEach((frameStart) => {
    slotFrameTops.set(frameStart, cumulative);
    cumulative += slotFrameHeights.get(frameStart) ?? minSlotHeight;
  });

  return { slotFrameHeights, slotFrameTops, dynamicTotalHeight: cumulative };
}

export interface CalendarTimePositionOptions {
  frameDurationMinutes: number;
  /** Used only when the layout pass produced no frames at all. */
  fallbackSlotHeight: number;
  /**
   * Where frame snapping starts counting from. OPD counts from midnight, which
   * is where its variable slot durations have always been anchored; a surface
   * that divides its own window evenly can anchor on the window instead.
   */
  originMinutes?: number;
  /**
   * Pin a time outside the drawn window to its nearest edge rather than
   * positioning it off-grid. The procedure grid needs this because a case can
   * be booked at an hour the grid does not draw.
   */
  clampToWindow?: boolean;
  /** The body height, so a time at or past the last frame lands at the foot. */
  totalHeight?: number;
}

/**
 * Where a given minute sits, in pixels from the top of the scrollable body.
 *
 * Positions are interpolated inside the frame that contains the minute, so a
 * time halfway through a frame that grew to hold three cards lands halfway down
 * the taller frame rather than at the height it would have had unexpanded.
 */
export function getCalendarTimePosition(
  totalMinutes: number,
  slotFrameTops: Map<number, number>,
  slotFrameHeights: Map<number, number>,
  {
    frameDurationMinutes,
    fallbackSlotHeight,
    originMinutes = 0,
    clampToWindow = false,
    totalHeight,
  }: CalendarTimePositionOptions,
): number {
  const minutes = clampToWindow
    ? Math.min(
        CALENDAR_END_MINUTES,
        Math.max(CALENDAR_START_MINUTES, totalMinutes),
      )
    : totalMinutes;

  const frameStart =
    Math.floor((minutes - originMinutes) / frameDurationMinutes) *
      frameDurationMinutes +
    originMinutes;

  const frameTop = slotFrameTops.get(frameStart);
  if (frameTop === undefined) {
    /*
     * A frame the layout pass never sized, which in practice means a time at or
     * past the end of the drawn window: a slot running to 8pm asks where 8pm is,
     * and there is no 8pm frame because the last one starts before it.
     *
     * Returning 0 there — which is what both private copies did — put that
     * slot's foot above its head and collapsed it to a single pixel. The foot of
     * the body is the honest answer, and it is what makes the last row of the
     * day the same height as every other row.
     */
    return minutes >= CALENDAR_END_MINUTES && totalHeight !== undefined
      ? totalHeight
      : 0;
  }

  const fallbackFrameHeight =
    slotFrameHeights.values().next().value ?? fallbackSlotHeight;
  const frameHeight = slotFrameHeights.get(frameStart) ?? fallbackFrameHeight;
  const minuteInFrame = minutes - frameStart;

  return frameTop + (minuteInFrame / frameDurationMinutes) * frameHeight;
}

/** Whether the date on screen is today, the only day a now-line belongs on. */
export function isCalendarDateToday(
  date: Date,
  now: Date = new Date(),
): boolean {
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

/**
 * Whether a slot on `dateKey` (YYYY-MM-DD) starting at `startMinutes` has gone.
 *
 * Every slot on an earlier day has; on today a slot stops being offered the
 * moment its start time passes, even while it is still running.
 */
export function isCalendarSlotPast(
  dateKey: string,
  startMinutes: number,
  now: Date = new Date(),
): boolean {
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0",
  )}-${String(now.getDate()).padStart(2, "0")}`;
  if (dateKey !== todayKey) {
    return dateKey < todayKey;
  }
  return startMinutes < now.getHours() * 60 + now.getMinutes();
}

/** Whether the clock is inside the window the grid draws. */
export function isNowWithinCalendarWindow(nowMinutes: number): boolean {
  return (
    nowMinutes >= CALENDAR_START_MINUTES && nowMinutes < CALENDAR_END_MINUTES
  );
}
