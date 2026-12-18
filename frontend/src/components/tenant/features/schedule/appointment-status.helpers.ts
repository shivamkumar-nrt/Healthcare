/**
 * Single source of truth for appointment status in the OPD calendar.
 *
 * The calendar colours an appointment on two independent axes:
 *  - the card BODY is tinted by booking category (see `schedule-category.helpers`)
 *  - the card ACCENT (left bar, dot, badge) carries the status
 *
 * Keeping them separate means a glance answers both "what kind of visit is this"
 * and "where is this patient in the journey", which is how the reference clinic
 * software the client asked us to match reads.
 *
 * The colour values deliberately match the map the calendar already used, so
 * existing screens keep their meaning; `Confirmed` is the only new colour.
 */

// The follow-up date maths itself lives in `consultations/follow-up-date.helpers`
// and is used from there rather than restated here: month-end clamping ("31 Jan
// + 1 month" is 28 Feb, not 3 March) is easy to get subtly wrong twice. Only the
// type is pulled in — a type-only import is erased, so this module stays free of
// runtime dependencies and the node test runner can load it on its own.
import type { FollowUpFrequency } from "../consultations/follow-up-date.helpers";

// Re-exported as a type only (erased at build time) so callers of the follow-up
// options do not need to know where the date maths lives.
export type { FollowUpFrequency };

export const APPOINTMENT_UI_STATUSES = [
  "Scheduled",
  "Confirmed",
  "Waiting",
  "Engaged",
  "Checked Out",
  "Cancelled",
  "Not Available",
] as const;

export type AppointmentUiStatus = (typeof APPOINTMENT_UI_STATUSES)[number];

/** Wire values used by the appointments API. */
export type AppointmentApiStatus =
  | "scheduled"
  | "confirmed"
  | "checked_in"
  | "in_consultation"
  | "completed"
  | "cancelled"
  | "no_show";

export interface AppointmentStatusMeta {
  status: AppointmentUiStatus;
  apiStatus: AppointmentApiStatus;
  /** Tailwind background class for the small status dot. */
  dot: string;
  /** Tailwind classes for a bordered status badge. */
  badge: string;
  /**
   * Colour for the card's left accent bar, as a `var()` reference so it drops
   * straight into an inline `style` and still follows the clinic's palette.
   */
  accent: string;
  /**
   * True for statuses that still represent a live booking. Cancelled and
   * Not Available are excluded - they no longer hold the slot.
   */
  isActive: boolean;
}

/**
 * Every colour here is a CSS variable, because Settings › Appearance lets a
 * clinic choose them. The variables default in `globals.css` to the exact
 * Tailwind tokens these strings used to name, so an untouched clinic sees the
 * same calendar; a clinic that picks its own gets the badge shades derived from
 * that choice rather than a wash of one flat colour.
 *
 * A status carries three variables, not one, because its badge is not a single
 * colour at three opacities: it pairs a tinted ground with darker text and a
 * lighter border, and those two shades differ between light and dark. `-fg` and
 * `-line` hold them, which is also why the `dark:` variants that used to be in
 * these strings are gone — the variables themselves change under `.dark`.
 *
 * The class strings are written out in full because Tailwind generates classes
 * by scanning source text; a name built from a variable is never emitted.
 */
const STATUS_META: Record<AppointmentUiStatus, AppointmentStatusMeta> = {
  Scheduled: {
    status: "Scheduled",
    apiStatus: "scheduled",
    dot: "bg-[var(--cal-status-scheduled)]",
    badge:
      "bg-[var(--cal-status-scheduled)]/10 text-[var(--cal-status-scheduled-fg)] border-[var(--cal-status-scheduled-line)]",
    accent: "var(--cal-status-scheduled)",
    isActive: true,
  },
  Confirmed: {
    status: "Confirmed",
    apiStatus: "confirmed",
    dot: "bg-[var(--cal-status-confirmed)]",
    badge:
      "bg-[var(--cal-status-confirmed)]/10 text-[var(--cal-status-confirmed-fg)] border-[var(--cal-status-confirmed-line)]",
    accent: "var(--cal-status-confirmed)",
    isActive: true,
  },
  Waiting: {
    status: "Waiting",
    apiStatus: "checked_in",
    dot: "bg-[var(--cal-status-waiting)]",
    badge:
      "bg-[var(--cal-status-waiting)]/10 text-[var(--cal-status-waiting-fg)] border-[var(--cal-status-waiting-line)]",
    accent: "var(--cal-status-waiting)",
    isActive: true,
  },
  Engaged: {
    status: "Engaged",
    apiStatus: "in_consultation",
    dot: "bg-[var(--cal-status-engaged)]",
    badge:
      "bg-[var(--cal-status-engaged)]/10 text-[var(--cal-status-engaged-fg)] border-[var(--cal-status-engaged-line)]",
    accent: "var(--cal-status-engaged)",
    isActive: true,
  },
  "Checked Out": {
    status: "Checked Out",
    apiStatus: "completed",
    dot: "bg-[var(--cal-status-checked-out)]",
    badge:
      "bg-[var(--cal-status-checked-out)]/10 text-[var(--cal-status-checked-out-fg)] border-[var(--cal-status-checked-out-line)]",
    accent: "var(--cal-status-checked-out)",
    isActive: false,
  },
  Cancelled: {
    status: "Cancelled",
    apiStatus: "cancelled",
    dot: "bg-[var(--cal-status-cancelled)]",
    badge:
      "bg-[var(--cal-status-cancelled)]/10 text-[var(--cal-status-cancelled-fg)] border-[var(--cal-status-cancelled-line)]",
    accent: "var(--cal-status-cancelled)",
    isActive: false,
  },
  "Not Available": {
    status: "Not Available",
    apiStatus: "no_show",
    dot: "bg-[var(--cal-status-not-available)]",
    badge:
      "bg-[var(--cal-status-not-available)]/10 text-[var(--cal-status-not-available-fg)] border-[var(--cal-status-not-available-line)]",
    accent: "var(--cal-status-not-available)",
    isActive: false,
  },
};

