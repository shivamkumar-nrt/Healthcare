/**
 * The side-drawer header every sheet shares: the brand gradient band first
 * used by the Add service picker. Kept in plain .ts so tests can import it.
 */
export const SHEET_BRAND_HEADER_CLASS =
  "shrink-0 gap-1 space-y-0 bg-gradient-to-r from-[var(--brand-primary)] to-[var(--brand-primary-hover)] px-5 py-4 pr-12 text-white";

/** Title and description colours inside the brand header. */
export const SHEET_BRAND_TITLE_CLASS =
  "group-data-[variant=brand]/sheet-header:text-base group-data-[variant=brand]/sheet-header:font-semibold group-data-[variant=brand]/sheet-header:text-white";
export const SHEET_BRAND_DESCRIPTION_CLASS =
  "group-data-[variant=brand]/sheet-header:text-xs group-data-[variant=brand]/sheet-header:text-white/80";

/**
 * A status badge on the band: a white chip that keeps the badge's own text
 * colour, so Paid / Cancelled still read at a glance.
 */
export const SHEET_BRAND_HEADER_CHIP_CLASS = "border-transparent bg-white";

/** An avatar or icon tile on the band. */
export const SHEET_BRAND_HEADER_TILE_CLASS =
  "bg-white/20 text-white ring-1 ring-white/30";

/** A header icon button (close, edit, more) on the band. */
export const SHEET_BRAND_HEADER_ICON_BUTTON_CLASS =
  "text-white/90 hover:bg-white/15 hover:text-white";

/** A labelled header button (outline style) on the band. */
export const SHEET_BRAND_HEADER_BUTTON_CLASS =
  "border-white/40 bg-white/10 text-white hover:bg-white/20 hover:text-white";

/**
 * The same band for the top-bar panels (notifications, bookmarks, patients,
 * live chat), which slide in from the right without the Sheet component.
 */
export const SIDE_PANEL_BRAND_HEADER_CLASS =
  "flex shrink-0 items-center justify-between gap-3 bg-gradient-to-r from-[var(--brand-primary)] to-[var(--brand-primary-hover)] px-5 py-4 text-white";

/** The title inside a side panel's brand header. */
export const SIDE_PANEL_BRAND_TITLE_CLASS = "text-base font-semibold text-white";
