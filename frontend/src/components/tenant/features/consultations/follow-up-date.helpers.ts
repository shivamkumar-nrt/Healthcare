export type FollowUpFrequency = "daily" | "weekly" | "monthly";

/**
 * The date a follow-up falls due: `count` periods of `frequency` after `from`.
 *
 * "2" and "weekly" means two weeks from today, which is how a clinician says it
 * — not two separate weekly visits. The number is the distance, not a quantity.
 *
 * Works on the calendar date alone, with no time component and no timezone
 * arithmetic, so "in 2 weeks" lands on the same weekday everywhere. Monthly
 * keeps the day of the month and clamps to the end of a shorter one, so the 31st
 * plus a month is the 28th/30th rather than skidding into the month after —
 * which is exactly what a naive `setMonth` does.
 *
 * Returns null for anything it cannot compute, so a half-filled form shows an
 * empty date rather than "Invalid Date".
 */
export function calculateFollowUpDate(
  from: string,
  count: number | string,
  frequency: FollowUpFrequency | "" | null | undefined,
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !frequency) {
    return null;
  }

  const periods =
    typeof count === "number" ? count : Number.parseInt(count.trim(), 10);
  if (!Number.isFinite(periods) || periods < 1) {
    return null;
  }

  const [year, month, day] = from.split("-").map(Number);
  if (!year || !month || !day) {
    return null;
  }

  if (frequency === "monthly") {
    const monthOffset = month - 1 + periods;
    const targetYear = year + Math.floor(monthOffset / 12);
    const targetMonth = (monthOffset % 12) + 1;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    return format(targetYear, targetMonth, Math.min(day, lastDay));
  }

  // UTC so the shift is exactly N days, never 23 or 25 hours across a DST edge.
  const daysPerPeriod = frequency === "daily" ? 1 : 7;
  const moved = new Date(
    Date.UTC(year, month - 1, day) + periods * daysPerPeriod * 86_400_000,
  );
  return format(
    moved.getUTCFullYear(),
    moved.getUTCMonth() + 1,
    moved.getUTCDate(),
  );
}

const FOLLOW_UP_FREQUENCY_UNITS: Record<FollowUpFrequency, string> = {
  daily: "day",
  weekly: "week",
  monthly: "month",
};

/**
 * The interval in words — "2 weeks", "1 day" — so every screen phrases the same
 * count and frequency identically instead of each spelling out its own map.
 *
 * Returns "" when either half is missing, which is what a half-filled form has.
 */
export function formatFollowUpInterval(
  count: number | string,
  frequency: FollowUpFrequency | "" | null | undefined,
): string {
  if (!frequency) {
    return "";
  }

  const periods =
    typeof count === "number" ? count : Number.parseInt(count.trim(), 10);
  if (!Number.isFinite(periods) || periods < 1) {
    return "";
  }

  const unit = FOLLOW_UP_FREQUENCY_UNITS[frequency];
  return `${periods} ${unit}${periods === 1 ? "" : "s"}`;
}

/** Today as a plain calendar date, for defaulting the "from" of a follow-up. */
export function todayDateKey(now: Date = new Date()): string {
  return format(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** e.g. "Thu, 20 Aug 2026" — for stating the computed date in words. */
export function formatFollowUpDateLabel(date: string | null): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return "";
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return parsed.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export const FOLLOW_UP_DOCTOR_UNAVAILABLE_MESSAGE =
  "Doctor is not available on this date. Please select another date.";

/**
 * Why the doctor cannot take the follow-up on a date, or null when they can.
 *
 * Judged from the day's slot list the way completing the consultation judges
 * it (`resolveFollowUpSlot` on the API): a follow-up with a fixed time needs
 * that exact slot free; without one, any free slot that day will do. A day
 * with no sitting at all - a weekly off, leave, a closure - has no slots.
 */
export function followUpAvailabilityError(
  slots: ReadonlyArray<{ startTime: string; isAvailable: boolean }>,
  followUpTime?: string | null,
): string | null {
  const time = followUpTime?.trim().slice(0, 5);
  if (time) {
    return slots.some(
      (slot) => slot.isAvailable && slot.startTime.slice(0, 5) === time,
    )
      ? null
      : `The follow-up time ${time} is not available on this date. Please select another date.`;
  }
  return slots.some((slot) => slot.isAvailable)
    ? null
    : FOLLOW_UP_DOCTOR_UNAVAILABLE_MESSAGE;
}

function format(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
