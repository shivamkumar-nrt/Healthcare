import {
  APPEARANCE_BASE_FONT_SIZE_DEFAULT,
  APPEARANCE_BASE_FONT_SIZE_MAX,
  APPEARANCE_BASE_FONT_SIZE_MIN,
  APPEARANCE_CALENDAR_CATEGORIES,
  APPEARANCE_CALENDAR_STATUSES,
  APPEARANCE_CALENDAR_VISIT_NATURES,
  APPEARANCE_RADIUS_DEFAULT,
  APPEARANCE_RADIUS_MAX,
  APPEARANCE_RADIUS_MIN,
  buildDefaultAppearanceSettings,
  clampNumber,
  isHexColor,
  toCssKey,
  toNatureCssKey,
  type AppearanceCardColorSource,
  type AppearanceDensity,
  type AppearanceFontFamily,
  type AppearanceFontWeight,
  type AppearanceSettings,
} from "@/lib/appearance";
import type {
  AppearanceSettingsRecord,
  UpdateAppearanceSettingsDto,
} from "@/services/settings.service";
import { getAvatarColor } from "@/components/tenant/features/schedule/schedule-utils";
import { BRAND_FALLBACK } from "@/lib/brand-colors";

/**
 * Form state for Settings › Appearance, and the two translations either side of
 * it: what the API returns becomes form values, and form values become both a
 * save payload and a live `AppearanceSettings` for the preview.
 *
 * Kept out of the component so the rules that matter can be tested without a
 * DOM — in particular that an unset colour survives a round trip as `null`
 * rather than being helpfully filled in with the shade it currently renders,
 * which would freeze today's default into the clinic's record and, for OPD,
 * quietly detach the calendar from its branding.
 */

export type AppearanceColorEntry = {
  /** The key as the API knows it, e.g. "Checked Out". */
  key: string;
  label: string;
  /** CSS variable holding the colour in force, set or not. */
  cssVar: string;
  /**
   * What the swatch shows when `cssVar` is not declared — a doctor's column
   * colour is only declared once a clinic sets one, and otherwise derived.
   */
  fallback?: string;
  /**
   * Hex used only to seed the colour picker the first time somebody overrides
   * this key. The colour actually in force is `cssVar`, which for OPD follows
   * the clinic's brand colour and for the rest is a Tailwind palette token in
   * oklch — neither is a hex, and neither should be written into the record
   * just because a picker needed a starting value.
   */
  seed: string;
};

/**
 * The colour each key renders in by default.
 *
 * Used for one thing: giving `<input type="color">` a starting value the first
 * time somebody overrides a key. These are the literal defaults declared in
 * `globals.css` — the product's deep palette — so the picker opens on exactly
 * what the row is already showing.
 *
 * A seed is never stored on its own. A key stays `null` until a person picks.
 *
 * Booking categories have no seeds because they are no longer configurable:
 * their colours come from `globals.css` alone, OPD following the brand colour.
 */
const STATUS_SEEDS: Record<string, string> = {
  Scheduled: "#4e5d82",
  Confirmed: "#8a4e84",
  Waiting: "#b0673f",
  Engaged: "#3e8e7e",
  "Checked Out": "#6b6575",
  Cancelled: "#a23b3b",
  "Not Available": "#c4573c",
  // The one state only a procedure sitting has.
  "Pre-Op": "#6c7ba3",
};

const NATURE_SEEDS: Record<string, string> = {
  "New Consultation": "#2f6e8e",
  "Follow-up": "#946a9c",
  Procedure: "#b0673f",
};

export const APPEARANCE_STATUS_ENTRIES: readonly AppearanceColorEntry[] =
  APPEARANCE_CALENDAR_STATUSES.map((key) => ({
    key,
    label: key,
    cssVar: `--cal-status-${toCssKey(key)}`,
    seed: STATUS_SEEDS[key],
  }));

export const APPEARANCE_VISIT_NATURE_ENTRIES: readonly AppearanceColorEntry[] =
  APPEARANCE_CALENDAR_VISIT_NATURES.map((key) => ({
    key,
    label: key,
    cssVar: `--cal-nature-${toNatureCssKey(key)}`,
    seed: NATURE_SEEDS[key],
  }));

/**
 * A doctor as a colour row: their column colour variable, falling back to the
 * colour the OPD calendar derives from their id, which is also where the
 * picker opens.
 */
export function buildDoctorColorEntry(doctor: {
  id: string;
  fullName: string;
}): AppearanceColorEntry {
  const derived = getAvatarColor(doctor.id);
  return {
    key: doctor.id,
    label: doctor.fullName,
    cssVar: `--cal-doctor-${doctor.id.toLowerCase()}`,
    fallback: derived,
    seed: derived,
  };
}

/**
 * A procedure room as a colour row. A room has no colour of its own until a
 * clinic sets one — the calendar draws every room column in the brand colour —
 * so that is the fallback, and the picker opens on the brand's default hex.
 */
export function buildRoomColorEntry(room: {
  id: string;
  name: string;
}): AppearanceColorEntry {
  return {
    key: room.id,
    label: room.name,
    cssVar: `--cal-room-${room.id.toLowerCase()}`,
    fallback: "var(--brand-primary)",
    seed: BRAND_FALLBACK.primary,
  };
}

