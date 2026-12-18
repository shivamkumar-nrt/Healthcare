import { z } from "zod";
import type { ScheduleDetail, SchedulePayload } from "@/services/schedules.service";

const dayValues = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

const sessionTypeValues = [
  "OPD",
  "Surgery",
  "Teleconsultation",
  "Procedure",
] as const;

const sessionStatusValues = ["active", "inactive"] as const;

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Trims a time value down to HH:mm.
 *
 * `<input type="time">` can hand back "HH:mm:ss", which the HH:mm rule would
 * otherwise reject — a rejection the user cannot act on, because the picker shows a
 * perfectly ordinary time. Trimming rather than relaxing the rule also matters
 * downstream: sessions are stored as varchar(5), so seconds would not fit.
 * Anything that is not recognisably H:mm is returned untouched so it still fails
 * validation rather than being silently reshaped.
 */
export function normalizeTimeValue(value: string): string {
  const match = /^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?$/.exec(value.trim());
  if (!match) {
    return value;
  }

  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

const timeSchema = z
  .string()
  .transform(normalizeTimeValue)
  .refine((value) => TIME_PATTERN.test(value), "Use HH:mm format");

export const scheduleSessionSchema = z.object({
  id: z.string().optional(),
  day: z.enum(dayValues),
  startTime: timeSchema,
  endTime: timeSchema,
  type: z.enum(sessionTypeValues),
  slotDuration: z.number().int().min(5).max(180),
  maxPatientsPerSlot: z.number().int().min(1).max(50),
  status: z.enum(sessionStatusValues),
}).superRefine((value, ctx) => {
  const toMinutes = (time: string) => {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
  };

  const start = toMinutes(value.startTime);
  const end = toMinutes(value.endTime);
  const duration = end - start;

  if (end <= start) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endTime"],
      message: "End time must be after start time",
    });
    return;
  }

  // One whole slot is enough; minutes left at the end are simply not offered,
  // as on the server (and as the staff onboarding timings allow).
  if (duration < value.slotDuration) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["slotDuration"],
      message: "The session is shorter than one slot",
    });
  }
});

export const scheduleFormSchema = z.object({
  doctorId: z.string().uuid("Doctor is required"),
  departmentId: z.string().uuid("Department is required"),
  branchId: z.string().uuid("Branch is required"),
  sessions: z.array(scheduleSessionSchema).min(1, "Add at least one session"),
}).superRefine((value, ctx) => {
  const toMinutes = (time: string) => {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
  };

  const byDay = new Map<string, Array<{ index: number; start: number; end: number }>>();

  value.sessions.forEach((session, index) => {
    const start = toMinutes(session.startTime);
    const end = toMinutes(session.endTime);
    // Sessions of different types may share hours (a sitting open for both
    // consultations and procedures); only the same type may not overlap.
    const key = `${session.day}|${session.type}`;
    const items = byDay.get(key) ?? [];
    const overlap = items.find((item) => start < item.end && end > item.start);
    if (overlap) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sessions", index, "startTime"],
        message: `Overlaps another ${session.day} ${session.type} session`,
      });
    }
    items.push({ index, start, end });
    byDay.set(key, items);
  });
});

export type ScheduleFormValues = z.infer<typeof scheduleFormSchema>;

export const emptyScheduleFormValues: ScheduleFormValues = {
  doctorId: "",
  departmentId: "",
  branchId: "",
  sessions: [],
};

export function toScheduleFormValues(schedule: ScheduleDetail): ScheduleFormValues {
  return {
    doctorId: schedule.doctor.id,
    departmentId: schedule.department.id,
    branchId: schedule.branch.id,
    sessions: schedule.sessions.map((session) => ({
      id: session.id,
      day: session.day as ScheduleFormValues["sessions"][number]["day"],
      // Defensive: sessions are stored as varchar(5), but normalising here keeps the
      // edit form on HH:mm regardless of what the API hands back.
      startTime: normalizeTimeValue(session.startTime),
      endTime: normalizeTimeValue(session.endTime),
      type: session.type as ScheduleFormValues["sessions"][number]["type"],
      slotDuration: session.slotDuration,
      maxPatientsPerSlot: session.maxPatientsPerSlot,
      status: session.status as ScheduleFormValues["sessions"][number]["status"],
    })),
  };
}

