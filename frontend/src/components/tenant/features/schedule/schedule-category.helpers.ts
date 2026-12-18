import {
  Scissors,
  Stethoscope,
  Syringe,
  Video,
  type LucideIcon,
} from "lucide-react";

// Booking categories mirror the backend `SCHEDULE_SESSION_TYPES` enum
// (ScheduleSession.entity.ts). Kept as a local const so the frontend does not
// import backend entities.
export const SCHEDULE_CATEGORY_TYPES = [
  "OPD",
  "Surgery",
  "Teleconsultation",
  "Procedure",
] as const;

export type ScheduleCategoryType = (typeof SCHEDULE_CATEGORY_TYPES)[number];

export interface ScheduleCategoryColors {
  bg: string;
  border: string;
  text: string;
  badge: string;
}

/**
 * Single source of truth for booking-category colours, shared by the OPD
 * appointment calendar (ScheduleCalendarPage), the schedule week calendar
 * (WeeklyScheduleCalendar), the schedule list and a doctor's own schedule, so
 * no view can drift from the others.
 *
 * Every colour is a CSS variable rather than a palette class, because Settings
 * › Appearance lets a clinic choose them. The variables default in
 * `globals.css` to exactly what these were before — the brand primary for OPD,
 * and the Tailwind red/purple/amber 500 tokens for the rest — so a clinic that
 * never opens that page sees the same calendar it always has.
 *
 * The class strings are written out in full on purpose. Tailwind finds classes
 * by scanning source text, so a name assembled from a variable
 * (`bg-[var(${key})]/10`) is a class it never generates and a card that renders
 * untinted. Do not refactor these into a builder.
 */
export const SESSION_TYPE_COLORS: Record<string, ScheduleCategoryColors> = {
  OPD: {
    bg: "bg-[var(--cal-category-opd)]/10",
    border: "border-[var(--cal-category-opd)]/30",
    text: "text-[var(--cal-category-opd)]",
    badge:
      "bg-[var(--cal-category-opd)]/10 text-[var(--cal-category-opd)] border-[var(--cal-category-opd)]/20",
  },
  Surgery: {
    bg: "bg-[var(--cal-category-surgery)]/10",
    border: "border-[var(--cal-category-surgery)]/30",
    text: "text-[var(--cal-category-surgery)]",
    badge:
      "bg-[var(--cal-category-surgery)]/10 text-[var(--cal-category-surgery)] border-[var(--cal-category-surgery)]/20",
  },
  Teleconsultation: {
    bg: "bg-[var(--cal-category-teleconsultation)]/10",
    border: "border-[var(--cal-category-teleconsultation)]/30",
    text: "text-[var(--cal-category-teleconsultation)]",
    badge:
      "bg-[var(--cal-category-teleconsultation)]/10 text-[var(--cal-category-teleconsultation)] border-[var(--cal-category-teleconsultation)]/20",
  },
  Procedure: {
    bg: "bg-[var(--cal-category-procedure)]/10",
    border: "border-[var(--cal-category-procedure)]/30",
    text: "text-[var(--cal-category-procedure)]",
    badge:
      "bg-[var(--cal-category-procedure)]/10 text-[var(--cal-category-procedure)] border-[var(--cal-category-procedure)]/20",
  },
};

/**
 * The raw colour of a booking category, for somewhere a class will not do —
 * an inline `style`, an SVG fill, a `color-mix` expression.
 */
export const SESSION_TYPE_COLOR_VARS: Record<ScheduleCategoryType, string> = {
  OPD: "var(--cal-category-opd)",
  Surgery: "var(--cal-category-surgery)",
  Teleconsultation: "var(--cal-category-teleconsultation)",
  Procedure: "var(--cal-category-procedure)",
};

export function getScheduleCategoryColorVar(
  type: string | null | undefined,
): string | null {
  const raw = (type ?? "").trim();
  return isScheduleCategoryType(raw) ? SESSION_TYPE_COLOR_VARS[raw] : null;
}

/**
 * Badge classes for a booking category, for the screens that show the category
 * as a chip and nothing else — the schedule list and a doctor's own schedule.
 *
 * Both of those kept their own copy of this map, which is how they came to sit
 * one revision behind the calendar. They call this instead, so a clinic that
 * recolours Surgery recolours it everywhere rather than on the calendar alone.
 * An unknown category returns an empty string; the caller supplies its own
 * neutral fallback, as both already did.
 */
export function getScheduleCategoryBadgeClass(
  type: string | null | undefined,
): string {
  const raw = (type ?? "").trim();
  return isScheduleCategoryType(raw) ? SESSION_TYPE_COLORS[raw].badge : "";
}

// Icons match the ones already used in the appointment detail pane so the
// calendar, detail view, and legend stay visually consistent.
const CATEGORY_ICONS: Record<ScheduleCategoryType, LucideIcon> = {
  OPD: Stethoscope,
  Surgery: Scissors,
  Teleconsultation: Video,
  Procedure: Syringe,
};

// Compact labels for tight badges on the calendar grid; the full category name
// is kept for the legend and detail pane.
const CATEGORY_SHORT_LABELS: Record<ScheduleCategoryType, string> = {
  OPD: "OPD",
  Surgery: "Surgery",
  Teleconsultation: "Tele",
  Procedure: "Procedure",
};

const FALLBACK_COLORS: ScheduleCategoryColors = {
  bg: "bg-gray-100 dark:bg-zinc-800",
  border: "border-gray-200 dark:border-zinc-700",
  text: "text-gray-600 dark:text-zinc-400",
  badge:
    "bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 border-gray-200 dark:border-zinc-700",
};

