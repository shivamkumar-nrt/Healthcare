import {
  buildCalendarCardStyle,
  type CalendarCardStyle,
} from "@/components/tenant/features/schedule/calendar-card-color.helpers";
import { getVisitNatureColorVar } from "@/components/tenant/features/schedule/appointment-visit-nature.helpers";
import type { ProcedureScheduledCase } from "@/services/procedure-workflow.service";

export type ProcedureCalendarStatus =
  | "Scheduled"
  | "Pre-Op"
  | "Engaged"
  | "Cancelled"
  | "Not Available"
  | "Checked Out";

export interface ProcedureCalendarLane {
  id: string;
  title: string;
  subtitle: string;
  count: number;
  cases: ProcedureScheduledCase[];
  /**
   * The doctor this column belongs to, when it is one.
   *
   * Carried so the grid can ask `describeLaneClosure` — the same predicate the
   * OPD calendar uses — whether this particular column is shut. A room column
   * has no doctor and is only ever closed by a clinic holiday, so it is null
   * rather than absent: the distinction is "no doctor" and not "not looked up".
   */
  doctorId: string | null;
  /**
   * The lane is a whole day rather than one room, as the week view's are.
   *
   * Every room's sittings share the column, so the card has to name the room —
   * the column no longer can.
   */
  showsAllRooms?: boolean;
  /** The day this column is, in the week view. */
  dateKey?: string;
  /**
   * The room this column is, when it is a registered one.
   *
   * Carried so a card dropped here knows what to book without parsing it back
   * out of `id`. Null on the "Unassigned Room" lane, which is a real place to
   * drop — it is where a sitting with no room booked sits — and on the doctor
   * lanes, which are not rooms at all and so accept no drop.
   */
  roomId?: string | null;
}

export interface ProcedureCalendarRoom {
  id: string;
  name: string;
  code?: string;
  type?: string;
  isActive?: boolean;
}

export function getLocalProcedureDateString(date = new Date()) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

export function getProcedureText(value: unknown, fallback = "") {
  return typeof value === "string" && value.trim() ? value : fallback;
}

export function procedureTimeToMinutes(value: string | null | undefined) {
  const match = /^(\d{1,2}):(\d{2})/.exec(value ?? "");
  if (!match) {
    return 0;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return 0;
  }

  return hours * 60 + minutes;
}

export function formatProcedureCalendarTime(minutes: number) {
  const normalizedMinutes = Math.max(0, minutes);
  const hours24 = Math.floor(normalizedMinutes / 60) % 24;
  const minute = normalizedMinutes % 60;
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;

  return `${hours12}:${String(minute).padStart(2, "0")} ${period}`;
}

export function getProcedureDurationMinutes(item: ProcedureScheduledCase) {
  if (
    typeof item.actualDurationMinutes === "number" &&
    Number.isFinite(item.actualDurationMinutes) &&
    item.actualDurationMinutes > 0
  ) {
    return item.actualDurationMinutes;
  }

  if (
    typeof item.estimatedDurationMinutes === "number" &&
    Number.isFinite(item.estimatedDurationMinutes) &&
    item.estimatedDurationMinutes > 0
  ) {
    return item.estimatedDurationMinutes;
  }

  return 30;
}

export function getProcedureEndMinutes(item: ProcedureScheduledCase) {
  return (
    procedureTimeToMinutes(item.scheduledTime) +
    getProcedureDurationMinutes(item)
  );
}

export function getProcedureCalendarTimeBounds(
  items: ProcedureScheduledCase[],
) {
  if (items.length === 0) {
    return { startMinute: 8 * 60, endMinute: 20 * 60 };
  }

  const starts = items.map((item) =>
    procedureTimeToMinutes(item.scheduledTime),
  );
  const ends = items.map(getProcedureEndMinutes);
  const minStart = Math.min(...starts);
  const maxEnd = Math.max(...ends);
  const startMinute = Math.max(0, Math.floor(minStart / 60) * 60 - 30);
  const endMinute = Math.min(24 * 60, Math.ceil(maxEnd / 60) * 60 + 30);

  return {
    startMinute,
    endMinute: Math.max(endMinute, startMinute + 60),
  };
}

