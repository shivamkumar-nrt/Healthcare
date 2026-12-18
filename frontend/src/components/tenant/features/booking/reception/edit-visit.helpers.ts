import type {
  ReceptionVisitPayload,
  VisitEditServiceLine,
  VisitEditState,
} from "../../../../../services/booking.service";
import {
  AESTHETIC_CONSULTATION_SYSTEM_KEY,
  type BookingServiceDraft,
  type PanelState,
  type ReceptionSlot,
  type TimingMode,
} from "./reception-booking.helpers";

/**
 * Opening the reception wizard on a booked visit ("Full edit" on the
 * appointment popup), and the rules that only exist because the booking
 * already exists.
 *
 * Kept apart from the wizard so they can be tested on their own: what the
 * panels are seeded with, which of the booking's own slots must not read as
 * taken by itself, and what a save sends.
 */

export interface EditVisitSeed {
  includeConsult: boolean;
  includeProcedure: boolean;
  consult: Partial<PanelState> | null;
  procedure: Partial<PanelState> | null;
  timingMode: TimingMode;
  /**
   * A package sitting is edited where it was booked — the procedure calendar
   * — because changing it here would mean re-consuming the package. Its block
   * is sent back unchanged so saving the consultation does not cancel it.
   */
  lockedProcedure: NonNullable<ReceptionVisitPayload["procedure"]> | null;
}

/** A saved service line as one of the wizard's drafts. */
export function toServiceDraft(
  line: VisitEditServiceLine,
  index: number,
  colorFor: (line: VisitEditServiceLine) => string,
  prefix: string,
): BookingServiceDraft {
  return {
    key: `${prefix}-${index}-${line.procedureCatalogId ?? line.name}`,
    kind: line.procedureCatalogId ? "procedure" : "service",
    id: line.procedureCatalogId ?? line.name,
    name: line.name,
    price: line.unitPrice,
    color: colorFor(line),
  };
}

/**
 * The wizard's state for a booked visit. Each panel is seeded in one patch that
 * carries its `selectedTime`, because the reducer clears the chosen slot when
 * the doctor, room, date or duration change on their own.
 */
export function buildEditVisitSeed(
  visit: VisitEditState,
  colorFor: (line: VisitEditServiceLine) => string,
): EditVisitSeed {
  const consult = visit.consult
    ? {
        branchId: visit.consult.branchId,
        doctorId: visit.consult.doctorId,
        departmentId: visit.consult.departmentId,
        date: visit.consult.appointmentDate,
        duration: visit.consult.durationMinutes,
        // A booking made online (public page, patient portal) carries no
        // consult type. Empty, not undefined: the patch would otherwise write
        // undefined over the panel's string and crash the type picker.
        consultType: visit.consult.consultType ?? "",
        services: visit.consult.services.map((line, index) =>
          toServiceDraft(line, index, colorFor, "consult"),
        ),
        selectedTime: visit.consult.startTime,
      }
    : null;

  const sitting = visit.procedure;
  const isPackage = sitting?.kind === "package-sitting";
  const procedure =
    sitting && !isPackage
      ? {
          branchId: sitting.branchId,
          source: "new" as const,
          consultantId: sitting.consultantId ?? "",
          therapistId: sitting.therapistId ?? "",
          therapistFeeType: sitting.therapistFeeType ?? "",
          date: sitting.scheduledDate,
          duration: sitting.durationMinutes,
          // The first procedure line *is* the session's procedure; it keeps
          // the default-service marker so the panel asks for a consultant.
          services: [
            {
              ...toServiceDraft(
                {
                  procedureCatalogId: sitting.procedureId,
                  name: sitting.procedureName,
                  quantity: 1,
                  unitPrice: sitting.price,
                  source: "procedure",
                },
                0,
                colorFor,
                "procedure",
              ),
              systemKey: sitting.isAestheticConsultation
                ? AESTHETIC_CONSULTATION_SYSTEM_KEY
                : null,
            },
            ...sitting.services.map((line, index) =>
              toServiceDraft(line, index + 1, colorFor, "procedure"),
            ),
          ],
          selectedTime: sitting.scheduledTime,
        }
      : null;

  const lockedProcedure =
    sitting && isPackage
      ? {
          kind: "package-sitting" as const,
          branchId: sitting.branchId,
          therapistId: sitting.therapistId ?? undefined,
          consultantId: sitting.consultantId ?? undefined,
          therapistFeeType: sitting.therapistFeeType ?? undefined,
          procedureId: sitting.procedureId,
          scheduledDate: sitting.scheduledDate,
          scheduledTime: sitting.scheduledTime,
          durationMinutes: sitting.durationMinutes,
          services: sitting.services.map((line) =>
            line.procedureCatalogId
              ? {
                  procedureCatalogId: line.procedureCatalogId,
                  quantity: line.quantity,
                  unitPrice: line.unitPrice,
                }
              : {
                  name: line.name,
                  quantity: line.quantity,
                  unitPrice: line.unitPrice,
                },
          ),
        }
      : null;

  return {
    includeConsult: Boolean(consult),
    includeProcedure: Boolean(procedure),
    consult,
    procedure,
    timingMode: visit.timingMode === "parallel" ? "parallel" : "sequential",
    lockedProcedure,
  };
}

function toMinutes(value: string): number {
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  return (hours || 0) * 60 + (minutes || 0);
}

/**
 * The booking's own slots, freed.
 *
 * Availability counts every booking, including the one being edited, so its
 * current time read as taken — by itself — and could not be kept. Only the
 * slots it actually holds are freed, and only on its own day, doctor or room;
 * the server ignores the booking itself when it checks, so this is not a way
 * round a real clash.
 */
export function freeOwnSlots(
  slots: ReceptionSlot[] | null,
  own: { date: string; start: string; durationMinutes: number } | null,
  panel: { date: string },
): ReceptionSlot[] | null {
  if (!slots || !own || own.date !== panel.date) {
    return slots;
  }
  const from = toMinutes(own.start);
  const to = from + Math.max(own.durationMinutes, 1);
  return slots.map((slot) => {
    const at = toMinutes(slot.startTime);
    return at >= from && at < to && !slot.isAvailable
      ? { ...slot, isAvailable: true, blockedReason: null }
      : slot;
  });
}

/**
 * Whether a save removes a half that was booked — which cancels it, and so
 * needs a reason.
 */
export function droppedHalves(
  visit: VisitEditState,
  include: { consult: boolean; procedure: boolean },
): { consult: boolean; procedure: boolean } {
  const consultLive =
    Boolean(visit.consult) &&
    !["cancelled", "no_show", "completed"].includes(
      visit.consult?.status ?? "",
    );
  return {
    consult: consultLive && !include.consult,
    procedure: Boolean(visit.procedure) && !include.procedure,
  };
}
