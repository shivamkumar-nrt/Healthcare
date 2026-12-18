/**
 * What kind of visit a booking is, for showing on the calendar card.
 *
 * This is a different question from the booking *category* (OPD, Procedure,
 * Surgery, Teleconsultation), which says where the patient is going. This says
 * why: is it their first consultation, a review of an earlier one, or a
 * procedure being carried out.
 *
 * Derived from facts the record actually holds, in order of how much they prove:
 *
 *   1. The booking sits in a repeating course past its first visit
 *      (`seriesIndex > 1`) — unambiguously a review.
 *   2. It was booked as the follow-up of an earlier consultation
 *      (`isFollowUpBooking`, set from the prescription that created it).
 *   3. Its category is Procedure or Surgery — the visit is the procedure.
 *   4. Otherwise a new consultation.
 *
 * Deliberately does NOT sniff the reason/notes text for the words "follow up",
 * which is how the consultations list has been guessing: a genuine follow-up
 * shows as a new visit unless somebody happened to type the phrase, and a new
 * visit whose reason mentions a previous follow-up is mislabelled the other way.
 * Text is kept only as a last resort, below every real signal.
 */
export type AppointmentVisitNature =
  | "New Consultation"
  | "Follow-up"
  | "Procedure";

export type VisitNatureInput = {
  /** Booking category: OPD, Procedure, Surgery, Teleconsultation. */
  type?: string | null;
  /** 1-based position in a repeating course, when the booking is in one. */
  seriesIndex?: number | null;
  /** True when this booking was created as another consultation's follow-up. */
  isFollowUpBooking?: boolean | null;
  reason?: string | null;
  notes?: string | null;
};

const FOLLOW_UP_TEXT = /\bfollow[\s-]?up\b/i;

export function resolveAppointmentVisitNature(
  appointment: VisitNatureInput,
): AppointmentVisitNature {
  if ((appointment.seriesIndex ?? 0) > 1) {
    return "Follow-up";
  }

  if (appointment.isFollowUpBooking) {
    return "Follow-up";
  }

  if (appointment.type === "Procedure" || appointment.type === "Surgery") {
    return "Procedure";
  }

  // Last resort only, and only when nothing above decided it.
  if (FOLLOW_UP_TEXT.test(`${appointment.reason ?? ""} ${appointment.notes ?? ""}`)) {
    return "Follow-up";
  }

  return "New Consultation";
}

/**
 * Whether a booking has anything to do with a procedure, which is the only
 * time the calendar offers a way into the procedure record.
 *
 * True when the booking carries procedure lines, or its category is Procedure
 * or Surgery (a procedure visit whose lines have not been added yet). A plain
 * consultation is neither, and showing it a procedure record shortcut sent the
 * desk into a record nobody had booked.
 *
 * Reads the category, not `resolveAppointmentVisitNature`: that answers "why
 * is the patient here" and says Follow-up for the second sitting of a
 * procedure course, which is still a procedure.
 */
export function bookingInvolvesProcedure(booking: {
  type?: string | null;
  procedures?: readonly string[] | null;
}): boolean {
  if (booking.type === "Procedure" || booking.type === "Surgery") {
    return true;
  }
  return (booking.procedures ?? []).some(
    (name) => typeof name === "string" && name.trim().length > 0,
  );
}

/** Short form for the calendar card, where width is scarce. */
export function getVisitNatureShortLabel(
  nature: AppointmentVisitNature,
): string {
  switch (nature) {
    case "Follow-up":
      return "F/U";
    case "Procedure":
      return "Proc";
    default:
      return "New";
  }
}

/**
 * Deep link into a patient's procedure record, pre-filled from a booking.
 *
 * One builder for every entry point — the calendar card, the day list and the
 * appointment popup all open the same URL, so a change to what carries across
 * cannot apply to one and not the others.
 *
 * The procedure name is deliberately only seeded when the booking really is a
 * procedure: copying "OPD" into a clinical record's procedure field would put a
 * wrong entry in a patient's history.
 */
export function buildProcedureRecordHref(booking: {
  patientId: string;
  patientName: string;
  doctorId: string;
  date: string;
  type?: string | null;
  /**
   * The service the booking is actually for, when it has one. This is the real
   * procedure the patient is attending — "Chemical Peel — Glycolic 20%" — as
   * opposed to the booking category, which is only "Procedure".
   */
  serviceName?: string | null;
}): string {
  const params = new URLSearchParams({
    patientId: booking.patientId,
    patientName: booking.patientName,
    doctorId: booking.doctorId,
    date: booking.date,
    // Opening from a booking means "write this sitting up", so the link says
    // which step it wants. Without it the record wizard opens on the patient's
    // history, which is the right landing for someone arriving cold and the
    // wrong one for someone who came from the appointment itself.
    step: "record",
  });

  // The named service is the procedure. Falling back to the bare category
  // ("Procedure") would put that word in the record as the procedure's name,
  // which is worse than letting the record's own default stand.
  const procedureName = booking.serviceName?.trim();
  if (procedureName) {
    params.set("procedureName", procedureName);
  }

  return `/procedures/record?${params.toString()}`;
}

/**
 * Badge classes per nature, muted so they never outshout the status colour.
 *
 * Driven by CSS variables because Settings › Appearance lets a clinic choose
 * these three. Each nature carries its own ground, text and border variable
 * rather than one colour at varying opacity: this badge is deliberately the
 * palest of the three axes on a card — a 50-tint ground, not a 10% wash — and
 * that relationship has to survive whatever colour is chosen. The variables
 * default in `globals.css` to the sky/violet/amber tokens these strings used to
 * name, and carry their own dark values, which is why the `dark:` variants are
 * no longer written here.
 */
export function getVisitNatureBadgeClass(
  nature: AppointmentVisitNature,
): string {
  switch (nature) {
    case "Follow-up":
      return "border-[var(--cal-nature-follow-up-line)] bg-[var(--cal-nature-follow-up-bg)] text-[var(--cal-nature-follow-up-fg)]";
    case "Procedure":
      return "border-[var(--cal-nature-procedure-line)] bg-[var(--cal-nature-procedure-bg)] text-[var(--cal-nature-procedure-fg)]";
    default:
      return "border-[var(--cal-nature-new-line)] bg-[var(--cal-nature-new-bg)] text-[var(--cal-nature-new-fg)]";
  }
}

/** The nature's own colour, for an inline style or a legend swatch. */
export function getVisitNatureColorVar(nature: AppointmentVisitNature): string {
  switch (nature) {
    case "Follow-up":
      return "var(--cal-nature-follow-up)";
    case "Procedure":
      return "var(--cal-nature-procedure)";
    default:
      return "var(--cal-nature-new)";
  }
}
