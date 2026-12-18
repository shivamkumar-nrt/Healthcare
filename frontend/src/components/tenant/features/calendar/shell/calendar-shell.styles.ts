/**
 * The class strings the day/week calendar chrome is built from.
 *
 * These are lifted verbatim out of the OPD appointments calendar, which is the
 * reference design, and are kept here as constants rather than inline in JSX for
 * one reason: there are no React rendering tests in this project, so pinning the
 * strings is the only way to prove that moving the markup into a shared
 * component did not change a single pixel of the screen it came from.
 *
 * Anything that differs per surface — status colours, lane colours — is passed
 * in. Anything shared lives here.
 */

/** The toolbar strip that holds every control. */
export const TOOLBAR_WRAPPER =
  "shrink-0 border-b border-gray-200 dark:border-zinc-800 bg-gray-50/80 dark:bg-zinc-950/80";

/*
 * The calendar column's own row: the day's controls on the left, the date
 * centred over the grid, and the booking, branch and list controls at the
 * right end. The day's list is a full-height column beside it, not under it.
 *
 * 48px rather than 40: choosing the day is this screen's main control, not a
 * filter on it, so the controls and their labels are a step larger than the
 * chrome elsewhere in the app and need the room. The eight pixels come out of
 * the grid, which scrolls anyway.
 */
export const TOOLBAR_ROW = "h-12 flex items-stretch";

/** The region above the grid. Holds the day's controls and centres the date. */
export const TOOLBAR_MAIN =
  "flex min-w-0 flex-1 items-center gap-1.5 md:gap-3 pl-2 md:pl-3 pr-2 md:pr-3";

export const TOOLBAR_LEFT_GROUP = "flex items-center gap-2 shrink-0";

/**
 * The centre group, which sits over the middle of the grid rather than the
 * middle of the window — the toolbar spans the calendar column only.
 *
 * Deliberately without `min-w-0`: adding it lets the group shrink below its
 * content, which squeezed the date label until it wrapped. It keeps its natural
 * width and the left group gives way first.
 */
export const TOOLBAR_CENTER_GROUP =
  "hidden md:flex flex-1 items-center justify-center gap-1.5";

export const TOOLBAR_RIGHT_GROUP =
  "flex items-center gap-1 md:gap-2 shrink-0";

export const TOOLBAR_MOBILE_SPACER = "flex-1 md:hidden";

/** Vertical hairline used to separate groups of controls. */
export const TOOLBAR_DIVIDER = "w-px h-4 bg-gray-200 dark:bg-zinc-800";

// ---------------------------------------------------------------------------
// Segmented toggle — Day/Week, Calendar/List, Room/Doctor
// ---------------------------------------------------------------------------

export const SEGMENTED_WRAPPER =
  "flex items-center bg-gray-100 dark:bg-zinc-900 rounded-md p-0.5 border border-gray-200 dark:border-zinc-800";

/**
 * The unselected segment. The selected one takes the brand colour through an
 * inline style, because it is a CSS variable the clinic can change.
 */
export const SEGMENTED_BUTTON_BASE =
  "px-3 py-1.5 rounded text-[0.8125rem] transition-colors cursor-pointer";

export const SEGMENTED_BUTTON_INACTIVE =
  "text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white";

export const SEGMENTED_BUTTON_ACTIVE = "text-white";

// ---------------------------------------------------------------------------
// Counts and pills
// ---------------------------------------------------------------------------

export const TOTAL_COUNT =
  "hidden md:inline text-[0.8125rem] text-gray-600 dark:text-zinc-400 ml-1.5";

export const STATUS_PILL_CLEAR =
  "px-1 text-xs text-gray-600 underline decoration-dotted hover:text-gray-900 dark:text-zinc-300 dark:hover:text-white";

// ---------------------------------------------------------------------------
// Status cards — the counters at the top of the sidebar
// ---------------------------------------------------------------------------

/*
 * The day's counters, as a row of cards across the sidebar.
 *
 * They were pills in the toolbar, which is where a filter usually lives — but
 * they are two things at once: the count of what is in each state, and the
 * filter for it. As pills the count was a small number after a label; as cards
 * the count leads and the label names it, which is what makes the row readable
 * as a summary of the day rather than as a control strip.
 *
 * Every card takes an equal share of the row, so four fit as comfortably as
 * five and neither calendar has to know how many its own vocabulary produces.
 */
