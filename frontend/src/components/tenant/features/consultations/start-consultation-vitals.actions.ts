import type {
  AppointmentQueueVitalsSummary,
  UpsertAppointmentVitalsPayload,
} from "@/services/appointments.service";
import type { SmartVitalsFormValues } from "./consultation-vitals.helpers";
import type { ConsultationVitalsRecord } from "./consultation-records";

function toNumber(value: string | number | null | undefined): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (!value) {
    return 0;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function buildVitalsPayload(
  values: SmartVitalsFormValues,
): UpsertAppointmentVitalsPayload {
  return {
    bp:
      values.systolic.trim() && values.diastolic.trim()
        ? `${values.systolic.trim()}/${values.diastolic.trim()}`
        : "",
    pulse: toNumber(values.pulse),
    temp: toNumber(values.temp),
    spo2: toNumber(values.spo2),
    weight: toNumber(values.weight),
    height: toNumber(values.height),
    respiratoryRate: toNumber(values.respiratoryRate),
    painScore: values.painScore,
    notes: values.notes.trim() || undefined,
  };
}

function hasEnteredVitalsMeasurements(values: SmartVitalsFormValues): boolean {
  return (
    values.systolic.trim().length > 0 ||
    values.diastolic.trim().length > 0 ||
    values.pulse.trim().length > 0 ||
    values.temp.trim().length > 0 ||
    values.spo2.trim().length > 0 ||
    values.respiratoryRate.trim().length > 0 ||
    values.weight.trim().length > 0 ||
    values.height.trim().length > 0 ||
    values.painScore > 0
  );
}

function hasImpossibleValidationIssues(values: SmartVitalsFormValues): boolean {
  const systolic = toNumber(values.systolic);
  const diastolic = toNumber(values.diastolic);
  const pulse = toNumber(values.pulse);
  const temp = toNumber(values.temp);
  const spo2 = toNumber(values.spo2);

  if (systolic > 0 && diastolic > 0 && systolic <= diastolic) {
    return true;
  }
  if (systolic > 300 || diastolic > 200) {
    return true;
  }
  if (pulse > 0 && pulse > 220) {
    return true;
  }
  if (temp > 0 && (temp > 110 || temp < 85)) {
    return true;
  }
  if (spo2 > 100) {
    return true;
  }

  return false;
}

function mapVitalsSummaryToConsultationVitals(
  vitals: AppointmentQueueVitalsSummary | null | undefined,
): ConsultationVitalsRecord | null {
  if (!vitals) {
    return null;
  }

  return {
    bp: vitals.bp,
    pulse: vitals.pulse,
    temp: vitals.temp,
    spo2: vitals.spo2,
    weight: vitals.weight,
    height: vitals.height,
    respiratoryRate: vitals.respiratoryRate,
    painScore: vitals.painScore,
    notes: vitals.notes || undefined,
    recordedBy: vitals.recordedBy || undefined,
    recordedAt: vitals.recordedAt,
  };
}

interface PersistVitalsDependencies {
  upsertAppointmentVitals: (
    appointmentId: string,
    payload: UpsertAppointmentVitalsPayload,
  ) => Promise<AppointmentQueueVitalsSummary>;
  updateAppointmentStatus?: (
    appointmentId: string,
    payload: {
      status:
        | "scheduled"
        | "checked_in"
        | "in_consultation"
        | "completed"
        | "cancelled"
        | "no_show";
    },
  ) => Promise<unknown>;
}

type AppointmentWorkflowStatus =
  | "scheduled"
  | "confirmed"
  | "checked_in"
  | "in_consultation"
  | "completed"
  | "cancelled"
  | "no_show";

interface PersistVitalsResult {
  ok: boolean;
  savedVitals: ConsultationVitalsRecord | null;
  payload: UpsertAppointmentVitalsPayload | null;
  error?: "validation" | "unpaid_start_required";
}

function normalizeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getCurrentStatusFromTransitionError(
  errorMessage: string,
): AppointmentWorkflowStatus | null {
  const match = errorMessage.match(
    /Appointment cannot transition from ([a-z_]+) to ([a-z_]+)\./i,
  );

  if (!match) {
    return null;
  }

  const status = match[1]?.toLowerCase() as AppointmentWorkflowStatus | undefined;
  if (
    status === "scheduled" ||
    status === "confirmed" ||
    status === "checked_in" ||
    status === "in_consultation" ||
    status === "completed" ||
    status === "cancelled" ||
    status === "no_show"
  ) {
    return status;
  }

  return null;
}

function isUnpaidConsultationGateError(errorMessage: string): boolean {
  const normalizedMessage = errorMessage.toLowerCase();
  return (
    normalizedMessage.includes("invoice") &&
    normalizedMessage.includes("paid or waived")
  );
}

export async function advanceConsultationToCompleted(
  appointmentId: string,
  dependencies: Pick<PersistVitalsDependencies, "updateAppointmentStatus">,
  currentStatus: AppointmentWorkflowStatus = "scheduled",
): Promise<Pick<PersistVitalsResult, "ok" | "error">> {
  if (!dependencies.updateAppointmentStatus) {
    throw new Error("updateAppointmentStatus dependency is required");
  }

  // `confirmed` is deliberately absent: it sits beside `scheduled` rather than
  // on the road to completion, and the API accepts confirmed -> checked_in
  // directly. It falls through to the index-0 default below, so the first move
  // attempted is check-in - exactly as it is for a scheduled appointment.
  const transitionPath: Array<
    "scheduled" | "checked_in" | "in_consultation" | "completed"
  > = ["scheduled", "checked_in", "in_consultation", "completed"];

  if (currentStatus === "cancelled" || currentStatus === "no_show") {
    throw new Error(
      `Appointment cannot be completed from ${currentStatus} status.`,
    );
  }

  const currentIndex = transitionPath.indexOf(
    currentStatus as (typeof transitionPath)[number],
  );
  const startIndex = currentIndex >= 0 ? currentIndex : 0;

  for (let index = startIndex + 1; index < transitionPath.length; index += 1) {
    const nextStatus = transitionPath[index];

    try {
      await dependencies.updateAppointmentStatus(appointmentId, {
        status: nextStatus,
      });
    } catch (error) {
      const errorMessage = normalizeErrorMessage(error);

      if (
        nextStatus === "in_consultation" &&
        isUnpaidConsultationGateError(errorMessage)
      ) {
        return {
          ok: false,
          error: "unpaid_start_required",
        };
      }

      const currentServerStatus = getCurrentStatusFromTransitionError(
        errorMessage,
      );

      if (currentServerStatus) {
        const currentServerIndex = transitionPath.indexOf(
          currentServerStatus as (typeof transitionPath)[number],
        );

        if (currentServerIndex >= index) {
          continue;
        }
      }

      throw error;
    }
  }

  return { ok: true };
}

export async function saveConsultationStartVitals(
  appointmentId: string,
  values: SmartVitalsFormValues,
  dependencies: PersistVitalsDependencies,
): Promise<PersistVitalsResult> {
  if (!hasEnteredVitalsMeasurements(values)) {
    return {
      ok: true,
      savedVitals: null,
      payload: null,
    };
  }

  if (hasImpossibleValidationIssues(values)) {
    return {
      ok: false,
      savedVitals: null,
      payload: null,
      error: "validation",
    };
  }

  const payload = buildVitalsPayload(values);
  const savedVitals = await dependencies.upsertAppointmentVitals(
    appointmentId,
    payload,
  );

  return {
    ok: true,
    savedVitals: mapVitalsSummaryToConsultationVitals(savedVitals),
    payload,
  };
}

export async function completeConsultationStartWithVitals(
  appointmentId: string,
  values: SmartVitalsFormValues,
  dependencies: PersistVitalsDependencies,
  currentStatus: AppointmentWorkflowStatus = "scheduled",
): Promise<PersistVitalsResult> {
  const vitalsResult = await saveConsultationStartVitals(
    appointmentId,
    values,
    dependencies,
  );

  if (!vitalsResult.ok) {
    return vitalsResult;
  }

  const completionResult = await advanceConsultationToCompleted(
    appointmentId,
    dependencies,
    currentStatus,
  );

  if (!completionResult.ok) {
    return {
      ...vitalsResult,
      ok: false,
      error: completionResult.error,
    };
  }

  return vitalsResult;
}
