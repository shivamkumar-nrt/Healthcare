/**
 * Moving a booking by dragging it onto an empty slot.
 *
 * The desk's most common change to a day is "put this patient with that doctor
 * at that time instead". Doing it through the popup is four controls and a save;
 * dragging the card onto the slot is the same edit expressed once.
 *
 * The rules that decide whether a drop is allowed live here rather than in the
 * component, because getting them wrong means silently moving the wrong booking
 * — and because a `dragover` handler has to answer them on every mouse move,
 * where an accidental fetch or a thrown error would be invisible.
 */

/** What a dragged card carries. Nothing but an id: the rest is looked up. */
export const APPOINTMENT_DRAG_MIME = "application/x-klinivate-appointment";

export interface AppointmentMoveTarget {
  doctorId: string;
  /** yyyy-MM-dd */
  dateKey: string;
  /** HH:mm */
  startTime: string;
  /**
   * The session the dropped-on cell belongs to — "OPD", "Procedure", and so on.
   *
   * Used to REFUSE a mismatched drop, not to convert the booking into whatever
   * it landed on. An OPD consultation stays an OPD consultation: it can move to
   * another doctor and another time, but only into an OPD session.
   *
   * Converting was tried and is wrong. A doctor whose Tuesday is Procedure
   * sessions turned a dropped OPD booking into a Procedure one, which is a
   * clinical reclassification nobody asked for — and the booking then dropped
   * straight out of the OPD calendar, so the desk watched a patient vanish.
   *
   * Optional because a lane built from bookings alone (a doctor whose schedule
   * this user cannot read) has no session to name; the drop is then allowed and
   * the server has the final word, as it did before any of this.
   */
  visitType?: string;
}

export interface DraggableAppointment {
  id: string;
  doctorId: string;
  date: string;
  time: string;
  status: string;
  /** The booking's own session type, to compare against where it is going. */
  type?: string;
}

/**
 * Bookings that cannot be moved.
 *
 * A cancelled or no-show visit is a record of something that did not happen and
 * a checked-out one is finished; the popup already locks their date, time and
 * doctor, so letting a drag do what the form refuses would be the calendar
 * disagreeing with itself.
 */
export function isAppointmentMovable(
  appointment: Pick<DraggableAppointment, "status">,
): boolean {
  return (
    appointment.status !== "Cancelled" &&
    appointment.status !== "Not Available" &&
    appointment.status !== "Checked Out"
  );
}

/**
 * Whether dropping this booking here would actually change anything.
 *
 * Dropping a card back where it came from is the ordinary way to abandon a drag,
 * and it must not spend a request or raise a toast saying the day was updated.
 */
export function isSameAppointmentSlot(
  appointment: Pick<DraggableAppointment, "doctorId" | "date" | "time">,
  target: AppointmentMoveTarget,
): boolean {
  return (
    appointment.doctorId === target.doctorId &&
    appointment.date === target.dateKey &&
    appointment.time === target.startTime
  );
}

/**
 * The sentence shown after a successful move.
 *
 * Names the doctor and the time because a drop can land a long way from where
 * the eye was — and because "Appointment updated" gives the desk nothing to
 * check the move against.
 */
export function describeAppointmentMove(input: {
  patientName: string;
  doctorName: string;
  timeLabel: string;
  movedDoctor: boolean;
}): string {
  return input.movedDoctor
    ? `${input.patientName} moved to ${input.doctorName}, ${input.timeLabel}`
    : `${input.patientName} moved to ${input.timeLabel}`;
}

/**
 * Whether this booking may land in the session that drew the target cell.
 *
 * An OPD booking belongs in an OPD session and a Procedure booking in a
 * Procedure one. The two are not interchangeable: the visit type decides what
 * the booking IS, which token series it takes, and which of the clinic's
 * screens it appears on. Moving a booking is a change of doctor and time, and
 * it must not quietly become a change of what the visit is for.
 *
 * True when the cell cannot say what session it came from — a lane built from
 * bookings alone, with no readable schedule behind it. The drag has no opinion
 * to enforce there, and the server still applies its own rules on arrival.
 */
export function canMoveIntoSession(
  appointment: Pick<DraggableAppointment, "type">,
  target: Pick<AppointmentMoveTarget, "visitType">,
): boolean {
  if (!target.visitType || !appointment.type) {
    return true;
  }
  return target.visitType === appointment.type;
}

/**
 * Why a drop was refused, for the desk that just tried it.
 *
 * Reached only if a mismatched drop is delivered anyway — the cell already
 * declines to accept one, so this is the backstop rather than the everyday
 * path. It names both types, because "not allowed" alone leaves the desk
 * guessing which half to change.
 */
export function describeRefusedMove(input: {
  patientName: string;
  visitType: string;
  targetVisitType: string;
}): string {
  return `${input.patientName} is a ${input.visitType} booking and cannot move into a ${input.targetVisitType} slot`;
}
