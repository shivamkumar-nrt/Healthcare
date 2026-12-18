import { z } from "zod";

export const STAFF_LEAVE_TYPES = [
  "Sick Leave",
  "Personal Leave",
  "Vacation",
  "Conference",
  "Emergency",
  "Other",
] as const;

/** The Apply leave form, the same fields as Schedules › Leaves. */
export const staffLeaveFormSchema = z
  .object({
    leaveType: z.enum(STAFF_LEAVE_TYPES, {
      message: "Choose the type of leave",
    }),
    startDate: z.string().min(1, "Choose the first day"),
    endDate: z.string().min(1, "Choose the last day"),
    reason: z.string().trim().min(3, "Give a short reason").max(500),
    coveringDoctorId: z.string(),
    notifyPatients: z.boolean(),
  })
  .refine((values) => !values.endDate || values.endDate >= values.startDate, {
    path: ["endDate"],
    message: "The last day cannot be before the first",
  });

export type StaffLeaveFormValues = z.infer<typeof staffLeaveFormSchema>;

export const emptyStaffLeaveForm = (): StaffLeaveFormValues => ({
  leaveType: "Personal Leave",
  startDate: "",
  endDate: "",
  reason: "",
  coveringDoctorId: "",
  notifyPatients: true,
});

const dayNumber = (isoDate: string) =>
  Math.floor(Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) / 86_400_000);

/** Calendar days a leave covers, both ends included. */
export function leaveDayCount(startDate: string, endDate: string): number {
  const days = dayNumber(endDate) - dayNumber(startDate) + 1;
  return Number.isFinite(days) && days > 0 ? days : 0;
}

/** "20 Oct 2026" or "20–22 Oct 2026" or "30 Oct – 2 Nov 2026". */
export function formatLeaveRange(startDate: string, endDate: string): string {
  const fmt = (iso: string, options: Intl.DateTimeFormatOptions) =>
    new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", {
      timeZone: "UTC",
      ...options,
    });
  const start = startDate.slice(0, 10);
  const end = endDate.slice(0, 10);
  if (start === end) {
    return fmt(start, { day: "numeric", month: "short", year: "numeric" });
  }
  if (start.slice(0, 7) === end.slice(0, 7)) {
    return `${Number(start.slice(8))}–${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
  }
  return `${fmt(start, { day: "numeric", month: "short" })} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
}

interface LeaveLike {
  startDate: string;
  endDate: string;
  status: string;
}

/** Newest first, so upcoming leave sits above what is already past. */
export function sortLeavesNewestFirst<T extends LeaveLike>(leaves: T[]): T[] {
  return [...leaves].sort((a, b) => b.startDate.localeCompare(a.startDate));
}

/**
 * The line under the history: pending days still to be decided, and approved
 * days in the current year (counted from the days that fall in that year).
 */
export function summariseLeaves(
  leaves: LeaveLike[],
  todayIso: string,
): { pendingDays: number; approvedThisYear: number } {
  const year = todayIso.slice(0, 4);
  let pendingDays = 0;
  let approvedThisYear = 0;
  for (const leave of leaves) {
    if (leave.status === "Pending") {
      pendingDays += leaveDayCount(leave.startDate, leave.endDate);
    }
    if (leave.status === "Approved") {
      const start =
        leave.startDate.slice(0, 10) < `${year}-01-01`
          ? `${year}-01-01`
          : leave.startDate;
      const end =
        leave.endDate.slice(0, 10) > `${year}-12-31`
          ? `${year}-12-31`
          : leave.endDate;
      approvedThisYear += leaveDayCount(start, end);
    }
  }
  return { pendingDays, approvedThisYear };
}
