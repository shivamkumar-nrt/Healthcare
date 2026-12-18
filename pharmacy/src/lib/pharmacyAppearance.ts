import {
  APPEARANCE_BASE_FONT_SIZE_MAX,
  APPEARANCE_BASE_FONT_SIZE_MIN,
  APPEARANCE_RADIUS_DEFAULT,
  APPEARANCE_RADIUS_MAX,
  APPEARANCE_RADIUS_MIN,
  buildAppearanceCssVariables,
  resolveFontStack,
} from './appearance';
import { bestForeground, brandCssVariables, readableOn, type ThemeMode } from './brandTheme';

/**
 * The pharmacy app's own look, from `GET /pharmacy/appearance/public` and set
 * on Settings › Appearance (23-11-2026).
 *
 * Independent of the EMR: the clinic's Settings › Branding colours and
 * Settings › Appearance type no longer style this app, and nothing set here
 * reaches the EMR. Every field is `null` until someone picks a value, and
 * `null` means the pharmacy design's default (`PHARMACY_COLOUR_DEFAULTS`).
 */

export const PHARMACY_COLOUR_KEYS = [
  'primary',
  'secondary',
  'accent',
  'background',
  'text',
  'sidebar',
  'topbar',
] as const;

export type PharmacyColourKey = (typeof PHARMACY_COLOUR_KEYS)[number];

export interface PharmacyAppearance {
  colors: Record<PharmacyColourKey, string | null>;
  typography: {
    fontFamily: string | null;
    baseFontSize: number | null;
    headingWeight: number | null;
    bodyWeight: number | null;
    radius: number | null;
    density: string | null;
  };
}

/**
 * The 23-11-2026 pharmacy design's look: what every unset field means, and
 * what the colour pickers show for it.
 */
export const PHARMACY_COLOUR_DEFAULTS: Record<PharmacyColourKey, string> = {
  primary: '#1d63ed',
  secondary: '#059669',
  accent: '#ea580c',
  background: '#f1f5f9',
  text: '#1e293b',
  sidebar: '#0b1f3a',
  topbar: '#0f172a',
};

/** The design's typeface, used while no font is chosen. */
export const PHARMACY_FONT_DEFAULT = 'inter';

export const PHARMACY_FONT_SIZE_MIN = APPEARANCE_BASE_FONT_SIZE_MIN;
export const PHARMACY_FONT_SIZE_MAX = APPEARANCE_BASE_FONT_SIZE_MAX;
/**
 * The design's text size: 15.5px, about the shared 17.3px at 90% zoom, which
 * is how the client judged the design to read right (23-11-2026).
 */
export const PHARMACY_FONT_SIZE_DEFAULT = 15.5;
export const PHARMACY_RADIUS_MIN = APPEARANCE_RADIUS_MIN;
export const PHARMACY_RADIUS_MAX = APPEARANCE_RADIUS_MAX;
export const PHARMACY_RADIUS_DEFAULT = APPEARANCE_RADIUS_DEFAULT;

const HEX = /^#[0-9a-f]{6}$/i;

export function isHexColour(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value.trim());
}

export function emptyPharmacyAppearance(): PharmacyAppearance {
  return {
    colors: {
      primary: null,
      secondary: null,
      accent: null,
      background: null,
      text: null,
      sidebar: null,
      topbar: null,
    },
    typography: {
      fontFamily: null,
      baseFontSize: null,
      headingWeight: null,
      bodyWeight: null,
      radius: null,
      density: null,
    },
  };
}

/** Whatever the server sent, made safe: unknown keys dropped, bad colours unset. */
export function normalizePharmacyAppearance(input: unknown): PharmacyAppearance {
  const result = emptyPharmacyAppearance();
  if (!input || typeof input !== 'object') return result;
  const source = input as {
    colors?: Record<string, unknown> | null;
    typography?: Record<string, unknown> | null;
  };
  for (const key of PHARMACY_COLOUR_KEYS) {
    const value = source.colors?.[key];
    result.colors[key] = isHexColour(value) ? value.trim().toLowerCase() : null;
  }
  const t = source.typography ?? {};
  const num = (value: unknown) =>
    value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
      ? null
      : Number(value);
  result.typography = {
    fontFamily: typeof t.fontFamily === 'string' ? t.fontFamily : null,
    baseFontSize: num(t.baseFontSize),
    headingWeight: num(t.headingWeight),
    bodyWeight: num(t.bodyWeight),
    radius: num(t.radius),
    density: typeof t.density === 'string' ? t.density : null,
  };
  return result;
}

/** `color-mix` of two colours, for the derived borders and hover grounds. */
function mix(colour: string, ground: string, percent: number): string {
  return `color-mix(in srgb, ${colour} ${percent}%, ${ground})`;
}

/**
 * The tokens a panel needs when its ground is a chosen colour: a text colour
 * that reads on it, a softer one for secondary text, a border and a hover
 * ground, and the brand colour shaded until it reads there too.
 */