/**
 * The counters block: the cards, and the summary line under them when there is
 * one.
 *
 * The block owns its own bottom padding and the rule that closes it, rather
 * than leaving them on the summary line. The summary renders nothing when a
 * surface has no exception states and no filter is on — which is the ordinary
 * case on the procedure calendar — and with the closing edge attached to it,
 * the cards ended flush against the first row of the list with no gap and no
 * border. The counters and the day's bookings ran together into one block.
 */
export const STATUS_PANEL =
  "shrink-0 pb-2.5 border-b border-gray-200 dark:border-zinc-800";

/**
 * Every counter in one row of equal columns. The cards carry only a count now
 * (the name is the tooltip), so even OPD's seven fit without wrapping.
 */
export const STATUS_CARDS_ROW =
  "shrink-0 grid grid-flow-col auto-cols-fr gap-1.5 px-3 pt-2.5";

export const STATUS_CARD_BASE =
  "flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-md border px-1 py-1.5 transition-colors cursor-pointer";

export const STATUS_CARD_ACTIVE =
  "ring-2 ring-current ring-offset-1 ring-offset-white dark:ring-offset-zinc-950";

export const STATUS_CARD_INACTIVE = "hover:brightness-95";

/**
 * A counter drawn in its status's own colour rather than a tenth of it.
 *
 * The ground is the colour exactly as set in Settings › Appearance, and the
 * text is whichever of white or black reads on it — set inline beside the
 * ground by `calendarChipInk`, since it depends on a colour only known at
 * runtime. That is what makes the row read as five states at a glance instead
 * of five pale boxes that have to be read one at a time. The border is transparent rather than absent so the card
 * keeps the same box size as the class-driven one beside it — a "Not Confirmed"
 * chip has no colour and still takes its border.
 *
 * `brightness` on hover rather than a colour change: the ground is an inline
 * value here, so there is no class to swap.
 */
export const STATUS_CARD_SOLID =
  "border-transparent hover:brightness-110";

/**
 * The selected counter, on a solid card.
 *
 * `ring-current` is the text's own colour, which on a solid card draws a white
 * or black line that says nothing about the status. So the selection is an
 * `outline` in the status's own colour instead, set inline beside the ground,
 * which reads as a halo in the same hue.
 */
export const STATUS_CARD_SOLID_ACTIVE = "ring-0";

export const STATUS_CARD_COUNT = "text-base leading-none tabular-nums";

/**
 * The line under the cards, for the states that are not part of the day's flow.
 *
 * Cancelled, no-show and not-yet-confirmed are exceptions rather than stages,
 * so they read as a quiet sentence instead of taking a card each and padding
 * the row with numbers reception is not working through.
 */
export const STATUS_SUMMARY_ROW =
  "shrink-0 flex items-center justify-between gap-2 px-3 pt-2";

export const STATUS_SUMMARY_GROUP = "flex min-w-0 items-center gap-2";

/** The status's own colour beside an exception in the summary line. */
export const STATUS_SUMMARY_DOT =
  "mr-1 inline-block h-2 w-2 rounded-full align-middle";

export const STATUS_SUMMARY_LINK =
  "truncate text-[0.6875rem] text-gray-500 underline decoration-dotted underline-offset-2 transition-colors hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white cursor-pointer";

export const STATUS_SUMMARY_LINK_ACTIVE =
  "text-[var(--brand-primary)] dark:text-[var(--brand-primary)]";

/** Mobile status row, which scrolls sideways rather than wrapping. */
export const STATUS_ROW_MOBILE =
  "md:hidden h-8 border-t border-gray-200 dark:border-zinc-800 overflow-x-auto";

export const STATUS_ROW_MOBILE_INNER =
  "flex items-center gap-1.5 px-2 h-full w-max";

export const STATUS_PILL_MOBILE_BASE =
  "flex items-center gap-1 px-1.5 py-0.5 rounded-full border";

export const STATUS_PILL_MOBILE_ACTIVE = "ring-1 ring-current";

export const STATUS_PILL_MOBILE_DOT = "w-1.5 h-1.5 rounded-full";

export const STATUS_PILL_MOBILE_COUNT = "text-[0.5625rem]";

// ---------------------------------------------------------------------------
// Right-hand cluster
// ---------------------------------------------------------------------------

export const SEARCH_BUTTON =
  "ml-1 flex h-8 items-center gap-1.5 rounded-md border border-gray-300 px-3 text-[0.8125rem] text-gray-700 transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] dark:border-zinc-600 dark:text-zinc-300";

