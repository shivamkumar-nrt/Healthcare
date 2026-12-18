/**
 * The Appearance contract, shared by the server (which writes the tenant's
 * values into the document head) and the client (which rewrites them when the
 * settings page saves).
 *
 * Two invariants hold everything together:
 *
 *  1. **A value that has never been chosen is absent, not defaulted.** The CSS
 *     in `globals.css` already carries the colours and sizes the application
 *     renders; emitting a variable for an unset key would freeze today's
 *     default into the document and, for OPD, sever the link to branding. So
 *     `buildAppearanceCssVariables` emits only what a clinic actually set.
 *
 *  2. **Nothing untrusted reaches the stylesheet.** Everything emitted here
 *     ends up inside a `<style>` block, so every value is either produced from
 *     a fixed table in this file or is a hex colour that has passed
 *     `isHexColor`. The backend validates the same shapes; this is the second
 *     of the two checks, not the only one.
 *
 * Mirrors `backend/src/modules/settings/appearance-settings.defaults.ts` — the
 * ids on both sides must stay in step.
 */

export const APPEARANCE_FONT_FAMILIES = [
  "system",
  "inter",
  "poppins",
  "ibm-plex-sans",
  "roboto",
  "open-sans",
  "work-sans",
  "nunito-sans",
  "source-sans-3",
] as const;

export type AppearanceFontFamily = (typeof APPEARANCE_FONT_FAMILIES)[number];

export const APPEARANCE_FONT_WEIGHTS = [300, 400, 500, 600, 700] as const;

export type AppearanceFontWeight = (typeof APPEARANCE_FONT_WEIGHTS)[number];

export const APPEARANCE_DENSITIES = ["comfortable", "compact"] as const;

export type AppearanceDensity = (typeof APPEARANCE_DENSITIES)[number];

export const APPEARANCE_BASE_FONT_SIZE_MIN = 13;
export const APPEARANCE_BASE_FONT_SIZE_MAX = 20;
/**
 * The size the application reads at before anyone changes it.
 *
 * 17.3, not the browser's 16. Every size in the product is a rem multiple of
 * this one number, and `text-xs` — 0.75rem, and by a distance the most-used
 * size in the app at over four thousand call sites — lands on 13px here. That
 * is the size the calendar's control panel was tuned to and the size the whole
 * product is meant to read at; raising the root is what carries it to every
 * screen at once rather than editing four thousand class names.
 *
 * Everything else moves with it in proportion: spacing, radii, the calendar's
 * row heights, the density scale. A clinic that wants the old, tighter look
 * still has the setting — the range is unchanged.
 */
export const APPEARANCE_BASE_FONT_SIZE_DEFAULT = 17.3;

export const APPEARANCE_RADIUS_MIN = 0;
export const APPEARANCE_RADIUS_MAX = 20;
export const APPEARANCE_RADIUS_DEFAULT = 10;

export const APPEARANCE_USER_FONT_SCALE_MIN = 85;
export const APPEARANCE_USER_FONT_SCALE_MAX = 130;
export const APPEARANCE_USER_FONT_SCALE_DEFAULT = 100;

export const APPEARANCE_EFFECTIVE_FONT_SIZE_MIN = 12;
export const APPEARANCE_EFFECTIVE_FONT_SIZE_MAX = 22;

export const APPEARANCE_CALENDAR_CATEGORIES = [
  "OPD",
  "Surgery",
  "Teleconsultation",
  "Procedure",
] as const;

export type AppearanceCalendarCategory =
  (typeof APPEARANCE_CALENDAR_CATEGORIES)[number];

/**
 * Every state a booking can be in, on either calendar.
 *
 * One list rather than two. `Scheduled`, `Engaged`, `Checked Out`, `Cancelled`
 * and `Not Available` mean the same thing to an appointment and to a procedure
 * sitting, so they are one row in Settings › Appearance and one colour on both
 * screens; only `Pre-Op` belongs to a sitting alone. Splitting them into a
 * second group would let a clinic set "Scheduled" twice and get two different
 * blues, which is the drift this whole area has been spent removing.
 */
