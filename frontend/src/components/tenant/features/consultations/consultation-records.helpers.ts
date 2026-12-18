import {
  resolveAppointmentVisitNature,
  type AppointmentVisitNature,
} from "@/components/tenant/features/schedule/appointment-visit-nature.helpers";
import { displayRef } from "@/lib/display-ref";

export interface ConsultationVitalsRecord {
  bp: string;
  pulse: number;
  temp: number;
  spo2: number;
  weight: number;
  height: number;
  respiratoryRate?: number;
  painScore?: number;
  notes?: string;
  recordedBy?: string;
  recordedAt?: string;
}

export interface ConsultationRecord {
  id: string;
  displayId: string;
  tokenNo: string;
  patientId: string;
  patientCode: string;
  patientName: string;
  patientAge: number;
  patientGender: string;
  doctorId: string;
  doctorName: string;
  department: string;
  branch: string;
  /** Null only when the API did not send one. */
  branchId: string | null;
  type: string;
  mode: string;
  status: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  duration: string | null;
  chiefComplaint: string;
  vitals: ConsultationVitalsRecord | null;
  diagnosis: string[];
  prescriptions: number;
  labOrders: number;
  followUp: string | null;
  notes: string;
  fee: number;
  /** The invoice's status, or "No invoice" when none has been raised. */
  paymentStatus: string;
  appointmentId: string | null;
  /** The clinic status as the API sends it: scheduled, checked_in, ... */
  apiStatus: string;
  /** The visit type as the API sends it: OPD, Teleconsultation, ... */
  apiVisitType: string;
  patientPhone: string | null;
  doctorSpecialization: string | null;
  /** What was booked: the first service line, then any procedures. */
  services: string[];
  cancellationReason: string | null;
  /** Why the patient is here, from facts the booking holds. */
  visitNature: AppointmentVisitNature;
}

export interface AppointmentConsultationSourceLike {
  id: string;
  tokenNumber: string | null;
  patientId: string;
  patientNumber: string;
  patientName: string;
  patientAge: number | null;
  patientGender: string | null;
  doctorId: string;
  doctorName: string;
  departmentName: string;
  branchId?: string | null;
  branchName: string;
  visitType: string;
  status: string;
  appointmentDate: string;
  startTime: string | null;
  endTime: string | null;
  reason: string | null;
  notes: string | null;
  vitalsSummary: {
    bp: string;
    pulse: number;
    temp: number;
    spo2: number;
    weight: number;
    height: number;
    respiratoryRate?: number;
    painScore?: number;
    notes?: string | null;
    recordedBy?: string | null;
    recordedAt: string;
  } | null;
  prescriptionCount?: number;
  fee?: number | null;
  paymentStatus?: string | null;
  patientPhone?: string | null;
  doctorSpecialization?: string | null;
  primaryService?: { name: string } | null;
  procedures?: string[] | null;
  cancellationReason?: string | null;
  seriesIndex?: number | null;
}

