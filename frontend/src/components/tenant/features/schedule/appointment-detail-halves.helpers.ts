import { resolveServiceLineKind } from "./schedule-category.helpers";

/**
 * Which halves of a booking the appointment popup should show.
 *
 * A booking is a consultation, a procedure, or both, and the popup shows only
 * the halves it actually has — a procedure-only sitting used to carry an empty
 * consultation service list, and a consultation carried a Room it would never
 * use.
 *
 * Kept out of the component because it is the one decision in that dialog that
 * cannot be checked by looking: the tenant's data is all OPD today, so the
 * procedure branch is unreachable on screen and would otherwise ship untested.
 */

export interface AppointmentHalvesInput {
  /** The booking category — OPD, Teleconsultation, Procedure, Surgery. */
  type: string | null | undefined;
  /** The booking's service lines; only their `source` matters here. */
  serviceLines: readonly { source?: string | null }[];
  /**
   * Procedures booked as their own sittings with this appointment. The
   * reception wizard books a consultation and a procedure as two bookings in
   * one visit, so the procedure arrives here rather than as a line — and the
   * visit is just as much a consultation + procedure as one with a line.
   */
  linkedSittingCount?: number;
}

export interface AppointmentHalves {
  hasConsultHalf: boolean;
  hasProcedureHalf: boolean;
  /**
   * The grid span for each half: the full width when there is one, a single
   * column when there are two.
   */
  halfSpan: string;
}

/** Categories that are a procedure rather than a consultation. */
export function isProcedureCategory(type: string | null | undefined): boolean {
  const value = (type ?? "").trim();
  return value === "Procedure" || value === "Surgery";
}

export function resolveAppointmentHalves({
  type,
  serviceLines,
  linkedSittingCount = 0,
}: AppointmentHalvesInput): AppointmentHalves {
  /*
   * The procedure half is offered whenever the category says so *or* a
   * procedure line is on the booking: a visit can put a procedure on a
   * consultation booking, and that arrives here as a service line whose source
   * is `procedure` rather than as a change of category.
   */
  const hasProcedureLine = serviceLines.some(
    (line) => resolveServiceLineKind(line.source) === "Procedure",
  );
  const isProcedure = isProcedureCategory(type);

  const hasProcedureHalf =
    isProcedure || hasProcedureLine || linkedSittingCount > 0;
  /*
   * An unknown category still gets the consultation half rather than nothing:
   * losing the practitioner and the fee off a booking because its type did not
   * parse is worse than showing a half that turns out to be thin.
   */
  const hasConsultHalf = !isProcedure;

  return {
    hasConsultHalf,
    hasProcedureHalf,
    halfSpan: hasConsultHalf && hasProcedureHalf ? "" : "lg:col-span-2",
  };
}

/**
 * What the sittings booked with a visit cost, extras included.
 *
 * The reception wizard books the first procedure as the sitting and any further
 * procedure as a billed extra on it, so a total of the sittings' own prices
 * alone quoted a two-procedure booking as one.
 */
export function sumLinkedSittings(
  sittings: readonly {
    price: number;
    additionalServices?: readonly { amount: number }[];
  }[],
): number {
  return sittings.reduce(
    (sum, sitting) =>
      sum +
      (Number(sitting.price) || 0) +
      (sitting.additionalServices ?? []).reduce(
        (extras, line) => extras + (Number(line.amount) || 0),
        0,
      ),
    0,
  );
}
