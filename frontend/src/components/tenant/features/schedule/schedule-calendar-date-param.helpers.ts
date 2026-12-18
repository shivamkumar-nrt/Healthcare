/**
 * `?date=2026-08-14` on the OPD calendar URL — how another screen (the OPD
 * dashboard, once its booking wizard confirms) hands over the day it just
 * booked, so the grid opens on that day instead of today.
 */
export function parseCalendarDateParam(value: string | null): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);

  // A rolled-over date (2026-02-31 → 3 March) means the caller sent a day that
  // does not exist, so the grid stays where it is rather than jumping somewhere
  // the user never asked for.
  return parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
    ? parsed
    : null;
}
