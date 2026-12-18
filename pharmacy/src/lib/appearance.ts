/**
 * The clinic's typography, applied to the counter.
 *
 * Settings › Appearance lets a clinic choose a typeface, a base size, heading
 * and body weights, a corner radius and a row density. The tenant frontend
 * turns those into custom properties on `<html>`; this does the same, from the
 * same endpoint, so the two apps read as one product rather than two that were
 * styled to look alike once.
 *
 * The rules below are a focused copy of `frontend/src/lib/appearance.ts` —
 * typography only, since this app has no calendar to colour. `appearance.test.ts`
 * imports the frontend's real module and asserts every shared constant matches,
 * so the copy cannot drift silently.
 *
 * Nothing untrusted reaches the stylesheet: every value emitted here comes from
 * a fixed table or from a number that has been clamped.
 */

export const APPEARANCE_FONT_FAMILIES = [
  'system',
  'inter',
  'poppins',
  'ibm-plex-sans',
  'roboto',
  'open-sans',
  'work-sans',
  'nunito-sans',
  'source-sans-3',
] as const;

export type AppearanceFontFamily = (typeof APPEARANCE_FONT_FAMILIES)[number];

export const APPEARANCE_FONT_WEIGHTS = [300, 400, 500, 600, 700] as const;

export const APPEARANCE_DENSITIES = ['comfortable', 'compact'] as const;

export type AppearanceDensity = (typeof APPEARANCE_DENSITIES)[number];

export const APPEARANCE_BASE_FONT_SIZE_MIN = 13;
export const APPEARANCE_BASE_FONT_SIZE_MAX = 20;

/**
 * The size the application reads at before anyone changes it.
 *
 * 17.3, not the browser's 16, because every size in the product is a rem
 * multiple of this one number and `text-xs` — much the most used size — lands
 * on 13px here. The counter used to sit at the browser default, which is why
 * its chips measured 9–11px while the same chip in the EMR measured 13.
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

export interface AppearanceTypography {
  fontFamily?: string | null;
  headingWeight?: number | null;
  bodyWeight?: number | null;
  baseFontSize?: number | null;
  radius?: number | null;
  density?: string | null;
}

export interface AppearanceSettings {
  typography?: AppearanceTypography | null;
}

export const APPEARANCE_FONT_STACKS: Record<AppearanceFontFamily, string | null> = {
  system: null,
  inter: 'var(--font-app-inter)',
  poppins: 'var(--font-app-poppins)',
  'ibm-plex-sans': 'var(--font-app-ibm-plex-sans)',
  roboto: 'var(--font-app-roboto)',
  'open-sans': 'var(--font-app-open-sans)',
  'work-sans': 'var(--font-app-work-sans)',
  'nunito-sans': 'var(--font-app-nunito-sans)',
  'source-sans-3': 'var(--font-app-source-sans-3)',
};

const FALLBACK_STACK =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export function resolveFontStack(family: string | null | undefined): string | null {
  const stack = APPEARANCE_FONT_STACKS[family as AppearanceFontFamily];
  return stack ? `${stack}, ${FALLBACK_STACK}` : null;
}

const DENSITY_SCALE: Record<AppearanceDensity, number> = {
  comfortable: 1,
  compact: 0.85,
};

const COMFORTABLE_ROW_HEIGHT_REM = 2.5;
const COMFORTABLE_CELL_PADDING_REM = 0.5;

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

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
 * The custom properties a clinic's appearance settings decide.
 *
 * Emits only what differs from the default, exactly as the frontend does, so
 * the stylesheet stays in charge of everything the clinic has not chosen.
 */
export function buildAppearanceCssVariables(
  settings: AppearanceSettings | null | undefined,
  userFontScale: number = APPEARANCE_USER_FONT_SCALE_DEFAULT,
): Record<string, string> {
  const variables: Record<string, string> = {};
  const typography = settings?.typography ?? {};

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
    variables['--font-size'] = `${effectiveFontSize}px`;
  }

  // `--app-font-family` is deliberately not written.
  //
  // It would resolve to `var(--font-app-<family>)`, and those variables are
  // declared on `<body>` — mirroring the tenant frontend — so a `var()` reading
  // them from `:root` is invalid at computed-value time. Writing it produced no
  // typeface, only a declaration that shadowed the stylesheet's working one.
  //
  // The clinic's choice therefore does not apply on either screen today. Moving
  // the `next/font` class to `<html>` in both apps together is what turns this
  // back on; `resolveFontStack` is kept, and tested, for that day.

  const weights = APPEARANCE_FONT_WEIGHTS as readonly number[];
  if (
    typeof typography.headingWeight === 'number' &&
    weights.includes(typography.headingWeight) &&
    typography.headingWeight !== 500
  ) {
    variables['--font-weight-medium'] = String(typography.headingWeight);
  }
  if (
    typeof typography.bodyWeight === 'number' &&
    weights.includes(typography.bodyWeight) &&
    typography.bodyWeight !== 400
  ) {
    variables['--font-weight-normal'] = String(typography.bodyWeight);
  }

  const radius = clampNumber(
    Number(typography.radius),
    APPEARANCE_RADIUS_MIN,
    APPEARANCE_RADIUS_MAX,
  );
  if (Number.isFinite(radius) && radius !== APPEARANCE_RADIUS_DEFAULT) {
    // In rem, not px, so the radius keeps scaling with the base size.
    variables['--radius'] = `${radius / 16}rem`;
  }

  const density = ((APPEARANCE_DENSITIES as readonly string[]).includes(
    typography.density ?? '',
  )
    ? typography.density
    : 'comfortable') as AppearanceDensity;
  if (density !== 'comfortable') {
    const factor = DENSITY_SCALE[density];
    variables['--density-scale'] = String(factor);
    variables['--density-row-height'] =
      `${(COMFORTABLE_ROW_HEIGHT_REM * factor).toFixed(4)}rem`;
    variables['--density-cell-padding'] =
      `${(COMFORTABLE_CELL_PADDING_REM * factor).toFixed(4)}rem`;
  }

  return variables;
}
