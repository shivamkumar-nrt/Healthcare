import { getAppointmentStatusMeta } from "./appointment-status.helpers";
import {
  getVisitNatureColorVar,
  type AppointmentVisitNature,
} from "./appointment-visit-nature.helpers";
import { calendarCardBackground } from "@/lib/appearance";

/**
 * How a booking card is coloured, on every calendar that draws one.
 *
 * A card answers two questions at a glance: why the patient is here (visit
 * type) and where they are in the day (status). The body is the visit type,
 * through `calendarCardBackground` — the clinic's exact colour, darkened only
 * when too light for white text; the left
 * strip is the status colour itself, wide enough to be read across a room.
 *
 * The strip is the raw status colour, not a wash, so it stays distinct from a
 * deep body; a 1px translucent white line drawn at the strip's inner edge keeps
 * the two apart even when a status and a visit type share a hue.
 */
export const CALENDAR_CARD_STRIP_WIDTH = 8;

const STRIP_SEPARATOR =
  "linear-gradient(90deg, rgba(255,255,255,0.55) 0 1px, transparent 1px)";

export interface CalendarCardStyle {
  backgroundColor: string;
  backgroundImage: string;
  borderLeftWidth: number;
  borderLeftStyle: "solid";
  borderLeftColor: string;
}

/** The card style for a status colour (strip) and a visit-type colour (body). */
export function buildCalendarCardStyle(
  statusColor: string,
  visitColor: string,
): CalendarCardStyle {
  return {
    backgroundColor: calendarCardBackground(visitColor),
    backgroundImage: STRIP_SEPARATOR,
    borderLeftWidth: CALENDAR_CARD_STRIP_WIDTH,
    borderLeftStyle: "solid",
    borderLeftColor: statusColor,
  };
}

/**
 * The card style for an OPD booking: its visit nature fills the body, its
 * appointment status the strip. An unrecognised status falls back to
 * Scheduled, as the rest of the calendar does.
 */
export function resolveAppointmentCardStyle(
  status: string | null | undefined,
  visitNature: AppointmentVisitNature,
): CalendarCardStyle {
  return buildCalendarCardStyle(
    getAppointmentStatusMeta(status).accent,
    getVisitNatureColorVar(visitNature),
  );
}