export const APPEARANCE_CALENDAR_STATUSES = [
  "Scheduled",
  "Confirmed",
  "Waiting",
  "Engaged",
  "Checked Out",
  "Cancelled",
  "Not Available",
  "Pre-Op",
] as const;

export type AppearanceCalendarStatus =
  (typeof APPEARANCE_CALENDAR_STATUSES)[number];

export const APPEARANCE_CALENDAR_VISIT_NATURES = [
  "New Consultation",
  "Follow-up",
  "Procedure",
] as const;

export type AppearanceCalendarVisitNature =
  (typeof APPEARANCE_CALENDAR_VISIT_NATURES)[number];

export const APPEARANCE_CARD_COLOR_SOURCES = [
  "service",
  "category",
  "status",
  "doctor",
] as const;

export type AppearanceCardColorSource =
  (typeof APPEARANCE_CARD_COLOR_SOURCES)[number];

export type AppearanceTypography = {
  fontFamily: AppearanceFontFamily;
  headingWeight: AppearanceFontWeight;
  bodyWeight: AppearanceFontWeight;
  baseFontSize: number;
  radius: number;
  density: AppearanceDensity;
};

export type AppearanceCalendarColors = {
  cardColorBy: AppearanceCardColorSource;
  category: Record<string, string | null>;
  status: Record<string, string | null>;
  visitNature: Record<string, string | null>;
  /**
   * A doctor's OPD column colour, by user id. Absent from the public settings
   * the document head reads (the keys are staff ids); the OPD calendar gets it
   * with its doctor list instead.
   */
  doctor?: Record<string, string | null>;
  /** A procedure room's column colour, by room id — same rules as `doctor`. */
  room?: Record<string, string | null>;
};

export type AppearanceSettings = {
  typography: AppearanceTypography;
  calendarColors: AppearanceCalendarColors;
};

export function buildDefaultAppearanceSettings(): AppearanceSettings {
  const nullMap = (keys: readonly string[]): Record<string, string | null> =>
    keys.reduce<Record<string, string | null>>((map, key) => {
      map[key] = null;
      return map;
    }, {});

  return {
    typography: {
      fontFamily: "system",
      headingWeight: 500,
      bodyWeight: 400,
      baseFontSize: APPEARANCE_BASE_FONT_SIZE_DEFAULT,
      radius: APPEARANCE_RADIUS_DEFAULT,
      density: "comfortable",
    },
    calendarColors: {
      cardColorBy: "service",
      category: nullMap(APPEARANCE_CALENDAR_CATEGORIES),
      status: nullMap(APPEARANCE_CALENDAR_STATUSES),
      visitNature: nullMap(APPEARANCE_CALENDAR_VISIT_NATURES),
    },
  };
}

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR.test(value.trim());
}

/**
 * The CSS variable each font family sets, and the stack it falls back to.
 *
 * `system` emits nothing at all: it is the platform stack already written into
 * `globals.css`, and it is the default precisely because the application shipped
 * without a webfont. The rest name a variable that `next/font` defines on the
 * body — see `appearance-fonts.ts`, which must declare exactly these keys.
 */
export const APPEARANCE_FONT_STACKS: Record<AppearanceFontFamily, string | null> =
  {
    system: null,
    inter: "var(--font-app-inter)",
    poppins: "var(--font-app-poppins)",
    "ibm-plex-sans": "var(--font-app-ibm-plex-sans)",
    roboto: "var(--font-app-roboto)",
    "open-sans": "var(--font-app-open-sans)",
    "work-sans": "var(--font-app-work-sans)",
    "nunito-sans": "var(--font-app-nunito-sans)",
    "source-sans-3": "var(--font-app-source-sans-3)",
  };