function panelVariables(
  prefix: string,
  ground: string,
  primary: string,
): Record<string, string> {
  const fg = bestForeground(ground);
  return {
    [`--${prefix}-bg`]: ground,
    [`--${prefix}-fg`]: fg,
    [`--${prefix}-muted`]: mix(fg, ground, 68),
    [`--${prefix}-border`]: mix(fg, ground, 16),
    [`--${prefix}-soft`]: mix(fg, ground, 10),
    [`--${prefix}-primary-emphasis`]: readableOn(primary, ground),
  };
}

/** The `<html>` attributes that switch on a custom sidebar / top bar. */
export interface PharmacyChromeFlags {
  sidebar: boolean;
  topbar: boolean;
}

export interface PharmacyAppearanceOutput {
  variables: Record<string, string>;
  flags: PharmacyChromeFlags;
}

/**
 * Every custom property this appearance decides, for one theme.
 *
 * The brand colours apply in both themes (their readable shades are measured
 * per theme, as before). Canvas, text, sidebar and top bar are light-theme
 * choices: a dark canvas picked for daylight would be wrong at night, so in
 * dark mode the stylesheet's dark palette stays in charge of them.
 */
export function pharmacyAppearanceVariables(
  appearance: PharmacyAppearance | null | undefined,
  mode: ThemeMode,
): PharmacyAppearanceOutput {
  const value = appearance ?? emptyPharmacyAppearance();
  // Unset means the design's colour, not the stylesheet's older palette.
  const colors = Object.fromEntries(
    PHARMACY_COLOUR_KEYS.map((key) => [key, value.colors[key] ?? PHARMACY_COLOUR_DEFAULTS[key]]),
  ) as Record<PharmacyColourKey, string>;
  const variables: Record<string, string> = {};
  const flags: PharmacyChromeFlags = { sidebar: false, topbar: false };

  Object.assign(
    variables,
    brandCssVariables(
      { primaryColor: colors.primary, secondaryColor: colors.secondary, accentColor: colors.accent },
      mode,
    ),
  );

  if (mode === 'light') {
    variables['--background'] = colors.background;
    variables['--sidebar'] = colors.background;
    variables['--foreground'] = colors.text;
    variables['--card-foreground'] = colors.text;
    variables['--popover-foreground'] = colors.text;
    variables['--surface-foreground'] = colors.text;
    Object.assign(variables, panelVariables('pharmacy-sidebar', colors.sidebar, colors.primary));
    Object.assign(variables, panelVariables('pharmacy-topbar', colors.topbar, colors.primary));
    flags.sidebar = true;
    flags.topbar = true;
  }

  // Typeface, size, weights, radius and density: the same rules the app used
  // for the EMR's appearance settings, fed from the pharmacy's own row.
  // Unset fields are left out rather than passed as null: the shared helper
  // reads `Number(null)` as 0, which would square every corner.
  const chosenTypography = Object.fromEntries(
    Object.entries({
      ...value.typography,
      baseFontSize: value.typography.baseFontSize ?? PHARMACY_FONT_SIZE_DEFAULT,
    }).filter(([, v]) => v !== null && v !== undefined),
  );
  Object.assign(
    variables,
    buildAppearanceCssVariables({ typography: chosenTypography }),
  );
  const fontStack = resolveFontStack(value.typography.fontFamily ?? PHARMACY_FONT_DEFAULT);
  if (fontStack) variables['--app-font-family'] = fontStack;

  return { variables, flags };
}

/** Every property name this module may write, so a reset can clear them all. */
export function pharmacyAppearanceKeys(): string[] {
  const all = pharmacyAppearanceVariables(
    {
      colors: {
        primary: '#000001',
        secondary: '#000002',
        accent: '#000003',
        background: '#000004',
        text: '#000005',
        sidebar: '#000006',
        topbar: '#000007',
      },
      typography: {
        fontFamily: 'inter',
        baseFontSize: PHARMACY_FONT_SIZE_MIN,
        headingWeight: 700,
        bodyWeight: 300,
        radius: 1,
        density: 'compact',
      },
    },
    'light',
  );
  const dark = pharmacyAppearanceVariables(
    { ...emptyPharmacyAppearance(), colors: { ...emptyPharmacyAppearance().colors, primary: '#000001', secondary: '#000002' } },
    'dark',
  );
  return [...new Set([...Object.keys(all.variables), ...Object.keys(dark.variables)])];
}

/**
 * Writes the appearance onto `<html>`, clearing anything a previous call set
 * that this one does not — so a reset, or a preview being abandoned, really
 * returns to the stylesheet's defaults rather than leaving the last colour on.
 */
export function applyPharmacyAppearance(output: PharmacyAppearanceOutput): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const name of pharmacyAppearanceKeys()) {
    if (!(name in output.variables)) root.style.removeProperty(name);
  }
  for (const [name, value] of Object.entries(output.variables)) {
    root.style.setProperty(name, value);
  }
  root.toggleAttribute('data-pharmacy-sidebar', output.flags.sidebar);
  root.toggleAttribute('data-pharmacy-topbar', output.flags.topbar);
}
