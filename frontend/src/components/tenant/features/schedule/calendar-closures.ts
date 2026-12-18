/**
 * Which calendar columns are shut, and why.
 *
 * The booking APIs already refuse a closed date — `POST /booking/visits` answers
 * "The clinic is closed on the selected date." and `/appointments/meta/availability`
 * returns no slots — but the grids drew every column as an ordinary bookable day
 * regardless. Reception could click an empty 3:30 PM on a clinic holiday, watch the
 * wizard offer "No slots available" with no reason given, and have the booking
 * silently land on the next open date instead.
 *
 * These predicates mirror the server's two checks exactly, so the grid withholds
 * precisely the slots the API would reject:
 *
 * - `isClinicClosed` — an active `clinic_holidays` row covering the date, for this
 *   branch or for the whole tenant (`branchId IS NULL`);
 * - `isDoctorOnLeave` — a `schedule_leave_requests` row covering the date whose
 *   status is `Pending` or `Approved`. Pending counts: the server blocks the
 *   booking either way, so showing the slot as free would promise something the
 *   API will refuse.
 *
 * Dates are compared as `YYYY-MM-DD` strings, which sort lexicographically and
 * avoid the timezone drift a `Date` round-trip introduces.
 */

/** A leave a booking must not be made into. Mirrors the server's status filter. */
const BLOCKING_LEAVE_STATUSES = new Set(["Pending", "Approved"]);

export interface CalendarClinicHoliday {
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  /** Null closes every branch, matching `branchId IS NULL` on the server. */
  branchId?: string | null;
  /**
   * The same calendar days close the clinic every year from `startDate` on.
   *
   * The dates stay the first occurrence and are never rewritten, so a grid
   * showing 2029 has to project them forward itself. Absent means a one-off,
   * which is what every holiday stored before this existed meant.
   */
  repeatsAnnually?: boolean;
}

export interface CalendarDoctorLeave {
  doctorId: string;
  startDate: string;
  endDate: string;
  leaveType: string;
  status: string;
}

export type CalendarClosureKind = "holiday" | "leave";

export interface CalendarLaneClosure {
  kind: CalendarClosureKind;
  /** Short badge text for a column header, e.g. "Closed" or "On leave". */
  badge: string;
  /** The specific reason, e.g. the holiday's name or the leave type. */
  reason: string;
}

/**
 * Only the year the date falls in and the one before it can cover it.
 *
 * An occurrence beginning in a later year starts after the date; one from two
 * years back ended long before it. `-1` is not padding — it is what keeps a
 * closure running 30 December to 2 January covering the 1st of January.
 */
const PROJECTION_YEAR_OFFSETS = [-1, 0] as const;

const MILLISECONDS_PER_DAY = 86_400_000;

/** `YYYY-MM-DD` to its three numbers, without a `Date` and its timezone drift. */
function parseDateKey(
  dateKey: string,
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) {
    return null;
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function toDateKey(year: number, month: number, day: number): string {
  return [
    String(year).padStart(4, "0"),
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("-");
}

/** Whole days between two `YYYY-MM-DD` keys. UTC, so no DST hour ever leaks in. */
function daysBetween(startKey: string, endKey: string): number {
  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  if (!start || !end) {
    return 0;
  }
  const startMs = Date.UTC(start.year, start.month - 1, start.day);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  return Math.round((endMs - startMs) / MILLISECONDS_PER_DAY);
}

/**
 * The holiday's start date moved forward by whole years, as a date key.
 *
 * Mirrors PostgreSQL's `date + make_interval(years => n)`, which clamps rather
 * than rolls over: the 29th of February shifted into a common year lands on the
 * 28th, not the 1st of March. `Date.UTC` rolls over, so the day is clamped to
 * the length of the target month explicitly — without that, a leap-day closure
 * would silently move to March and the calendar would disagree with the server.
 */
function projectStartByYears(startKey: string, years: number): string | null {
  const start = parseDateKey(startKey);
  if (!start) {
    return null;
  }
  const year = start.year + years;
  const daysInMonth = new Date(Date.UTC(year, start.month, 0)).getUTCDate();
  return toDateKey(year, start.month, Math.min(start.day, daysInMonth));
}

/** Adds a day count to a date key. */
function addDays(dateKey: string, days: number): string | null {
  const parsed = parseDateKey(dateKey);
  if (!parsed) {
    return null;
  }
  const shifted = new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day) +
      days * MILLISECONDS_PER_DAY,
  );
  return toDateKey(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
  );
}

