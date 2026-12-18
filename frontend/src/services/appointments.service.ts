"use client";

import {
  buildClientApiUrl,
  clientApi,
  clientPaginatedApi,
} from "@/lib/client-api";
import { normalizeAssetUrl } from "@/lib/asset-url";
import type { ConsultationPrintTemplate } from "@/components/tenant/features/consultations/consultation-print-templates";
import type { PaginatedData } from "@/types/api";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";
import { buildAppointmentDashboardQuery } from "./appointments.service.helpers";
import type { BillingInvoice } from "./billing.service";

export type AppointmentListResponse =
  ApiOperationPaginated<"TenantAppointmentsController_listAppointments">;
export interface AppointmentMeetingInfo {
  id?: string;
  provider: "zoom" | "google_meet" | string;
  status: "pending" | "created" | "failed" | string;
  joinUrl: string | null;
  failureReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type AppointmentListItem = AppointmentListResponse["data"][number] & {
  meeting?: AppointmentMeetingInfo | null;
  /**
   * Set while a website booking waits on its online payment (slot held until
   * this time). TODO: regenerate api types — added to the backend DTO while
   * other work had the generated file open; drop this once regenerated.
   */
  awaitingOnlinePaymentUntil?: string | null;
};
export type AppointmentDetail =
  ApiOperationData<"TenantAppointmentsController_getAppointment"> & {
    meeting?: AppointmentMeetingInfo | null;
  };
export type AppointmentDoctorMeta =
  ApiOperationData<"TenantAppointmentsController_listDoctors">[number];
export type AppointmentPatientMeta =
  ApiOperationData<"TenantAppointmentsController_listPatients">[number];
export type AppointmentAvailability =
  ApiOperationData<"TenantAppointmentsController_getAvailability">;
export type AppointmentAvailabilitySlot =
  AppointmentAvailability["slots"][number];
export type CreateAppointmentPayload =
  ApiOperationRequest<"TenantAppointmentsController_createAppointment">;
export type UpdateAppointmentPayload =
  ApiOperationRequest<"TenantAppointmentsController_updateAppointment">;
export type UpdateAppointmentStatusPayload =
  ApiOperationRequest<"TenantAppointmentsController_updateAppointmentStatus">;
export type RescheduleAppointmentPayload =
  ApiOperationRequest<"TenantAppointmentsController_rescheduleAppointment">;

/**
 * Service lines and repeating courses.
 *
 * Written out rather than pulled from the generated OpenAPI types: those are
 * generated from the running backend's Swagger, so they only pick these up
 * after the next `generate:api-types` run against a backend carrying the new
 * routes. The shapes below mirror `AddAppointmentServiceDto` and
 * `CreateAppointmentSeriesDto` exactly and should be replaced by the generated
 * equivalents on the next regeneration.
 */
/**
 * A doctor's private note on a consultation.
 *
 * Only ever returned to its author or a doctor they shared it with — the API
 * returns null to anyone else, and no patient-facing endpoint serves it at all.
 */
export type AppointmentDoctorNote = {
  id: string;
  appointmentId: string;
  authorUserId: string;
  items: string[];
  sharedWithUserIds: string[];
  createdAt?: string;
  updatedAt?: string;
};

export type UpsertAppointmentDoctorNotePayload = {
  items: string[];
  sharedWithUserIds?: string[];
};

export type AppointmentServiceLine = {
  id: string;
  appointmentId: string;
  source: "procedure" | "custom";
  procedureCatalogId: string | null;
  name: string;
  quantity: number;
  unitPrice: string;
  amount: string;
  sortOrder: number;
};

export type AddAppointmentServicePayload = {
  procedureCatalogId?: string;
  name?: string;
  quantity?: number;
  unitPrice?: number;
};

export type CreateAppointmentSeriesPayload = {
  frequency: "daily" | "weekly" | "monthly";
  interval?: number;
  occurrences: number;
};

export type AppointmentSeriesResult = {
  seriesId: string;
  created: string[];
  /** Dates the schedule could not take, with the reason for each. */
  skipped: Array<{ date: string; reason: string }>;
};

export type AppointmentBillingPaymentState = "paid" | "unpaid";
export type AppointmentBillingPaymentMethod =
  | "Cash"
  | "Card"
  | "UPI"
  | "Bank Transfer"
  | "Insurance";

export interface AppointmentBillingSummary {
  appointmentId: string;
  invoiceId: string | null;
  paymentState: AppointmentBillingPaymentState;
  invoiceStatus: string | null;
  amountPaid: number;
  amountDue: number;
  total: number;
  /** Discounts on the bill; total is after them. */
  discount?: number;
  paymentMethod: string | null;
  /** Online-payment hold deadline while a website booking awaits payment. */
  awaitingOnlinePaymentUntil?: string | null;
}

/** One mode of a payment collected in parts. */
export interface AppointmentPaymentLine {
  method: AppointmentBillingPaymentMethod;
  amount: number;
  /** UTR, card slip, cheque or claim number. */
  reference?: string;
}

export interface CollectAppointmentPaymentPayload {
  payments: AppointmentPaymentLine[];
  notes?: string;
}

export interface UpdateAppointmentBillingPayload {
  paymentState: AppointmentBillingPaymentState;
  paymentMethod?: AppointmentBillingPaymentMethod;
  reason?: string;
}

export interface StartConsultationUnpaidPayload {
  reason: string;
}

export type FollowUpWorkflowStatus =
  | "scheduled"
  | "completed"
  | "overdue"
  | "rescheduled"
  | "cancelled"
  | "no_show";

export interface AppointmentFollowUpItem {
  id: string;
  appointmentId: string;
  consultationId: string;
  consultationDisplayId: string | null;
  patientId: string;
  patientNumber: string;
  patientName: string;
  patientAge: number | null;
  /** Lets an infant's age read in months instead of "0y". */
  patientDateOfBirth?: string | null;
  /** The patient's stored photo, as the patient list returns it. */
  patientAvatarUrl?: string | null;
  patientGender: string | null;
  patientPhone: string | null;
  doctorName: string;
  department: string;
  branch: string;
  diagnosis: string[];
  chiefComplaint: string | null;
  originalDate: string;
  followUpDate: string;
  followUpTime: string | null;
  status: FollowUpWorkflowStatus;
  mode: string;
  notes: string | null;
  daysUntil: number;
  followUpTests: string[];
  followUpMonitoring: string[];
}

export interface UpdateFollowUpPayload {
  followUpDate?: string;
  followUpTime?: string;
  status?: Exclude<FollowUpWorkflowStatus, "overdue">;
}

export type AppointmentReferralItem =
  ApiOperationData<"TenantAppointmentsController_getReferral">;
export type AppointmentReferralsResponse =
  ApiOperationData<"TenantAppointmentsController_listReferrals">;
export type AppointmentReferralType = AppointmentReferralItem["referralType"];
export type AppointmentReferralStatus = AppointmentReferralItem["status"];
export type AppointmentReferralUrgency = AppointmentReferralItem["urgency"];

export interface AppointmentReferralsFilters {
  page?: number;
  pageSize?: number;
  sortBy?: "referralDate" | "createdAt" | "updatedAt" | "status" | "urgency";
  sortOrder?: "ASC" | "DESC";
  appointmentDate?: string;
  search?: string;
  status?: AppointmentReferralStatus;
  referralType?: AppointmentReferralType;
  urgency?: AppointmentReferralUrgency;
  patientId?: string;
  sourceDoctorId?: string;
  targetDoctorId?: string;
  dateFrom?: string;
  dateTo?: string;
}

export type CreateAppointmentReferralPayload =
  ApiOperationRequest<"TenantAppointmentsController_createReferral">;
/**
 * A referral written from a consultation. TODO: regenerate api types to read
 * this from `TenantAppointmentsController_createConsultationReferral`.
 */
export type CreateConsultationReferralPayload = Omit<
  CreateAppointmentReferralPayload,
  | "patientId"
  | "sourceAppointmentId"
  | "sourceDoctorId"
  | "sourceDepartmentId"
  | "sourceBranchId"
  | "referralDate"
>;
export type UpdateAppointmentReferralPayload =
  ApiOperationRequest<"TenantAppointmentsController_updateReferral">;
export type UpdateAppointmentReferralStatusPayload =
  ApiOperationRequest<"TenantAppointmentsController_updateReferralStatus">;

export interface AppointmentQueueVitalsSummary {
  bp: string;
  pulse: number;
  temp: number;
  spo2: number;
  weight: number;
  height: number;
  respiratoryRate: number;
  painScore: number;
  notes: string | null;
  recordedBy: string | null;
  recordedAt: string;
}

export interface AppointmentQueueSummary {
  inQueue: number;
  nowServing: number;
  completed: number;
  cancelled: number;
  avgWaitMinutes: number;
  longestWaitMinutes: number;
  doctorCount: number;
}

export interface AppointmentQueueDoctor {
  doctorId: string;
  doctorName: string;
  specialization: string | null;
  branchId: string | null;
  branchName: string | null;
  waitingCount: number;
  inConsultationCount: number;
  activeCount: number;
}

export interface AppointmentQueueBranch {
  branchId: string;
  branchName: string;
}

export interface AppointmentQueueItem {
  appointmentId: string;
  tokenNumber: string | null;
  patientId: string;
  patientNumber: string;
  patientName: string;
  patientAge: number | null;
  patientGender: string | null;
  doctorId: string;
  doctorName: string;
  departmentId: string;
  departmentName: string;
  branchId: string;
  branchName: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  status:
    | "scheduled"
    | "confirmed"
    | "checked_in"
    | "in_consultation"
    | "completed"
    | "cancelled"
    | "no_show";
  visitType: string;
  chiefComplaint: string | null;
  waitMinutes: number;
  hasVitals: boolean;
  vitalsSummary: AppointmentQueueVitalsSummary | null;
  appointmentNotes: string | null;
  /** Set while a website booking waits on its online payment. */
  awaitingOnlinePaymentUntil?: string | null;
  /** Money was collected and nothing is left to pay. */
  isPaid?: boolean;
}

export interface AppointmentQueueResponse {
  appointmentDate: string;
  summary: AppointmentQueueSummary;
  doctors: AppointmentQueueDoctor[];
  branches: AppointmentQueueBranch[];
  items: AppointmentQueueItem[];
}

export interface AppointmentQueueStreamEvent {
  event: "queue.snapshot";
  ts: string;
  version: number;
  data: AppointmentQueueResponse;
}

export interface AppointmentCalendarStreamSnapshot {
  appointmentDate: string;
  dateFrom?: string;
  dateTo?: string;
  items: AppointmentConsultationListItem[];
}

export interface AppointmentCalendarStreamEvent {
  event: "calendar.snapshot";
  ts: string;
  version: number;
  data: AppointmentCalendarStreamSnapshot;
}

export type AppointmentDashboardResponse =
  ApiOperationData<"TenantAppointmentsController_getDashboard">;
export type AppointmentDashboardKpis = AppointmentDashboardResponse["kpis"];
export type AppointmentDashboardSecondaryStats =
  AppointmentDashboardResponse["secondaryStats"];
export type AppointmentDashboardPatientFlowPoint =
  AppointmentDashboardResponse["patientFlow7Days"][number];
export type AppointmentDashboardVisitTypeBreakdownItem =
  AppointmentDashboardResponse["visitTypeBreakdown"][number];
export type AppointmentDashboardDepartmentLoadItem =
  AppointmentDashboardResponse["departmentLoad"][number];
export type AppointmentDashboardRecentActivityItem =
  AppointmentDashboardResponse["recentActivity"][number];
export type AppointmentDashboardConsultationItem =
  AppointmentDashboardResponse["todayConsultations"][number];

export interface AppointmentConsultationListItem extends AppointmentListItem {
  tokenNumber: string | null;
  patientAge: number | null;
  patientGender: string | null;
  vitalsSummary: AppointmentQueueVitalsSummary | null;
  prescriptionStatus: "not_started" | "drafted" | "prescribed" | "dispensed";
  prescriptionCount: number;
  prescribedAt: string | null;
}

export interface AppointmentConsultationDetail extends AppointmentDetail {
  tokenNumber: string | null;
  patientAge: number | null;
  patientGender: string | null;
  vitalsSummary: AppointmentQueueVitalsSummary | null;
  prescriptionStatus: "not_started" | "drafted" | "prescribed" | "dispensed";
  prescriptionCount: number;
  prescribedAt: string | null;
}

export interface AppointmentPatientSidebarSummary {
  patientId: string;
  patientNumber: string;
  patientName: string;
  /** Uploaded profile photo (`/public/uploads/…`), if any. */
  avatarUrl?: string | null;
  age: number | null;
  gender: string | null;
  bloodGroup: string | null;
  allergies: string[];
  medicalHistory: string[];
  currentMedications: string[];
  importantNotes: string | null;
  lastVisit: string | null;
  nextBooking: string | null;
  totalVisits: number;
}

export interface AppointmentPatientSidebarTimelineItem {
  appointmentId: string;
  tokenNumber: string | null;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  status:
    | "scheduled"
    | "confirmed"
    | "checked_in"
    | "in_consultation"
    | "completed"
    | "cancelled"
    | "no_show";
  visitType: string;
  mode: string;
  doctorName: string;
  departmentName: string;
  branchName: string;
  chiefComplaint: string | null;
  vitals: AppointmentQueueVitalsSummary | null;
  diagnosis: string[];
  prescriptionMedications: string[];
  labOrders: string[];
  followUpDate: string | null;
  notes: string | null;
  paymentStatus: string | null;
  kind: "upcoming_booking" | "visit";
}

/** One entry of a booking's change log: booked, a status change, a reschedule. */
export interface AppointmentStatusHistoryEvent {
  at: string;
  kind: "booked" | "status" | "rescheduled";
  status: string | null;
  previousStatus: string | null;
  /** The staff member; null when the patient or the system did it. */
  actorName: string | null;
  actorNamespace: string;
  cancellationReason: string | null;
  appointmentDate: string | null;
  startTime: string | null;
}

/**
 * What the Consultation Record page shows that no other consultation endpoint
 * serves: the booking's own lines, who signed the prescription, the follow-up
 * visit it booked (and the one it follows), referrals raised from it and its
 * bill. Mirrors `ConsultationRecordResponseDto`.
 */
export interface ConsultationRecordServiceLine {
  name: string;
  source: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface ConsultationRecordLinkedVisit {
  appointmentId: string;
  appointmentDate: string;
  startTime: string;
  status: string;
  doctorName: string | null;
  tokenNumber: string | null;
  bookedAt: string;
}

export interface ConsultationRecordReferral {
  id: string;
  referralNumber: string;
  referralType: string;
  urgency: string;
  status: string;
  targetDoctorName: string | null;
  targetDepartmentName: string | null;
  targetHospitalName: string | null;
  diagnosis: string | null;
  reason: string | null;
  notes: string | null;
  referralDate: string;
  targetAppointmentDate: string | null;
  createdAt: string;
  createdByName: string | null;
}

export interface ConsultationRecordInvoice {
  id: string;
  invoiceNumber: string;
  status: string;
  date: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  amountPaid: number;
  amountDue: number;
  items: Array<{
    description: string;
    serviceType: string;
    qty: number;
    rate: number;
    amount: number;
  }>;
  payments: Array<{
    amount: number;
    method: string;
    status: string;
    paidAt: string | null;
    reference: string | null;
    /** The note typed when the payment was collected. */
    note?: string | null;
  }>;
}

export interface ConsultationRecordExtras {
  appointmentId: string;
  booking: {
    bookedAt: string;
    bookingReference: string | null;
    rescheduledFromAppointmentId: string | null;
    services: ConsultationRecordServiceLine[];
  };
  prescription: {
    prescribedAt: string | null;
    prescribedByName: string | null;
    followUpStatus: string | null;
    updatedAt: string;
  } | null;
  followUpAppointment: ConsultationRecordLinkedVisit | null;
  followUpOf: ConsultationRecordLinkedVisit | null;
  referrals: ConsultationRecordReferral[];
  invoice: ConsultationRecordInvoice | null;
}

export interface AppointmentPatientSidebarHistory {
  patient: AppointmentPatientSidebarSummary;
  currentAppointment: AppointmentPatientSidebarTimelineItem;
  timeline: AppointmentPatientSidebarTimelineItem[];
}

export type AppointmentPatientJourneyAppointment =
  AppointmentPatientSidebarTimelineItem;

export interface AppointmentPatientJourneyDoctor {
  doctorId: string;
  doctorName: string;
  designation: string | null;
  specialization: string | null;
  departments: string[];
  branches: string[];
  visitCount: number;
  firstVisit: string | null;
  lastVisit: string | null;
}

export interface AppointmentPatientJourneyNote {
  appointmentId: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  doctorName: string;
  departmentName: string;
  chiefComplaint: string | null;
  appointmentNotes: string | null;
  clinicalNotes: string | null;
  symptoms: string[];
  allergies: string[];
  followUpNotes: string | null;
  /** The consultation's Examination notes. */
  examination: string | null;
  diagnosis: string[];
  createdAt: string | null;
  /** When the prescription was signed; null for a draft. */
  signedAt: string | null;
  /** General Instructions, shown as the visit's Advice. */
  generalInstructions: string | null;
  /** The private Doctor Note points this viewer may read. */
  doctorNote: string[];
}

export interface AppointmentPatientJourneyPrescriptionItem {
  medication: string;
  type: string | null;
  dosage: string | null;
  frequency: string | null;
  route: string | null;
  duration: string | null;
  instructions: string | null;
}

export interface AppointmentPatientJourneyPrescription {
  id: string;
  appointmentId: string;
  /** When it was signed; null for a draft. */
  prescribedAt: string | null;
  /** The day of the visit (YYYY-MM-DD) — what the history is grouped by. */
  visitDate: string | null;
  /** Signed and given to the patient, rather than a draft. */
  isSigned: boolean;
  diagnosis: string[];
  advice: string | null;
  /** General Instructions, shown as the prescription's Advice in the history. */
  generalInstructions: string | null;
  additionalNotes: string | null;
  doctorName: string;
  exercises: { activity: string; detail: string | null }[];
  medications: AppointmentPatientJourneyPrescriptionItem[];
}

/**
 * Full Patient Data tabs that support their own AI summary. `ai-summaries` is
 * absent by design - that tab hosts the combined clinical narrative.
 * Keep in sync with PATIENT_JOURNEY_SUMMARY_SECTIONS on the backend.
 */
export const PATIENT_JOURNEY_SUMMARY_SECTIONS = [
  "prescriptions",
  "doctors",
  "notes",
  "lab-orders",
  "procedures",
  "invoices",
] as const;

export type PatientJourneySummarySection =
  (typeof PATIENT_JOURNEY_SUMMARY_SECTIONS)[number];

export interface AppointmentClinicalSummarySection {
  title: string;
  points: string[];
}

export interface MedicineDosingSuggestionRequest {
  /** The pharmacy item picked; the server reads its stocked form. */
  medicineId?: string;
  medicine: string;
  genericName?: string;
  strength?: string;
  form?: string;
  diagnoses?: string[];
}

export interface MedicineDosingSuggestion {
  dosage: string;
  frequency: string;
  timing: string;
  duration: string;
  instructions: string;
  alternatives: {
    dosage: string[];
    frequency: string[];
    timing: string[];
    duration: string[];
  };
  provider: string;
  model: string;
}

export interface AppointmentClinicalSummary {
  /** The whole summary as plain text. */
  summary: string;
  /** The combined summary only: one or two sentences on the patient. */
  overview?: string;
  /** The combined summary only: allergies, abnormal results, red flags. */
  alerts?: string[];
  /** The combined summary only, in a fixed order. */
  sections?: AppointmentClinicalSummarySection[];
  model: string;
  provider: string;
  generatedAt: string;
}

export interface AppointmentPatientJourneyAiSummarySection {
  label: string;
  values: string[];
}

export interface AppointmentPatientJourneyAiSummary {
  appointmentId: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  doctorName: string;
  departmentName: string;
  entryMode: string;
  reportReady: boolean;
  reportStep: string | null;
  summaryText: string | null;
  sections: AppointmentPatientJourneyAiSummarySection[];
  transcript: string[];
  suggestions: string[];
}

export interface AppointmentPatientJourneyInvoice {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  status: string;
  currency: string;
  total: number;
  amountPaid: number;
  amountDue: number;
  paymentMethod: string | null;
  appointmentId: string | null;
  itemNames: string[];
  lineItems: AppointmentPatientJourneyInvoiceLine[];
  subtotal: number;
  discount: number;
  tax: number;
  paidAt: string | null;
  waived: boolean;
  waivedReason: string | null;
  refundStatus: string | null;
  notes: string | null;
  payments: AppointmentPatientJourneyInvoicePayment[];
}

export interface AppointmentPatientJourneyInvoiceLine {
  description: string;
  serviceType: string | null;
  qty: number;
  rate: number;
  amount: number;
}

export interface AppointmentPatientJourneyInvoicePayment {
  amount: number;
  method: string;
  status: string;
  paidAt: string | null;
  reference: string | null;
  /** The note typed when the payment was collected. */
  note?: string | null;
}

export interface AppointmentPatientJourneyLabResultLine {
  paramName: string;
  value: string;
  unit: string;
  refRange: string;
  flag: string;
}

export interface AppointmentPatientJourneyLabTest {
  testName: string;
  shortName: string;
  status: string;
  verifiedAt: string | null;
  /** EXTERNAL: the lab marked it done at an outside lab; its report is attached. */
  source?: "IN_HOUSE" | "EXTERNAL";
  externalLabName?: string | null;
  externalReportUrl?: string | null;
  results: AppointmentPatientJourneyLabResultLine[];
}

/** The report file the lab uploaded, served from `/public/uploads`. */
export interface AppointmentPatientJourneyLabReportFile {
  url: string;
  name: string;
  uploadedAt: string | null;
}

export interface AppointmentPatientJourneyLabOrder {
  id: string;
  consultationId: string | null;
  orderDate: string;
  completedDate: string | null;
  deliveredDate: string | null;
  status: string;
  priority: string;
  paymentStatus: string;
  totalAmount: number;
  doctorName: string | null;
  sampleId: string | null;
  sampleCollectedDate: string | null;
  reportReadyAt: string | null;
  verifiedBy: string | null;
  clinicalNotes: string | null;
  /** The lab's own notes on the order. */
  labNotes: string | null;
  /** The doctor's Lab Instructions for the order. */
  labInstructions: string | null;
  /** What the lab observed; printed on the report. */
  labObservations: string | null;
  reportFile: AppointmentPatientJourneyLabReportFile | null;
  tests: AppointmentPatientJourneyLabTest[];
  reportAvailable: boolean;
}

export interface AppointmentPatientJourneyProcedureCase {
  id: string;
  procedureName: string;
  status: string;
  scheduledDate: string;
  scheduledTime: string;
  roomLabel: string | null;
  totalCost: number;
}

export interface AppointmentPatientJourneyProcedure {
  id: string;
  appointmentId: string | null;
  bookingType: string;
  displayName: string;
  packageName: string | null;
  scheduledDate: string;
  scheduledTime: string;
  doctorName: string;
  branchName: string;
  totalCost: number;
  scheduledCases: AppointmentPatientJourneyProcedureCase[];
  /** One sitting per entry: its own status and record. */
  status?: string;
  procedureCode?: string | null;
  category?: string | null;
  departmentName?: string | null;
  /** The procedure catalogue's description — what it is. */
  description?: string | null;
  roomLabel?: string | null;
  estimatedDurationMinutes?: number | null;
  actualDurationMinutes?: number | null;
  consentStatus?: string | null;
  anesthesiaType?: string | null;
  specialInstructions?: string | null;
  procedureNotes?: string | null;
  outcome?: string | null;
  complications?: string | null;
  postOpNotes?: string | null;
}

export type AppointmentPatientJourneySection =
  | "appointments"
  | "prescriptions"
  | "doctors"
  | "notes"
  | "ai-summaries"
  | "invoices"
  | "lab-orders"
  | "procedures";

export interface AppointmentConsultationListResponse extends Omit<
  AppointmentListResponse,
  "data"
> {
  data: AppointmentConsultationListItem[];
}

export interface AppointmentQueueFilters {
  appointmentDate?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  doctorId?: string;
  branchId?: string;
}

export interface AppointmentCalendarStreamFilters {
  appointmentDate?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  doctorId?: string;
  branchId?: string;
  /** See {@link ListAppointmentsFilters.includeAllDoctors}. */
  includeAllDoctors?: boolean;
}

export interface AppointmentDashboardFilters {
  appointmentDate?: string;
  branchId?: string;
}

export interface UpsertAppointmentVitalsPayload extends Record<
  string,
  string | number | undefined
> {
  bp: string;
  pulse: number;
  temp: number;
  spo2: number;
  weight: number;
  height: number;
  respiratoryRate: number;
  painScore: number;
  notes?: string;
}

export interface AppointmentPrescriptionExercise {
  activity: string;
  detail: string | null;
}

export interface AppointmentPrescriptionPatientContext {
  patientId: string;
  patientNumber: string;
  patientName: string;
  patientAge: number | null;
  patientGender: string | null;
  phone: string | null;
  email: string | null;
  bloodGroup: string | null;
  allergies: string[];
  medicalHistory: string[];
  currentMedications: string[];
}

export interface AppointmentPrescriptionContext {
  appointmentId: string;
  prescriptionId: string | null;
  tokenNumber: string | null;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  visitType: string;
  status:
    | "scheduled"
    | "confirmed"
    | "checked_in"
    | "in_consultation"
    | "completed"
    | "cancelled"
    | "no_show";
  chiefComplaint: string | null;
  appointmentNotes: string | null;
  doctorId: string;
  doctorName: string;
  doctorSpecialization: string | null;
  departmentId: string;
  departmentName: string;
  branchId: string;
  branchName: string;
  prescriptionStatus: "not_started" | "drafted" | "prescribed" | "dispensed";
  prescriptionCount: number;
  prescribedAt: string | null;
  entryMode: "manual" | "smart" | "ai";
  vitalsSummary: AppointmentQueueVitalsSummary | null;
}

export interface AppointmentPrescriptionItem {
  id: string;
  medication: string;
  type: string | null;
  dosage: string | null;
  frequency: string | null;
  route: string | null;
  duration: string | null;
  /** "After Meal", "At Bedtime"; absent from servers before 06-10-2026. */
  timing?: string | null;
  /** A delayed start, "Day 3". */
  startFrom?: string | null;
  instructions: string | null;
  quantity: string | null;
  refills: string | null;
  rawText: string | null;
  sortOrder: number;
  /** The pharmacy medicine this line names; null when none was linked or matched. */
  medicineId: string | null;
}

export interface AppointmentPrescriptionAiSuggestion {
  medication: string;
  type: string | null;
  dosage: string | null;
  frequency: string | null;
  route: string | null;
  duration: string | null;
  instructions: string | null;
  quantity: string | null;
  refills: string | null;
  rawText: string | null;
  /** When to take it and when to start, if the conversation said so. */
  timing?: string | null;
  startFrom?: string | null;
}

export interface AppointmentPrescriptionAiRecording {

