import type { StaffOnboardingValues } from "./staff-onboarding.schema";

type WeekValues = StaffOnboardingValues["weeklySchedule"];
type DayValues = WeekValues[number];
type SlotRuleValues = StaffOnboardingValues["slotRules"];

export type ClinicStandards = Record<
  string,
  {
    numericValue: number | null;
    unit: string | null;
    textValue: string | null;
    isLocked: boolean;
  }
>;

let rowKey = 0;
const nextKey = () => `sched-${Date.now().toString(36)}-${(rowKey += 1)}`;

/** Minutes past midnight for an `HH:mm`, or null when it is not one. */
export function toMinutes(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((time ?? "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours > 23 || minutes > 59 ? null : hours * 60 + minutes;
}

export function toHHmm(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** "10:00" → "10:00 AM", "16:30" → "4:30 PM". */
export function formatTime12(time: string): string {
  const total = toMinutes(time);
  if (total === null) return time;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const hours12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hours12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

/** "10:00" → "10 am", "16:30" → "4:30 pm": short enough for the week table. */
export function formatShortTime(time: string): string {
  const total = toMinutes(time);
  if (total === null) return time;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const hours12 = hours % 12 === 0 ? 12 : hours % 12;
  const suffix = hours < 12 ? "am" : "pm";
  return minutes === 0
    ? `${hours12} ${suffix}`
    : `${hours12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/** Every quarter hour from 6 AM to 11 PM, as the time pickers offer them. */
export const SCHEDULE_TIME_OPTIONS: { value: string; label: string }[] =
  Array.from({ length: (23 - 6) * 4 + 1 }, (_, index) => {
    const value = toHHmm(6 * 60 + index * 15);
    return { value, label: formatTime12(value) };
  });

/** Stored times may carry seconds (`10:00:00`); the form works in `HH:mm`. */
export function normaliseTime(time: string | null | undefined): string {
  const match = /^(\d{1,2}):(\d{2})/.exec((time ?? "").trim());
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : "";
}

const ruleNumber = (
  slotRules: SlotRuleValues,
  clinicStandards: ClinicStandards,
  ruleKey: string,
  fallback: number,
): number => {
  const rule = slotRules.find((item) => item.ruleKey === ruleKey);
  const custom = rule?.useCustom && rule.numericValue.trim() !== "";
  const value = custom
    ? Number(rule!.numericValue)
    : (clinicStandards[ruleKey]?.numericValue ?? fallback);
  const unit = custom ? rule!.unit : clinicStandards[ruleKey]?.unit;
  const minutes = Number.isFinite(value) ? Number(value) : fallback;
  return unit === "hours" ? minutes * 60 : minutes;
};

export interface SlotStep {
  appointmentMinutes: number;
  gapMinutes: number;
  /** Start to start: the appointment plus the gap after it. */
  slotMinutes: number;
  patientsPerSlot: number;
}

/** The slot grid the doctor's rules produce, own overrides first. */
export function resolveSlotStep(
  slotRules: SlotRuleValues,
  clinicStandards: ClinicStandards,
): SlotStep {
  const appointmentMinutes = ruleNumber(
    slotRules,
    clinicStandards,
    "default_appointment_length",
    15,
  );
  const gapMinutes = ruleNumber(
    slotRules,
    clinicStandards,
    "gap_between_appointments",
    5,
  );
  const perSlotRule = slotRules.find(
    (item) => item.ruleKey === "patients_per_slot",
  );
  const patientsPerSlot =
    Number(
      perSlotRule?.useCustom
        ? perSlotRule.textValue
        : (clinicStandards.patients_per_slot?.textValue ?? "1"),
    ) || 1;
  return {
    appointmentMinutes,
    gapMinutes,
    slotMinutes: Math.min(180, Math.max(5, appointmentMinutes + gapMinutes)),
    patientsPerSlot,
  };
}

/** Bookable slots in one day, the way the booking calendar will offer them. */
export function countDaySlots(day: DayValues, slotMinutes: number): number {
  if (!day.isWorking || slotMinutes <= 0) return 0;
  const breaks = day.breaks
    .map((item) => [toMinutes(item.startTime), toMinutes(item.endTime)])
    .filter(
      (pair): pair is [number, number] => pair[0] !== null && pair[1] !== null,
    );
  let count = 0;
  for (const sitting of day.sessions) {
    if (!takesConsultations(sitting.type)) continue;
    const start = toMinutes(sitting.startTime);
    const end = toMinutes(sitting.endTime);
    if (start === null || end === null) continue;
    for (let slot = start; slot + slotMinutes <= end; slot += slotMinutes) {
      const slotEnd = slot + slotMinutes;
      if (!breaks.some(([from, to]) => slot < to && slotEnd > from)) count += 1;
    }
  }
  return count;
}

export interface WeekProblem {
  day: string;
  message: string;
}

/**
 * The same checks the server makes, so the form can point at the day before
 * saving. Each problem names the day, as the server's refusal does.
 */
export function validateWeek(
  week: WeekValues,
  slotMinutes: number,
): WeekProblem[] {
  const problems: WeekProblem[] = [];
  for (const day of week) {
    if (!day.isWorking) continue;
    const add = (message: string) => problems.push({ day: day.day, message });
    if (day.sessions.length === 0) {
      add("Add a morning or evening sitting, or mark the day off.");
      continue;
    }
    const sittings = day.sessions
      .map((item, index) => ({
        name: index === 0 ? "morning" : "evening",
        start: toMinutes(item.startTime),
        end: toMinutes(item.endTime),
      }))
      .sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
    for (const sitting of sittings) {
      if (sitting.start === null || sitting.end === null) {
        add(`Choose both times for the ${sitting.name} sitting.`);
      } else if (sitting.end <= sitting.start) {
        add(`The ${sitting.name} sitting must end after it starts.`);
      } else if (sitting.end - sitting.start < slotMinutes) {
        add(
          `The ${sitting.name} sitting is shorter than one ${slotMinutes}-minute slot.`,
        );
      }
    }
    if (
      sittings.length === 2 &&
      sittings[0].end !== null &&
      sittings[1].start !== null &&
      sittings[1].start < sittings[0].end
    ) {
      add("The morning and evening sittings overlap.");
    }
    for (const item of day.breaks) {
      const start = toMinutes(item.startTime);
      const end = toMinutes(item.endTime);
      if (start === null || end === null || end <= start) {
        add("The break must end after it starts.");
      } else if (
        !sittings.some(
          (sitting) =>
            sitting.start !== null &&
            sitting.end !== null &&
            start >= sitting.start &&
            end <= sitting.end,
        )
      ) {
        add("The break must sit inside a sitting.");
      }
    }
  }
  return problems;
}

const day = (
  name: string,
  isWorking: boolean,
  sittings: [string, string][],
  lunch?: [string, string],
): DayValues => ({
  day: name,
  isWorking,
  frequency: "every_week",
  sessions: sittings.map(([startTime, endTime]) => ({
    key: nextKey(),
    startTime,
    endTime,
    type: "OPD",
  })),
  breaks: lunch
    ? [
        {
          key: nextKey(),
          type: "lunch",
          startTime: lunch[0],
          endTime: lunch[1],
          note: "",
        },
      ]
    : [],
});

const WEEK = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export const SCHEDULE_PRESETS: {
  id: string;
  label: string;
  build: () => WeekValues;
}[] = [
  {
    id: "two-sittings",
    label: "Mon–Sat · 10–2 & 4–7",
    build: () =>
      WEEK.map((name) =>
        day(name, name !== "Sunday", [
          ["10:00", "14:00"],
          ["16:00", "19:00"],
        ]),
      ),
  },
  {
    id: "day-shift",
    label: "Mon–Fri · 9–5, lunch 1–1:30",
    build: () =>
      WEEK.map((name) =>
        day(
          name,
          !["Saturday", "Sunday"].includes(name),
          [["09:00", "17:00"]],
          ["13:00", "13:30"],
        ),
      ),
  },
  {
    id: "clear",
    label: "Clear all",
    build: () => WEEK.map((name) => day(name, false, [])),
  },
];

/** Copies one day's sittings, break and frequency onto the other working days. */
export function copyDayToWorkingDays(
  week: WeekValues,
  sourceIndex: number,
): WeekValues {
  const source = week[sourceIndex];
  return week.map((item, index) =>
    index === sourceIndex || !item.isWorking
      ? item
      : {
          ...item,
          frequency: source.frequency,
          sessions: source.sessions.map((row) => ({ ...row, key: nextKey() })),
          breaks: source.breaks.map((row) => ({ ...row, key: nextKey() })),
        },
  );
}

export type SittingType = "OPD" | "Procedure" | "Both";

export const SITTING_TYPE_OPTIONS: { value: SittingType; label: string }[] = [
  { value: "OPD", label: "Consultation" },
  { value: "Procedure", label: "Procedure" },
  { value: "Both", label: "Both" },
];

export const newSitting = (
  startTime: string,
  endTime: string,
  type: string = "OPD",
) => ({
  key: nextKey(),
  startTime,
  endTime,
  type,
});

/** Whether a sitting takes consultations, and so counts toward OPD slots. */
export const takesConsultations = (type: string | undefined) =>
  type !== "Procedure";

/** Minutes of a day's sittings open for procedures. */
export function procedureMinutes(day: DayValues): number {
  if (!day.isWorking) return 0;
  return day.sessions.reduce((sum, sitting) => {
    if (sitting.type !== "Procedure" && sitting.type !== "Both") return sum;
    const start = toMinutes(sitting.startTime);
    const end = toMinutes(sitting.endTime);
    return start !== null && end !== null && end > start
      ? sum + end - start
      : sum;
  }, 0);
}

export const newLunchBreak = (startTime = "13:00", endTime = "13:30") => ({
  key: nextKey(),
  type: "lunch",
  startTime,
  endTime,
  note: "",
});

/** What the API stores as the doctor's consultation schedule. */
export function toStaffSchedulePayload(
  onboarding: Pick<
    StaffOnboardingValues,
    "weeklySchedule" | "scheduleBranchId"
  >,
  step: Pick<SlotStep, "slotMinutes" | "patientsPerSlot">,
  /** A therapist's sittings are all procedure sittings. */
  options: { procedureOnly?: boolean } = {},
) {
  return {
    branchId: onboarding.scheduleBranchId || undefined,
    slotMinutes: step.slotMinutes,
    patientsPerSlot: step.patientsPerSlot,
    days: onboarding.weeklySchedule.map((item) => ({
      day: item.day,
      isWorking: item.isWorking && item.sessions.length > 0,
      frequency: item.frequency || "every_week",
      sessions: item.isWorking
        ? item.sessions.map((row) => ({
            startTime: normaliseTime(row.startTime),
            endTime: normaliseTime(row.endTime),
            type: options.procedureOnly ? "Procedure" : row.type || "OPD",
          }))
        : [],
      breaks: item.isWorking
        ? item.breaks.map((row) => ({
            type: row.type || "lunch",
            startTime: normaliseTime(row.startTime),
            endTime: normaliseTime(row.endTime),
            note: row.note?.trim() || undefined,
          }))
        : [],
    })),
  };
}

export interface StaffScheduleDetail {
  branchId: string;
  slotMinutes: number;
  patientsPerSlot: number;
  days: {
    day: string;
    isWorking: boolean;
    frequency: string;
    sessions: { startTime: string; endTime: string; type?: string }[];
    breaks: {
      type: string;
      startTime: string;
      endTime: string;
      note: string | null;
    }[];
  }[];
}

/**
 * The saved schedule as form rows. Days the schedule does not mention keep
 * their place in the week, marked off.
 */
export function fromStaffSchedule(
  schedule: StaffScheduleDetail,
  fallback: WeekValues,
): WeekValues {
  return fallback.map((base) => {
    const saved = schedule.days.find((item) => item.day === base.day);
    if (!saved) return { ...base, isWorking: false };
    return {
      day: base.day,
      isWorking: saved.isWorking,
      frequency: saved.frequency || "every_week",
      sessions: saved.isWorking
        ? saved.sessions.map((row) =>
            newSitting(
              normaliseTime(row.startTime),
              normaliseTime(row.endTime),
              row.type ?? "OPD",
            ),
          )
        : base.sessions,
      breaks: saved.breaks.map((row) => ({
        key: nextKey(),
        type: row.type,
        startTime: normaliseTime(row.startTime),
        endTime: normaliseTime(row.endTime),
        note: row.note ?? "",
      })),
    };
  });
}
