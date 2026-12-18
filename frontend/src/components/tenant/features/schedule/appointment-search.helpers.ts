/**
 * Scoping for the appointment search popup.
 *
 * Reception almost never wants "every appointment ever" - they want today's, or
 * the ones coming up, or a past visit they need to look back at. These scopes
 * turn that intent into the date range the list API filters on.
 */
export const APPOINTMENT_SEARCH_SCOPES = [
  "today",
  "future",
  "past",
  "next3months",
  "all",
] as const;

export type AppointmentSearchScope = (typeof APPOINTMENT_SEARCH_SCOPES)[number];

export const APPOINTMENT_SEARCH_SCOPE_LABELS: Record<
  AppointmentSearchScope,
  string
> = {
  today: "Today",
  future: "Future",
  past: "Past",
  next3months: "Next 3 months",
  all: "All time",
};

export interface AppointmentSearchDateRange {
  dateFrom?: string;
  dateTo?: string;
}

function shiftDays(isoDate: string, days: number): string {
  const parsed = new Date(`${isoDate}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

/**
 * Date range for a scope, relative to `today` (an ISO yyyy-mm-dd date).
 *
 * "Future" and "past" deliberately exclude today itself - it has its own scope,
 * and a receptionist asking for past appointments does not mean this morning's.
 * "All time" returns an empty range so no date filter is sent at all.
 */
export function resolveAppointmentSearchRange(
  scope: AppointmentSearchScope,
  today: string,
): AppointmentSearchDateRange {
  switch (scope) {
    case "today":
      return { dateFrom: today, dateTo: today };
    case "future":
      return { dateFrom: shiftDays(today, 1) };
    case "past":
      return { dateTo: shiftDays(today, -1) };
    case "next3months":
      return { dateFrom: today, dateTo: shiftDays(today, 92) };
    case "all":
    default:
      return {};
  }
}

/**
 * True when the query is worth sending. A single character matches most of the
 * database and just wastes a round trip, so two is the floor - but an explicit
 * status or a non-"all" scope is a search in its own right.
 */
export function shouldRunAppointmentSearch(
  query: string,
  status: string,
  scope: AppointmentSearchScope,
): boolean {
  if (query.trim().length >= 2) {
    return true;
  }
  return status !== "all" || scope !== "all";
}