  url: string;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
}

export interface AppointmentPrescriptionAiRequestPromptDebug {
  provider: string;
  model: string;
  purpose: string;
  label: string;
  userPrompt: string;
}

export interface AppointmentPrescriptionAiRequestDebug {
  generatedAt: string;
  transcript: string;
  prompts: AppointmentPrescriptionAiRequestPromptDebug[];
  ragContext: Record<string, unknown>;
  patientClinicalContext: Record<string, unknown> | null;
  followUpAvailabilityContext: Record<string, unknown> | null;
}

export interface AppointmentPrescriptionAiState {
  transcript: string[];
  suggestions: AppointmentPrescriptionAiSuggestion[];
  reportReady: boolean;
  reportProgress: number;
  reportStep: string | null;
  aiReportSections: Record<string, boolean>;
  reportPayload: Record<string, unknown> | null;
  recording: AppointmentPrescriptionAiRecording | null;
  requestDebug: AppointmentPrescriptionAiRequestDebug | null;
}

export type AppointmentAiPrescriptionProcessResponse =
  AppointmentPrescriptionAiState;
export type AppointmentAiIntakeProcessResponse = AppointmentPrescriptionAiState;

export interface PatientProcedureNote {
  appointmentId: string;
  consultationDate: string | null;
  doctorName: string;
  plannedProcedures: string[];
  procedureInstructions: string | null;
}

export type AppointmentFollowUpFrequency = "daily" | "weekly" | "monthly";

export interface AppointmentPrescriptionDetail {
  context: AppointmentPrescriptionContext;
  patient: AppointmentPrescriptionPatientContext;
  diagnosis: string[];
  additionalNotes: string | null;
  items: AppointmentPrescriptionItem[];
  dietInclude: string[];
  dietAvoid: string[];
  dietNotes: string | null;
  exercises: AppointmentPrescriptionExercise[];
  followUpDate: string | null;
  followUpTime: string | null;
  followUpCount: number | null;
  followUpFrequency: AppointmentFollowUpFrequency | null;
  followUpTests: string[];
  followUpMonitoring: string[];
  precautions: string[];
  redFlags: string[];
  plannedProcedures: string[];
  procedureInstructions: string | null;
  /**
   * Procedures advised in the consultation, each with its own instruction —
   * the source of truth; the pair above is derived from it by the server.
   * Optional so a response from a server without the column still reads.
   */
  advisedProcedures?: Array<{
    procedureId: string | null;
    name: string;
    instruction: string | null;
  }>;
  /**
   * Advice given to the patient — diet, activity, warning signs, when to return.
   * A column of its own, unlike symptoms and allergies, which are still encoded
   * as markers inside `additionalNotes`.
   */
  advice: string | null;
  /**
   * Instructions for the prescription as a whole — "take everything after food",
   * "complete the full course" — as opposed to the per-medicine `instructions`
   * on each item. Printed directly under the medicine list.
   */
  generalInstructions: string | null;
  aiState?: AppointmentPrescriptionAiState | null;
}

export interface AppointmentLinkedProcedure {
  scheduledCaseId: string | null;
  sourceAppointmentId: string | null;
  procedureBookingId?: string | null;
  packageItemIndex?: number | null;
  bookingType?: "catalog" | "package" | null;
  packageId?: string | null;
  packageName?: string | null;
  isDeferredBooking?: boolean;
  procedureId: string | null;
  procedureCode: string;
  procedureName: string;
  departmentName: string | null;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  branchId: string;
  branchName: string;
  roomId: string | null;
  roomLabel: string | null;
  scheduledDate: string;
  scheduledTime: string;
  status:
    | "Scheduled"
    | "Pre-Op"
    | "Engaged"
    | "Cancelled"
    | "Not Available"
    | "Checked Out";
  consentStatus: string;
  anesthesiaType: "None" | "Local" | "General" | "Spinal" | "Sedation";
  anesthesiologist: string | null;
  specialInstructions: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertAppointmentProceduresPayload {
  items?: Array<{
    scheduledCaseId?: string;
    procedureBookingId?: string;
    packageItemIndex?: number;
    procedureId: string;
    doctorId: string;
    branchId: string;
    roomId?: string;
    roomLabel?: string;
    scheduledDate: string;
    scheduledTime: string;
    consentStatus?: string;
    status?:
      | "Scheduled"
      | "Pre-Op"
      | "Engaged"
      | "Cancelled"
      | "Not Available"
      | "Checked Out";
    anesthesiaType?: "None" | "Local" | "General" | "Spinal" | "Sedation";
    anesthesiologist?: string;
    specialInstructions?: string;
  }>;
}

export interface AppointmentPrescriptionBoardDoctor {
  id: string;
  name: string;
  speciality: string | null;
  branch: string | null;
  avatar: string;
  status: string;
}

export interface AppointmentPrescriptionBoardItem {
  appointmentId: string;
  prescriptionId: string | null;
  tokenNumber: string | null;
  patientId: string;
  patientNumber: string;
  patientName: string;
  patientAge: number | null;
  patientGender: string | null;
  chiefComplaint: string | null;
  type: string | null;
  mode: string;
  statusLabel: string;
  status:
    | "scheduled"
    | "confirmed"
    | "checked_in"
    | "in_consultation"
    | "completed"
    | "cancelled"
    | "no_show";
  startTime: string | null;
  diagnosis: string[];
  prescriptions: number;
  prescriptionStatus: "not_started" | "drafted" | "prescribed" | "dispensed";
  prescribedAt: string | null;
  entryMode: "manual" | "smart" | "ai";
  vitalsSummary: AppointmentQueueVitalsSummary | null;
  patient: AppointmentPrescriptionPatientContext;
}

export interface AppointmentPrescriptionBoardResponse {
  appointmentDate: string;
  doctor: AppointmentPrescriptionBoardDoctor;
  summary: {
    total: number;
    active: number;
    completed: number;
  };
  items: AppointmentPrescriptionBoardItem[];
}

export interface AppointmentPrescriptionBoardFilters {
  appointmentDate?: string;
  branchId?: string;
  search?: string;
}

export interface UpsertAppointmentPrescriptionPayload {
  status?: "drafted" | "prescribed";
  entryMode?: "manual" | "smart" | "ai";
  diagnosis?: string[];
  additionalNotes?: string;
  items: Array<{
    id?: string;
    medication: string;
    /**
     * The pharmacy medicine the line names, when the pad matched it. The server
     * checks it against the clinic catalogue and falls back to the name.
     */
    medicineId?: string;
    type?: string;
    dosage?: string;
    frequency?: string;
    route?: string;
    duration?: string;
    timing?: string;
    startFrom?: string;
    instructions?: string;
    quantity?: string;
    refills?: string;
    rawText?: string;
  }>;
  dietInclude?: string[];
  dietAvoid?: string[];
  dietNotes?: string;
  exercises?: Array<{
    activity: string;
    detail?: string;
  }>;
  followUpDate?: string;
  followUpTime?: string;
  followUpCount?: number;
  followUpFrequency?: AppointmentFollowUpFrequency;
  followUpTests?: string[];
  followUpMonitoring?: string[];
  precautions?: string[];
  redFlags?: string[];
  plannedProcedures?: string[];
  procedureInstructions?: string;
  /** When sent, replaces the pair above, which the server derives from it. */
  advisedProcedures?: Array<{
    procedureId?: string;
    name: string;
    instruction?: string;
  }>;
  advice?: string;
  generalInstructions?: string;
  aiState?: {
    transcript?: string[];
    suggestions?: Array<{
      medication: string;
      type?: string | null;
      dosage?: string | null;
      frequency?: string | null;
      route?: string | null;
      duration?: string | null;
      instructions?: string | null;
      quantity?: string | null;
      refills?: string | null;
      rawText?: string | null;
    }>;
    reportReady?: boolean;
    reportProgress?: number;
    reportStep?: string;
    aiReportSections?: Record<string, boolean>;
    reportPayload?: Record<string, unknown> | null;
    recording?: AppointmentPrescriptionAiRecording | null;
    requestDebug?: AppointmentPrescriptionAiRequestDebug | null;
  };
}

export type PrescriptionDispenseStatus =
  | "Pending"
  | "Partially Dispensed"
  | "Dispensed";

export interface PrescriptionFulfilmentLine {
  id: string;
  medication: string;
  dosage: string | null;
  frequency: string | null;
  duration: string | null;
  instructions: string | null;
  type: string | null;
  /** Null when the line names nothing our pharmacy stocks. */
  matchedMedicineId: string | null;
  matchedMedicineCode: string | null;
  matchedMedicineName: string | null;
  prescribedQty: number;
  /** Net of returns. */
  dispensedQty: number;
  returnedQty: number;
  pendingQty: number;
  refillsAuthorised: number;
  refillsRemaining: number;
  refillValidUntil: string | null;
  allergyFlags: Array<{ allergy: string; reason: string }>;
}

export interface PrescriptionFulfilmentSaleItem {
  medicineName: string;
  strength: string | null;
  qty: number;
  returnedQty: number;
  substitutedForName: string | null;
}

export interface PrescriptionFulfilmentSale {
  saleId: string;
  code: string;
  invoiceNumber: string | null;
  date: string;
  items: PrescriptionFulfilmentSaleItem[];
}

export interface PrescriptionFulfilment {
  prescriptionId: string;
  consultationId: string;
  patientId: string;
  status: PrescriptionDispenseStatus;
  openReorderRequestedAt: string | null;
  lines: PrescriptionFulfilmentLine[];
  sales: PrescriptionFulfilmentSale[];
}

export interface ListAppointmentsFilters {
  search?: string;
  patientId?: string;
  doctorId?: string;
  departmentId?: string;
  branchId?: string;
  status?: string;
  visitType?: string;
  appointmentDate?: string;
  dateFrom?: string;
  dateTo?: string;
  consultationType?: string;
  /**
   * When true, returns appointments for ALL doctors in scope (bypasses the
   * doctor self-scope so a clinician can see the shared calendar). Tenant,
   * branch, and permission checks still apply.
   */
  includeAllDoctors?: boolean;
}

export interface ListAppointmentsPagination {
  page?: number;
  pageSize?: number;
}

export interface ListAppointmentsSort {
  field:
    | "appointmentDate"
    | "startTime"
    | "status"
    | "visitType"
    | "createdAt"
    | "updatedAt";
  direction: "ASC" | "DESC";
}

export interface AppointmentExportResponse {
  fileName: string;
  mimeType: string;
  contentBase64: string;
}

export interface AppointmentPrescriptionSendResponse {
  appointmentId: string;
  sent: boolean;
}

const SORT_FIELD_MAP: Record<ListAppointmentsSort["field"], string> = {
  appointmentDate: "appointmentDate",
  startTime: "startTime",
  status: "status",
  visitType: "visitType",
  createdAt: "createdAt",
  updatedAt: "updatedAt",
};

function buildAppointmentsListQuery(
  filters: ListAppointmentsFilters = {},
  pagination: ListAppointmentsPagination = {},
  sort?: ListAppointmentsSort,
) {
  const query = new URLSearchParams();

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.patientId) {
    query.set("filter.patientId", `$eq:${filters.patientId}`);
  }
  if (filters.doctorId) {
    query.set("filter.doctorId", `$eq:${filters.doctorId}`);
  }
  if (filters.departmentId) {
    query.set("filter.departmentId", `$eq:${filters.departmentId}`);
  }
  if (filters.branchId) {
    query.set("filter.branchId", `$eq:${filters.branchId}`);
  }
  if (filters.status) {
    query.set("filter.status", `$eq:${filters.status}`);
  }
  if (filters.visitType) {
    query.set("filter.visitType", `$eq:${filters.visitType}`);
  }
  if (filters.appointmentDate) {
    query.set("filter.appointmentDate", `$eq:${filters.appointmentDate}`);
  }
  if (filters.dateFrom) {
    query.append("filter.appointmentDate", `$gte:${filters.dateFrom}`);
  }
  if (filters.dateTo) {
    query.append("filter.appointmentDate", `$lte:${filters.dateTo}`);
  }
  if (filters.consultationType) {
    query.set("consultationType", filters.consultationType);
  }
  if (filters.includeAllDoctors) {
    query.set("includeAllDoctors", "true");
  }

