/**
 * The clinic's own colours, applied to the counter.
 *
 * A tenant picks three colours in Settings › Branding. The tenant frontend
 * writes them onto <html> as `--brand-*` and every other token derives from
 * there; this does the same, so a clinic that rebrands repaints both apps
 * rather than one. Without it the counter would be frozen at whatever the brand
 * happened to be the day the stylesheet was written.
 *
 * It also computes the colours that have to stay *legible*, which is the part
 * that cannot be done in CSS. A brand colour is arbitrary tenant input: the
 * clinic this was built against uses `#2596be`, which reads 3.40:1 as text on
 * white and 3.40:1 as white-on-fill — both below WCAG AA. `color-mix()` cannot
 * measure contrast, so a stylesheet can only guess. Here the ratio is measured
 * and the colour moved until it passes, for whatever colour the clinic chose.
 */

export interface BrandColours {
  primaryColor?: string | null;
  secondaryColor?: string | null;
  accentColor?: string | null;
}

/**
 * WCAG 2.1 asks 4.5:1 for body text; this aims a little past it.
 *
 * Chips stack — a tinted badge inside an already-tinted row — so a shade
 * solved for a single tint lands just under the line on the doubled one. The
 * headroom was chosen from what the screen actually measured, not from theory.
 */
const AA_NORMAL = 4.8;

/**
 * The canvas each theme is measured against.
 *
 * `--background` is `oklch(0.145 0 0)` in dark, which renders as #252525.
 * Stated as hex because the maths below needs sRGB channels, and kept next to
 * the token it mirrors so the two are corrected together.
 */
export const CANVAS = { light: '#ffffff', dark: '#252525' } as const;

/**
 * The lifted panel a chip actually sits on — `--surface`, not `--background`.
 *
 * Light is `oklch(0.985 0 0)` and dark `oklch(0.205 0 0)`, both a step toward
 * the middle from their canvas, which makes them the harder ground of the two.
 */
export const SURFACE = { light: '#fafafa', dark: '#353535' } as const;

export type ThemeMode = keyof typeof CANVAS;

function parseHex(value: string): [number, number, number] | null {
  const hex = value.trim().replace('#', '');
  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((c) => c + c)
          .join('')
      : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
}

function toHex(rgb: [number, number, number]): string {
  return (
    '#' +
    rgb
      .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
      .join('')
  );
}

function channelLuminance(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map(channelLuminance);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.1 contrast ratio, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const x = parseHex(a);
  const y = parseHex(b);
  if (!x || !y) return 1;
  const lx = luminance(x);
  const ly = luminance(y);
  const [hi, lo] = lx > ly ? [lx, ly] : [ly, lx];
  return (hi + 0.05) / (lo + 0.05);
}

function blend(colour: string, towards: string, amount: number): string {
  const a = parseHex(colour);
  const b = parseHex(towards);
  if (!a || !b) return colour;
  return toHex([
    a[0] * (1 - amount) + b[0] * amount,
    a[1] * (1 - amount) + b[1] * amount,
    a[2] * (1 - amount) + b[2] * amount,
  ]);
}

/**
 * The nearest shade of `colour` that is readable on `background`.
 *
 * Moves away from the background — darkening on a light canvas, lightening on a
 * dark one — in small steps, and stops at the first shade that clears the
 * target. Stepping rather than jumping to black or white matters: the point is
 * to keep the clinic's colour recognisable, not to replace it.
 */
export function readableOn(
  colour: string,
  background: string,
  target: number = AA_NORMAL,
): string {
  if (!parseHex(colour) || !parseHex(background)) return colour;
  if (contrastRatio(colour, background) >= target) return colour;

  const away = luminance(parseHex(background)!) > 0.5 ? '#000000' : '#ffffff';
  for (let step = 1; step <= 20; step += 1) {
    const candidate = blend(colour, away, step * 0.05);
    if (contrastRatio(candidate, background) >= target) return candidate;
  }
  return away;
}

