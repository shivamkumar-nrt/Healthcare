"use client";

import * as React from "react";
import {
  Check,
  ChevronDown,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/components/ui/utils";
// The same deepening the booking cards use, so white text clears AA on
// every colour in the doctor palette rather than only the dark half.
import { calendarBadgeBackground, calendarChipInk } from "@/lib/appearance";
import * as S from "./calendar-shell.styles";
import { CalendarTooltip } from "./CalendarTooltip";
import {
  laneHeaderClass,
  liveToggleClass,
  segmentedButtonClass,
  segmentedButtonStyle,
  shouldShowSlotDuration,
  statusPillMobileClass,
} from "./calendar-shell.helpers";
import type {
  CalendarLane,
  CalendarLaneClosureSummary,
  CalendarSegmentOption,
  CalendarStatusChip,
} from "./calendar-shell.types";

/**
 * The chrome shared by every day/week calendar in the product.
 *
 * The OPD appointments calendar is the reference design; this is its markup,
 * moved somewhere the procedure calendar can reach. Nothing here knows what a
 * column stands for or which statuses exist — those arrive as props — so the
 * two surfaces stay identical in look while staying entirely their own in
 * content.
 */

export function CalendarToolbar({
  left,
  center,
  right,
  mobileRow,
  heading,
}: {
  left: React.ReactNode;
  /** Centred over the grid, not the window — the trailing region is outside it. */
  center?: React.ReactNode;
  right: React.ReactNode;
  /** The narrow-width status row, which scrolls sideways under the toolbar. */
  mobileRow?: React.ReactNode;
  /**
   * What this screen is, for anyone who cannot see it.
   *
   * These calendars fill the window and have no visible page title — the shell's
   * header is a breadcrumb and the grid begins immediately. So the document had
   * no `h1` at all: a screen reader landing here heard the toolbar's controls
   * and nothing naming the screen they belong to, and heading navigation had
   * nowhere to go. Rendered off-screen rather than on, because the layout is
   * deliberate and only the announcement was missing.
   */
  heading?: string;
}) {
  return (
    <div className={S.TOOLBAR_WRAPPER}>
      {heading ? <h1 className="sr-only">{heading}</h1> : null}
      <div className={S.TOOLBAR_ROW}>
        <div className={S.TOOLBAR_MAIN}>
          <div className={S.TOOLBAR_LEFT_GROUP}>{left}</div>
          {center ? (
            <div className={S.TOOLBAR_CENTER_GROUP}>{center}</div>
          ) : null}
          <div className={S.TOOLBAR_MOBILE_SPACER} />
          {/* At the right end of the calendar's own row. The toolbar spans the
              calendar column only — the day's list beside it runs the full
              height, so its counters sit at the very top. */}
          <div className={S.TOOLBAR_RIGHT_GROUP}>{right}</div>
        </div>
      </div>
      {mobileRow}
    </div>
  );
}

export function CalendarToolbarDivider() {
  return <div className={S.TOOLBAR_DIVIDER} />;
}

/** Day/Week, Calendar/List, Room/Doctor — all the same control. */
export function CalendarSegmentedToggle<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: CalendarSegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div className={S.SEGMENTED_WRAPPER} role="group" aria-label={ariaLabel}>
      {options.map((option) => {
        const isActive = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isActive}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={segmentedButtonClass(isActive)}
            style={segmentedButtonStyle(isActive)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function CalendarTotalCount({ total }: { total: number }) {
  return (
    <span className={S.TOTAL_COUNT} style={{ fontWeight: 500 }}>
      {total} total
    </span>
  );
}

/**
 * The day's counters, across the top of the sidebar.
 *
 * Each card is also the filter for its state: clicking one narrows the grid and
 * the list to it, clicking it again clears. Only the states that are part of the
 * day's flow get a card — the rest go to the summary line below.
 */
export function CalendarStatusCards({
  chips,
  activeKey,
  onToggle,
}: {
  chips: CalendarStatusChip[];
  activeKey: string | null;
  onToggle: (key: string) => void;
}) {
  const cards = chips.filter((chip) => !chip.isSecondary);

  if (cards.length === 0) {
    return null;
  }

  return (
    <div className={S.STATUS_CARDS_ROW}>
      {cards.map((chip) => {
        const isActive = activeKey === chip.key;
        // A chip with a colour is drawn in it; one without keeps the class
        // string it came with.
        const isSolid = Boolean(chip.color);
        return (
          <Tooltip key={chip.key}>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onToggle(chip.key)}
                aria-pressed={isActive}
                aria-label={`${chip.label}: ${chip.count}`}
                className={cn(
                  S.STATUS_CARD_BASE,
                  isSolid ? S.STATUS_CARD_SOLID : chip.badgeClassName,
                  isActive
                    ? isSolid
                      ? S.STATUS_CARD_SOLID_ACTIVE
                      : S.STATUS_CARD_ACTIVE
                    : S.STATUS_CARD_INACTIVE,
                )}
                style={
                  chip.color
                    ? {
                        // The clinic's colour exactly as set in Settings ›
                        // Appearance, with the text flipped to whichever of
                        // white or black reads on it.
                        backgroundColor: chip.color,
                        color: calendarChipInk(chip.color),
                        // The halo, in the same colour, offset so it reads as a
                        // ring around the card rather than as a wider card.
                        outline: isActive
                          ? `2px solid ${chip.color}`
                          : undefined,
                        outlineOffset: isActive ? 2 : undefined,
                      }
                    : undefined
                }
              >
                {/* Only the count shows — the colour names the state, and the
                    name itself is in the tooltip and the accessible label. */}
                <span
                  className={S.STATUS_CARD_COUNT}
                  style={{ fontWeight: 600 }}
                >
                  {chip.count}
                </span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {/* The card shows only a number, so the tooltip names it. */}
              {chip.title ??
                (isActive ? `${chip.label} — click to clear` : chip.label)}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

/**
 * The day's counters, as one block.
 *
 * Both calendars render this rather than the cards and the summary separately,
 * because the block's closing edge belongs to the block: the summary line is
 * conditional — a surface with no exception states and no filter on has none —
 * and while the padding and the rule lived on it, a sidebar without one ran its
 * counters straight into the first booking underneath.
 */
export function CalendarStatusPanel({
  chips,
  activeKey,
  onToggle,
  onClear,
}: {
  chips: CalendarStatusChip[];
  activeKey: string | null;
  onToggle: (key: string) => void;
  onClear?: () => void;
}) {
  const hasCards = chips.some((chip) => !chip.isSecondary);
  const hasSummary = chips.some((chip) => chip.isSecondary) || Boolean(activeKey);

  if (!hasCards && !hasSummary) {
    // Nothing to count, so no block and no rule across an empty strip.
    return null;
  }

  return (
    <div className={S.STATUS_PANEL}>
      <CalendarStatusCards
        chips={chips}
        activeKey={activeKey}
        onToggle={onToggle}
      />
      <CalendarStatusSummary
        chips={chips}
        activeKey={activeKey}
        onToggle={onToggle}
        onClear={onClear}
      />
    </div>
  );
}

/**
 * The states that are not stages of the day, as a line under the cards.
 *
 * Still filters — reception works the not-confirmed list by clicking it — but
 * stated quietly, because they are what did *not* happen today.
 */
export function CalendarStatusSummary({
  chips,
  activeKey,
  onToggle,
  onClear,
}: {
  chips: CalendarStatusChip[];
  activeKey: string | null;
  onToggle: (key: string) => void;
  onClear?: () => void;
}) {
  const entries = chips.filter((chip) => chip.isSecondary);

  if (entries.length === 0 && !activeKey) {
    return null;
  }

  const renderEntry = (chip: CalendarStatusChip) => {
    const isActive = activeKey === chip.key;
    return (
      <button
        key={chip.key}
        type="button"
        onClick={() => onToggle(chip.key)}
        aria-pressed={isActive}
        title={chip.title}
        className={cn(
          S.STATUS_SUMMARY_LINK,
          isActive ? S.STATUS_SUMMARY_LINK_ACTIVE : "",
        )}
        style={isActive ? { fontWeight: 600 } : undefined}
      >
        {chip.color ? (
          <span
            aria-hidden="true"
            className={S.STATUS_SUMMARY_DOT}
            style={{ backgroundColor: chip.color }}
          />
        ) : null}
        {chip.count} {chip.label}
      </button>
    );
  };

  // The first entry leads the line and the rest close it, which is what keeps
  // the one reception acts on — the call list — away from the ones it only
  // needs to know about.
  const [leading, ...trailing] = entries;

  return (
    <div className={S.STATUS_SUMMARY_ROW}>
      <div className={S.STATUS_SUMMARY_GROUP}>
        {leading ? renderEntry(leading) : null}
      </div>
      <div className={S.STATUS_SUMMARY_GROUP}>
        {trailing.map(renderEntry)}
        {activeKey && onClear ? (
          <button
            type="button"
            onClick={onClear}
            className={S.STATUS_PILL_CLEAR}
          >
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The narrow-width status row.
 *
 * It carries counts without labels and scrolls sideways, which is what lets the
 * dropdown that used to duplicate these pills be removed rather than kept for
 * small screens.
 */
export function CalendarStatusPillsMobile({
  chips,
  activeKey,
  onToggle,
  trailing,
}: {
  chips: CalendarStatusChip[];
  activeKey: string | null;
  onToggle: (key: string) => void;
  trailing?: React.ReactNode;
}) {
  return (
    <div className={S.STATUS_ROW_MOBILE}>
      <div className={S.STATUS_ROW_MOBILE_INNER}>
        {chips.map((chip) => {
          const isActive = activeKey === chip.key;
          const isSolid = Boolean(chip.color);
          return (
            <button
              key={chip.key}
              type="button"
              onClick={() => onToggle(chip.key)}
              aria-pressed={isActive}
              aria-label={`${chip.label}: ${chip.count}`}
              className={statusPillMobileClass(chip, isActive)}
              style={
                chip.color
                  ? {
                      backgroundColor: chip.color,
                      color: calendarChipInk(chip.color),
                      outline: isActive ? `2px solid ${chip.color}` : undefined,
                      outlineOffset: isActive ? 1 : undefined,
                    }
                  : undefined
              }
            >
              {/* A dot on a card of the same colour says nothing. The pill
                  carries no label, so the ground is what identifies it. */}
              {isSolid ? null : chip.icon ?? (
                <div className={cn(S.STATUS_PILL_MOBILE_DOT, chip.dotClassName)} />
              )}
              <span
                className={S.STATUS_PILL_MOBILE_COUNT}
                style={{ fontWeight: 600 }}
              >
                {chip.count}
              </span>
            </button>
          );
        })}
        {trailing}
      </div>
    </div>
  );
}

export function CalendarSearchButton({
  onClick,
  title = "Search across any date",
  label = "Search",
}: {
  onClick: () => void;
  title?: string;
  label?: string;
}) {
  return (
    <CalendarTooltip label={title} side="bottom">
      <button type="button" onClick={onClick} className={S.SEARCH_BUTTON}>
        <Search className="h-3 w-3" aria-hidden="true" />
        {label}
      </button>
    </CalendarTooltip>
  );
}

export function CalendarLiveToggle({
  isLive,
  onToggle,
}: {
  isLive: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={liveToggleClass(isLive)}
    >
      <span className={cn("relative flex h-2 w-2", isLive ? "" : "opacity-40")}>
        {isLive ? (
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
        ) : null}
        <span
          className={cn(
            "relative inline-flex rounded-full h-2 w-2",
            isLive ? "bg-green-500" : "bg-gray-400",
          )}
        />
      </span>
      {isLive ? "Live 5s" : "Paused"}
    </button>
  );
}

/** A branch, in the only terms this control needs. */
export interface CalendarBranchOption {
  id: string;
  name: string;
  /** The short form the trigger shows, where a branch has one. */
  code?: string | null;
}

/**
 * Point this calendar at another branch, without moving the rest of the app.
 *
 * The header's switcher changes the branch everything is scoped to. This one
 * changes only what the grid, its sidebar and anything booked from them are
 * scoped to — so a receptionist can look at another site's day, or book into
 * it, without losing the branch every other screen is on.
 *
 * It follows the header while nobody has touched it, and says so plainly when
 * it has been pointed elsewhere.
 */
export function CalendarBranchSwitcher({
  branches,
  selectedId,
  headerBranchId,
  onSelect,
}: {
  branches: CalendarBranchOption[];
  selectedId: string | null;
  /** What the header is on, so the menu can name it and the trigger can differ. */
  headerBranchId: string | null;
  onSelect: (branchId: string) => void;
}) {
  const selected = branches.find((branch) => branch.id === selectedId) ?? null;
  const isOverridden = Boolean(
    selectedId && headerBranchId && selectedId !== headerBranchId,
  );

  if (branches.length === 0) {
    // Nothing loaded, so there is nothing truthful to name.
    return null;
  }

  if (branches.length === 1) {
    // One branch is not a choice — but it is still a fact worth stating, and
    // stating it is not the same as offering a menu that goes nowhere. Rendered
    // flat and unclickable rather than hidden: the control disappearing is what
    // reads as a broken feature.
    return (
      <CalendarTooltip
        label={`This calendar is showing ${selected?.name ?? branches[0].name}. It is the only branch on this account.`}
        side="bottom"
      >
        <span
          tabIndex={0}
          className={cn(
            S.BRANCH_SWITCHER_BASE,
            S.BRANCH_SWITCHER_STATIC,
            "cursor-default",
          )}
        >
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className={S.BRANCH_SWITCHER_LABEL}>
            {selected?.code || selected?.name || branches[0].name}
          </span>
        </span>
      </CalendarTooltip>
    );
  }

  return (
    <DropdownMenu>
      <CalendarTooltip
        label={
          isOverridden
            ? `This calendar is showing ${selected?.name ?? "another branch"}. The rest of the app is on the branch in the header.`
            : "Show another branch on this calendar only"
        }
        side="bottom"
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            // The visible label is a branch code, which says nothing on its own
            // about what pressing this does.
            aria-label={`Calendar branch: ${selected?.name ?? "not set"}. Change the branch shown on this calendar only.`}
            className={cn(
              S.BRANCH_SWITCHER_BASE,
              isOverridden
                ? S.BRANCH_SWITCHER_OVERRIDDEN
                : S.BRANCH_SWITCHER_SYNCED,
            )}
          >
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className={S.BRANCH_SWITCHER_LABEL}>
              {selected?.code || selected?.name || "Branch"}
            </span>
            <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
          </button>
        </DropdownMenuTrigger>
      </CalendarTooltip>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="flex items-center gap-2">
          <MapPin className="h-3.5 w-3.5" />
          Calendar branch
        </DropdownMenuLabel>
        {/* Said once, here, rather than left for someone to work out from the
            data changing under them. */}
        <p className="px-2 pb-1.5 text-[0.75rem] text-gray-500 dark:text-zinc-400">
          Changes this calendar only. The rest of the app stays on the branch in
          the header.
        </p>
        <DropdownMenuSeparator />
        {branches.map((branch) => {
          const isSelected = branch.id === selectedId;
          return (
            <DropdownMenuItem
              key={branch.id}
              onSelect={() => onSelect(branch.id)}
              className="flex items-start gap-2 py-2"
            >
              <Check
                className={cn(
                  "mt-0.5 h-3.5 w-3.5 shrink-0",
                  isSelected ? "opacity-100" : "opacity-0",
                )}
                style={isSelected ? { color: "var(--brand-primary)" } : undefined}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.8125rem]">
                  {branch.name}
                </span>
                {branch.id === headerBranchId ? (
                  <span className="block text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    Selected in the header
                  </span>
                ) : null}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * New booking, beside the branch switcher.
 *
 * It lived in a title row above the day's list. That row is gone — the counters
 * now open the list — so the action moved up to the toolbar, where it is
 * reachable whether or not the list is open.
 */
export function CalendarAddButton({
  onClick,
  title,
}: {
  onClick: () => void;
  title: string;
}) {
  return (
    <CalendarTooltip label={title} side="bottom">
      <Button
        variant="ghost"
        size="icon"
        aria-label={title}
        className={S.ADD_BUTTON}
        onClick={onClick}
      >
        <Plus className="w-4 h-4" aria-hidden="true" />
      </Button>
    </CalendarTooltip>
  );
}

export function CalendarSidebarToggle({
  isOpen,
  onToggle,
}: {
  isOpen: boolean;
  onToggle: () => void;
}) {
  const label = isOpen ? "Hide the day's list" : "Show the day's list";
  return (
    <CalendarTooltip label={label} side="bottom">
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        aria-expanded={isOpen}
        className={S.SIDEBAR_TOGGLE}
        onClick={onToggle}
        onMouseDown={(event) => {
          // While the sidebar is open the toggle must not steal focus first, or
          // the sidebar's own outside-click handler closes and reopens it.
          if (isOpen) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        {isOpen ? (
          <PanelRightClose className="w-3.5 h-3.5" aria-hidden="true" />
        ) : (
          <PanelRightOpen className="w-3.5 h-3.5" aria-hidden="true" />
        )}
      </Button>
    </CalendarTooltip>
  );
}

/**
 * A column header.
 *
 * `closure` is what shuts a column — a doctor on leave, a room out of service.
 * Its reason is printed under the title only when the banner above the grid is
 * not already saying the same thing, so a whole-clinic closure does not repeat
 * itself once per column.
 */
export function CalendarLaneHeader({
  lane,
  closure,
  isReasonShownInBanner = false,
  selfBadgeLabel = "You",
}: {
  lane: CalendarLane;
  closure?: CalendarLaneClosureSummary | null;
  isReasonShownInBanner?: boolean;
  selfBadgeLabel?: string;
}) {
  return (
    <div
      className={laneHeaderClass(lane, closure)}
      style={
        lane.isSelf ? { boxShadow: `inset 3px 0 0 0 ${lane.color}` } : undefined
      }
    >
      <span
        className={S.LANE_DOT}
        style={{ backgroundColor: lane.color }}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <p className={S.LANE_TITLE} style={{ fontWeight: 500 }}>
            {lane.title}
          </p>
          {lane.isSelf ? (
            <span
              className={S.LANE_SELF_BADGE}
              style={{
                backgroundColor: calendarBadgeBackground(lane.color),
                fontWeight: 600,
              }}
            >
              {selfBadgeLabel}
            </span>
          ) : null}
          {closure ? (
            <span className={S.LANE_CLOSURE_BADGE} style={{ fontWeight: 600 }}>
              {closure.badge}
            </span>
          ) : null}
        </div>
        {closure && !isReasonShownInBanner ? (
          <p className={S.LANE_CLOSURE_REASON} title={closure.reason}>
            {closure.reason}
          </p>
        ) : lane.subtitle ? (
          <p className={S.LANE_SUBTITLE}>{lane.subtitle}</p>
        ) : null}
      </div>
      <span
        className={S.LANE_COUNT_BADGE}
        style={{ backgroundColor: calendarBadgeBackground(lane.color) }}
      >
        {lane.count}
      </span>
    </div>
  );
}

/** The "Empty Slot / N min" label inside a bookable cell. */
export function CalendarEmptySlotLabel({
  durationMinutes,
  height,
}: {
  durationMinutes: number;
  height: number;
}) {
  return (
    <>
      <p className={S.EMPTY_SLOT_LABEL} style={{ fontWeight: 500 }}>
        Empty Slot
      </p>
      {shouldShowSlotDuration(height) ? (
        <p className={S.EMPTY_SLOT_DURATION}>{durationMinutes} min</p>
      ) : null}
    </>
  );
}