export const APPEARANCE_FONT_LABELS: Record<AppearanceFontFamily, string> = {
  system: "System default",
  inter: "Inter",
  poppins: "Poppins",
  "ibm-plex-sans": "IBM Plex Sans",
  roboto: "Roboto",
  "open-sans": "Open Sans",
  "work-sans": "Work Sans",
  "nunito-sans": "Nunito Sans",
  "source-sans-3": "Source Sans 3",
};

const FALLBACK_STACK =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export function resolveFontStack(family: string | null | undefined): string | null {
  const stack = APPEARANCE_FONT_STACKS[family as AppearanceFontFamily];
  return stack ? `${stack}, ${FALLBACK_STACK}` : null;
}

/**
 * The brightest a booking card's ground is allowed to be, as WCAG relative
 * luminance.
 *
 * A card is the colour a clinic chose in Settings › Appearance, shown as that
 * colour, with white text on it. It used to be every colour mixed 15% toward
 * black, which kept white text legible but meant no card ever showed the
 * colour that was actually picked — a clinic set `#0a4bf0` and the calendar
 * drew something else.
 *
 * Now a colour at or under this luminance is drawn exactly as chosen, and only
 * a colour too light for white text is darkened — by scaling its linear RGB, so
 * the hue and saturation stay put and the luminance lands on this bound. White
 * on a ground at 0.175 is (1.05 / 0.225) = 4.67:1, which clears AA for small
 * text. `color-contrast.test.ts` sweeps it.
 */
export const CALENDAR_SURFACE_MAX_LUMINANCE = 0.175;

/**
 * Where white and black text are equally legible, as WCAG relative luminance:
 * the luminance at which (1.05 / (Y + 0.05)) equals ((Y + 0.05) / 0.05).
 * Below it white reads better, above it black, and either way the text clears
 * 4.58:1 — so a counter can be drawn in the clinic's exact colour, a yellow
 * included, and still be read.
 */
export const CALENDAR_INK_LUMINANCE_SPLIT = 0.1791;

/**
 * WCAG relative luminance of a relative-colour origin, written in the channel
 * keywords of `color(from … srgb-linear r g b)`. Linear RGB is what the WCAG
 * formula is defined over, so this is the exact figure, not an approximation —
 * which is why these helpers work in `srgb-linear` rather than in `oklch`,
 * whose lightness tracks luminance closely but not closely enough to promise AA
 * for every hue.
 */
const LINEAR_LUMINANCE = "(0.2126 * r + 0.7152 * g + 0.0722 * b)";

/**
 * A depth fraction as the percentage `color-mix` wants.
 *
 * Rounded because the multiplication is not exact: 0.55 * 100 is
 * 55.00000000000001 in IEEE 754, and that whole tail was going into the
 * stylesheet. Two decimals is finer than any colour difference a screen can
 * show and keeps the generated CSS readable.
 */
function depthAsPercent(depth: number): string {
  return String(Math.round(depth * 10000) / 100);
}

/**
 * The `background-color` for a booking card of a given colour: the colour
 * itself, or — only if it is too light for white text — the same hue held down
 * to `CALENDAR_SURFACE_MAX_LUMINANCE`.
 *
 * The `max(…, 0.0001)` keeps pure black from dividing by zero.
 */
export function calendarCardBackground(color: string): string {
  const scale = `min(1, ${CALENDAR_SURFACE_MAX_LUMINANCE} / max(${LINEAR_LUMINANCE}, 0.0001))`;
  return `color(from ${color} srgb-linear calc(r * ${scale}) calc(g * ${scale}) calc(b * ${scale}))`;
}

/**
 * The text colour for something filled with a given colour, unaltered: white
 * on a dark colour, black on a light one.
 *
 * This is what lets the day's counters — which are also the status filters —
 * show the clinic's exact colour rather than a deepened copy of it. A step
 * function in CSS: the channel is `(split - Y)` scaled hard and clamped, so it
 * is 1 (white) under the split and 0 (black) over it.
 */
