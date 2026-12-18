"use client";

import { useCanOpenRoute } from "./RouteModal";

/**
 * Whether the signed-in user may open a patient's clinical records from a
 * booking screen.
 *
 * Reception books consultations and procedures, but writing them up — the EMR
 * and the procedure record, consumables, sign-offs — is clinical work. Their
 * role holds no `opd.consultation:emr` and no `procedure.workflow:*`
 * permission, so the router and the API already refuse both screens; what was
 * missing was the booking screens hiding the way in. They may hold
 * `opd.consultation:view`, which opens the same record read-only. The procedure record in particular
 * opens as a modal over the calendar, where no route guard runs at all, so a
 * receptionist could open a record, add consumables and only be refused on
 * save.
 *
 * Read from the same manifest rules the router enforces on these URLs, so the
 * buttons and the pages behind them cannot disagree about who may open them.
 */

/** Any consultation's EMR; the id does not change which rule matches. */
export const CONSULTATION_RECORD_PATH = "/opd/consultations/record/start";
/** The same record read-only — EMR or View EMR opens it. */
export const CONSULTATION_RECORD_VIEW_PATH = "/opd/consultations/record/view";
export const PROCEDURE_RECORD_PATH = "/procedures/record";

export function useClinicalRecordAccess() {
  return {
    /** May write the consultation (EMR). */
    canOpenConsultationRecord: useCanOpenRoute(CONSULTATION_RECORD_PATH),
    /** May read the consultation (EMR or View EMR). */
    canViewConsultationRecord: useCanOpenRoute(CONSULTATION_RECORD_VIEW_PATH),
    canOpenProcedureRecord: useCanOpenRoute(PROCEDURE_RECORD_PATH),
  };
}

/**
 * Where an EMR button takes this user: a checked-out visit's consultation is
 * final, so it opens read-only; anything else opens the consultation to start
 * or continue it — unless the user may only read it (View EMR).
 */
export function consultationRecordPath(
  appt: { id: string; status: string },
  canWrite: boolean,
): string {
  return !canWrite || appt.status === "Checked Out"
    ? `/opd/consultations/${appt.id}/view`
    : `/opd/consultations/${appt.id}/start`;
}
