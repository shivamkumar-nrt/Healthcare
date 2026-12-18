/**
 * Procedures advised in a consultation: picked from the catalogue, each with
 * the day it should be done and a note.
 *
 * This replaced the consultation's scheduling form (doctor, date, time, room,
 * consent…), which made a scheduled case and an invoice charge straight from
 * the consultation. Advising is only "which procedures, when, and what to do
 * for each"; booking the slot happens on the procedures calendar.
 *
 * Mirrors `backend/src/modules-tenant/appointments/advised-procedures.ts`, which
 * also derives the older `plannedProcedures` / `procedureInstructions` pair.
 */

export interface AdvisedProcedureDraft {
  /** Catalogue procedure; null for a name saved before the catalogue link. */
  procedureId: string | null;
  name: string;
  instruction: string;
  /** When it should be done, YYYY-MM-DD; "" when not set. */
  date: string;
}

export interface AdvisedProcedureOption {
  id: string;
  name: string;
  code?: string | null;
  departmentName?: string | null;
}

type StoredAdvisedProcedure = {
  procedureId?: string | null;
  name?: string | null;
  instruction?: string | null;
  date?: string | null;
};

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A real calendar day as YYYY-MM-DD, or "". */
function isoDay(value: string | null | undefined): string {
  const text = (value ?? "").trim().slice(0, 10);
  const match = text.match(ISO_DAY);
  if (!match) return "";
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? text
    : "";
}

/** The saved list, or — for a record saved before it existed — its names. */
export function advisedProceduresFromDetail(
  detail:
    | {
        advisedProcedures?: StoredAdvisedProcedure[] | null;
        plannedProcedures?: string[] | null;
      }
    | null
    | undefined,
): AdvisedProcedureDraft[] {
  const stored = detail?.advisedProcedures ?? [];
  const source: StoredAdvisedProcedure[] = stored.length
    ? stored
    : (detail?.plannedProcedures ?? []).map((name) => ({ name }));

  return source
    .map((item) => ({
      procedureId: item.procedureId?.trim() || null,
      name: (item.name ?? "").trim(),
      instruction: item.instruction ?? "",
      date: isoDay(item.date),
    }))
    .filter((item) => item.name.length > 0);
}

const sameProcedure = (a: AdvisedProcedureDraft, option: AdvisedProcedureOption) =>
  a.procedureId
    ? a.procedureId === option.id
    : a.name.toLowerCase() === option.name.trim().toLowerCase();

export function isAdvised(
  drafts: readonly AdvisedProcedureDraft[],
  option: AdvisedProcedureOption,
): boolean {
  return drafts.some((draft) => sameProcedure(draft, option));
}

/** Adds the procedure at the end; a procedure already on the list stays once. */
export function addAdvisedProcedure(
  drafts: readonly AdvisedProcedureDraft[],
  option: AdvisedProcedureOption,
): AdvisedProcedureDraft[] {
  if (isAdvised(drafts, option)) return [...drafts];
  return [
    ...drafts,
    { procedureId: option.id, name: option.name.trim(), instruction: "", date: "" },
  ];
}

/** Adds the procedure, or removes it when it is already on the list. */
export function toggleAdvisedProcedure(
  drafts: readonly AdvisedProcedureDraft[],
  option: AdvisedProcedureOption,
): AdvisedProcedureDraft[] {
  if (isAdvised(drafts, option)) {
    return drafts.filter((draft) => !sameProcedure(draft, option));
  }
  return addAdvisedProcedure(drafts, option);
}

export function setAdvisedInstruction(
  drafts: readonly AdvisedProcedureDraft[],
  index: number,
  instruction: string,
): AdvisedProcedureDraft[] {
  return drafts.map((draft, i) => (i === index ? { ...draft, instruction } : draft));
}

export function setAdvisedDate(
  drafts: readonly AdvisedProcedureDraft[],
  index: number,
  date: string,
): AdvisedProcedureDraft[] {
  return drafts.map((draft, i) => (i === index ? { ...draft, date: isoDay(date) } : draft));
}

export function removeAdvisedProcedure(
  drafts: readonly AdvisedProcedureDraft[],
  index: number,
): AdvisedProcedureDraft[] {
  return drafts.filter((_, i) => i !== index);
}

/** The request body's list: blank instructions and dates left out rather than sent as "". */
export function toAdvisedProceduresPayload(
  drafts: readonly AdvisedProcedureDraft[],
): Array<{ procedureId?: string; name: string; instruction?: string; date?: string }> {
  return drafts
    .filter((draft) => draft.name.trim())
    .map((draft) => ({
      ...(draft.procedureId ? { procedureId: draft.procedureId } : {}),
      name: draft.name.trim(),
      ...(draft.instruction.trim() ? { instruction: draft.instruction.trim() } : {}),
      ...(isoDay(draft.date) ? { date: isoDay(draft.date) } : {}),
    }));
}

