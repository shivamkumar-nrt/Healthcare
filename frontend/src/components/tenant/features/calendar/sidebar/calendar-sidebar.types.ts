import type * as React from "react";

/**
 * The vocabulary the shared calendar sidebar speaks.
 *
 * Same rule as the toolbar shell beside it: nothing here knows what a row
 * stands for. An OPD row is an appointment and a procedure row is a sitting,
 * but both are a name, a state, an identity line, who is doing it and a row of
 * things reception can do about it — so that is all the sidebar is told.
 */

/** A lucide icon, which is all these components ever want from one. */
export type CalendarSidebarIcon = React.ComponentType<{
  className?: string;
  style?: React.CSSProperties;
  "aria-hidden"?: boolean | "true" | "false";
}>;

/**
 * One of the small chips under a row's name.
 *
 * Deliberately carries no colour classes. The card underneath is already the
 * status colour at full depth, and each surface used to pass its own
 * light-ground palette here — a tenth of a colour behind that colour's darker
 * text — which turns to mud on a deep card and made the two calendars' chips
 * disagree besides. They are all one white-on-alpha chip now.
 */
export interface CalendarSidebarBadge {
  key: string;
  label: string;
  /**
   * A solid chip in a lane colour instead, as OPD's "You" mark is — the one
   * chip that means a person rather than a fact about the booking, and the one
   * that earns a second colour on the card.
   */
  color?: string;
  title?: string;
  /**
   * An icon before the label — the procedure syringe. With an empty label the
   * chip is the icon alone, and `title` is what names it.
   */
  icon?: CalendarSidebarIcon;
}

/** One entry in a row's status menu. */
export interface CalendarSidebarStatusOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/**
 * The status control on a row.
 *
 * Always the same control on every calendar — a select showing where the
 * booking is, opening onto where it can go next. The surface supplies the
 * words and the badge colours; it does not get to choose the shape.
 */
export interface CalendarSidebarStatus {
  value: string;
  options: CalendarSidebarStatusOption[];
  onChange: (next: string) => void;
  disabled?: boolean;
  ariaLabel: string;
}

/** One button in a row's action strip. */
export interface CalendarSidebarAction {
  key: string;
  icon: CalendarSidebarIcon;
  /** Text beside the icon, on the one or two actions that carry a label. */
  label?: string;
  title: string;
  ariaLabel: string;
  onClick?: () => void;
  /** Rendered as a link instead of a button — `tel:`, `sms:`, `mailto:`. */
  href?: string;
  disabled?: boolean;
  /** WhatsApp's own green, the one action picked out of a neutral row. */
  tone?: "default" | "whatsapp";
}

/** Who is doing it, and the one number that matters — time, or duration. */
export interface CalendarSidebarMeta {
  icon: CalendarSidebarIcon;
  label: string;
  /** The lane colour the name is printed in. */
  color: string;
  trailing?: React.ReactNode;
}