const API_TO_UI: Record<AppointmentApiStatus, AppointmentUiStatus> = {
  scheduled: "Scheduled",
  confirmed: "Confirmed",
  checked_in: "Waiting",
  in_consultation: "Engaged",
  completed: "Checked Out",
  cancelled: "Cancelled",
  no_show: "Not Available",
};

/** Unknown wire values fall back to Scheduled rather than breaking the grid. */
export function mapApiStatusToUiStatus(status: string): AppointmentUiStatus {
  return API_TO_UI[status as AppointmentApiStatus] ?? "Scheduled";
}

export function mapUiStatusToApiStatus(
  status: AppointmentUiStatus,
): AppointmentApiStatus {
  return STATUS_META[status]?.apiStatus ?? "scheduled";
}

export function getAppointmentStatusMeta(
  status: string | null | undefined,
): AppointmentStatusMeta {
  const key = (status ?? "") as AppointmentUiStatus;
  return STATUS_META[key] ?? STATUS_META.Scheduled;
}

export interface AppointmentStatusCounts {
  scheduled: number;
  confirmed: number;
  /** Booked but not yet acknowledged by the patient - the reception call list. */
  notConfirmed: number;
  waiting: number;
  engaged: number;
  checkedOut: number;
  cancelled: number;
  notAvailable: number;
  total: number;
}

/**
 * Tallies a day's appointments for the counter strip.
 *
 * `notConfirmed` counts only `Scheduled` - once an appointment is confirmed, or
 * the patient has arrived, it is off the call list. Cancelled and Not Available never
 * count toward it either, so the number always means "still worth calling".
 */
export function countAppointmentsByStatus(
  appointments: ReadonlyArray<{ status: string }>,
): AppointmentStatusCounts {
  const counts: AppointmentStatusCounts = {
    scheduled: 0,
    confirmed: 0,
    notConfirmed: 0,
    waiting: 0,
    engaged: 0,
    checkedOut: 0,
    cancelled: 0,
    notAvailable: 0,
    total: 0,
  };

  for (const appointment of appointments) {
    counts.total += 1;
    switch (appointment.status) {
      case "Scheduled":
        counts.scheduled += 1;
        counts.notConfirmed += 1;
        break;
      case "Confirmed":
        counts.confirmed += 1;
        break;
      case "Waiting":
        counts.waiting += 1;
        break;
      case "Engaged":
        counts.engaged += 1;
        break;
      case "Checked Out":
        counts.checkedOut += 1;
        break;
      case "Cancelled":
        counts.cancelled += 1;
        break;
      case "Not Available":
        counts.notAvailable += 1;
        break;
      default:
        break;
    }
  }

  return counts;
}

/**
 * Which statuses a given one may move to, mirroring the backend's
 * `STATUS_TRANSITIONS`. Confirming is optional, so `Scheduled` keeps a direct
 * route to `Waiting`; the frontend must not offer a move the API will reject.
 */
const UI_STATUS_TRANSITIONS: Record<
  AppointmentUiStatus,
  AppointmentUiStatus[]
> = {
  Scheduled: ["Confirmed", "Waiting", "Cancelled", "Not Available"],
  Confirmed: ["Waiting", "Scheduled", "Cancelled", "Not Available"],
  Waiting: ["Engaged", "Not Available"],
  Engaged: ["Checked Out"],
  "Checked Out": [],
  Cancelled: [],
  "Not Available": [],
};

export function getAllowedNextStatuses(
  status: string | null | undefined,
): AppointmentUiStatus[] {
  const key = (status ?? "") as AppointmentUiStatus;
  return UI_STATUS_TRANSITIONS[key] ?? [];
}

export function canTransitionStatus(
  from: string | null | undefined,
  to: AppointmentUiStatus,
): boolean {
  return getAllowedNextStatuses(from).includes(to);
}

/**
 * Follow-up intervals offered as one-click rebooking from an appointment.
 * These mirror the intervals a dermatology clinic actually books on: a review
 * after a treatment cycle rather than an arbitrary date.
 */
/**
 * The intervals the appointment popup offers for a follow-up.
 *
 * A patient who has already been seen should not have to be re-entered, so the
 * follow-up control asks one thing — when — and hands the rest to the booking
 * wizard. Weeks cover the usual review windows; months cover the longer ones a
 * dermatology course runs to; a free date field covers everything else.
 */
export const FOLLOW_UP_OFFSET_OPTIONS = [
  { label: "1w", count: 1, frequency: "weekly" },
  { label: "2w", count: 2, frequency: "weekly" },
  { label: "4w", count: 4, frequency: "weekly" },
  { label: "6w", count: 6, frequency: "weekly" },
  { label: "1m", count: 1, frequency: "monthly" },
  { label: "3m", count: 3, frequency: "monthly" },
  { label: "6m", count: 6, frequency: "monthly" },
] as const satisfies ReadonlyArray<{
  label: string;
  count: number;
  frequency: FollowUpFrequency;
}>;

export type FollowUpOffsetOption = (typeof FOLLOW_UP_OFFSET_OPTIONS)[number];

/** Spoken form of an interval, for the button's tooltip. */
export function describeFollowUpOffset(option: FollowUpOffsetOption): string {
  const unit = option.frequency === "monthly" ? "month" : "week";
  return `Book a follow-up ${option.count} ${unit}${option.count === 1 ? "" : "s"} on`;
}
