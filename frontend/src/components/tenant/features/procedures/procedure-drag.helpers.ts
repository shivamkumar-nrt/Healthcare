/**
 * Moving a sitting by dragging its card onto an empty slot.
 *
 * The same edit the OPD calendar already allows, expressed the same way: the
 * desk's most common change to a procedure day is "put this patient in that
 * room at that time instead", and doing it through the booking dialog is four
 * controls and a save.
 *
 * Deliberately a sibling of `schedule/appointment-drag.helpers.ts` rather than a
 * generic shared one. The two grids answer "where did this land" with different
 * questions — OPD asks which doctor owns the column, this asks which room — and
 * the statuses that forbid a move are different words from different enums.
 * Folding them together would mean a target type that is half-empty on each
 * side; when a third calendar wants dragging, that is the time to generalise.
 *
 * The rules live here rather than in the component because a `dragover` handler
 * answers them on every mouse move, where a thrown error would be invisible.
 */

/** What a dragged card carries. Nothing but an id: the rest is looked up. */
export const PROCEDURE_DRAG_MIME = "application/x-klinivate-procedure";

export interface ProcedureMoveTarget {
  /**
   * The room column dropped on. `null` is the "Unassigned Room" lane, which is
   * a real place to put a sitting — it is where one with no room booked sits.
   * Absent on a person's column (02-11-2026): the room is left as it is.
   */
  roomId?: string | null;
  /**
   * The person whose column it was dropped on. A sitting only moves within
   * its own people's columns; changing who does it is the booking's job.
   */
  staffId?: string | null;
  /** yyyy-MM-dd */
  dateKey: string;
  /** HH:mm */
  startTime: string;
}

export interface DraggableProcedureCase {
  id: string;
  /**
   * `unknown`, not `string | null`, because that is what the generated API
   * types give: the nullable column comes through as `Record<string, never>`
   * and a case read from the wire would not satisfy a narrower type. Read it
   * with `readRoomId` rather than trusting the declaration — the rest of the
   * procedure calendar reads it the same way, through `getProcedureText`.
   */
  roomId?: unknown;
  scheduledDate: string;
  scheduledTime: string;
  status: string;
}

/** The room a case is actually in, or null for one with no room booked. */
export function readRoomId(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/**
 * Sittings that cannot be moved.
 *
 * A checked-out one is a record of something that happened, and a cancelled or
 * not-available one of something that did not; moving any of them would rewrite
 * the log. The backend refuses them in `rescheduleScheduledCase`, so a card that
 * cannot be dropped must not be draggable either — offering a drag the server
 * will reject is the calendar disagreeing with itself.
 */
export function isProcedureMovable(
  item: Pick<DraggableProcedureCase, "status">,
): boolean {
  return (
    item.status !== "Checked Out" &&
    item.status !== "Cancelled" &&
    item.status !== "Not Available"
  );
}

/**
 * Whether dropping this sitting here would actually change anything.
 *
 * Dropping a card back where it came from is the ordinary way to abandon a
 * drag, and it must not spend a request or raise a toast saying the day moved.
 *
 * Times are compared on `HH:mm` alone: a case stored as `15:30:00` is in the
 * same slot as one the grid offers as `15:30`, and a seconds field that only
 * ever holds zero would otherwise make every drop look like a change.
 */
export function isSameProcedureSlot(
  item: Pick<
    DraggableProcedureCase,
    "roomId" | "scheduledDate" | "scheduledTime"
  >,
  target: ProcedureMoveTarget,
): boolean {
  return (
    (target.roomId === undefined ||
      readRoomId(item.roomId) === target.roomId) &&
    item.scheduledDate === target.dateKey &&
    toClockTime(item.scheduledTime) === toClockTime(target.startTime)
  );
}

/**
 * Whether a sitting may be dropped on this person's column: only their own,
 * its performer's or (for an Aesthetic Consultation) its consultant's.
 */
export function canMoveToStaffLane(
  item: { doctorId?: unknown; consultantId?: unknown },
  staffId: string | null | undefined,
): boolean {
  if (!staffId) return true;
  return item.doctorId === staffId || item.consultantId === staffId;
}

/** `HH:mm`, dropping any seconds the API included. */
function toClockTime(value: string): string {
  return value.trim().slice(0, 5);
}

/**
 * The sentence shown after a successful move.
 *
 * Names the room and the time because a drop can land a long way from where the
 * eye was, and because "Booking updated" gives the desk nothing to check the
 * move against.
 */
export function describeProcedureMove(input: {
  patientName: string;
  roomLabel: string | null;
  timeLabel: string;
  movedRoom: boolean;
}): string {
  return input.movedRoom && input.roomLabel
    ? `${input.patientName} moved to ${input.roomLabel}, ${input.timeLabel}`
    : `${input.patientName} moved to ${input.timeLabel}`;
}