/**
 * Black or white, whichever is legible on this fill.
 *
 * The frontend hardcodes white on `--primary`, which is right for its default
 * plum and wrong for a lighter brand — on `#2596be` white reads 3.40:1. Picking
 * per colour is the only thing that holds for every tenant.
 */
export function bestForeground(fill: string): string {
  const onWhite = contrastRatio('#ffffff', fill);
  const onBlack = contrastRatio('#111111', fill);
  return onBlack > onWhite ? '#111111' : '#ffffff';
}

/**
 * The frontend's own hover derivation, so both apps darken a brand colour the
 * same way. It shifts each channel by a flat amount rather than by percentage;
 * matching it matters more than improving it.
 */
export function hoverShade(colour: string, amount = -20): string {
  const rgb = parseHex(colour);
  if (!rgb) return colour;
  return toHex([rgb[0] + amount, rgb[1] + amount, rgb[2] + amount]);
}

/**
 * The strongest tint any chip in this app uses as its ground.
 *
 * Counted from the markup (`bg-info/30`), not assumed: two earlier passes
 * modelled 20% and left every `/30` chip measuring 4.20:1 on screen.
 */
const STRONGEST_TINT = 0.3;

/**
 * The darkest ground a label of this colour ever sits on.
 *
 * Status and accent chips are a tint of their own colour, not the canvas, and a
 * text shade tuned for the bare canvas fails on them by about a point.
 * Measuring against the strongest tint means one token is readable everywhere
 * it appears.
 */
export function chipGround(colour: string, canvas: string): string {
  return blend(colour, canvas, 1 - STRONGEST_TINT);
}

/**
 * Every custom property the clinic's branding decides, for one theme.
 *
 * Returns `{}` when the branding carries no usable primary colour, so the
 * stylesheet's own defaults stay in force rather than being overwritten with
 * nothing.
 */
export function brandCssVariables(
  branding: BrandColours | null | undefined,
  mode: ThemeMode,
): Record<string, string> {
  const primary = branding?.primaryColor?.trim();
  if (!primary || !parseHex(primary)) return {};

  const ground = SURFACE[mode];
  const secondary =
    branding?.secondaryColor?.trim() && parseHex(branding.secondaryColor.trim())
      ? branding.secondaryColor.trim()
      : null;
  const accent =
    branding?.accentColor?.trim() && parseHex(branding.accentColor.trim())
      ? branding.accentColor.trim()
      : null;

  const vars: Record<string, string> = {
    '--brand-primary': primary,
    '--brand-primary-hover': hoverShade(primary),
    // `--primary-foreground` is deliberately NOT computed here.
    //
    // It used to be `bestForeground(primary)`, which for this clinic's teal
    // resolves to near-black because white on `#2596be` measures 3.40:1 —
    // below AA at button text sizes. The tenant frontend pins white and ships
    // that, and the counter is required to match it, so the stylesheet's
    // `#ffffff` is left in place rather than overridden. The cost is known and
    // was accepted explicitly: labels on solid brand fills read at 3.40:1, and
    // the contrast audit reports them rather than being taught to ignore them.
    // Change the clinic's primary to a darker value and both apps clear AA
    // together — which is the only fix that does not split the two products.
    '--primary-emphasis': readableOn(primary, chipGround(primary, ground)),
  };

  if (secondary) {
    vars['--brand-secondary'] = secondary;
    vars['--brand-secondary-hover'] = hoverShade(secondary);
    vars['--info-foreground'] = bestForeground(secondary);
    vars['--info-emphasis'] = readableOn(secondary, chipGround(secondary, ground));
  }
  if (accent) {
    vars['--brand-accent'] = accent;
  }

  return vars;
}

/** Writes the variables onto <html>, where every token below them derives. */
export function applyBrandCssVariables(vars: Record<string, string>): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const [name, value] of Object.entries(vars)) {
    root.style.setProperty(name, value);
  }
}