  query.set("page", String(pagination.page ?? 1));
  query.set("limit", String(pagination.pageSize ?? 100));
  query.append(
    "sortBy",
    `${SORT_FIELD_MAP[sort?.field ?? "appointmentDate"]}:${sort?.direction ?? "ASC"}`,
  );
  query.append("sortBy", `startTime:${sort?.direction ?? "ASC"}`);

  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

function downloadBase64File(response: AppointmentExportResponse) {
  const binary = window.atob(response.contentBase64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  const url = window.URL.createObjectURL(
    new Blob([bytes], { type: response.mimeType }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = response.fileName;
  link.click();
  window.URL.revokeObjectURL(url);
}

/**
 * The consultation summary as the printed sheet lays it out — built on the
 * server by the same function the PDF is drawn from.
 */
export interface ConsultationSummaryView {
  /** The design this view is laid out for. */
  template: ConsultationPrintTemplate;
  title: string;
  subtitle: string;
  date: string;
  reference: string | null;
  branchName: string;
  clinic: {
    clinicName: string;
    tagline: string | null;
    locality: string | null;
    website: string | null;
    legalName: string | null;
    logoUrl: string | null;
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    consultantLabel: string;
    consultants: string[];
    addresses: Array<{ label: string; lines: string[] }>;
  };
  patient: { name: string; ageGender: string; idLine: string; vitals: string };
  doctor: {
    name: string;
    credentials: string;
    visitLine: string;
    signatureTitle: string;
  };
  chiefComplaint: string;
  diagnoses: Array<{ name: string; code: string | null }>;
  severity: { headline: string; scores: string } | null;
  prescriptions: Array<{
    medicine: string;
    subLine: string;
    dose: string;
    frequency: string;
    duration: string;
    instructions: string;
  }>;
  complicationNotice: string[];
  content: {
    symptoms: string[];
    examination: string;
    clinicalNotes: string;
    vitals: string;
    allergies: string[];
    investigations: string[];
    procedures: string[];
    followUp: string[];
    advice: string[];
    redFlags: string[];
  };
}

export const appointmentsService = {
  getDashboard: async (
    filters: AppointmentDashboardFilters = {},
  ): Promise<AppointmentDashboardResponse> => {
    return clientApi<AppointmentDashboardResponse>(
      `/appointments/dashboard${buildAppointmentDashboardQuery(filters)}`,
      { cache: "no-store" },
    );
  },

  getQueue: async (
    filters: AppointmentQueueFilters = {},
  ): Promise<AppointmentQueueResponse> => {
    const params = new URLSearchParams();
    if (filters.appointmentDate) {
      params.set("appointmentDate", filters.appointmentDate);
    }
    if (filters.dateFrom) {
      params.set("dateFrom", filters.dateFrom);
    }
    if (filters.dateTo) {
      params.set("dateTo", filters.dateTo);
    }
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }
    if (filters.doctorId) {
      params.set("doctorId", filters.doctorId);
    }
    if (filters.branchId) {
      params.set("branchId", filters.branchId);
    }

    return clientApi<AppointmentQueueResponse>(
      `/appointments/queue${params.toString() ? `?${params.toString()}` : ""}`,
      { cache: "no-store" },
    );
  },

  getAppointmentStatusHistory: async (
    appointmentId: string,
  ): Promise<AppointmentStatusHistoryEvent[]> => {
    return clientApi<AppointmentStatusHistoryEvent[]>(
      `/appointments/${appointmentId}/status-history`,
      { cache: "no-store" },
    );
  },

  getConsultationRecord: async (
    appointmentId: string,
  ): Promise<ConsultationRecordExtras> => {
    return clientApi<ConsultationRecordExtras>(
      `/appointments/${appointmentId}/consultation-record`,
      { cache: "no-store" },
    );
  },

  getConsultationPatientSidebarHistory: async (
    appointmentId: string,
  ): Promise<AppointmentPatientSidebarHistory> => {
    return clientApi<AppointmentPatientSidebarHistory>(
      `/appointments/${appointmentId}/patient-sidebar-history`,
      { cache: "no-store" },
    );
  },

  getPatientJourneyAppointments: async (
    appointmentId: string,
    page = 1,
    limit = 10,
  ): Promise<PaginatedData<AppointmentPatientJourneyAppointment>> => {
    return clientPaginatedApi<AppointmentPatientJourneyAppointment>(
      `/appointments/${appointmentId}/patient-journey/appointments?page=${page}&limit=${limit}`,
      { cache: "no-store" },
    );
  },

  getPatientJourneyDoctors: async (
    appointmentId: string,
    page = 1,
    limit = 10,
  ): Promise<PaginatedData<AppointmentPatientJourneyDoctor>> => {
    return clientPaginatedApi<AppointmentPatientJourneyDoctor>(
      `/appointments/${appointmentId}/patient-journey/doctors?page=${page}&limit=${limit}`,
      { cache: "no-store" },
    );
  },

  getPatientJourneyNotes: async (
    appointmentId: string,
    page = 1,
    limit = 10,
  ): Promise<PaginatedData<AppointmentPatientJourneyNote>> => {
    return clientPaginatedApi<AppointmentPatientJourneyNote>(
      `/appointments/${appointmentId}/patient-journey/notes?page=${page}&limit=${limit}`,
      { cache: "no-store" },
    );
  },

  getPatientJourneyAiSummaries: async (
    appointmentId: string,
    page = 1,
    limit = 10,
  ): Promise<PaginatedData<AppointmentPatientJourneyAiSummary>> => {
    return clientPaginatedApi<AppointmentPatientJourneyAiSummary>(
      `/appointments/${appointmentId}/patient-journey/ai-summaries?page=${page}&limit=${limit}`,
      { cache: "no-store" },
    );
  },

  getPatientJourneyInvoices: async (
    appointmentId: string,
    page = 1,
    limit = 10,
  ): Promise<PaginatedData<AppointmentPatientJourneyInvoice>> => {
    return clientPaginatedApi<AppointmentPatientJourneyInvoice>(
      `/appointments/${appointmentId}/patient-journey/invoices?page=${page}&limit=${limit}`,
      { cache: "no-store" },
    );
  },

  getPatientJourneyLabOrders: async (
    appointmentId: string,
    page = 1,
    limit = 10,
  ): Promise<PaginatedData<AppointmentPatientJourneyLabOrder>> => {
    return clientPaginatedApi<AppointmentPatientJourneyLabOrder>(
      `/appointments/${appointmentId}/patient-journey/lab-orders?page=${page}&limit=${limit}`,
      { cache: "no-store" },
    );
  },

  getPatientJourneyProcedures: async (
    appointmentId: string,
    page = 1,
    limit = 10,
  ): Promise<PaginatedData<AppointmentPatientJourneyProcedure>> => {
    return clientPaginatedApi<AppointmentPatientJourneyProcedure>(
      `/appointments/${appointmentId}/patient-journey/procedures?page=${page}&limit=${limit}`,
      { cache: "no-store" },
    );
  },

  getPatientJourneyPrescriptions: async (
    appointmentId: string,
    page = 1,
    limit = 10,
  ): Promise<PaginatedData<AppointmentPatientJourneyPrescription>> => {
    return clientPaginatedApi<AppointmentPatientJourneyPrescription>(
      `/appointments/${appointmentId}/patient-journey/prescriptions?page=${page}&limit=${limit}`,
      { cache: "no-store" },
    );
  },

  // On-demand LLM clinical summary (POST — never auto-fired; cost-controlled).
  getPatientClinicalSummary: async (
    appointmentId: string,
  ): Promise<AppointmentClinicalSummary> => {
    return clientApi<AppointmentClinicalSummary>(
      `/appointments/${appointmentId}/clinical-summary`,
      { method: "POST", body: JSON.stringify({}) },
    );
  },

  // Suggests one added medicine's dose, frequency, timing and duration for
  // its form. Fired once per medicine added to the table, never in a loop.
  suggestMedicineDosing: async (
    appointmentId: string,
    body: MedicineDosingSuggestionRequest,
  ): Promise<MedicineDosingSuggestion> => {
    return clientApi<MedicineDosingSuggestion>(
      `/appointments/${appointmentId}/prescription/dosing-suggestion`,
      { method: "POST", body: JSON.stringify(body) },
    );
  },

  // Per-tab summary for one Full Patient Data section. Same cost-control rule
  // as above: POST, only ever fired from an explicit button press.
  getPatientJourneySectionSummary: async (
    appointmentId: string,
    section: PatientJourneySummarySection,
  ): Promise<AppointmentClinicalSummary> => {
    return clientApi<AppointmentClinicalSummary>(
      `/appointments/${appointmentId}/patient-journey/${section}/summary`,
      { method: "POST", body: JSON.stringify({}) },
    );
  },

  getAppointmentProcedures: async (
    appointmentId: string,
  ): Promise<AppointmentLinkedProcedure[]> => {
    return clientApi<AppointmentLinkedProcedure[]>(
      `/appointments/${appointmentId}/procedures`,
      { cache: "no-store" },
    );
  },

  /**
   * Procedures still open from this patient's *other* visits.
   *
   * A sibling of `getAppointmentProcedures`, not a superset: that one is scoped
   * to this booking, this one to the patient, minus anything already finished
   * or cancelled and minus this appointment's own procedures.
   */
  getCarriedForwardProcedures: async (
    appointmentId: string,
  ): Promise<AppointmentLinkedProcedure[]> => {
    return clientApi<AppointmentLinkedProcedure[]>(
      `/appointments/${appointmentId}/procedures/carried-forward`,
      { cache: "no-store" },
    );
  },

  upsertAppointmentProcedures: async (
    appointmentId: string,
    payload: UpsertAppointmentProceduresPayload,
  ): Promise<AppointmentLinkedProcedure[]> => {
    return clientApi<AppointmentLinkedProcedure[]>(
      `/appointments/${appointmentId}/procedures`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  subscribeQueueStream: (
    filters: AppointmentQueueFilters,
    onSnapshot: (snapshot: AppointmentQueueResponse) => void,
    onError?: (error: Event) => void,
  ) => {
    const params = new URLSearchParams();
    if (filters.appointmentDate) {
      params.set("appointmentDate", filters.appointmentDate);
    }
    if (filters.dateFrom) {
      params.set("dateFrom", filters.dateFrom);
    }
    if (filters.dateTo) {
      params.set("dateTo", filters.dateTo);
    }
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }
    if (filters.doctorId) {
      params.set("doctorId", filters.doctorId);
    }
    if (filters.branchId) {
      params.set("branchId", filters.branchId);
    }

    const streamUrl = buildClientApiUrl(
      `/appointments/queue/stream${params.toString() ? `?${params.toString()}` : ""}`,
    );
    const eventSource = new EventSource(streamUrl);

    const handleSnapshot = (event: Event) => {
      const messageEvent = event as MessageEvent<string>;
      try {
        const payload = JSON.parse(
          messageEvent.data,
        ) as AppointmentQueueStreamEvent;
        onSnapshot(payload.data);
      } catch {
        // Ignore malformed events to keep stream alive.
      }
    };

    const handleError = (event: Event) => {
      onError?.(event);
    };

    eventSource.addEventListener("queue.snapshot", handleSnapshot);
    eventSource.addEventListener("error", handleError);

    return () => {
      eventSource.removeEventListener("queue.snapshot", handleSnapshot);
      eventSource.removeEventListener("error", handleError);
      eventSource.close();
    };
  },

  getFollowUps: async (): Promise<AppointmentFollowUpItem[]> => {
    return clientApi<AppointmentFollowUpItem[]>("/appointments/follow-ups", {
      cache: "no-store",
    });
  },

  getReferrals: async (
    filters: AppointmentReferralsFilters = {},
  ): Promise<AppointmentReferralsResponse> => {
    const params = new URLSearchParams();
    params.set("page", String(filters.page ?? 1));
    params.set("limit", String(filters.pageSize ?? 10));
    params.set("sortBy", filters.sortBy ?? "referralDate");
    params.set("sortOrder", filters.sortOrder ?? "DESC");
    if (filters.appointmentDate) {
      params.set("appointmentDate", filters.appointmentDate);
    }
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }
    if (filters.status) {
      params.set("status", filters.status);
    }
    if (filters.referralType) {
      params.set("referralType", filters.referralType);
    }
    if (filters.urgency) {
      params.set("urgency", filters.urgency);
    }
    if (filters.patientId) {
      params.set("patientId", filters.patientId);
    }
    if (filters.sourceDoctorId) {
      params.set("sourceDoctorId", filters.sourceDoctorId);
    }
    if (filters.targetDoctorId) {
      params.set("targetDoctorId", filters.targetDoctorId);
    }
    if (filters.dateFrom) {
      params.set("dateFrom", filters.dateFrom);
    }
    if (filters.dateTo) {
      params.set("dateTo", filters.dateTo);
    }

    return clientApi<AppointmentReferralsResponse>(
      `/appointments/referrals${params.toString() ? `?${params.toString()}` : ""}`,
      { cache: "no-store" },
    );
  },

  getReferralById: async (id: string): Promise<AppointmentReferralItem> => {
    return clientApi<AppointmentReferralItem>(`/appointments/referrals/${id}`, {
      cache: "no-store",
    });
  },

  createReferral: async (
    payload: CreateAppointmentReferralPayload,
  ): Promise<AppointmentReferralItem> => {
    return clientApi<AppointmentReferralItem>("/appointments/referrals", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  // The consultation's own Referral section. Patient, referring doctor,
  // department and branch are read from the consultation on the server.
  listConsultationReferrals: async (
    appointmentId: string,
  ): Promise<AppointmentReferralItem[]> => {
    return clientApi<AppointmentReferralItem[]>(
      `/appointments/${appointmentId}/referrals`,
      { cache: "no-store" },
    );
  },

  createConsultationReferral: async (
    appointmentId: string,
    payload: CreateConsultationReferralPayload,
  ): Promise<AppointmentReferralItem> => {
    return clientApi<AppointmentReferralItem>(
      `/appointments/${appointmentId}/referrals`,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },

  updateReferral: async (
    id: string,
    payload: UpdateAppointmentReferralPayload,
  ): Promise<AppointmentReferralItem> => {
    return clientApi<AppointmentReferralItem>(`/appointments/referrals/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  updateReferralStatus: async (
    id: string,
    payload: UpdateAppointmentReferralStatusPayload,
  ): Promise<AppointmentReferralItem> => {
    return clientApi<AppointmentReferralItem>(
      `/appointments/referrals/${id}/status`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  getAppointments: async (
    filters: ListAppointmentsFilters = {},
    pagination: ListAppointmentsPagination = {},
    sort?: ListAppointmentsSort,
  ): Promise<AppointmentConsultationListResponse> => {
    return clientPaginatedApi<AppointmentConsultationListItem>(
      `/appointments${buildAppointmentsListQuery(filters, pagination, sort)}`,
      { cache: "no-store" },
    ) as Promise<AppointmentConsultationListResponse>;
  },

  subscribeCalendarStream: (
    filters: AppointmentCalendarStreamFilters,
    onSnapshot: (snapshot: AppointmentCalendarStreamSnapshot) => void,
    onError?: (error: Event) => void,
  ) => {
    const params = new URLSearchParams();
    if (filters.appointmentDate) {
      params.set("appointmentDate", filters.appointmentDate);
    }
    if (filters.dateFrom) {
      params.set("dateFrom", filters.dateFrom);
    }
    if (filters.dateTo) {
      params.set("dateTo", filters.dateTo);
    }
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }
    if (filters.doctorId) {
      params.set("doctorId", filters.doctorId);
    }
    if (filters.branchId) {
      params.set("branchId", filters.branchId);
    }
    if (filters.includeAllDoctors) {
      params.set("includeAllDoctors", "true");
    }

    const streamUrl = buildClientApiUrl(
      `/appointments/calendar/stream${params.toString() ? `?${params.toString()}` : ""}`,
    );
    const eventSource = new EventSource(streamUrl);

    const handleSnapshot = (event: Event) => {
      const messageEvent = event as MessageEvent<string>;
      try {
        const payload = JSON.parse(
          messageEvent.data,
        ) as AppointmentCalendarStreamEvent;
        onSnapshot(payload.data);
      } catch {
        // Ignore malformed events to keep stream alive.
      }
    };

    const handleError = (event: Event) => {
      onError?.(event);
    };

    eventSource.addEventListener("calendar.snapshot", handleSnapshot);
    eventSource.addEventListener("error", handleError);

    return () => {
      eventSource.removeEventListener("calendar.snapshot", handleSnapshot);
      eventSource.removeEventListener("error", handleError);
      eventSource.close();
    };
  },

  getAppointmentById: async (
    id: string,
  ): Promise<AppointmentConsultationDetail> => {
    return clientApi<AppointmentConsultationDetail>(`/appointments/${id}`, {
      cache: "no-store",
    });
  },

  getConsultationsList: async (
    filters: ListAppointmentsFilters = {},
    pagination: ListAppointmentsPagination = {},
    sort?: ListAppointmentsSort,
  ): Promise<AppointmentConsultationListResponse> => {
    return appointmentsService.getAppointments(filters, pagination, sort);
  },

  exportConsultations: async (
    filters: ListAppointmentsFilters = {},
    sort?: ListAppointmentsSort,
  ): Promise<AppointmentExportResponse> => {
    return clientApi<AppointmentExportResponse>(
      `/appointments/export${buildAppointmentsListQuery(
        filters,
        { page: 1, pageSize: 10000 },
        sort,
      )}`,
      { cache: "no-store" },
    );
  },

  downloadConsultationsExport: async (
    filters: ListAppointmentsFilters = {},
    sort?: ListAppointmentsSort,
  ): Promise<AppointmentExportResponse> => {
    const response = await appointmentsService.exportConsultations(
      filters,
      sort,
    );
    downloadBase64File(response);
    return response;
  },

  getConsultationById: async (
    id: string,
  ): Promise<AppointmentConsultationDetail> => {
    return appointmentsService.getAppointmentById(id);
  },

  getPrescriptionBoard: async (
    filters: AppointmentPrescriptionBoardFilters = {},
  ): Promise<AppointmentPrescriptionBoardResponse> => {
    const params = new URLSearchParams();
    if (filters.appointmentDate) {
      params.set("appointmentDate", filters.appointmentDate);
    }
    if (filters.branchId) {
      params.set("branchId", filters.branchId);
    }
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }

    return clientApi<AppointmentPrescriptionBoardResponse>(
      `/appointments/prescriptions/board${params.toString() ? `?${params.toString()}` : ""}`,
      { cache: "no-store" },
    );
  },

  getAppointmentPrescription: async (
    id: string,
  ): Promise<AppointmentPrescriptionDetail> => {
    return clientApi<AppointmentPrescriptionDetail>(
      `/appointments/${id}/prescription`,
      { cache: "no-store" },
    );
  },

  getPatientProcedureNotes: async (
    id: string,
  ): Promise<PatientProcedureNote[]> => {
    return clientApi<PatientProcedureNote[]>(
      `/appointments/${id}/patient-journey/procedure-notes`,
      { cache: "no-store" },
    );
  },

  getProcedureNotesForPatient: async (
    patientId: string,
  ): Promise<PatientProcedureNote[]> => {
    return clientApi<PatientProcedureNote[]>(
      `/appointments/patients/${patientId}/procedure-notes`,
      { cache: "no-store" },
    );
  },

  /** What the pharmacy has dispensed against the consultation's prescription. 404 when there is none. */
  getAppointmentPrescriptionFulfilment: async (
    id: string,
  ): Promise<PrescriptionFulfilment> => {
    return clientApi<PrescriptionFulfilment>(
      `/appointments/${id}/prescription/fulfilment`,
      { cache: "no-store" },
    );
  },

  getAppointmentPrescriptionPdfUrl: (id: string) =>
    `/api/v1/appointments/${id}/prescription/pdf`,

  sendAppointmentPrescription: async (
    id: string,
  ): Promise<AppointmentPrescriptionSendResponse> => {
    return clientApi<AppointmentPrescriptionSendResponse>(
      `/appointments/${id}/prescription/send`,
      { method: "POST" },
    );
  },

  /** The printed summary as data, for the on-screen preview. */
  /** `template` omitted: the clinic's default design. */
  getAppointmentSummaryView: async (
    id: string,
    template?: ConsultationPrintTemplate,
  ): Promise<ConsultationSummaryView> => {
    const view = await clientApi<ConsultationSummaryView>(
      `/appointments/${id}/summary${
        template ? `?template=${encodeURIComponent(template)}` : ""
      }`,
      { cache: "no-store" },
    );
    return {
      ...view,
      clinic: {
        ...view.clinic,
        logoUrl: view.clinic.logoUrl
          ? normalizeAssetUrl(view.clinic.logoUrl)
          : null,
      },
    };
  },

  getAppointmentSummaryPdfUrl: (
    id: string,
    template?: ConsultationPrintTemplate,
  ) =>
    `/api/v1/appointments/${id}/summary/pdf${
      template ? `?template=${encodeURIComponent(template)}` : ""
    }`,

  getAppointmentLabOrdersPdfUrl: (id: string) =>
    `/api/v1/appointments/${id}/lab-orders/pdf`,

  processAiPrescriptionAudio: async (
    id: string,
    audioBlob: Blob,
    fileName = `consultation-${Date.now()}.webm`,
  ): Promise<AppointmentAiPrescriptionProcessResponse> => {
    const formData = new FormData();
    formData.append("file", audioBlob, fileName);

    return clientApi<AppointmentAiPrescriptionProcessResponse>(
      `/appointments/${id}/ai-prescription/process`,
      {
        method: "POST",
        body: formData,
      },
    );
  },

  processAiIntakeAudio: async (
    id: string,
    audioBlob: Blob,
    fileName = `consultation-intake-${Date.now()}.webm`,
  ): Promise<AppointmentAiIntakeProcessResponse> => {
    const formData = new FormData();
    formData.append("file", audioBlob, fileName);

    return clientApi<AppointmentAiIntakeProcessResponse>(
      `/appointments/${id}/ai-intake/process`,
      {
        method: "POST",
        body: formData,
      },
    );
  },

  upsertAppointmentPrescription: async (
    id: string,
    payload: UpsertAppointmentPrescriptionPayload,
  ): Promise<AppointmentPrescriptionDetail> => {
    return clientApi<AppointmentPrescriptionDetail>(
      `/appointments/${id}/prescription`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  createAppointment: async (
    payload: CreateAppointmentPayload,
  ): Promise<AppointmentDetail> => {
    return clientApi<AppointmentDetail>("/appointments", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateAppointment: async (
    id: string,
    payload: UpdateAppointmentPayload,
  ): Promise<AppointmentDetail> => {
    return clientApi<AppointmentDetail>(`/appointments/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  updateAppointmentStatus: async (
    id: string,
    payload: UpdateAppointmentStatusPayload,
  ): Promise<AppointmentDetail> => {
    return clientApi<AppointmentDetail>(`/appointments/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  retryAppointmentMeeting: async (id: string): Promise<AppointmentDetail> => {
    return clientApi<AppointmentDetail>(`/appointments/${id}/meeting/retry`, {
      method: "POST",
    });
  },

  getAppointmentBillingSummary: async (
    id: string,
  ): Promise<AppointmentBillingSummary> => {
    return clientApi<AppointmentBillingSummary>(`/appointments/${id}/billing`, {
      method: "GET",
      cache: "no-store",
    });
  },

  /**
   * The appointment's bill — raised now if it has not been — as the payment
   * popup opens on it.
   */
  openAppointmentBill: async (id: string): Promise<AppointmentBillingSummary> =>
    clientApi<AppointmentBillingSummary>(`/appointments/${id}/bill`, {
      method: "POST",
      cache: "no-store",
    }),

  /** The visit's bill in full — lines, payments, totals; null until raised. */
  getAppointmentBill: async (id: string): Promise<BillingInvoice | null> =>
    clientApi<BillingInvoice | null>(`/appointments/${id}/bill`, {
      method: "GET",
      cache: "no-store",
    }),

  /** Charges added to the visit's own bill rather than a second invoice. */
  addAppointmentBillItems: async (
    id: string,
    items: Array<{
      description: string;
      qty: number;
      rate: number;
      taxRateId?: string | null;
    }>,
  ): Promise<BillingInvoice> =>
    clientApi<BillingInvoice>(`/appointments/${id}/bill/items`, {
      method: "POST",
      body: JSON.stringify({ items }),
    }),

  removeAppointmentBillItem: async (
    id: string,
    itemId: string,
  ): Promise<BillingInvoice> =>
    clientApi<BillingInvoice>(`/appointments/${id}/bill/items/${itemId}`, {
      method: "DELETE",
    }),

  /** A payment in one or more parts (cash, UPI, card, insurance, transfer). */
  collectAppointmentPayment: async (
    id: string,
    payload: CollectAppointmentPaymentPayload,
  ): Promise<AppointmentBillingSummary> =>
    clientApi<AppointmentBillingSummary>(`/appointments/${id}/payments`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateAppointmentBillingSummary: async (
    id: string,
    payload: UpdateAppointmentBillingPayload,
  ): Promise<AppointmentBillingSummary> => {
    return clientApi<AppointmentBillingSummary>(`/appointments/${id}/billing`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  /**
   * `cancellationReason` is required by the API when `status` is `cancelled`
   * or `no_show`, and rejected as a blank string. This used to send `{ status }`
   * alone, so every cancel and no-show from the OPD queue came back as a 400.
   */
  updateQueueStatus: async (
    id: string,
    status: AppointmentQueueItem["status"],
    cancellationReason?: string,
  ): Promise<AppointmentDetail> => {
    return clientApi<AppointmentDetail>(`/appointments/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify(
        cancellationReason ? { status, cancellationReason } : { status },
      ),
    });
  },

  startConsultationUnpaid: async (
    id: string,
    payload: StartConsultationUnpaidPayload,
  ): Promise<AppointmentDetail> => {
    return clientApi<AppointmentDetail>(
      `/appointments/${id}/status/start-unpaid`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  upsertAppointmentVitals: async (
    id: string,
    payload: UpsertAppointmentVitalsPayload,
  ): Promise<AppointmentQueueVitalsSummary> => {
    return clientApi<AppointmentQueueVitalsSummary>(
      `/appointments/${id}/vitals`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  rescheduleAppointment: async (
    id: string,
    payload: RescheduleAppointmentPayload,
  ): Promise<AppointmentDetail> => {
    return clientApi<AppointmentDetail>(`/appointments/${id}/reschedule`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  getAppointmentDoctorNote: async (
    id: string,
  ): Promise<AppointmentDoctorNote | null> => {
    return clientApi<AppointmentDoctorNote | null>(
      `/appointments/${id}/doctor-note`,
      { cache: "no-store" },
    );
  },

  saveAppointmentDoctorNote: async (
    id: string,
    payload: UpsertAppointmentDoctorNotePayload,
  ): Promise<AppointmentDoctorNote | null> => {
    return clientApi<AppointmentDoctorNote | null>(
      `/appointments/${id}/doctor-note`,
      { method: "PUT", body: JSON.stringify(payload) },
    );
  },

  listAppointmentServices: async (
    id: string,
  ): Promise<AppointmentServiceLine[]> => {
    return clientApi<AppointmentServiceLine[]>(`/appointments/${id}/services`, {
      cache: "no-store",
    });
  },

  addAppointmentService: async (
    id: string,
    payload: AddAppointmentServicePayload,
  ): Promise<AppointmentServiceLine[]> => {
    return clientApi<AppointmentServiceLine[]>(`/appointments/${id}/services`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  removeAppointmentService: async (
    id: string,
    serviceId: string,
  ): Promise<AppointmentServiceLine[]> => {
    return clientApi<AppointmentServiceLine[]>(
      `/appointments/${id}/services/${serviceId}`,
      { method: "DELETE" },
    );
  },

  createAppointmentSeries: async (
    id: string,
    payload: CreateAppointmentSeriesPayload,
  ): Promise<AppointmentSeriesResult> => {
    return clientApi<AppointmentSeriesResult>(`/appointments/${id}/series`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateFollowUp: async (
    appointmentId: string,
    payload: UpdateFollowUpPayload,
  ): Promise<AppointmentFollowUpItem> => {
    return clientApi<AppointmentFollowUpItem>(
      `/appointments/follow-ups/${appointmentId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  getAppointmentDoctors: async (): Promise<AppointmentDoctorMeta[]> => {
    return clientApi<AppointmentDoctorMeta[]>("/appointments/meta/doctors", {
      cache: "no-store",
    });
  },

  getAppointmentPatients: async (
    query?: string,
    limit = 50,
  ): Promise<AppointmentPatientMeta[]> => {
    const params = new URLSearchParams();
    if (query?.trim()) {
      params.set("q", query.trim());
    }
    const normalizedLimit = Math.min(Math.max(Math.trunc(limit), 1), 50);
    params.set("limit", String(normalizedLimit));

    const queryString = params.toString();
    return clientApi<AppointmentPatientMeta[]>(
      `/appointments/meta/patients${queryString ? `?${queryString}` : ""}`,
      { cache: "no-store" },
    );
  },

  getAvailability: async (input: {
    doctorId: string;
    branchId: string;
    appointmentDate: string;
    visitType?: string;
    /** A booking being edited, which must not count against its own slot. */
    excludeAppointmentId?: string;
    /** Lay slots out at this length; defaults to the doctor's slot length. */
    durationMinutes?: number;
  }): Promise<AppointmentAvailability> => {
    const params = new URLSearchParams({
      doctorId: input.doctorId,
      branchId: input.branchId,
      appointmentDate: input.appointmentDate,
    });
    if (input.visitType) {
      params.set("visitType", input.visitType);
    }
    if (input.excludeAppointmentId) {
      params.set("excludeAppointmentId", input.excludeAppointmentId);
    }
    if (input.durationMinutes) {
      params.set("durationMinutes", String(input.durationMinutes));
    }

    return clientApi<AppointmentAvailability>(
      `/appointments/meta/availability?${params.toString()}`,
      { cache: "no-store" },
    );
  },
};
