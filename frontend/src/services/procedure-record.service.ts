"use client";

import { clientApi } from "@/lib/client-api";
import type {
  ProcedureOwnBill,
  ProcedurePackageBilling,
} from "@/services/procedure-workflow.service";

export type ProcedureDoctorDecision = "approved" | "not_required";

export interface ProcedureConsumable {
  productName: string;
  qty: number;
  batchNo: string | null;
  expiry: string | null;
  openedById: string | null;
  verifiedById: string | null;
  consumableId: string | null;
  unitCost: number | null;
}

export interface ProcedureEquipmentUse {
  equipmentId: string;
  label: string;
}

export interface ProcedureSignOff {
  userId: string;
  at: string;
}

export interface ProcedureDoctorSignOff extends ProcedureSignOff {
  decision: ProcedureDoctorDecision;
}

export interface ProcedureRecord {
  id: string;
  patientId: string;
  procedureScheduledCaseId: string | null;
  /** The branch the sitting was performed at, named when listed. */
  branchId?: string | null;
  branchName?: string | null;
  recordDate: string;
  procedureCategory: string;
  diagnosis: string[];
  areaTreated: string[];
  // Aesthetic consultation — see the matching columns on ProcedureRecord.
  concernZones: string[];
  patientExpectation: string | null;
  treatmentsTried: string | null;
  timelineDriver: string | null;
  fitzpatrickType: string | null;
  glogauType: string | null;
  attachedReports: string | null;
  areaFindings: string | null;
  /** Absent key = unanswered; it is not the same as an answered "No". */
  screeningFlags: Record<string, boolean>;
  preNotes: string | null;
  preFlags: Record<string, boolean>;
  procedureDetails: Record<string, unknown>;
  immediateResponse: Record<string, unknown>;
  postNotes: string | null;
  postFlags: Record<string, boolean>;
  followUpPlan: string | null;
  consumables: ProcedureConsumable[];
  equipmentUsed: ProcedureEquipmentUse[];
  status: "draft" | "locked";
  signOffs: {
    therapist?: ProcedureSignOff;
    floorManager?: ProcedureSignOff;
    doctor?: ProcedureDoctorSignOff;
  };
  lockedAt: string | null;
  amendments: { userId: string; at: string; summary: string }[];
}

/** One billable line on the booked sitting. */
export interface ProcedureBookingServiceLine {
  name: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

/** The booked sitting a record is written for, with what it costs. */
export interface ProcedureRecordBookingContext {
  scheduledCaseId: string;
  appointmentId: string | null;
  /**
   * The appointment whose bill this sitting is charged on: its own, else the
   * consultation booked with it in the same visit.
   */
  billingAppointmentId: string | null;
  /** A pre-paid package sitting: the procedure itself is not charged again. */
  includedInPackage: boolean;
  /** The package the sitting was taken from, with its bill and balance. */
  packageBilling: ProcedurePackageBilling | null;
  /** Its own bill, when booked without a consultation (no visit bill). */
  ownBill: ProcedureOwnBill | null;