export function calendarChipInk(color: string): string {
  const channel = `clamp(0, (${CALENDAR_INK_LUMINANCE_SPLIT} - ${LINEAR_LUMINANCE}) * 100000, 1)`;
  return `color(from ${color} srgb-linear ${channel} ${channel} ${channel})`;
}

/**
 * How much of a doctor's own colour survives in a badge, as a fraction.
 *
 * Deeper than a card's, because a badge is a 9px numeral in a pill rather than
 * a block of colour carrying 11px text. Used for the lane (doctor, room) count
 * badges, whose colours come from the avatar palette rather than from Settings
 * › Appearance; the status counters show the clinic's exact colour instead and
 * pick their text with `calendarChipInk`.
 */
export const CALENDAR_BADGE_DEPTH = 0.55;

/** A doctor's colour, deep enough for a small white numeral to sit on it. */
export function calendarBadgeBackground(color: string): string {
  return `color-mix(in oklab, ${color} ${depthAsPercent(CALENDAR_BADGE_DEPTH)}%, #000000)`;
}

/**
 * How much of a lane's own colour survives in a mark drawn *on* a deepened
 * card, as a fraction of the colour against white.
 *
 * The other direction to the two above: those darken a colour so white text can
 * sit on it, this lightens one so it can sit on a card that has already been
 * darkened. A raw lane colour on a deep status ground is the one pairing in
 * this design that is chosen twice independently — the card picks the status's
 * colour, the mark picks the doctor's — and left unmixed it lands anywhere
 * between 1.02:1 and 4.52:1. 25% is the shallowest lift at which every entry in
 * the avatar palette clears 3:1 on the lightest ground a card can have
 * (`CALENDAR_SURFACE_MAX_LUMINANCE`), so it holds for any colour a clinic sets,
 * not only for the defaults. `color-contrast.test.ts` sweeps the pairings and
 * holds that line.
 */
export const CALENDAR_LANE_INK_MIX = 0.25;

/** A lane colour, lifted far enough to read as itself on a deepened card. */
export function calendarLaneInk(color: string): string {
  return `color-mix(in oklab, ${color} ${depthAsPercent(CALENDAR_LANE_INK_MIX)}%, #ffffff)`;
}

