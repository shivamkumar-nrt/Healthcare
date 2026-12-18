import { z } from "zod";
import type {
  AppointmentLinkedProcedure,
  UpsertAppointmentProceduresPayload,
} from "@/services/appointments.service";

export const CONSULTATION_PROCEDURE_STATUSES = [
  "Scheduled",
  "Pre-Op",
  "Engaged",
  "Cancelled",
  "Not Available",
  "Checked Out",
] as const;

export const CONSULTATION_PROCEDURE_ANESTHESIA_TYPES = [
  "None",
  "Local",
  "General",
  "Spinal",
  "Sedation",
] as const;

export interface ConsultationProcedureDraft {
  draftId: string;
  procedureBookingId?: string | null;
  packageItemIndex?: number | null;
  scheduledCaseId?: string;
  bookingType?: "catalog" | "package" | null;
  packageId?: string | null;
  packageName?: string | null;
  isDeferredBooking?: boolean;
  procedureId: string;
  procedureName?: string;
  procedureCode?: string;
  departmentName?: string | null;
  doctorId: string;
  doctorName?: string;
  branchId: string;
  branchName?: string;
  roomId?: string;
  roomLabel?: string | null;
  scheduledDate: string;
  scheduledTime: string;
  consentStatus: string;
  status: (typeof CONSULTATION_PROCEDURE_STATUSES)[number];
  anesthesiaType: (typeof CONSULTATION_PROCEDURE_ANESTHESIA_TYPES)[number];
  anesthesiologist: string;
  specialInstructions: string;
  createdAt?: string;
  updatedAt?: string;
}

export const consultationProcedureFormSchema = z.object({
  scheduledCaseId: z.string().uuid().optional(),
  procedureId: z.string().uuid("Procedure is required"),
  doctorId: z.string().uuid("Doctor is required"),
  branchId: z.string().uuid("Branch is required"),
  roomId: z.string().uuid().optional(),
  scheduledDate: z.string().min(1, "Date is required"),
  scheduledTime: z.string().min(1, "Time is required"),
  consentStatus: z.string().trim().min(1, "Consent status is required"),
  status: z.enum(CONSULTATION_PROCEDURE_STATUSES),
  anesthesiaType: z.enum(CONSULTATION_PROCEDURE_ANESTHESIA_TYPES),
  anesthesiologist: z.string().trim().optional().default(""),
  specialInstructions: z.string().trim().optional().default(""),
});

export type ConsultationProcedureFormValues = z.input<
  typeof consultationProcedureFormSchema
>;