export function buildProcedureCalendarLanes(
  items: ProcedureScheduledCase[],
  rooms: ProcedureCalendarRoom[] = [],
): ProcedureCalendarLane[] {
  const grouped = new Map<string, ProcedureCalendarLane>();
  const roomOrder = new Map<string, number>();

  rooms
    .filter((room) => room.isActive !== false)
    .forEach((room, index) => {
      const laneId = `room-${room.id}`;
      roomOrder.set(laneId, index);
      grouped.set(laneId, {
        id: laneId,
        title: room.name,
        subtitle: [room.code, room.type].filter(Boolean).join(" - "),
        count: 0,
        cases: [],
        doctorId: null,
        roomId: room.id,
      });
    });

  items.forEach((item) => {
    const roomId = getProcedureText((item as { roomId?: unknown }).roomId);
    const roomLabel = getProcedureText(item.roomLabel, "Unassigned Room");
    const laneId = roomId
      ? `room-${roomId}`
      : roomLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const lane = grouped.get(laneId) ?? {
      id: laneId,
      title: roomLabel,
      subtitle:
        roomLabel === "Unassigned Room"
          ? "Needs room assignment"
          : "OT / Procedure Room",
      count: 0,
      cases: [],
      doctorId: null,
      // A label with no id is a room the tenant never registered; there is
      // nothing to book against it, so it takes no drop.
      roomId: roomId || null,
    };

    lane.count += 1;
    lane.cases.push(item);
    grouped.set(laneId, lane);
  });

  return [...grouped.values()]
    .map((lane) => ({
      ...lane,
      cases: [...lane.cases].sort(
        (left, right) =>
          procedureTimeToMinutes(left.scheduledTime) -
          procedureTimeToMinutes(right.scheduledTime),
      ),
    }))
    .sort((left, right) => {
      if (left.title === "Unassigned Room") return 1;
      if (right.title === "Unassigned Room") return -1;
      const leftOrder = roomOrder.get(left.id);
      const rightOrder = roomOrder.get(right.id);
      if (typeof leftOrder === "number" && typeof rightOrder === "number") {
        return leftOrder - rightOrder;
      }
      if (typeof leftOrder === "number") return -1;
      if (typeof rightOrder === "number") return 1;
      return left.title.localeCompare(right.title);
    });
}

/**
 * Who a sitting is with, for its card: the consultant of an Aesthetic
 * Consultation (and its therapist, when it has one), the therapist otherwise.
 */
export function procedureStaffLabel(item: ProcedureScheduledCase): string {
  const consultant = getProcedureText(item.consultantName);
  const performer = getProcedureText(item.doctorName, "Unassigned");
  if (!consultant) return performer;
  return item.doctorId && item.doctorId !== item.consultantId
    ? `${consultant} · ${performer}`
    : consultant;
}

/** A person procedure sittings are booked against, as a calendar column. */
export interface ProcedureCalendarStaff {
  id: string;
  name: string;
  role: "consultant" | "therapist";
}

const STAFF_ROLE_LABEL: Record<ProcedureCalendarStaff["role"], string> = {
  consultant: "Aesthetic Consultant",
  therapist: "Therapist",
};

/**
 * The procedure calendar's columns since sittings are booked against people
 * instead of rooms (02-11-2026): every Aesthetic Consultant, then every
 * therapist, each alphabetical and shown even on a day with nothing booked.
 *
 * A sitting sits in its performer's column and, for an Aesthetic Consultation
 * with a therapist, in its consultant's too. Someone not on the roster (a
 * doctor on an older sitting, or a person since deactivated) still gets a
 * column, so no booking is ever hidden.
 */
