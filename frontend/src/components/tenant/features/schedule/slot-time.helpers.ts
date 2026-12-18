/**
 * The arithmetic behind a booking popup's "Date & Time" row.
 *
 * Shared by the OPD appointment popup and the procedure calendar's popup, which
 * both offer the start time as a list of free slots and show the end time as a
 * read-only "to 12:45 PM  15m" beside it. Kept free of React so it can be
 * tested on its own.
 */

/** `HH:mm` (or `HH:mm:ss`) → minutes after midnight. */
export function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map((part) => Number(part) || 0);
  return hours * 60 + minutes;
}

/** Minutes after midnight → `HH:mm`, wrapping past midnight. */
export function minutesToTime(total: number): string {
  const wrapped = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(
    wrapped % 60,
  ).padStart(2, "0")}`;
}

/** `HH:mm` plus a duration — the derived end of a booking. */
export function addMinutesToTime(time: string, minutes: number): string {
  return minutesToTime(timeToMinutes(time) + minutes);
}

/** `14:30` → `2:30 PM`, the label every slot list in the app uses. */
export function formatTime12(time: string): string {
  const [h, m = "00"] = time.split(":");
  const hour = parseInt(h, 10);
  const ampm = hour >= 12 ? "PM" : "AM";
  const hour12 = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  return `${hour12}:${m.slice(0, 2)} ${ampm}`;
}

/** `HH:mm:ss` from the API → the `HH:mm` a slot list speaks. */
export function toSlotTime(time: string | null | undefined): string {
  return (time ?? "").slice(0, 5);
}

/**
 * The start times a room offers, ready for the slot dropdown.
 *
 * Only free slots; on today, only those not already past — the server refuses
 * a booking in the past, so offering one is offering a failure. Sorted and
 * de-duplicated so a backend that repeats a time does not show it twice.
 */
export function buildFreeSlotTimes(
  slots: ReadonlyArray<{ startTime: string; isAvailable: boolean }>,
  options: { date: string; today: string; nowMinutes: number },
): string[] {
  const isToday = options.date === options.today;
  const times = new Set<string>();
  for (const slot of slots) {
    if (!slot.isAvailable) continue;
    const time = toSlotTime(slot.startTime);
    if (!/^\d{2}:\d{2}$/.test(time)) continue;
    if (isToday && timeToMinutes(time) <= options.nowMinutes) continue;
    times.add(time);
  }
  return [...times].sort((left, right) => timeToMinutes(left) - timeToMinutes(right));
}

/**
 * Evenly spaced start times, for a booking with no room to ask.
 *
 * A sitting without a room has no availability grid behind it, so the list is
 * the day at a fixed step (past times on today left out); the server still
 * checks the therapist when it is saved.
 */
export function buildIntervalSlotTimes(options: {
  start: string;
  end: string;
  stepMinutes: number;
  date: string;
  today: string;
  nowMinutes: number;
}): string[] {
  const step = Math.max(5, options.stepMinutes);
  const startMinutes = timeToMinutes(options.start);
  const endMinutes = timeToMinutes(options.end);
  const isToday = options.date === options.today;
  const times: string[] = [];
  for (let minute = startMinutes; minute <= endMinutes; minute += step) {
    if (isToday && minute <= options.nowMinutes) continue;
    times.push(minutesToTime(minute));
  }
  return times;
}

/** Minutes since local midnight, for the "not in the past" filters above. */
export function getNowMinutes(now: Date = new Date()): number {
  return now.getHours() * 60 + now.getMinutes();
}