/**
 * Whether the closure covers `dateKey`, projecting it forward when it repeats.
 *
 * Must agree exactly with `buildHolidayCoversDateSql` on the server — this is
 * the pair that decides whether the grid greys a cell out, and that one decides
 * whether the API takes the booking. A difference between them shows up as a
 * slot reception can click and the server then refuses, or worse, a slot the
 * grid hides and the API would have accepted.
 */
function coversDate(
  range: { startDate: string; endDate: string; repeatsAnnually?: boolean },
  dateKey: string,
): boolean {
  if (!range.repeatsAnnually) {
    return range.startDate <= dateKey && range.endDate >= dateKey;
  }

  const start = parseDateKey(range.startDate);
  const target = parseDateKey(dateKey);
  if (!start || !target) {
    return false;
  }

  // The length of the closure is carried forward rather than re-derived from
  // the end date's month and day, which is what lets one run across New Year.
  const spanDays = daysBetween(range.startDate, range.endDate);
  if (spanDays < 0) {
    return false;
  }

  return PROJECTION_YEAR_OFFSETS.some((offset) => {
    const projectedStart = projectStartByYears(
      range.startDate,
      target.year - start.year + offset,
    );
    if (!projectedStart) {
      return false;
    }
    const projectedEnd = addDays(projectedStart, spanDays);
    return (
      projectedEnd !== null &&
      // Forward only. A closure declared for 2027 says nothing about 2026 —
      // the clinic was open then, or had a row of its own — and projecting
      // backwards would retroactively shut days that are already history.
      projectedStart >= range.startDate &&
      projectedStart <= dateKey &&
      projectedEnd >= dateKey
    );
  });
}

/**
 * The closure shutting the whole branch on `dateKey`, or null.
 *
 * Only the first match is reported: two overlapping holidays close the day once,
 * and naming one of them is enough to explain why nothing can be booked.
 */
export function findClinicHoliday(
  holidays: CalendarClinicHoliday[],
  dateKey: string,
  branchId: string | null | undefined,
): CalendarClinicHoliday | null {
  return (
    holidays.find(
      (holiday) =>
        holiday.isActive &&
        (holiday.branchId == null ||
          (branchId != null && holiday.branchId === branchId)) &&
        coversDate(holiday, dateKey),
    ) ?? null
  );
}

/** The blocking leave keeping `doctorId` away on `dateKey`, or null. */
export function findDoctorLeave(
  leaves: CalendarDoctorLeave[],
  doctorId: string | null | undefined,
  dateKey: string,
): CalendarDoctorLeave | null {
  if (!doctorId) {
    return null;
  }

  return (
    leaves.find(
      (leave) =>
        leave.doctorId === doctorId &&
        BLOCKING_LEAVE_STATUSES.has(leave.status) &&
        coversDate(leave, dateKey),
    ) ?? null
  );
}

/**
 * Why one column is shut, or null when it is open for business.
 *
 * A branch closure outranks a leave: when the clinic is shut, whether a given
 * doctor also happens to be on leave is not the fact reception needs.
 */
export function describeLaneClosure(input: {
  holidays: CalendarClinicHoliday[];
  leaves: CalendarDoctorLeave[];
  dateKey: string;
  branchId: string | null | undefined;
  doctorId: string | null | undefined;
}): CalendarLaneClosure | null {
  const holiday = findClinicHoliday(
    input.holidays,
    input.dateKey,
    input.branchId,
  );
  if (holiday) {
    return { kind: "holiday", badge: "Closed", reason: holiday.name };
  }

  const leave = findDoctorLeave(input.leaves, input.doctorId, input.dateKey);
  if (leave) {
    return { kind: "leave", badge: "On leave", reason: leave.leaveType };
  }

  return null;
}
