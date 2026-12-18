"use client";

import * as React from "react";

import {
  calendarBadgeBackground,
  calendarCardBackground,
  calendarLaneInk,
} from "@/lib/appearance";
import { buildCalendarCardStyle } from "@/components/tenant/features/schedule/calendar-card-color.helpers";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/components/ui/utils";

import { CalendarTooltip } from "../shell/CalendarTooltip";
import * as S from "./calendar-sidebar.styles";
import type {
  CalendarSidebarAction,
  CalendarSidebarBadge,
  CalendarSidebarIcon,
  CalendarSidebarMeta,
  CalendarSidebarStatus,
} from "./calendar-sidebar.types";

/**
 * The day's list, beside the grid, on every calendar in the product.
 *
 * The OPD appointments sidebar is the reference design; this is its markup,
 * moved somewhere the procedure calendar can reach. It is the other half of the
 * shell in `../shell/CalendarShell` — that one owns the chrome above the grid,
 * this one owns the panel to its right — and it follows the same rule: nothing
 * here knows what a row stands for. A row is a name, a state, an identity line,
 * whoever is doing it and a strip of actions; whether that is an appointment or
 * a sitting is the caller's business.
 *
 * The point is not to save lines. It is that "the two panels look the same"
 * stops being something someone has to keep noticing and re-fixing, and becomes
 * true by construction.
 */

// ---------------------------------------------------------------------------
// Context bar
// ---------------------------------------------------------------------------

/**
 * The line that says what the list has been narrowed to, and how to widen it.
 *
 * OPD uses it for "this slot" and "this doctor"; anything that filters the list
 * from the grid rather than from the counters belongs here.
 */
