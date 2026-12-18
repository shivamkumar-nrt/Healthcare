import { appointmentsService } from "@/services/appointments.service";

/**
 * Where "EMR" takes you for a given patient.
 *
 * A consultation is the medical record in this product — the EMR button opens
 * the patient's most recent one to write into. Cancelled and no-show visits are
 * not candidates: there is nothing to write on a visit that did not happen, and
 * landing on one reads as the wrong patient's notes.
 *
 * The patient quick sidebar has worked this way for a while; the procedure
 * calendar's sitting popup now offers the same button, so the rule lives here
 * rather than being copied into a second screen and drifting.
 */

/** A visit that can still be written up. */
export function isEmrConsultationCandidate(status: string): boolean {
  const normalizedStatus = status.toLowerCase().replace(/-/g, "_");
  return normalizedStatus !== "cancelled" && normalizedStatus !== "no_show";
}

/** The route that opens a consultation for writing. */
export function buildConsultationEmrHref(consultationId: string): string {
  return `/opd/consultations/${consultationId}/start`;
}

/**
 * The patient's latest consultation worth opening, or null when they have none.
 *
 * Null is a real answer rather than an error: a patient booked only for a
 * procedure may never have had a consultation, and the caller is expected to
 * disable its EMR button rather than offer one that goes nowhere.
 */
export async function findLatestEmrConsultationId(
  patientId: string | null | undefined,
): Promise<string | null> {
  if (!patientId) {
    return null;
  }

  try {
    const response = await appointmentsService.getConsultationsList(
      { patientId },
      { page: 1, pageSize: 10 },
      { field: "appointmentDate", direction: "DESC" },
    );

    return (
      response.data.find((item) => isEmrConsultationCandidate(item.status))
        ?.id ?? null
    );
  } catch {
    /*
     * Swallowed on purpose. This runs to decide whether one button is
     * available; a failed lookup should leave that button disabled, not put an
     * error toast over a dialog the user opened to do something else.
     */
    return null;
  }
}
