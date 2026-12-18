/**
 * What "good", "bad" and "needs attention" look like anywhere in the product.
 *
 * Before this existed, every screen answered the question for itself with a
 * Tailwind palette triple written inline — `bg-green-500/10 text-green-600
 * border-green-200` and forty near-identical variants of it, some using a 500
 * border, some a 200, some carrying `dark:` shades and some not. The colours
 * were also bright primaries, which is not what the rest of the product speaks
 * in: the brand is plum, slate and gold, the patient record is built from
 * those, and services draw from an eleven-colour deep palette.
 *
 * These tones resolve to `--status-*` in `globals.css`, which is deep by
 * default and carries its own dark-mode shades — so a caller no longer writes
 * `dark:` variants at all, and a tone reads the same on every screen.
 *
 * Reach for a tone when the colour carries *meaning* — a state, an outcome, a
 * severity. When it only tells two categories apart (a subscription tier, a
 * document type), a tone is the wrong tool: the colour is not saying anything
 * about how things are going, and forcing it through this vocabulary would make
 * "External referral" look like a failure.
 */

export const STATUS_TONES = [
  "success",
  "danger",
  "warning",
  "info",
  "neutral",
  "brand",
] as const;

export type StatusTone = (typeof STATUS_TONES)[number];

/**
 * Badge classes for a tone: a tinted ground, text on it, and a border.
 *
 * Written out in full, one literal per tone, because Tailwind generates classes
 * by scanning source text — a name assembled from a variable is a class it
 * never emits and a badge that renders untinted. Do not fold these into a
 * template string.
 */
const TONE_BADGE: Record<StatusTone, string> = {
  success:
    "bg-[var(--status-success)]/10 text-[var(--status-success-fg)] border-[var(--status-success-line)]",
  danger:
    "bg-[var(--status-danger)]/10 text-[var(--status-danger-fg)] border-[var(--status-danger-line)]",
  warning:
    "bg-[var(--status-warning)]/10 text-[var(--status-warning-fg)] border-[var(--status-warning-line)]",
  info: "bg-[var(--status-info)]/10 text-[var(--status-info-fg)] border-[var(--status-info-line)]",
  neutral:
    "bg-[var(--status-neutral)]/10 text-[var(--status-neutral-fg)] border-[var(--status-neutral-line)]",
  brand:
    "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/20",
};

const TONE_DOT: Record<StatusTone, string> = {
  success: "bg-[var(--status-success)]",
  danger: "bg-[var(--status-danger)]",
  warning: "bg-[var(--status-warning)]",
  info: "bg-[var(--status-info)]",
  neutral: "bg-[var(--status-neutral)]",
  brand: "bg-[var(--brand-primary)]",
};

const TONE_TEXT: Record<StatusTone, string> = {
  success: "text-[var(--status-success-fg)]",
  danger: "text-[var(--status-danger-fg)]",
  warning: "text-[var(--status-warning-fg)]",
  info: "text-[var(--status-info-fg)]",
  neutral: "text-[var(--status-neutral-fg)]",
  brand: "text-[var(--brand-primary)]",
};

const TONE_VAR: Record<StatusTone, string> = {
  success: "var(--status-success)",
  danger: "var(--status-danger)",
  warning: "var(--status-warning)",
  info: "var(--status-info)",
  neutral: "var(--status-neutral)",
  brand: "var(--brand-primary)",
};

const TONE_GROUND: Record<StatusTone, string> = {
  success:
    "bg-[var(--status-success)]/10 border-[var(--status-success-line)]",
  danger: "bg-[var(--status-danger)]/10 border-[var(--status-danger-line)]",
  warning: "bg-[var(--status-warning)]/10 border-[var(--status-warning-line)]",
  info: "bg-[var(--status-info)]/10 border-[var(--status-info-line)]",
  neutral: "bg-[var(--status-neutral)]/10 border-[var(--status-neutral-line)]",
  brand: "bg-[var(--brand-primary)]/10 border-[var(--brand-primary)]/20",
};

const TONE_SOLID: Record<StatusTone, string> = {
  success: "bg-[var(--status-success)] text-white",
  danger: "bg-[var(--status-danger)] text-white",
  warning: "bg-[var(--status-warning)] text-white",
  info: "bg-[var(--status-info)] text-white",
  neutral: "bg-[var(--status-neutral)] text-white",
  brand: "bg-[var(--brand-primary)] text-white",
};

export function statusToneBadge(tone: StatusTone): string {
  return TONE_BADGE[tone];
}

/**
 * Ground and border without the text colour, for the screens that keep the two
 * apart because an icon and a label inside the chip are coloured separately.
 */
export function statusToneGround(tone: StatusTone): string {
  return TONE_GROUND[tone];
}

/**
 * A filled chip, for the one step above a tinted one — an urgent ticket, a
 * blocking alert. Every deep colour in the palette was chosen to stay legible
 * under white text, which is what makes this safe for all six.
 */
export function statusToneSolid(tone: StatusTone): string {
  return TONE_SOLID[tone];
}

export function statusToneDot(tone: StatusTone): string {
  return TONE_DOT[tone];
}

/** Text alone, for a figure or a label with no chip around it. */
export function statusToneText(tone: StatusTone): string {
  return TONE_TEXT[tone];
}

/** The raw colour, for an inline `style`, an SVG fill or a `color-mix`. */
export function statusToneVar(tone: StatusTone): string {
  return TONE_VAR[tone];
}

/**
 * Resolves a tone from a map, falling back to neutral.
 *
 * The fallback matters: a status the screen has never seen — a value added to
 * the API since — should render as an unremarkable grey chip rather than as
 * nothing at all, which is what an unmatched key in an inline class map gave.
 */
export function resolveStatusTone(
  value: string | null | undefined,
  tones: Record<string, StatusTone>,
): StatusTone {
  const key = (value ?? "").trim();
  return tones[key] ?? "neutral";
}