export function createEmptyConsultationProcedureDraft(input: {
  doctorId: string;
  doctorName?: string;
  branchId: string;
  branchName?: string;
  scheduledDate?: string;
}): ConsultationProcedureDraft {
  return {
    draftId: `procedure-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    procedureId: "",
    doctorId: input.doctorId,
    doctorName: input.doctorName,
    branchId: input.branchId,
    branchName: input.branchName,
    scheduledDate: input.scheduledDate ?? "",
    scheduledTime: "",
    consentStatus: "Pending",
    status: "Scheduled",
    anesthesiaType: "None",
    anesthesiologist: "",
    specialInstructions: "",
  };
}

export function mapLinkedProcedureToDraft(
  item: AppointmentLinkedProcedure,
): ConsultationProcedureDraft {
  const draftId =
    item.scheduledCaseId ??
    (item.procedureBookingId && item.packageItemIndex
      ? `${item.procedureBookingId}-${item.packageItemIndex}`
      : item.procedureBookingId) ??
    item.procedureId ??
    item.packageId ??
    `procedure-${item.sourceAppointmentId ?? "pending"}`;
  const displayName =
    item.bookingType === "package" && !item.procedureId && item.packageName
      ? item.packageName
      : item.procedureName;

  return {
    draftId,
    procedureBookingId: item.procedureBookingId ?? null,
    packageItemIndex: item.packageItemIndex ?? null,
    scheduledCaseId: item.scheduledCaseId ?? undefined,
    bookingType: item.bookingType ?? null,
    packageId: item.packageId ?? null,
    packageName: item.packageName ?? null,
    isDeferredBooking: item.isDeferredBooking ?? false,
    procedureId: item.procedureId ?? "",
    procedureName: displayName,
    procedureCode: item.procedureCode,
    departmentName: item.departmentName,
    doctorId: item.doctorId,
    doctorName: item.doctorName,
    branchId: item.branchId,
    branchName: item.branchName,
    roomId: item.roomId ?? undefined,
    roomLabel: item.roomLabel,
    scheduledDate: item.isDeferredBooking ? "" : item.scheduledDate,
    scheduledTime: item.isDeferredBooking ? "" : item.scheduledTime,
    consentStatus: item.consentStatus,
    status: item.status,
    anesthesiaType: item.anesthesiaType,
    anesthesiologist: item.anesthesiologist ?? "",
    specialInstructions: item.specialInstructions ?? "",
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export function buildAppointmentProcedureSyncPayload(
  items: ConsultationProcedureDraft[],
): UpsertAppointmentProceduresPayload {
  return {
    items: items
      .filter((item) => item.procedureId)
      .map((item) => ({
        scheduledCaseId: item.scheduledCaseId,
        ...(item.procedureBookingId
          ? { procedureBookingId: item.procedureBookingId }
          : {}),
        ...(item.packageItemIndex
          ? { packageItemIndex: item.packageItemIndex }
          : {}),
        procedureId: item.procedureId,
        doctorId: item.doctorId,
        branchId: item.branchId,
        roomId: item.roomId,
        roomLabel: item.roomLabel ?? undefined,
        scheduledDate: item.scheduledDate,
        scheduledTime: item.scheduledTime,
        consentStatus: item.consentStatus.trim(),
        status: item.status,
        anesthesiaType: item.anesthesiaType,
        anesthesiologist: item.anesthesiologist.trim() || undefined,
        specialInstructions: item.specialInstructions.trim() || undefined,
      })),
  };
}

// Expands a package (or custom package) into one ConsultationProcedureDraft per
// procedure, all sharing the same scheduling fields. Each draft is a real
// catalog procedure that the appointment-procedures upsert will create as its
// own ProcedureScheduledCase (the upsert has no package concept — the
// packageId/packageName are client-side grouping only).
export function buildExpandedPackageDrafts(input: {
  packageId: string;
  packageName: string;
  departmentName?: string | null;
  procedures: Array<{ procedureId: string; name?: string; code?: string }>;
  doctorId: string;
  doctorName?: string;
  branchId: string;
  branchName?: string;
  roomId?: string;
  roomLabel?: string | null;
  scheduledDate: string;
  scheduledTime: string;
  consentStatus: string;
  status: ConsultationProcedureDraft["status"];
  anesthesiaType: ConsultationProcedureDraft["anesthesiaType"];
  anesthesiologist?: string;
  specialInstructions?: string;
}): ConsultationProcedureDraft[] {
  return input.procedures
    .filter((procedure) => procedure.procedureId)
    .map((procedure, index) => ({
      ...createEmptyConsultationProcedureDraft({
        doctorId: input.doctorId,
        doctorName: input.doctorName,
        branchId: input.branchId,
        branchName: input.branchName,
        scheduledDate: input.scheduledDate,
      }),
      bookingType: "package",
      packageId: input.packageId,
      packageName: input.packageName,
      packageItemIndex: index + 1,
      procedureId: procedure.procedureId,
      procedureName: procedure.name,
      procedureCode: procedure.code,
      departmentName: input.departmentName ?? null,
      roomId: input.roomId,
      roomLabel: input.roomLabel ?? null,
      scheduledTime: input.scheduledTime,
      consentStatus: input.consentStatus,
      status: input.status,
      anesthesiaType: input.anesthesiaType,
      anesthesiologist: input.anesthesiologist ?? "",
      specialInstructions: input.specialInstructions ?? "",
    }));
}

export function canEditConsultationProcedure(
  item: Pick<ConsultationProcedureDraft, "status" | "isDeferredBooking">,
) {
  return (
    item.status !== "Checked Out" &&
    item.status !== "Cancelled" &&
    item.status !== "Not Available"
  );
}

export function getProceduresMissingSchedule(
  items: ConsultationProcedureDraft[],
): ConsultationProcedureDraft[] {
  return items.filter((item) => {
    if (!item.procedureId) {
      return false;
    }

    return !item.scheduledDate.trim() || !item.scheduledTime.trim();
  });
}