export type AppearanceFormValues = {
  fontFamily: AppearanceFontFamily;
  headingWeight: AppearanceFontWeight;
  bodyWeight: AppearanceFontWeight;
  baseFontSize: number;
  radius: number;
  density: AppearanceDensity;
  cardColorBy: AppearanceCardColorSource;
  category: Record<string, string | null>;
  status: Record<string, string | null>;
  visitNature: Record<string, string | null>;
  /**
   * Doctor column colours by user id. Only doctors that have one, plus `null`
   * for any cleared since the last save — the server merges this map by key,
   * so `null` is what removes a colour.
   */
  doctor: Record<string, string | null>;
  /** Procedure room column colours by room id, with the same rules as `doctor`. */
  room: Record<string, string | null>;
};

function normaliseDoctorColors(
  stored: Record<string, string | null> | undefined,
): Record<string, string | null> {
  const next: Record<string, string | null> = {};
  for (const [doctorId, value] of Object.entries(stored ?? {})) {
    if (isHexColor(value)) {
      next[doctorId] = value.trim().toLowerCase();
    }
  }
  return next;
}

function normaliseColorMap(
  keys: readonly string[],
  stored: Record<string, string | null> | undefined,
): Record<string, string | null> {
  return keys.reduce<Record<string, string | null>>((map, key) => {
    const value = stored?.[key];
    map[key] = isHexColor(value) ? value.trim().toLowerCase() : null;
    return map;
  }, {});
}

export function buildDefaultAppearanceFormValues(): AppearanceFormValues {
  const defaults = buildDefaultAppearanceSettings();
  return {
    ...defaults.typography,
    cardColorBy: defaults.calendarColors.cardColorBy,
    category: normaliseColorMap(APPEARANCE_CALENDAR_CATEGORIES, undefined),
    status: normaliseColorMap(APPEARANCE_CALENDAR_STATUSES, undefined),
    visitNature: normaliseColorMap(
      APPEARANCE_CALENDAR_VISIT_NATURES,
      undefined,
    ),
    doctor: {},
    room: {},
  };
}

export function toAppearanceFormValues(
  record: Pick<AppearanceSettingsRecord, "typography" | "calendarColors">,
): AppearanceFormValues {
  const defaults = buildDefaultAppearanceSettings();
  const typography = { ...defaults.typography, ...(record.typography ?? {}) };

  return {
    fontFamily: typography.fontFamily,
    headingWeight: typography.headingWeight,
    bodyWeight: typography.bodyWeight,
    baseFontSize: clampNumber(
      Number(typography.baseFontSize) || APPEARANCE_BASE_FONT_SIZE_DEFAULT,
      APPEARANCE_BASE_FONT_SIZE_MIN,
      APPEARANCE_BASE_FONT_SIZE_MAX,
    ),
    radius: clampNumber(
      Number.isFinite(Number(typography.radius))
        ? Number(typography.radius)
        : APPEARANCE_RADIUS_DEFAULT,
      APPEARANCE_RADIUS_MIN,
      APPEARANCE_RADIUS_MAX,
    ),
    density: typography.density,
    // Which axis colours a booking card is no longer a clinic choice; the
    // calendar always uses the default. An older record's choice is dropped
    // here, so the next save puts the default back.
    cardColorBy: defaults.calendarColors.cardColorBy,
    // Booking category colours are no longer chosen per clinic. Whatever an
    // older record still holds is dropped here, so the next save clears it.
    category: normaliseColorMap(APPEARANCE_CALENDAR_CATEGORIES, undefined),
    status: normaliseColorMap(
      APPEARANCE_CALENDAR_STATUSES,
      record.calendarColors?.status,
    ),
    visitNature: normaliseColorMap(
      APPEARANCE_CALENDAR_VISIT_NATURES,
      record.calendarColors?.visitNature,
    ),
    doctor: normaliseDoctorColors(record.calendarColors?.doctor),
    room: normaliseDoctorColors(record.calendarColors?.room),
  };
}

/**
 * The whole form, always sent in full.
 *
 * A partial payload cannot express "clear this override" and "leave this one
 * alone" at the same time, because both look like an absent key. Sending every
 * field means `null` unambiguously means cleared.
 */
export function toAppearanceUpdatePayload(
  values: AppearanceFormValues,
): UpdateAppearanceSettingsDto {
  return {
    typography: {
      fontFamily: values.fontFamily,
      headingWeight: values.headingWeight,
      bodyWeight: values.bodyWeight,
      baseFontSize: values.baseFontSize,
      radius: values.radius,
      density: values.density,
    },
    calendarColors: {
      cardColorBy: values.cardColorBy,
      category: { ...values.category },
      status: { ...values.status },
      visitNature: { ...values.visitNature },
      doctor: { ...values.doctor },
      room: { ...values.room },
    },
  };
}

/** Form values as the shape the document applies, for the live preview. */
export function toAppearanceSettings(
  values: AppearanceFormValues,
): AppearanceSettings {
  return {
    typography: {
      fontFamily: values.fontFamily,
      headingWeight: values.headingWeight,
      bodyWeight: values.bodyWeight,
      baseFontSize: values.baseFontSize,
      radius: values.radius,
      density: values.density,
    },
    calendarColors: {
      cardColorBy: values.cardColorBy,
      category: { ...values.category },
      status: { ...values.status },
      visitNature: { ...values.visitNature },
      doctor: { ...values.doctor },
      room: { ...values.room },
    },
  };
}

export function areAppearanceFormValuesEqual(
  left: AppearanceFormValues,
  right: AppearanceFormValues,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Whether a hex a colour input handed back is worth storing.
 *
 * `<input type="color">` always reports a hex, so this is really about the text
 * field beside it, which a person types into a character at a time — "#4f4" is
 * a valid three-digit hex on the way to an invalid four-digit one. Anything not
 * yet valid is held rather than saved.
 */
export function normaliseColorInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "#") {
    return null;
  }
  return isHexColor(trimmed) ? trimmed.toLowerCase() : null;
}