function formatTime(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  if (/[AP]M$/i.test(value)) {
    return value;
  }

  const [hoursValue, minutesValue] = value.split(":");
  const hours = Number(hoursValue);
  const minutes = Number(minutesValue);

  if (
    Number.isNaN(hours) ||
    Number.isNaN(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return value;
  }

  const normalizedHours = hours % 12 || 12;
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${String(normalizedHours).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

function toMinutes(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }

  const [hoursValue, minutesValue] = value.split(":");
  const hours = Number(hoursValue);
  const minutes = Number(minutesValue);
  if (
    Number.isNaN(hours) ||
    Number.isNaN(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }

  return hours * 60 + minutes;
}

function formatDuration(
  startTime: string | null | undefined,
  endTime: string | null | undefined,
): string | null {
  const startMinutes = toMinutes(startTime);
  const endMinutes = toMinutes(endTime);
  if (
    startMinutes === null ||
    endMinutes === null ||
    endMinutes < startMinutes
  ) {
    return null;
  }

  const duration = endMinutes - startMinutes;
  return duration > 0 ? `${duration} min` : null;
}

function formatGender(value: string | null | undefined): string {
  if (!value) {
    return "Unknown";
  }

  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return "Unknown";
  }

  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function mapStatus(value: string): string {
  switch (value) {
    case "scheduled":
      return "Waiting";
    case "checked_in":
      return "Checked-In";
    case "in_consultation":
      return "In-Progress";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "no_show":
      return "No-Show";
    default:
      return "Waiting";
  }
}

function mapType(input: AppointmentConsultationSourceLike): string {
  const text = `${input.reason ?? ""} ${input.notes ?? ""}`.toLowerCase();
  if (text.includes("follow-up") || text.includes("follow up")) {
    return "Follow-up";
  }
  if (text.includes("walk-in") || text.includes("walk in")) {
    return "Walk-in";
  }
  if (text.includes("emergency") || text.includes("urgent")) {
    return "Emergency";
  }
  return "New Visit";
}

function mapMode(visitType: string): string {
  return visitType === "Teleconsultation" ? "Video" : "In-Person";
}

function bookedServices(input: AppointmentConsultationSourceLike): string[] {
  const names = [input.primaryService?.name, ...(input.procedures ?? [])]
    .map((name) => name?.trim())
    .filter((name): name is string => Boolean(name));
  return [...new Set(names)];
}

/** The "<type> booking" label online bookings put in `reason`. */
const ONLINE_BOOKING_REASON = /^.+ booking$/i;

/**
 * A visit's reason as its chief complaint: the "<type> booking" label online
 * bookings put there is not a complaint. The booking note itself lives in the
 * notes (Comments), a separate note (27-10-2026). Kept in step with the API's
 * `appointmentChiefComplaint`.
 */
export function appointmentChiefComplaint(appointment: {
  reason?: string | null;
}): string {
  const reason = appointment.reason?.trim() ?? "";
  return reason && !ONLINE_BOOKING_REASON.test(reason) ? reason : "";
}

export function mapAppointmentToConsultation(
  appointment: AppointmentConsultationSourceLike,
): ConsultationRecord {
  const resolvedFee =
    typeof appointment.fee === "number" && Number.isFinite(appointment.fee)
      ? appointment.fee
      : 0;

  return {
    id: appointment.id,
    displayId: displayRef(appointment.tokenNumber, appointment.id) ?? "—",
    tokenNo: appointment.tokenNumber || "—",
    patientId: appointment.patientId,
    patientCode: appointment.patientNumber,
    patientName: appointment.patientName,
    patientAge: appointment.patientAge ?? 0,
    patientGender: formatGender(appointment.patientGender),
    doctorId: appointment.doctorId,
    doctorName: appointment.doctorName,
    department: appointment.departmentName,
    branch: appointment.branchName,
    branchId: appointment.branchId ?? null,
    type: mapType(appointment),
    mode: mapMode(appointment.visitType),
    status: mapStatus(appointment.status),
    date: appointment.appointmentDate,
    startTime: formatTime(appointment.startTime),
    endTime: formatTime(appointment.endTime),
    duration: formatDuration(appointment.startTime, appointment.endTime),
    chiefComplaint: appointmentChiefComplaint(appointment),
    vitals: appointment.vitalsSummary
      ? {
          bp: appointment.vitalsSummary.bp,
          pulse: appointment.vitalsSummary.pulse,
          temp: appointment.vitalsSummary.temp,
          spo2: appointment.vitalsSummary.spo2,
          weight: appointment.vitalsSummary.weight,
          height: appointment.vitalsSummary.height,
          respiratoryRate: appointment.vitalsSummary.respiratoryRate,
          painScore: appointment.vitalsSummary.painScore,
          notes: appointment.vitalsSummary.notes || undefined,
          recordedBy: appointment.vitalsSummary.recordedBy || undefined,
          recordedAt: appointment.vitalsSummary.recordedAt,
        }
      : null,
    diagnosis: [],
    prescriptions: appointment.prescriptionCount ?? 0,
    labOrders: 0,
    followUp: null,
    notes: appointment.notes || "",
    fee: resolvedFee,
    // Only what the invoice says. A cancelled visit is not "Refunded" and an
    // unbilled one is not "Pending" unless an invoice says so.
    paymentStatus: appointment.paymentStatus || "No invoice",
    appointmentId: appointment.id,
    apiStatus: appointment.status,
    apiVisitType: appointment.visitType,
    patientPhone: appointment.patientPhone ?? null,
    doctorSpecialization: appointment.doctorSpecialization ?? null,
    services: bookedServices(appointment),
    cancellationReason: appointment.cancellationReason ?? null,
    visitNature: resolveAppointmentVisitNature({
      type: appointment.visitType,
      seriesIndex: appointment.seriesIndex,
      reason: appointment.reason,
      notes: appointment.notes,
    }),
  };
}
