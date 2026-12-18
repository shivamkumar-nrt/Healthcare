import type {
  AppointmentDetail,
  AppointmentDoctorMeta,
} from "@/services/appointments.service";
import type { ScheduleItem } from "@/services/schedules.service";
import type { AppointmentPaymentMethod } from "./AppointmentBookingForm.billing.helpers";

import type { QuickBookDoctorSchedule } from "./ScheduleCalendarQuickBookSidebar.helpers";

const DEFAULT_DOCTOR_COLOR = "var(--brand-primary)";

export function mapSchedulesToQuickBook(
  items: ScheduleItem[],
): QuickBookDoctorSchedule[] {
  return items.map((schedule) => ({
    doctorId: schedule.doctor.id,
    doctorName: schedule.doctor.fullName,
    department: schedule.department.name,
    departmentId: schedule.department.id,
    specialization: schedule.doctor.specialization ?? "",
    color: DEFAULT_DOCTOR_COLOR,
    branchId: schedule.branch.id,
    anchorDate: schedule.createdAt
      ? new Date(schedule.createdAt).toISOString().slice(0, 10)
      : null,
    sessions: schedule.sessions.map((session) => ({
      day: session.day,
      startTime: session.startTime,
      endTime: session.endTime,
      slotDuration: session.slotDuration,
      type: session.type,
      status: session.status,
      frequency: session.frequency,
      breaks: session.breaks,
    })),
  }));
}

export function mapAppointmentDoctorsToQuickBook(
  items: AppointmentDoctorMeta[],
  fallbackBranchId?: string,
): QuickBookDoctorSchedule[] {
  return items.map((doctor) => ({
    doctorId: doctor.id,
    doctorName: doctor.fullName,
    department: doctor.departmentName?.trim() || "Department",
    departmentId: doctor.departmentId ?? undefined,
    specialization: doctor.specialization ?? "",
    color: DEFAULT_DOCTOR_COLOR,
    branchId: doctor.branchId ?? fallbackBranchId,
    sessions: [],
  }));
}

export function ensureAppointmentDoctorSchedule(
  schedules: QuickBookDoctorSchedule[],
  appointment: Pick<
    AppointmentDetail,
    | "doctorId"
    | "doctorName"
    | "departmentId"
    | "departmentName"
    | "branchId"
    | "doctorSpecialization"
  >,
): QuickBookDoctorSchedule[] {
  const nextSchedules = [...schedules];
  const existingIndex = nextSchedules.findIndex(
    (schedule) =>
      schedule.doctorId === appointment.doctorId &&
      schedule.branchId === appointment.branchId,
  );

  const appointmentSchedule: QuickBookDoctorSchedule = {
    doctorId: appointment.doctorId,
    doctorName: appointment.doctorName,
    department: appointment.departmentName,
    departmentId: appointment.departmentId,
    specialization: appointment.doctorSpecialization ?? "",
    color: DEFAULT_DOCTOR_COLOR,
    branchId: appointment.branchId,
    sessions: [],
  };

  if (existingIndex === -1) {
    nextSchedules.push(appointmentSchedule);
    return nextSchedules;
  }

  nextSchedules[existingIndex] = {
    ...nextSchedules[existingIndex],
    ...appointmentSchedule,
  };
  return nextSchedules;
}

export function resolveAppointmentPageMetadata<TDoctorSchedules, TPatientItems>({
  doctorSchedulesResult,
  patientItemsResult,
}: {
  doctorSchedulesResult: PromiseSettledResult<TDoctorSchedules>;
  patientItemsResult: PromiseSettledResult<TPatientItems>;
}): {
  doctorSchedules: TDoctorSchedules | undefined;
  patientItems: TPatientItems | undefined;
  blockingError: unknown;
} {
  const doctorSchedules =
    doctorSchedulesResult.status === "fulfilled"
      ? doctorSchedulesResult.value
      : undefined;
  const patientItems =
    patientItemsResult.status === "fulfilled"
      ? patientItemsResult.value
      : undefined;

  return {
    doctorSchedules,
    patientItems,
    blockingError:
      doctorSchedulesResult.status === "rejected"
        ? doctorSchedulesResult.reason
        : null,
  };
}

export function resolveLoggedInDoctorId(params: {
  schedules: QuickBookDoctorSchedule[];
  userId?: string | null;
  roleName?: string | null;
}): string | undefined {
  const normalizedRoleName = params.roleName?.trim().toLowerCase() ?? "";

  if (!params.userId || !normalizedRoleName.includes("doctor")) {
    return undefined;
  }

  return params.schedules.find((schedule) => schedule.doctorId === params.userId)
    ?.doctorId;
}

export function isPermissionDeniedError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.toLowerCase().includes("permission denied")
  );
}

export function normalizeAppointmentTime(
  value: string | null | undefined,
): string {
  const trimmed = value?.trim() ?? "";
  const [hours = "", minutes = ""] = trimmed.split(":");
  if (!hours || !minutes) {
    return trimmed;
  }
  return `${hours.padStart(2, "0")}:${minutes.padStart(2, "0")}`;
}

export function normalizeAppointmentPaymentMethod(
  value: string | null | undefined,
): AppointmentPaymentMethod | undefined {
  const normalized = value?.trim().toLowerCase() ?? "";
  if (!normalized) {
    return undefined;
  }

  if (normalized.includes("cash")) {
    return "Cash";
  }
  if (normalized.includes("card")) {
    return "Card";
  }
  if (normalized.includes("upi") || normalized === "razorpay") {
    return "UPI";
  }
  if (normalized.includes("bank")) {
    return "Bank Transfer";
  }
  if (normalized.includes("insurance")) {
    return "Insurance";
  }

  return undefined;
}