  branchId: string | null;
  branchName: string | null;
  date: string;
  time: string;
  status: string;
  services: ProcedureBookingServiceLine[];
  total: number;
}

/** What the sitting was booked as, for the read-only detail screen. */
export interface ProcedureCaseSitting {
  id: string;
  patientId: string;
  procedureId: string;
  procedureName: string;
  procedureCode: string;
  procedureCategory: string;
  departmentName: string;
  branchId: string;
  branchName: string;
  roomLabel: string | null;
  scheduledDate: string;
  scheduledTime: string;
  status: string;
  consentStatus: string;
  anesthesiaType: string;
  anesthesiologist: string | null;
  specialInstructions: string | null;
  estimatedDurationMinutes: number;
  bookedProviderId: string;
  bookedProviderName: string;
  consultingDoctorId: string | null;
  consultingDoctorName: string | null;
  consultationAppointmentId: string | null;
  packageName: string | null;
  packageItemIndex: number | null;
  totalCost: number;
  procedureBaseCost: number;
  additionalServices: { name: string; quantity: number; amount: number }[];
  procedureNotes: string | null;
  complications: string | null;
  outcome: string | null;
  postOpNotes: string | null;
  actualDurationMinutes: number | null;
  bookedAt: string | null;
}

export interface ProcedureCasePatient {
  id: string;
  fullName: string;
  patientNumber: string;
  phone: string | null;
  gender: string | null;
  age: number | null;
  allergies: string[];
}

/** The record as the detail screen reads it (people already resolved to ids). */
export type ProcedureCaseRecord = Omit<
  ProcedureRecord,
  "patientId" | "procedureScheduledCaseId"
> & {
  treatingDoctorId: string | null;
  performedByStaffId: string | null;
  assistedByStaffId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export interface ProcedureCaseTimelineEntry {
  status: string;
  at: string;
  byUserId: string | null;
  source: "booking" | "status" | "record";
}

export interface ProcedureCaseInvoice {
  invoiceNumber: string;
  status: string;
  invoiceDate: string | null;
  total: number;
  amountPaid: number;
  amountDue: number;
}

/** GET /procedure-records/by-case/:id — one performed sitting, read-only. */
export interface ProcedureCaseDetail {
  sitting: ProcedureCaseSitting;
  patient: ProcedureCasePatient;
  record: ProcedureCaseRecord | null;
  otherRecordCount: number;
  /** Display names keyed by user id. */
  people: Record<string, string>;
  timeline: ProcedureCaseTimelineEntry[];
  invoice: ProcedureCaseInvoice | null;
}

/** Record-derived facts for one Procedure Log row. */
export interface ProcedureCaseSummary {
  scheduledCaseId: string;
  recordId: string | null;
  recordStatus: "draft" | "locked" | null;
  treatingDoctorName: string | null;
  performedByName: string | null;
  complication: boolean | null;
  recordedDuration: string | null;
  engagedAt: string | null;
  checkedOutAt: string | null;
}

export interface ProcedureRecordInput {
  patientId?: string;
  procedureScheduledCaseId?: string;
  procedureCategory?: string;
  recordDate?: string;
  diagnosis?: string[];
  areaTreated?: string[];
  concernZones?: string[];
  patientExpectation?: string;
  treatmentsTried?: string;
  timelineDriver?: string;
  fitzpatrickType?: string;
  glogauType?: string;
  attachedReports?: string;
  areaFindings?: string;
  screeningFlags?: Record<string, boolean>;
  preNotes?: string;
  preFlags?: Record<string, boolean>;
  procedureDetails?: Record<string, unknown>;
  immediateResponse?: Record<string, unknown>;
  postNotes?: string;
  postFlags?: Record<string, boolean>;
  followUpPlan?: string;
  consumables?: {
    productName: string;
    qty: number;
    batchNo?: string;
    expiry?: string;
    openedById?: string;
    verifiedById?: string;
    consumableId?: string;
    unitCost?: number;
  }[];
  equipmentUsed?: {
    equipmentId: string;
    label: string;
  }[];
}

export const procedureRecordService = {
  listForPatient: (patientId: string) =>
    clientApi<ProcedureRecord[]>(`/procedure-records?patientId=${patientId}`, {
      cache: "no-store",
    }),

  /**
   * The booking a record is for: the sitting named, else the patient's
   * unclaimed sitting on `date` in the active branch. `null` when none.
   */
  getBookingContext: (query: {
    patientId: string;
    date?: string | null;
    scheduledCaseId?: string | null;
    recordId?: string | null;
  }) => {
    const params = new URLSearchParams({ patientId: query.patientId });
    if (query.scheduledCaseId) {
      params.set("scheduledCaseId", query.scheduledCaseId);
    } else if (query.date) {
      params.set("date", query.date);
    }
    if (query.recordId) {
      params.set("recordId", query.recordId);
    }
    return clientApi<ProcedureRecordBookingContext | null>(
      `/procedure-records/booking-context?${params.toString()}`,
      { cache: "no-store" },
    );
  },

  /** One performed sitting with its record, people, timeline and bill. */
  getCaseDetail: (scheduledCaseId: string) =>
    clientApi<ProcedureCaseDetail>(
      `/procedure-records/by-case/${encodeURIComponent(scheduledCaseId)}`,
      { cache: "no-store" },
    ),

  /** Record-derived facts for the Procedure Log rows on screen. */
  getCaseSummaries: (caseIds: string[]) =>
    caseIds.length
      ? clientApi<ProcedureCaseSummary[]>(
          `/procedure-records/case-summaries?caseIds=${encodeURIComponent(
            caseIds.join(","),
          )}`,
          { cache: "no-store" },
        )
      : Promise.resolve([] as ProcedureCaseSummary[]),

  get: (id: string) =>
    clientApi<ProcedureRecord>(`/procedure-records/${id}`, {
      cache: "no-store",
    }),

  create: (input: ProcedureRecordInput) =>
    clientApi<ProcedureRecord>("/procedure-records", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  update: (id: string, input: ProcedureRecordInput) =>
    clientApi<ProcedureRecord>(`/procedure-records/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    }),

  signTherapist: (id: string) =>
    clientApi<ProcedureRecord>(`/procedure-records/${id}/sign/therapist`, {
      method: "POST",
    }),

  signFloorManager: (id: string) =>
    clientApi<ProcedureRecord>(`/procedure-records/${id}/sign/floor-manager`, {
      method: "POST",
    }),

  signDoctor: (id: string, decision: ProcedureDoctorDecision) =>
    clientApi<ProcedureRecord>(`/procedure-records/${id}/sign/doctor`, {
      method: "POST",
      body: JSON.stringify({ decision }),
    }),

  amend: (id: string, summary: string) =>
    clientApi<ProcedureRecord>(`/procedure-records/${id}/amend`, {
      method: "POST",
      body: JSON.stringify({ summary }),
    }),
};