export function buildProcedureCalendarStaffLanes(
  items: ProcedureScheduledCase[],
  staff: ProcedureCalendarStaff[],
): ProcedureCalendarLane[] {
  const lanes = new Map<string, ProcedureCalendarLane>();
  const rank = new Map<string, number>();
  const roleOrder = (role: ProcedureCalendarStaff["role"]) =>
    role === "consultant" ? 0 : 1;

  for (const person of staff) {
    if (lanes.has(person.id)) continue;
    rank.set(person.id, roleOrder(person.role));
    lanes.set(person.id, {
      id: `staff-${person.id}`,
      title: person.name,
      subtitle: STAFF_ROLE_LABEL[person.role],
      count: 0,
      cases: [],
      doctorId: person.id,
      roomId: null,
    });
  }

  const place = (personId: string, name: string, item: ProcedureScheduledCase) => {
    const lane = lanes.get(personId) ?? {
      id: `staff-${personId}`,
      title: name,
      subtitle: getProcedureText(item.departmentName, "Procedures"),
      count: 0,
      cases: [],
      doctorId: personId,
      roomId: null,
    };
    if (!rank.has(personId)) rank.set(personId, 2);
    lane.count += 1;
    lane.cases.push(item);
    lanes.set(personId, lane);
  };

  for (const item of items) {
    const performerId = getProcedureText(item.doctorId);
    const consultantId = getProcedureText(item.consultantId);
    if (consultantId) {
      place(consultantId, getProcedureText(item.consultantName, "Consultant"), item);
    }
    if (performerId && performerId !== consultantId) {
      place(performerId, getProcedureText(item.doctorName, "Unassigned"), item);
    }
  }

  return [...lanes.entries()]
    .map(([personId, lane]) => ({
      personId,
      lane: {
        ...lane,
        cases: [...lane.cases].sort(
          (left, right) =>
            procedureTimeToMinutes(left.scheduledTime) -
            procedureTimeToMinutes(right.scheduledTime),
        ),
      },
    }))
    .sort(
      (left, right) =>
        (rank.get(left.personId) ?? 2) - (rank.get(right.personId) ?? 2) ||
        left.lane.title.localeCompare(right.lane.title),
    )
    .map(({ lane }) => lane);
}

/**
 * Where "Select visible staff" is remembered, per user and branch. Its own
 * prefix, so it never overwrites the OPD calendar's "Select visible doctors".
 */
export const PROCEDURE_VISIBLE_STAFF_STORAGE_KEY_PREFIX =
  "kv-procedure-visible-staff";

/**
 * The staff columns a "Select visible staff" pick leaves on the day view, in
 * column order.
 *
 * No pick shows everyone, which is what this calendar showed before it could
 * be narrowed. So does a pick naming only people no longer here: an empty grid
 * would read as "nothing booked", not as "you hid everyone".
 */
export function selectVisibleProcedureStaffLanes(
  lanes: ProcedureCalendarLane[],
  pickedStaffIds: readonly string[],
): ProcedureCalendarLane[] {
  const picked = new Set(pickedStaffIds);
  const chosen = lanes.filter(
    (lane) => lane.doctorId !== null && picked.has(lane.doctorId),
  );
  return chosen.length > 0 ? chosen : lanes;
}

/**
 * The sittings the week view draws under a "Select visible staff" pick.
 *
 * A week column is a day, not a person, so there the pick narrows whose
 * sittings are drawn — as OPD's doctor picker does in its week. A sitting
 * belongs to its performer and, for an Aesthetic Consultation, its consultant
 * too, so either being picked keeps it. Takes the pick already read against the
 * staff in view; an empty one is the whole week.
 */
export function filterProcedureCasesByStaff(
  items: ProcedureScheduledCase[],
  pickedStaffIds: readonly string[],
): ProcedureScheduledCase[] {
  if (pickedStaffIds.length === 0) {
    return items;
  }
  const picked = new Set(pickedStaffIds);
  return items.filter(
    (item) =>
      picked.has(getProcedureText(item.doctorId)) ||
      picked.has(getProcedureText(item.consultantId)),
  );
}