export function CalendarSidebarContextBar({
  children,
  onClear,
  clearLabel = "Show All",
}: {
  children: React.ReactNode;
  onClear: () => void;
  clearLabel?: string;
}) {
  return (
    <div className={S.CONTEXT_BAR}>
      <div className={S.CONTEXT_BAR_GROUP}>{children}</div>
      <button
        type="button"
        className={S.CONTEXT_BAR_CLEAR}
        style={{ color: "var(--brand-primary)" }}
        onClick={onClear}
      >
        {clearLabel}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// List states
// ---------------------------------------------------------------------------

/** The scrolling region under the counters. */
export function CalendarSidebarList({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ScrollArea className={S.LIST}>
      <div className={S.LIST_STACK}>{children}</div>
    </ScrollArea>
  );
}

export function CalendarSidebarSkeletons({ rows = 8 }: { rows?: number }) {
  return (
    <div className={S.LIST_LOADING}>
      {Array.from({ length: rows }).map((_, index) => (
        <Skeleton
          key={`calendar-sidebar-loading-${index}`}
          className={S.LIST_LOADING_ROW}
        />
      ))}
    </div>
  );
}

export function CalendarSidebarEmpty({
  icon: Icon,
  label,
}: {
  icon: CalendarSidebarIcon;
  label: string;
}) {
  return (
    <div className={S.EMPTY}>
      <Icon className={S.EMPTY_ICON} aria-hidden="true" />
      <p className={S.EMPTY_LABEL}>{label}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// A row
// ---------------------------------------------------------------------------

/**
 * The status control on a row.
 *
 * A select rather than a badge or a menu of links, because the state is the
 * thing reception changes most often and it should be changeable where it is
 * read. The surface passes the current value first among the options, so the
 * control still has something to show when nothing further is allowed.
 */
export function CalendarSidebarStatusSelect({
  status,
}: {
  status: CalendarSidebarStatus;
}) {
  const hasChoice = status.options.some(
    (option) => option.value !== status.value && !option.disabled,
  );

  return (
    <Select
      value={status.value}
      onValueChange={status.onChange}
      disabled={status.disabled || !hasChoice}
    >
      {/* No status colour on the control: the whole card is already that
          colour, so a coloured pill on it said the same thing twice. */}
      <SelectTrigger aria-label={status.ariaLabel} className={S.STATUS_TRIGGER}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {status.options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            disabled={option.disabled}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** One button in a row's action strip — a link when it carries an href. */
export function CalendarSidebarActionButton({
  action,
}: {
  action: CalendarSidebarAction;
}) {
  const Icon = action.icon;
  const className =
    action.tone === "whatsapp" ? S.ACTION_BUTTON_WHATSAPP : S.ACTION_BUTTON;
  const content = (
    <>
      <Icon
        className={action.label ? "h-3 w-3" : "h-3.5 w-3.5"}
        aria-hidden="true"
      />
      {action.label}
    </>
  );

  if (action.href && !action.disabled) {
    return (
      <CalendarTooltip label={action.title}>
        <a href={action.href} aria-label={action.ariaLabel} className={className}>
          {content}
        </a>
      </CalendarTooltip>
    );
  }

  const isDisabled = action.disabled || (!action.onClick && !action.href);
  return (
    // A disabled action still explains itself ("No phone number on file"),
    // so the tooltip hangs off a wrapper that fills the grid cell.
    <CalendarTooltip
      label={action.title}
      disabled={isDisabled}
      wrapperClassName="flex [&>*]:flex-1"
    >
      <button
        type="button"
        aria-label={action.ariaLabel}
        disabled={isDisabled}
        onClick={action.onClick}
        className={className}
      >
        {content}
      </button>
    </CalendarTooltip>
  );
}

/**
 * The action strip.
 *
 * 32px targets with real titles and labels, so they are reachable by keyboard
 * and announced by a screen reader rather than being bare icons.
 */
export function CalendarSidebarActions({
  actions,
}: {
  actions: CalendarSidebarAction[];
}) {
  if (actions.length === 0) {
    return null;
  }

  return (
    <div
      className={cn(
        S.ACTIONS_ROW,
        S.ACTIONS_COLUMNS[actions.length] ?? S.ACTIONS_COLUMNS[6],
      )}
      onClick={(event) => event.stopPropagation()}
    >
      {actions.map((action) => (
        <CalendarSidebarActionButton key={action.key} action={action} />
      ))}
    </div>
  );
}

/**
 * One booking, as the day's list shows it.
 *
 * The whole card is the status colour, deepened, with white on it — the same
 * `calendarCardBackground` mix the grid's booking cards use, so a booking is
 * literally the same colour in the grid and in the list beside it. It was a 20%
 * wash behind dark text, which is a different treatment for the same fact and
 * left the list looking like a paler copy of the grid.
 *
 * Going through the shared mix rather than a local one is also what keeps the
 * card legible: the colour is shown as chosen and only held down when it is
 * too light, so white text clears AA for every
 * colour in the palette *and* for anything a clinic sets in Settings ›
 * Appearance, which `color-contrast.test.ts` sweeps.
 *
 * Given a `visitColor`, the card is built like the grid's: the visit type fills
 * the body and the status is the wide left strip.
 */
export function CalendarSidebarCard({
  accent,
  visitColor,
  isActive = false,
  ariaLabel,
  title,
  onOpen,
  badges = [],
  status,
  identity,
  note,
  meta,
  actions = [],
}: {
  /** A CSS colour for the left bar and the background wash. */
  accent: string;
  /** The visit-type colour for the card body, when it has one. */
  visitColor?: string;
  isActive?: boolean;
  ariaLabel: string;
  title: string;
  onOpen: () => void;
  badges?: CalendarSidebarBadge[];
  status?: CalendarSidebarStatus;
  /** The patient number and phone, or whatever else identifies this row. */
  identity?: React.ReactNode;
  /** A free-text line — a reason for the visit, a note left on the booking. */
  note?: string | null;
  meta?: CalendarSidebarMeta;
  actions?: CalendarSidebarAction[];
}) {
  const MetaIcon = meta?.icon;

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(S.CARD, isActive ? S.CARD_ACTIVE : "")}
      style={{
        // The bar is the colour undeepened, so the row's own edge stays a shade
        // brighter than its ground and the column still reads as a stack of
        // separate cards rather than one continuous block.
        ...(visitColor
          ? buildCalendarCardStyle(accent, visitColor)
          : {
              borderLeft: `3px solid ${accent}`,
              backgroundColor: calendarCardBackground(accent),
            }),
      }}
      onClick={onOpen}
    >
      <div className={S.CARD_TOP_ROW}>
        <div className="min-w-0 flex-1">
          {/* The name is the keyboard-reachable way in. */}
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpen();
            }}
            className={S.CARD_TITLE}
            style={{ fontWeight: 600 }}
          >
            {title}
          </button>
          {badges.length > 0 ? (
            <div className={S.CARD_BADGE_ROW}>
              {badges.map((badge) =>
                badge.color ? (
                  <CalendarTooltip key={badge.key} label={badge.title}>
                    <span
                      className={S.CARD_BADGE_SOLID}
                      style={{
                        // Deepened like everything else that carries white text,
                        // so a lane colour chosen for a light ground still holds
                        // its label on this one.
                        backgroundColor: calendarBadgeBackground(badge.color),
                        fontWeight: 600,
                      }}
                    >
                      {badge.label}
                    </span>
                  </CalendarTooltip>
                ) : (
                  <CalendarTooltip key={badge.key} label={badge.title}>
                    <Badge
                      className={S.CARD_BADGE}
                      aria-label={badge.label ? undefined : badge.title}
                    >
                      {badge.icon ? (
                        <badge.icon className="h-3 w-3" aria-hidden="true" />
                      ) : null}
                      {badge.label}
                    </Badge>
                  </CalendarTooltip>
                ),
              )}
            </div>
          ) : null}
        </div>
        {status ? (
          <div
            className="shrink-0"
            onClick={(event) => event.stopPropagation()}
          >
            <CalendarSidebarStatusSelect status={status} />
          </div>
        ) : null}
      </div>

      {identity ? <p className={S.CARD_IDENTITY}>{identity}</p> : null}

      {note ? <p className={S.CARD_NOTE}>{note}</p> : null}

      {meta && MetaIcon ? (
        <div className={S.CARD_META_ROW}>
          {/* The lane colour, lifted to read on a deepened card. Raw, it is
              amber ink on an amber ground when the doctor's colour and the
              status's happen to agree — which they do often, because the two
              are chosen independently of each other. */}
          <MetaIcon
            className={S.CARD_META_ICON}
            style={{ color: calendarLaneInk(meta.color) }}
            aria-hidden="true"
          />
          {/* No colour here, deliberately: `CARD_META_LABEL` is white, and
              this is the name of the doctor doing the visit — the line on the
              card that must be readable at a glance from across a reception
              desk. The lane identity is the icon's job beside it. */}
          <span className={S.CARD_META_LABEL} style={{ fontWeight: 500 }}>
            {meta.label}
          </span>
          {meta.trailing ? (
            <span className={S.CARD_META_TRAILING} style={{ fontWeight: 600 }}>
              {meta.trailing}
            </span>
          ) : null}
        </div>
      ) : null}

      <CalendarSidebarActions actions={actions} />
    </div>
  );
}