/** "2026-10-08" → "08 Oct 2026", as the server writes it into the older pair. */
function longDate(iso: string): string {
  const day = isoDay(iso);
  if (!day) return "";
  const [year, month, date] = day.split("-");
  return `${date} ${MONTHS[Number(month) - 1]} ${year}`;
}

/**
 * The older pair, for the places on this screen that still show it (the
 * journey's "noted this visit" card, the summary sidebar). Same shape the
 * server stores.
 */
export function toLegacyProcedureFields(drafts: readonly AdvisedProcedureDraft[]): {
  plannedProcedures: string[];
  procedureInstructions: string;
} {
  return {
    plannedProcedures: drafts.map((draft) => draft.name),
    procedureInstructions: drafts
      .filter((draft) => draft.instruction.trim() || isoDay(draft.date))
      .map((draft) => {
        const date = longDate(draft.date);
        const note = draft.instruction.trim();
        return `${draft.name}${date ? ` (${date})` : ""}${note ? ` — ${note}` : ""}`;
      })
      .join("\n"),
  };
}

/** Case- and code-insensitive search over the catalogue. */
export function filterProcedureOptions(
  options: readonly AdvisedProcedureOption[],
  query: string,
): AdvisedProcedureOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...options];
  return options.filter((option) =>
    [option.name, option.code, option.departmentName]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(needle)),
  );
}

// ---------------------------------------------------------------------------
// The date column: typed or picked, always stored as a calendar day.
// ---------------------------------------------------------------------------

/** The consultation's own day, the one "Tomorrow" counts from. */
function baseDay(base: string | null | undefined): Date {
  const iso = isoDay(base);
  if (iso) {
    const [year, month, day] = iso.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  }
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function addMonths(base: Date, months: number): Date {
  const next = new Date(base.getTime());
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

/**
 * What a doctor types into the date column, as a calendar day counted from the
 * consultation: "Today", "Tomorrow", "Day after tomorrow", "After 3 days",
 * "2 weeks", "1 month", "3" (days), a picked YYYY-MM-DD, or DD/MM/YY(YY).
 * Null when it is none of those.
 */
export function resolvePlannedDate(text: string, base?: string | null): string | null {
  const value = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (!value) return null;
  const start = baseDay(base);

  if (value === "today") return toIso(start);
  if (value === "tomorrow") return toIso(addDays(start, 1));
  if (value === "day after tomorrow") return toIso(addDays(start, 2));

  const iso = isoDay(value);
  if (iso) return iso;

  const dmy = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
  if (dmy) {
    const year = dmy[3].length === 2 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    const candidate = `${year}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    return isoDay(candidate) || null;
  }

  const relative = value.match(/^(?:after |in )?(\d{1,3})(?: ?(d|day|days|w|wk|week|weeks|m|mon|month|months))?$/);
  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2] ?? "days";
    if (unit.startsWith("w")) return toIso(addDays(start, amount * 7));
    if (unit.startsWith("m")) return toIso(addMonths(start, amount));
    return toIso(addDays(start, amount));
  }
  return null;
}

/** "2026-10-08" → "8th Oct 26", the way the column shows a chosen day. */
export function formatPlannedDate(iso: string | null | undefined): string {
  const day = isoDay(iso);
  if (!day) return "";
  const [year, month, date] = day.split("-").map(Number);
  const suffix =
    date % 100 >= 11 && date % 100 <= 13
      ? "th"
      : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[date % 10] ?? "th";
  return `${date}${suffix} ${MONTHS[month - 1]} ${String(year).slice(2)}`;
}

/** What the date column offers for what has been typed. */
export function plannedDateSuggestions(query: string): string[] {
  const amount = query.trim().match(/^(?:after |in )?(\d{1,3})$/i)?.[1];
  if (amount) {
    const one = amount === "1";
    return [
      `After ${amount} ${one ? "Day" : "Days"}`,
      `After ${amount} ${one ? "Week" : "Weeks"}`,
      `After ${amount} ${one ? "Month" : "Months"}`,
    ];
  }
  const needle = query.trim().toLowerCase();
  return ["Today", "Tomorrow", "Day After Tomorrow", "After 1 Week", "After 2 Weeks", "After 1 Month"].filter(
    (option) => !needle || option.toLowerCase().includes(needle),
  );
}
