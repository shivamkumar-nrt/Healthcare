import {
  formatShortTime,
  type StaffScheduleDetail,
} from "./staff-schedule.helpers";

const SHORT_DAY: Record<string, string> = {
  Monday: "Mon",
  Tuesday: "Tue",
  Wednesday: "Wed",
  Thursday: "Thu",
  Friday: "Fri",
  Saturday: "Sat",
  Sunday: "Sun",
};
const WEEK = Object.keys(SHORT_DAY);

const FREQUENCY_NOTE: Record<string, string> = {
  first_third: " (1st & 3rd)",
  second_fourth: " (2nd & 4th)",
  alternate: " (alternate weeks)",
};

/** "10 am–2 pm, 4 pm–7 pm" for one day's sittings. */
const SITTING_NOTE: Record<string, string> = {
  Procedure: " procedures",
  Both: " consult + procedures",
};

function describeSittings(
  sessions: { startTime: string; endTime: string; type?: string }[],
): string {
  return sessions
    .map(
      (row) =>
        `${formatShortTime(row.startTime)}–${formatShortTime(row.endTime)}${
          SITTING_NOTE[row.type ?? ""] ?? ""
        }`,
    )
    .join(", ");
}

/**
 * The week in a few lines, consecutive days with the same hours grouped:
 * "Mon–Fri · 10 am–2 pm, 4 pm–7 pm", "Sat (2nd & 4th) · 10 am–2 pm".
 */
export function summariseWeeklySchedule(
  schedule: Pick<StaffScheduleDetail, "days"> | null | undefined,
): string[] {
  if (!schedule) return [];
  const working = WEEK.map((name) =>
    schedule.days.find((day) => day.day === name),
  ).map((day) =>
    day && day.isWorking && day.sessions.length > 0
      ? {
          day: day.day,
          key: `${describeSittings(day.sessions)}${FREQUENCY_NOTE[day.frequency] ?? ""}`,
        }
      : null,
  );

  const lines: string[] = [];
  let index = 0;
  while (index < working.length) {
    const current = working[index];
    if (!current) {
      index += 1;
      continue;
    }
    let end = index;
    while (end + 1 < working.length && working[end + 1]?.key === current.key) {
      end += 1;
    }
    const days =
      end === index
        ? SHORT_DAY[current.day]
        : `${SHORT_DAY[current.day]}–${SHORT_DAY[working[end]!.day]}`;
    const [hours, note = ""] = current.key.split(/(?= \()/);
    lines.push(`${days}${note} · ${hours}`);
    index = end + 1;
  }
  return lines;
}

/** "MBBS, MD — Dermatology" from the qualification rows, in their order. */
export function describeQualifications(
  qualifications: { title: string }[] | null | undefined,
): string {
  return (qualifications ?? [])
    .map((row) => row.title?.trim())
    .filter(Boolean)
    .join(", ");
}

/** "General Consultation ₹1,500 · Follow-up ₹800"; zero reads as included. */
export function describeConsultations(
  types: { name: string; amount: number }[] | null | undefined,
): string[] {
  return (types ?? []).map(
    (type) =>
      `${type.name} · ${
        type.amount > 0
          ? `₹${Number(type.amount).toLocaleString("en-IN")}`
          : "Included"
      }`,
  );
}

/** "Senior Doctor · Dermatology", leaving out whichever part is missing. */
export function joinPresent(...parts: (string | null | undefined)[]): string {
  return parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part) && part !== "—")
    .join(" · ");
}

/** "21 Oct 2027" for a calendar date such as a registration's valid-till. */
export function formatCalendarDate(value: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value?.trim() ?? "");
  if (!match) return "";
  // Read as a calendar date, not an instant, so no timezone can move the day.
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
  );
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "DMC/R/12345 · Delhi Medical Council · valid till 21 Oct 2027". */
export function describeCouncilRegistration(council: {
  councilName: string;
  registrationNumber: string;
  validTill?: string | null;
}): string {
  const validTill = formatCalendarDate(council.validTill);
  return joinPresent(
    council.registrationNumber,
    council.councilName,
    validTill ? `valid till ${validTill}` : "",
  );
}