export function relativeLuminance(hex: string): number {
  const value = hex.trim().replace("#", "");
  const full =
    value.length === 3
      ? value
          .split("")
          .map((char) => char + char)
          .join("")
      : value;
  const channels = [0, 2, 4].map((offset) => {
    const c = parseInt(full.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return (
    0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  );
}

/**
 * Whether a booking card shows a colour a clinic picked exactly as picked.
 *
 * The settings page offers a free colour input, so a clinic can choose a pale
 * yellow. That still renders legibly — `calendarCardBackground` holds it down
 * to a luminance white text can sit on — but darker than chosen, and the
 * settings page says so rather than leaving it to be noticed on the calendar.
 * It is the card's own bound, so the warning and the card cannot disagree.
 */
export function isLegibleCardColor(hex: string): boolean {
  if (!isHexColor(hex)) {
    return true;
  }
  return relativeLuminance(hex) <= CALENDAR_SURFACE_MAX_LUMINANCE;
}

/** CSS variable stem for a calendar key, e.g. "Checked Out" -> "checked-out". */
export function toCssKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const NATURE_CSS_KEYS: Record<string, string> = {
  "New Consultation": "new",
  "Follow-up": "follow-up",
  Procedure: "procedure",
};

export function toNatureCssKey(nature: string): string {
  return NATURE_CSS_KEYS[nature] ?? toCssKey(nature);
}

export function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * The size a given user reads at. Mirrors the backend's own clamp so the
 * document head and the API agree without a round trip.
 */
export function resolveEffectiveFontSize(
  baseFontSize: number,
  userScalePercent: number,
): number {
  const composed = (baseFontSize * userScalePercent) / 100;
  return clampNumber(
    Math.round(composed * 10) / 10,
    APPEARANCE_EFFECTIVE_FONT_SIZE_MIN,
    APPEARANCE_EFFECTIVE_FONT_SIZE_MAX,
  );
}

/**
 * Compact is a proportional squeeze rather than a second set of hand-picked
 * values, so a clinic that also raises the base size gets a smaller *ratio* of
 * padding to text rather than losing the extra size it just asked for.
 */
const DENSITY_SCALE: Record<AppearanceDensity, number> = {
  comfortable: 1,
  compact: 0.8,
};

// The `h-10` and `p-2` the table primitive carried before density existed.
const COMFORTABLE_ROW_HEIGHT_REM = 2.5;
const COMFORTABLE_CELL_PADDING_REM = 0.5;

export type AppearanceCssVariables = Record<string, string>;

/**
 * The variables to write for a given set of settings, and nothing more.
 *
 * `userFontScale` is folded in here rather than applied as a second override so
 * there is one number in the document at any moment: a person's zoom multiplies
 * the clinic's base size, and the clamp that keeps the calendar laying out
 * applies to the product, not to either half.
 */
export function buildAppearanceCssVariables(
  settings: AppearanceSettings | null | undefined,
  userFontScale: number = APPEARANCE_USER_FONT_SCALE_DEFAULT,
): AppearanceCssVariables {
  const variables: AppearanceCssVariables = {};
  const defaults = buildDefaultAppearanceSettings();
  const typography = { ...defaults.typography, ...(settings?.typography ?? {}) };

  const scale = clampNumber(
    Number(userFontScale) || APPEARANCE_USER_FONT_SCALE_DEFAULT,
    APPEARANCE_USER_FONT_SCALE_MIN,
    APPEARANCE_USER_FONT_SCALE_MAX,
  );
  const baseFontSize = clampNumber(
    Number(typography.baseFontSize) || APPEARANCE_BASE_FONT_SIZE_DEFAULT,
    APPEARANCE_BASE_FONT_SIZE_MIN,
    APPEARANCE_BASE_FONT_SIZE_MAX,
  );
  const effectiveFontSize = resolveEffectiveFontSize(baseFontSize, scale);
  if (effectiveFontSize !== APPEARANCE_BASE_FONT_SIZE_DEFAULT) {
    variables["--font-size"] = `${effectiveFontSize}px`;
  }

  const stack = resolveFontStack(typography.fontFamily);
  if (stack) {
    variables["--app-font-family"] = stack;
  }

  if (
    (APPEARANCE_FONT_WEIGHTS as readonly number[]).includes(
      typography.headingWeight,
    ) &&
    typography.headingWeight !== defaults.typography.headingWeight
  ) {
    variables["--font-weight-medium"] = String(typography.headingWeight);
  }
  if (
    (APPEARANCE_FONT_WEIGHTS as readonly number[]).includes(
      typography.bodyWeight,
    ) &&
    typography.bodyWeight !== defaults.typography.bodyWeight
  ) {
    variables["--font-weight-normal"] = String(typography.bodyWeight);
  }

  const radius = clampNumber(
    Number(typography.radius),
    APPEARANCE_RADIUS_MIN,
    APPEARANCE_RADIUS_MAX,
  );
  if (Number.isFinite(radius) && radius !== APPEARANCE_RADIUS_DEFAULT) {
    // Emitted in rem, not px, so the radius keeps scaling with the base size the
    // way `0.625rem` always has.
    variables["--radius"] = `${radius / 16}rem`;
  }

  const density: AppearanceDensity = (
    APPEARANCE_DENSITIES as readonly string[]
  ).includes(typography.density)
    ? typography.density
    : "comfortable";
  if (density !== "comfortable") {
    const factor = DENSITY_SCALE[density];
    variables["--density-scale"] = String(factor);
    variables["--density-row-height"] =
      `${(COMFORTABLE_ROW_HEIGHT_REM * factor).toFixed(4)}rem`;
    variables["--density-cell-padding"] =
      `${(COMFORTABLE_CELL_PADDING_REM * factor).toFixed(4)}rem`;
  }

  Object.assign(
    variables,
    buildCalendarColorVariables(settings?.calendarColors),
  );

  return variables;
}

/**
 * The base colour for each key a clinic has chosen, and nothing else.
 *
 * The badge text, border and ground used to be derived here and emitted
 * alongside the base. They are not any more: `globals.css` mixes all three from
 * whatever `--cal-*` resolves to, so setting the base is enough and the derived
 * shades follow — in light and in dark, which this function could never have
 * handled, since one injected `:root` block cannot say two different things
 * about the same variable.
 *
 * That also means a clinic's own colour and the built-in default are now built
 * by the same rule rather than by two implementations that had to agree.
 */
export function buildCalendarColorVariables(
  colors: AppearanceCalendarColors | null | undefined,
): AppearanceCssVariables {
  const variables: AppearanceCssVariables = {};
  if (!colors) {
    return variables;
  }

  // Booking category colours are not configurable: `--cal-category-*` always
  // comes from `globals.css` (OPD following the brand colour), so an override
  // an older record still carries is deliberately not emitted.

  for (const status of APPEARANCE_CALENDAR_STATUSES) {
    const value = colors.status?.[status];
    if (isHexColor(value)) {
      variables[`--cal-status-${toCssKey(status)}`] = value.trim();
    }
  }

  for (const nature of APPEARANCE_CALENDAR_VISIT_NATURES) {
    const value = colors.visitNature?.[nature];
    if (isHexColor(value)) {
      variables[`--cal-nature-${toNatureCssKey(nature)}`] = value.trim();
    }
  }

  Object.assign(variables, buildDoctorColorVariables(colors.doctor));
  Object.assign(variables, buildRoomColorVariables(colors.room));

  return variables;
}

const ENTITY_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function idColorVariable(prefix: string, id: string): string | null {
  return ENTITY_ID.test(id) ? `--cal-${prefix}-${id.toLowerCase()}` : null;
}

/**
 * One `--cal-<prefix>-<id>` per coloured id. Ids that are not uuids and values
 * that are not hexes are dropped, for the same reason as everywhere else here:
 * these go into a style block verbatim.
 */
function buildIdColorVariables(
  prefix: string,
  colors: Record<string, string | null> | null | undefined,
): AppearanceCssVariables {
  const variables: AppearanceCssVariables = {};
  for (const [id, value] of Object.entries(colors ?? {})) {
    const name = idColorVariable(prefix, id);
    if (name && isHexColor(value)) {
      variables[name] = value.trim().toLowerCase();
    }
  }
  return variables;
}

/** The variable a doctor's OPD column colour is read from. */
export function doctorColorVariable(doctorId: string): string | null {
  return idColorVariable("doctor", doctorId);
}

/** The variable a procedure room's column colour is read from. */
export function roomColorVariable(roomId: string): string | null {
  return idColorVariable("room", roomId);
}

export function buildDoctorColorVariables(
  colors: Record<string, string | null> | null | undefined,
): AppearanceCssVariables {
  return buildIdColorVariables("doctor", colors);
}

export function buildRoomColorVariables(
  colors: Record<string, string | null> | null | undefined,
): AppearanceCssVariables {
  return buildIdColorVariables("room", colors);
}

/**
 * The variables as a `:root { ... }` rule for the document head.
 *
 * Safe to interpolate into a `<style>` tag: every name comes from a literal in
 * this file and every value from `buildAppearanceCssVariables`, which emits only
 * numbers, entries of a fixed table, and hexes that passed `isHexColor`. The
 * final `replace` is a belt-and-braces guard — nothing that reaches here should
 * contain a brace or an angle bracket, and if something ever does, it must not
 * be able to close the rule or the tag.
 */
export function renderAppearanceCss(
  variables: AppearanceCssVariables,
): string {
  const declarations = Object.entries(variables)
    .map(([name, value]) => `${name}: ${value};`)
    .join("\n    ")
    .replace(/[<>{}]/g, "");

  return declarations ? `:root {\n    ${declarations}\n  }` : "";
}
