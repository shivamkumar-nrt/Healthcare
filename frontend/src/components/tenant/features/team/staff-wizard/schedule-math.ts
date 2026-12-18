import type { StaffOnboardingValues } from "../staff-onboarding.schema";

export type DaySchedule = StaffOnboardingValues["weeklySchedule"][number];
export type SessionRow = DaySchedule["sessions"][number];
export type BreakRow = DaySchedule["breaks"][number];

/** Minutes past midnight, or null when the value is not a complete `HH:MM`. */
export function toMinutes(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

export function formatMinutes(total: number): string {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) {
    return `${minutes} m`;
  }
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} m`;
}

/** Formats a `HH:MM` as the clock label used in the schedule summaries. */
export function formatClock(time: string): string {
  const total = toMinutes(time);
  if (total === null) {
    return time;
  }
  const hours24 = Math.floor(total / 60);
  const minutes = total % 60;
  const suffix = hours24 < 12 ? "am" : "pm";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return minutes === 0
    ? `${hours12} ${suffix}`
    : `${hours12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

export function sessionMinutes(session: SessionRow): number {
  const start = toMinutes(session.startTime);
  const end = toMinutes(session.endTime);
  if (start === null || end === null || end <= start) {
    return 0;
  }
  return end - start;
}

/** True when a session's end is missing or not after its start. */
export function isSessionInvalid(session: SessionRow): boolean {
  const start = toMinutes(session.startTime);
  const end = toMinutes(session.endTime);
  if (start === null || end === null) {
    return session.startTime.trim() !== "" || session.endTime.trim() !== "";
  }
  return end <= start;
}

/**
 * A break only counts if it sits wholly inside one of the day's sessions.
 *
 * Breaks that overlap a session edge are rejected rather than clamped, because
 * a half-applied break would quietly open slots the member never agreed to.
 */
export function isBreakInsideAnySession(
  breakRow: BreakRow,
  sessions: SessionRow[],
): boolean {
  const start = toMinutes(breakRow.startTime);
  const end = toMinutes(breakRow.endTime);
  if (start === null || end === null || end <= start) {
    return false;
  }
  return sessions.some((session) => {
    const sessionStart = toMinutes(session.startTime);
    const sessionEnd = toMinutes(session.endTime);
    if (sessionStart === null || sessionEnd === null) {
      return false;
    }
    return start >= sessionStart && end <= sessionEnd;
  });
}

export interface DayTally {
  /** Total session time before breaks are taken out. */
  sessionMinutes: number;
  breakMinutes: number;
  bookableMinutes: number;
  invalidSessions: number;
  invalidBreaks: number;
}

export function tallyDay(day: DaySchedule): DayTally {
  if (!day.isWorking) {
    return {
      sessionMinutes: 0,
      breakMinutes: 0,
      bookableMinutes: 0,
      invalidSessions: 0,
      invalidBreaks: 0,
    };
  }

  const totalSessionMinutes = day.sessions.reduce(
    (sum, session) => sum + sessionMinutes(session),
    0,
  );

  let breakMinutes = 0;
  let invalidBreaks = 0;
  for (const breakRow of day.breaks) {
    if (!isBreakInsideAnySession(breakRow, day.sessions)) {
      invalidBreaks += 1;
      continue;
    }
    const start = toMinutes(breakRow.startTime);
    const end = toMinutes(breakRow.endTime);
    if (start !== null && end !== null) {
      breakMinutes += end - start;
    }
  }

  return {
    sessionMinutes: totalSessionMinutes,
    breakMinutes,
    bookableMinutes: Math.max(0, totalSessionMinutes - breakMinutes),
    invalidSessions: day.sessions.filter(isSessionInvalid).length,
    invalidBreaks,
  };
}

/** The day's sittings as a compact label, e.g. "10 am – 2 pm · 4 pm – 7 pm". */
export function describeDay(day: DaySchedule): string {
  if (!day.isWorking) {
    return "Off";
  }
  const parts = day.sessions
    .filter((session) => sessionMinutes(session) > 0)
    .map(
      (session) =>
        `${formatClock(session.startTime)} – ${formatClock(session.endTime)}`,
    );
  return parts.length > 0 ? parts.join(" · ") : "No sitting set";
}

export interface SlotPreview {
  slotLength: number;
  gap: number;
  perSlot: number;
  patientsPerHour: number;
  firstSlots: string[];
}

/**
 * What the chosen rules actually produce, shown so the member can see the
 * effect of a change without opening the calendar.
 */
export function previewSlots(
  slotLength: number,
  gap: number,
  perSlot: number,
  firstSessionStart: string,
): SlotPreview {
  const stride = Math.max(1, slotLength + gap);
  const patientsPerHour = Math.floor((60 / stride) * Math.max(1, perSlot));

  const start = toMinutes(firstSessionStart) ?? 0;
  const firstSlots: string[] = [];
  for (let index = 0; index < 3; index += 1) {
    const minute = start + stride * index;
    const hours = Math.floor(minute / 60) % 24;
    const minutes = minute % 60;
    firstSlots.push(
      `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`,
    );
  }

  return { slotLength, gap, perSlot, patientsPerHour, firstSlots };
}
