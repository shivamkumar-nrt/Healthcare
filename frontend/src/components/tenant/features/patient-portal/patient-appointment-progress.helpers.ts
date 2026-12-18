import { mapApiStatusToUiStatus } from "@/components/tenant/features/schedule/appointment-status.helpers";

/*
 * The patient sees an appointment exactly as the clinic's OPD board shows it:
 * the same status names, from the same mapping, so "Scheduled" at the desk is
 * "Scheduled" in the portal - never a portal-only word like "Upcoming".
 */

export type AppointmentProgressStep = {
  key: string;
  label: string;
};

type AppointmentProgressInput = {
  /** The portal grouping: Upcoming / Completed / Cancelled. */
  appointmentStatus: string;
  /** The clinic status: scheduled, confirmed, checked_in, ... */
  clinicStatus?: string | null;
  invoiceStatus?: string | null;
};

/** The OPD's own path through a visit, in order. */
const CLINIC_FLOW = [
  "scheduled",
  "confirmed",
  "checked_in",
  "in_consultation",
  "completed",
] as const;

const PROGRESS_STEPS: AppointmentProgressStep[] = CLINIC_FLOW.map((status) => {
  const label = mapApiStatusToUiStatus(status);
  return { key: status, label };
});

/** The status label the OPD board shows for this appointment. */
export function portalAppointmentStatusLabel(appointment: {
  status: string;
  clinicStatus?: string | null;
}): string {
  return appointment.clinicStatus
    ? mapApiStatusToUiStatus(appointment.clinicStatus)
    : appointment.status;
}

export function getAppointmentProgress(input: AppointmentProgressInput): {
  currentIndex: number;
  steps: AppointmentProgressStep[];
} {
  return {
    currentIndex: getTimelineIndex(input),
    steps: PROGRESS_STEPS,
  };
}

function getTimelineIndex(input: AppointmentProgressInput): number {
  const clinicStatus = input.clinicStatus?.trim().toLowerCase();
  if (clinicStatus) {
    if (clinicStatus === "cancelled" || clinicStatus === "no_show") {
      return -1;
    }
    const index = CLINIC_FLOW.indexOf(
      clinicStatus as (typeof CLINIC_FLOW)[number],
    );
    return index >= 0 ? index : 0;
  }
  // Older data without the clinic status: the portal grouping only.
  if (input.appointmentStatus === "Cancelled") return -1;
  if (input.appointmentStatus === "Completed") return CLINIC_FLOW.length - 1;
  return 0;
}