interface FieldErrorLike {
  message?: string;
}

export interface ScheduleFormErrorsLike {
  doctorId?: FieldErrorLike;
  departmentId?: FieldErrorLike;
  branchId?: FieldErrorLike;
  sessions?:
    | (FieldErrorLike & { root?: FieldErrorLike })
    | Array<Record<string, FieldErrorLike | undefined> | undefined>;
}

// Ordered so a session's most user-facing problem is reported first.
const SESSION_ERROR_FIELDS = [
  "startTime",
  "endTime",
  "slotDuration",
  "maxPatientsPerSlot",
  "day",
  "type",
  "status",
] as const;

/**
 * Flattens react-hook-form errors into readable lines.
 *
 * Both schedule pages render only top-level and array-level errors, so per-session
 * failures (slot-duration divisibility, end-before-start, overlaps) had nowhere to
 * appear and the save button looked dead. This gives every failure a message that
 * names the offending session.
 */
export function collectScheduleFormErrors(
  errors: ScheduleFormErrorsLike,
  sessions: Array<{ day?: string; startTime?: string }> = [],
): string[] {
  const messages: string[] = [];

  // branchId has no input on the page — it mirrors the top-bar branch picker — so
  // the schema's bare "Branch is required" would leave the user with nothing to fix.
  if (errors.branchId?.message) {
    messages.push("Select a branch from the top navbar before saving");
  }
  if (errors.departmentId?.message) {
    messages.push(errors.departmentId.message);
  }
  if (errors.doctorId?.message) {
    messages.push(errors.doctorId.message);
  }

  const sessionErrors = errors.sessions;
  if (Array.isArray(sessionErrors)) {
    sessionErrors.forEach((sessionError, index) => {
      if (!sessionError) {
        return;
      }

      const session = sessions[index];
      const label = session?.day
        ? `${session.day}${session.startTime ? ` ${session.startTime}` : ""}`
        : `Session ${index + 1}`;

      for (const field of SESSION_ERROR_FIELDS) {
        const message = sessionError[field]?.message;
        if (message) {
          messages.push(`${label}: ${message}`);
        }
      }
    });
  } else if (sessionErrors?.message ?? sessionErrors?.root?.message) {
    messages.push(
      (sessionErrors.message ?? sessionErrors.root?.message) as string,
    );
  }

  return messages;
}

/**
 * The same readable lines as `collectScheduleFormErrors`, from a raw Zod result.
 *
 * "My Schedule" edits sessions in component state rather than through react-hook-form,
 * so it validates with `scheduleFormSchema.safeParse` and has no RHF error tree to
 * flatten. Without this, a session whose slot duration does not divide its length
 * would block the save with nothing said — the failure mode the RHF helper exists
 * to prevent, reappearing on the one page that does not use RHF.
 */
export function collectScheduleIssueMessages(
  // Zod 4 types a path segment as PropertyKey, so symbols have to be tolerated
  // even though this schema never produces one.
  issues: ReadonlyArray<{ readonly path: ReadonlyArray<PropertyKey>; message: string }>,
  sessions: Array<{ day?: string; startTime?: string }> = [],
): string[] {
  return issues.map((issue) => {
    const [first, second] = issue.path;

    // branchId has no input on this page — it mirrors the schedule's own branch —
    // so the schema's bare "Branch is required" would leave nothing to act on.
    if (first === "branchId") {
      return "This schedule has no branch. Ask an administrator to set one.";
    }

    if (first === "sessions" && typeof second === "number") {
      const session = sessions[second];
      const label = session?.day
        ? `${session.day}${session.startTime ? ` ${session.startTime}` : ""}`
        : `Session ${second + 1}`;
      return `${label}: ${issue.message}`;
    }

    return issue.message;
  });
}

export function toSchedulePayload(values: ScheduleFormValues): SchedulePayload {
  return {
    doctorId: values.doctorId,
    departmentId: values.departmentId,
    branchId: values.branchId,
    sessions: values.sessions.map((session) => ({
      day: session.day,
      startTime: session.startTime,
      endTime: session.endTime,
      type: session.type,
      slotDuration: session.slotDuration,
      maxPatientsPerSlot: session.maxPatientsPerSlot,
      status: session.status,
    })),
  };
}