export interface AppointmentCategoryMeta {
  /** Raw category value (trimmed) or "Unknown" when absent. */
  key: string;
  /** Full category name for the legend / detail pane. */
  label: string;
  /** Abbreviated label for compact calendar badges. */
  shortLabel: string;
  colors: ScheduleCategoryColors;
  Icon: LucideIcon;
  /** True when the value maps to a known booking category. */
  isKnown: boolean;
}

export function isScheduleCategoryType(
  value: string,
): value is ScheduleCategoryType {
  return (SCHEDULE_CATEGORY_TYPES as readonly string[]).includes(value);
}

/**
 * Resolves the color, icon, and labels for an appointment's booking category
 * (`visitType`). Unknown or missing categories fall back to a neutral gray
 * treatment so the UI never breaks on unexpected data.
 */
export function getAppointmentCategoryMeta(
  type: string | null | undefined,
): AppointmentCategoryMeta {
  const raw = (type ?? "").trim();

  if (isScheduleCategoryType(raw)) {
    return {
      key: raw,
      label: raw,
      shortLabel: CATEGORY_SHORT_LABELS[raw],
      colors: SESSION_TYPE_COLORS[raw],
      Icon: CATEGORY_ICONS[raw],
      isKnown: true,
    };
  }

  const fallbackLabel = raw || "Unknown";
  return {
    key: fallbackLabel,
    label: fallbackLabel,
    shortLabel: fallbackLabel,
    colors: FALLBACK_COLORS,
    Icon: Stethoscope,
    isKnown: false,
  };
}

/**
 * What a billed service line on a booking actually is.
 *
 * The consultation is not a service line — it is the booking itself, carried on
 * the appointment fee — so it never appears here. Everything in the list is an
 * addition to that consultation, and the only question worth colouring is
 * whether it came from the procedure catalogue or was typed in.
 *
 * Deliberately keyed off `source` rather than the line's name. Matching on text
 * ("does it contain the word procedure") is how the consultations list has gone
 * wrong elsewhere in this app: it mislabels anything a human named unexpectedly.
 */
export type ServiceLineKind = "Procedure" | "Other";

export function resolveServiceLineKind(source: string | null | undefined): ServiceLineKind {
  return (source ?? "").trim() === "procedure" ? "Procedure" : "Other";
}

/**
 * Colours for a service line, taken from the same category palette the calendar
 * and the schedule week view use — so a procedure is the same amber wherever it
 * is shown, rather than a colour invented for this one list.
 */
/**
 * Colours for the consultation itself — the fee line at the top of the Services
 * block. Always OPD, because the consultation is what an OPD booking *is*; the
 * booking's own category may be Procedure or Surgery, and that is shown
 * separately in the Category row.
 */
export function getConsultationLineColors(): ScheduleCategoryColors {
  return SESSION_TYPE_COLORS.OPD;
}

/**
 * The service picker offers consultation services, procedures and packages in
 * one dropdown, and Radix hands back a single string. Prefixing the id is what
 * lets the handler tell them apart — a bare id would make a package
 * indistinguishable from a procedure, and each is added in a different way.
 */
export type ServiceCatalogueSelection =
  | { kind: "procedure"; id: string }
  | { kind: "package"; id: string }
  | { kind: "service"; id: string }
  | null;

export function parseServiceCatalogueSelection(
  value: string | null | undefined,
): ServiceCatalogueSelection {
  const raw = (value ?? "").trim();
  const separator = raw.indexOf(":");
  if (separator <= 0) {
    return null;
  }

  const kind = raw.slice(0, separator);
  // Ids are UUIDs and contain no colon, but slicing rather than splitting means
  // one that ever did would survive intact instead of being silently truncated.
  const id = raw.slice(separator + 1).trim();
  if (!id) {
    return null;
  }

  if (kind === "procedure" || kind === "package" || kind === "service") {
    return { kind, id };
  }

  return null;
}

/** Ordered legend entries for the calendar header color key. */
export const SCHEDULE_CATEGORY_LEGEND: ReadonlyArray<{
  type: ScheduleCategoryType;
  label: string;
  colors: ScheduleCategoryColors;
  Icon: LucideIcon;
}> = SCHEDULE_CATEGORY_TYPES.map((type) => ({
  type,
  label: type,
  colors: SESSION_TYPE_COLORS[type],
  Icon: CATEGORY_ICONS[type],
}));

/**
 * What the calendar card's syringe says, and whether it carries a count.
 *
 * The card is roughly 40px tall for a 30-minute booking, so the procedures on
 * a visit cannot be listed on it — the icon is the signal and the tooltip is
 * the detail. Extracted from the card because it is the one part of that icon
 * with rules: a count that only appears past one, singular and plural wording,
 * and a fallback for a procedure visit whose lines have not been added yet.
 */
export function describeProcedureIcon(input: {
  /** Procedure line names on the booking, in the order they were added. */
  procedures: readonly string[];
  patientName: string;
}): {
  count: number | null;
  tooltip: string;
  /** The procedures alone, for a mark that is not also a link. "" when none. */
  summary: string;
  /** Whether the booking carries any procedure at all — the mark's condition. */
  hasProcedures: boolean;
} {
  const names = input.procedures.filter(
    (name) => typeof name === "string" && name.trim().length > 0,
  );

  if (names.length === 0) {
    return {
      count: null,
      tooltip: `Open procedure record for ${input.patientName}`,
      summary: "",
      hasProcedures: false,
    };
  }

  const summary = `${
    names.length === 1 ? "Procedure" : `${names.length} procedures`
  }: ${names.join(", ")}`;

  return {
    // "1" beside a single syringe tells the reader nothing they cannot see.
    count: names.length > 1 ? names.length : null,
    tooltip: `${summary} — open procedure record`,
    summary,
    hasProcedures: true,
  };
}
