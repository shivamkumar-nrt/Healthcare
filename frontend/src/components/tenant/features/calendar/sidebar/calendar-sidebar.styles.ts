/**
 * The class strings the day/week calendar's sidebar is built from.
 *
 * Lifted verbatim out of the OPD appointments sidebar, which is the reference
 * design, for the same reason the toolbar shell's strings were: there are no
 * React rendering tests in this project, so pinning the strings is the only way
 * to prove that moving the markup somewhere both calendars can reach did not
 * change a pixel of the screen it came from.
 *
 * Anything a surface owns — status colours, badge colours, lane colours — is
 * passed in. Anything shared lives here.
 */

/** The scrolling list under the counters. */
export const LIST = "flex-1 min-h-0";

/**
 * The cards inside the list, with room between them.
 *
 * They used to sit edge to edge with only a 10% white hairline between them, so
 * a run of bookings in the same status — the whole morning "Scheduled" — merged
 * into one solid slab and nobody could tell where one patient ended.
 */
export const LIST_STACK = "flex flex-col gap-2 p-2";

export const LIST_LOADING = "space-y-2 p-3";

export const LIST_LOADING_ROW = "h-16 rounded-md";

export const EMPTY = "px-3 py-12 text-center";

export const EMPTY_ICON = "w-7 h-7 text-gray-300 dark:text-zinc-700 mx-auto mb-2";

export const EMPTY_LABEL = "text-[0.6875rem] text-gray-500 dark:text-zinc-500";

/**
 * One row.
 *
 * The status is the row's ground, not a tint over it: the colour itself,
 * on the same `calendarCardBackground` the grid's booking cards use, with white on top. A
 * day is read straight down the column that way — which patients are waiting,
 * which are done — instead of one pale chip at a time.
 *
 * The border is white at low alpha rather than a grey, because a grey rule
 * between two deep cards disappears; and the hover lifts rather than dims,
 * since there is no light ground left to darken.
 */
export const CARD =
  "cursor-pointer rounded-lg px-3 py-3 text-white shadow-sm transition-all hover:brightness-110";

export const CARD_ACTIVE = "ring-1 ring-inset ring-white/60";

export const CARD_TOP_ROW = "flex items-start gap-2";

export const CARD_TITLE =
  "max-w-full truncate text-left text-[0.875rem] text-white hover:underline";

export const CARD_BADGE_ROW = "mt-0.5 flex flex-wrap items-center gap-1";

/**
 * A chip on a deep card.
 *
 * Its own palette is gone: those classes were a tenth of a colour behind that
 * colour's darker text, which is a light-ground treatment and turns to mud on a
 * deep one. White at low alpha instead — the chip reads as a label on the card
 * rather than as a second colour fighting the ground.
 */
export const CARD_BADGE =
  "border border-white/25 bg-white/15 px-1.5 py-0 text-[0.6875rem] text-white";

export const CARD_BADGE_SOLID =
  "rounded px-1.5 text-[0.6875rem] leading-[1.5] text-white";

export const CARD_IDENTITY = "mt-1 truncate text-[0.8125rem] text-white/85";

export const CARD_NOTE =
  "mt-0.5 line-clamp-2 text-[0.75rem] text-white/75";

export const CARD_META_ROW = "mt-1.5 flex items-center gap-1.5";

export const CARD_META_ICON = "h-3.5 w-3.5 shrink-0";

/**
 * Who is doing it.
 *
 * White rather than the lane's own colour: a saturated doctor or room colour on
 * a deep status ground is the one pairing in this design that cannot be
 * guaranteed to clear AA, because the two are chosen independently. The icon
 * beside it keeps the lane colour — a graphic needs 3:1, not 4.5:1, and it is
 * what carries the lane identity here.
 */
export const CARD_META_LABEL = "truncate text-[0.8125rem] text-white";

export const CARD_META_TRAILING =
  "ml-auto shrink-0 text-[0.8125rem] text-white";

/**
 * The status select on a row. 28px, which clears the target minimum.
 *
 * Carries no status colour of its own any more — the whole card is already that
 * colour, so a coloured pill on it said the same thing twice and did it in a
 * shade that fought the ground.
 */
export const STATUS_TRIGGER =
  "h-7 w-[118px] border border-white/25 bg-white/15 px-2 text-[0.6875rem] text-white";

/**
 * The action strip.
 *
 * 32px targets with real labels and titles, so they are reachable by keyboard
 * and announced by a screen reader rather than being bare icons.
 */
export const ACTIONS_ROW = "mt-2 grid gap-1";

/**
 * Written out per count because Tailwind generates classes by scanning source
 * text; a name built from a variable is never emitted.
 */
export const ACTIONS_COLUMNS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
  5: "grid-cols-5",
  6: "grid-cols-6",
};

export const ACTION_BUTTON =
  "flex h-8 items-center justify-center gap-1 rounded border border-white/25 bg-white/15 text-[0.6875rem] text-white transition-colors hover:bg-white/25 disabled:opacity-40";

/**
 * WhatsApp keeps its own green so it is picked out of an otherwise uniform row
 * at a glance — the one place a second colour on the card earns its place. On a
 * deep ground it takes the lighter 400 shade, since the brand green is a
 * mid-tone and would sit too close to the card behind it.
 */
export const ACTION_BUTTON_WHATSAPP =
  "flex h-8 items-center justify-center gap-1 rounded border border-[#4ade80]/50 bg-white/15 text-[0.6875rem] text-[#4ade80] transition-colors hover:bg-[#4ade80]/20 disabled:text-white/40 disabled:opacity-40";

/** The line above the list that says what the list has been narrowed to. */
export const CONTEXT_BAR =
  "shrink-0 px-3 py-1.5 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950 flex items-center justify-between";

export const CONTEXT_BAR_GROUP = "flex items-center gap-1.5";

export const CONTEXT_BAR_TEXT = "text-[0.625rem] text-gray-700 dark:text-zinc-300";

export const CONTEXT_BAR_CLEAR = "text-[0.625rem] hover:underline cursor-pointer";