// Group the day's procedures into one lane (column) per doctor, so a doctor can
// see their own and colleagues' procedures side by side — the appointment-style
// "by doctor" view. Only doctors who have a procedure on the selected day get a
// column (there is no clinic-wide doctor roster fetched here).
export function buildProcedureCalendarDoctorLanes(
  items: ProcedureScheduledCase[],
): ProcedureCalendarLane[] {
  const grouped = new Map<string, ProcedureCalendarLane>();

  items.forEach((item) => {
    const doctorId = getProcedureText((item as { doctorId?: unknown }).doctorId);
    const doctorName = getProcedureText(item.doctorName, "Unassigned Doctor");
    const laneId = doctorId
      ? `doctor-${doctorId}`
      : `doctor-${doctorName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    const lane = grouped.get(laneId) ?? {
      id: laneId,
      title: doctorName,
      subtitle:
        doctorName === "Unassigned Doctor"
          ? "Needs doctor assignment"
          : getProcedureText(item.departmentName, "Procedures"),
      count: 0,
      cases: [],
      doctorId: doctorId || null,
    };

    lane.count += 1;
    lane.cases.push(item);
    grouped.set(laneId, lane);
  });

  return [...grouped.values()]
    .map((lane) => ({
      ...lane,
      cases: [...lane.cases].sort(
        (left, right) =>
          procedureTimeToMinutes(left.scheduledTime) -
          procedureTimeToMinutes(right.scheduledTime),
      ),
    }))
    .sort((left, right) => {
      if (left.title === "Unassigned Doctor") return 1;
      if (right.title === "Unassigned Doctor") return -1;
      return left.title.localeCompare(right.title);
    });
}

export function getProcedureCalendarStats(items: ProcedureScheduledCase[]) {
  return items.reduce(
    (stats, item) => {
      stats.total += 1;
      if (item.status === "Scheduled") stats.scheduled += 1;
      if (item.status === "Pre-Op") stats.preOp += 1;
      if (item.status === "Engaged") stats.engaged += 1;
      if (item.status === "Cancelled") stats.cancelled += 1;
      if (item.status === "Not Available") stats.notAvailable += 1;
      if (item.status === "Checked Out") stats.checkedOut += 1;
      return stats;
    },
    {
      total: 0,
      scheduled: 0,
      preOp: 0,
      engaged: 0,
      cancelled: 0,
      notAvailable: 0,
      checkedOut: 0,
    },
  );
}

/**
 * Status colours, shared by every surface that shows a procedure's state.
 *
 * They lived inside the calendar component, which meant the list beside it and
 * the page around it either imported from a component file or kept a second
 * copy. One booking cannot be amber on one screen and grey on the next.
 */
/**
 * Status colours, shared by every surface that shows a procedure's state.
 *
 * These were bright Tailwind palette classes — blue-500, amber-500, green-500 —
 * while the appointments calendar next door ran on the clinic's own muted
 * palette out of `globals.css`. That is most of why the two screens read as two
 * products, and it meant a clinic that repainted its statuses in Settings ›
 * Appearance repainted one calendar and not the other.
 *
 * Every colour here is now the same `--cal-status-*` variable the appointment
 * statuses use, so both calendars follow the same setting. `Scheduled` and
 * `Cancelled` deliberately resolve to the *same* variable as their appointment
 * counterparts: a booking in the same state should not be one blue on one
 * screen and another blue on the next.
 *
 * The class strings are written out in full because Tailwind generates classes
 * by scanning source text; a name built from a variable is never emitted.
 */
export const PROCEDURE_STATUS_COLORS: Record<ProcedureCalendarStatus, string> = {
  Scheduled:
    "bg-[var(--cal-status-scheduled)]/10 text-[var(--cal-status-scheduled-fg)] border-[var(--cal-status-scheduled-line)]",
  "Pre-Op":
    "bg-[var(--cal-status-pre-op)]/10 text-[var(--cal-status-pre-op-fg)] border-[var(--cal-status-pre-op-line)]",
  Engaged:
    "bg-[var(--cal-status-engaged)]/10 text-[var(--cal-status-engaged-fg)] border-[var(--cal-status-engaged-line)]",
  Cancelled:
    "bg-[var(--cal-status-cancelled)]/10 text-[var(--cal-status-cancelled-fg)] border-[var(--cal-status-cancelled-line)]",
  "Not Available":
    "bg-[var(--cal-status-not-available)]/10 text-[var(--cal-status-not-available-fg)] border-[var(--cal-status-not-available-line)]",
  "Checked Out":
    "bg-[var(--cal-status-checked-out)]/10 text-[var(--cal-status-checked-out-fg)] border-[var(--cal-status-checked-out-line)]",
};

/**
 * The same six states as a plain CSS value, for somewhere a class will not do.
 *
 * A card that mixes the status into its own background needs a colour, not a
 * class name — `color-mix` cannot take `bg-blue-500`. These are `var()`
 * references rather than hexes, so they are the same colour the badges above
 * resolve to and they follow Settings › Appearance with them: a clinic that
 * repaints "Pre-Op" repaints the counter, the badge, the dot, the grid card and
 * the list row in one move.
 */
export const PROCEDURE_STATUS_ACCENTS: Record<ProcedureCalendarStatus, string> = {
  Scheduled: "var(--cal-status-scheduled)",
  "Pre-Op": "var(--cal-status-pre-op)",
  Engaged: "var(--cal-status-engaged)",
  Cancelled: "var(--cal-status-cancelled)",
  "Not Available": "var(--cal-status-not-available)",
  "Checked Out": "var(--cal-status-checked-out)",
};

/**
 * A sitting's card: the Procedure visit type fills the body and its status is
 * the left strip — the same card the OPD calendar draws, so a sitting and an
 * appointment read the same way. An unknown status falls back to Scheduled.
 */
export function resolveProcedureCardStyle(
  status: string | null | undefined,
): CalendarCardStyle {
  return buildCalendarCardStyle(
    PROCEDURE_STATUS_ACCENTS[status as ProcedureCalendarStatus] ??
      PROCEDURE_STATUS_ACCENTS.Scheduled,
    getVisitNatureColorVar("Procedure"),
  );
}

export const PROCEDURE_STATUS_DOTS: Record<ProcedureCalendarStatus, string> = {
  Scheduled: "bg-[var(--cal-status-scheduled)]",
  "Pre-Op": "bg-[var(--cal-status-pre-op)]",
  Engaged: "bg-[var(--cal-status-engaged)]",
  Cancelled: "bg-[var(--cal-status-cancelled)]",
  "Not Available": "bg-[var(--cal-status-not-available)]",
  "Checked Out": "bg-[var(--cal-status-checked-out)]",
};

/**
 * The statuses a booking moves through, in the order the day runs.
 *
 * Offered in this order rather than alphabetically because the menu is read
 * while a sitting is in progress: the next step should be the next item, not
 * something to hunt for. Cancelled and Not Available sit between the live steps
 * and Checked Out because they are the exits taken before a sitting starts.
 */
export const PROCEDURE_STATUS_SEQUENCE: ProcedureCalendarStatus[] = [
  "Scheduled",
  "Pre-Op",
  "Engaged",
  "Cancelled",
  "Not Available",
  "Checked Out",
];

/**
 * Which statuses a sitting may move to, mirroring the backend's transition
 * table: a patient is readied (Pre-Op) or taken straight in (Engaged), or the
 * sitting is dropped before it starts — Cancelled, or Not Available when the
 * patient did not turn up. Once Engaged the only way out is Checked Out, and
 * the three end states are final. The frontend must not offer a move the API
 * will refuse.
 */
const PROCEDURE_STATUS_TRANSITIONS: Record<
  ProcedureCalendarStatus,
  ProcedureCalendarStatus[]
> = {
  Scheduled: ["Pre-Op", "Engaged", "Cancelled", "Not Available"],
  "Pre-Op": ["Engaged", "Cancelled", "Not Available"],
  Engaged: ["Checked Out"],
  Cancelled: [],
  "Not Available": [],
  "Checked Out": [],
};

export function getAllowedNextProcedureStatuses(
  status: string | null | undefined,
): ProcedureCalendarStatus[] {
  return (
    PROCEDURE_STATUS_TRANSITIONS[(status ?? "") as ProcedureCalendarStatus] ??
    []
  );
}

/** A sitting that is over, one way or another, and can no longer be moved. */
export function isTerminalProcedureStatus(
  status: string | null | undefined,
): boolean {
  return (
    status === "Cancelled" ||
    status === "Not Available" ||
    status === "Checked Out"
  );
}

/**
 * Where on the grid a booking was started from.
 *
 * Reception clicks the slot they mean; carrying it through means the wizard
 * opens on that date, time and provider instead of asking for them again. The
 * doctor is null in the room view, where the column says nothing about who is
 * operating.
 */
export interface ProcedureCalendarSlotContext {
  /** yyyy-MM-dd */
  date: string;
  /** HH:mm */
  time: string;
  doctorId: string | null;
}

/** `HH:mm` for a minute offset from midnight, as the booking APIs expect. */
export function minutesToClockTime(minute: number): string {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * The patient's phone on a scheduled case, or null.
 *
 * Read structurally rather than off the generated type, which is produced from
 * a running backend's Swagger and therefore lags a backend change until someone
 * regenerates it with the API up. The same pattern is already used here for
 * `roomId` and `doctorId`. The server returns this field; once
 * `npm run generate:api-types` has been run against a backend carrying it, this
 * can become a plain property read.
 */
export function getProcedurePatientPhone(
  item: ProcedureScheduledCase,
): string | null {
  const phone = (item as { patientPhone?: unknown }).patientPhone;
  return typeof phone === "string" && phone.trim() ? phone : null;
}


/** How many days the week view shows. */
export const PROCEDURE_WEEK_DAY_COUNT = 7;

/** The date, as the `YYYY-MM-DD` the scheduled-case rows carry. */
export function toProcedureDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** The seven dates a week column strip covers, starting from the one shown. */
export function buildProcedureWeekDates(
  start: Date,
  count = PROCEDURE_WEEK_DAY_COUNT,
): Date[] {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start);
    date.setDate(date.getDate() + index);
    return date;
  });
}

/**
 * The week: seven days side by side, every room's sittings in each.
 *
 * The Day/Week toggle on this calendar used to change nothing but the arrow
 * step — it highlighted, and the grid went on showing one day of room columns.
 * A control that reports having done something it did not do is worse than no
 * control, so this is the week it was claiming to draw.
 *
 * Rooms are not subdivided into their own columns for the same reason the
 * appointments calendar does not subdivide by doctor: four rooms across seven
 * days is twenty-eight columns and only a handful fit, so a "week" would show a
 * day. The day stays one column and the card names its room.
 */
export function buildProcedureWeekLanes(
  items: ProcedureScheduledCase[],
  dates: Date[],
): ProcedureCalendarLane[] {
  return dates.map((date, index) => {
    const dateKey = toProcedureDateKey(date);
    const cases = items
      .filter((item) => getProcedureText(item.scheduledDate) === dateKey)
      .sort(
        (left, right) =>
          procedureTimeToMinutes(left.scheduledTime) -
          procedureTimeToMinutes(right.scheduledTime),
      );

    return {
      id: `procedure-date-lane-${dateKey}`,
      title:
        index === 0
          ? "Today"
          : date.toLocaleDateString("en-IN", {
              weekday: "short",
              month: "short",
              day: "2-digit",
            }),
      subtitle: date.toLocaleDateString("en-IN", {
        weekday: "short",
        month: "short",
        day: "2-digit",
        year: "numeric",
      }),
      count: cases.length,
      cases,
      // No one room owns this column, which is what the cards inside it have to
      // make up for.
      doctorId: null,
      showsAllRooms: true,
      dateKey,
    };
  });
}