export const LIVE_TOGGLE_BASE =
  "flex items-center gap-1.5 px-3 h-8 rounded-md text-[0.8125rem] transition-colors border cursor-pointer";

export const LIVE_TOGGLE_ON =
  "border-green-200 dark:border-green-800/50 bg-green-50 dark:bg-green-900/10 text-green-700 dark:text-green-400";

export const LIVE_TOGGLE_OFF =
  "border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-gray-500 dark:text-zinc-400";

/*
 * The branch this calendar is looking at.
 *
 * Sized like the rest of the control panel. It reads as an ordinary control
 * while it agrees with the header, and takes the brand colour the moment it
 * does not — because a calendar quietly showing a different branch's day than
 * the one named in the header is the kind of thing someone books into by
 * mistake.
 */
export const BRANCH_SWITCHER_BASE =
  "flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[0.8125rem] transition-colors cursor-pointer";

export const BRANCH_SWITCHER_SYNCED =
  "border-gray-300 bg-white text-gray-700 hover:border-[var(--brand-primary)] dark:border-zinc-600 dark:bg-zinc-900 dark:text-zinc-300";

export const BRANCH_SWITCHER_OVERRIDDEN =
  "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]";

/**
 * The same chip on a clinic that has one branch.
 *
 * It still says which branch the calendar is on — that is the useful half —
 * but it is not a button: no pointer, no hover, and no menu, because there is
 * nowhere to switch to. Hiding it outright was worse: someone who knows the
 * control exists reads its absence as the feature being broken.
 */
export const BRANCH_SWITCHER_STATIC =
  "border-gray-200 bg-gray-50 text-gray-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400";

/**
 * Icon-only on a phone: with add, branch and the list toggle all at the end of
 * the calendar's one row, the branch name pushed the toggle off a 390px screen,
 * and the toggle is the only way to close the list there. Screen-reader only
 * rather than hidden, so the control still says which branch it is.
 */
export const BRANCH_SWITCHER_LABEL =
  "sr-only md:not-sr-only md:max-w-[7rem] md:truncate";

export const SIDEBAR_TOGGLE = "h-8 w-8 text-gray-500 dark:text-zinc-400";

export const ADD_BUTTON =
  "h-8 w-8 text-[var(--brand-primary)] hover:text-[var(--brand-primary)]/80 hover:bg-[var(--brand-primary)]/10";

// ---------------------------------------------------------------------------
// Lane headers
// ---------------------------------------------------------------------------

export const LANE_HEADER_BASE =
  "min-w-[160px] md:min-w-[var(--cal-lane-min-width,240px)] flex-1 border-r border-gray-200 dark:border-zinc-800 px-2 md:px-3 py-2 flex items-center gap-1.5";

export const LANE_HEADER_CLOSED = "bg-amber-50/70 dark:bg-amber-500/5";

export const LANE_HEADER_SELF =
  "bg-[var(--brand-primary)]/5 dark:bg-[var(--brand-primary)]/10";

/** The colour dot that makes one column tellable from the next at a glance. */
export const LANE_DOT = "h-2 w-2 shrink-0 rounded-full";

export const LANE_TITLE =
  "min-w-0 truncate text-[0.625rem] md:text-xs text-gray-900 dark:text-white";

export const LANE_SUBTITLE =
  "text-[0.5625rem] text-gray-500 dark:text-zinc-500 truncate";

export const LANE_SELF_BADGE =
  "shrink-0 rounded px-1 text-[0.5rem] leading-[1.4] text-white";

export const LANE_CLOSURE_BADGE =
  "shrink-0 rounded bg-amber-500 px-1 text-[0.5rem] leading-[1.4] text-white";

export const LANE_CLOSURE_REASON =
  "truncate text-[0.5625rem] text-amber-700 dark:text-amber-400";

export const LANE_COUNT_BADGE =
  "text-[0.5625rem] px-1.5 rounded-full text-white shrink-0";

// ---------------------------------------------------------------------------
// Slot cells
// ---------------------------------------------------------------------------

export const EMPTY_SLOT_LABEL = "text-[0.625rem] text-gray-500 dark:text-zinc-400";

export const EMPTY_SLOT_DURATION =
  "text-[0.5625rem] text-gray-500 dark:text-zinc-400";

/**
 * Below this height a slot cell has room for its label but not the duration
 * line underneath it, so the duration is dropped rather than clipped.
 */
export const SLOT_DURATION_MIN_HEIGHT = 28;
