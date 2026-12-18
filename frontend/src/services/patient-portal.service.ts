"use client";

import { clientApi } from "@/lib/client-api";
import type { PatientJourney } from "@/services/patient-journey.service";
import { normalizeAssetUrl } from "@/lib/asset-url";

export interface PatientPortalClinic {
  id: string;
  name: string;
  slug: string;
  currency: string;
  address: string;
  logo: string;
  rating: number;
  doctors: number;
  specialties: string[];
}

export interface PatientPortalDoctor {
  id: string;
  name: string;
  avatar: string;
  department: string;
  clinicId: string;
  fee: number;
  experience: number;
  nextAvailable: string;
  rating: number;
  languages: string[];
  videoConsult: boolean;
}

export interface PatientPortalRecentActivity {
  id: string;
  type: string;
  text: string;
  date: string;
  time: string;
}

export interface PatientPortalAppointment {
  id: string;
  clinicName: string;
  clinicLogo: string;
  doctorName: string;
  doctorAvatar: string;
  department: string;
  date: string;
  time: string;
  type: string;
  status: string;
  /** The clinic's own status (scheduled, confirmed, checked_in, ...). */
  clinicStatus?: string;
  consultationFee: number;
  appointmentType: string;
  notes: string;
  prescriptionId: string | null;
  invoiceId: string | null;
  canReschedule: boolean;
  meeting: {
    provider: string;
    status: string;
    joinUrl: string | null;
  } | null;
}

export interface PatientPortalInvoiceItem {
  description: string;
  amount: number;
}

export interface PatientPortalInvoice {
  id: string;
  invoiceNo: string;
  clinicName: string;
  doctorName: string;
  date: string;
  dueDate: string;
  status: string;
  items: PatientPortalInvoiceItem[];
  discount: number;
  total: number;
  /** Already received by the clinic, e.g. a deposit taken at the desk. */
  amountPaid?: number;
  /** Still owed: what the patient is asked to pay. */
  amountDue?: number;
  currency: string;
  paymentMethod: string | null;
  paidDate: string | null;
  /** HH:mm in the clinic timezone, when paid. */
  paidTime?: string | null;
  refundStatus: string | null;
  refundAmount: number | null;
  refundRequestedDate: string | null;
  refundProcessedDate: string | null;
  appointmentId: string | null;
}

export interface PatientPortalMedicine {
  name: string;
  type: string | null;
  dosage: string;
  frequency: string | null;
  route: string | null;
  duration: string;
  instructions: string;
  quantity: string | null;
  refills: string | null;
}

export interface PatientPortalPrescription {
  id: string;
  doctorName: string;
  doctorAvatar: string;
  department: string;
  clinicName: string;
  date: string;
  time: string;
  tenantId: string;
  tenantSlug: string;
  doctorId: string;
  branchId: string;
  branchName: string;
  departmentId: string;
  departmentName: string;
  diagnosis: string;
  medicines: PatientPortalMedicine[];
  /** The consultation's Advice; empty when the doctor wrote none. */
  advice: string;
  clinicalNotes: string;
  /** The consultation's Examination note; empty when none. */
  examination: string;
  /** Instructions covering the whole prescription; empty when none. */
  generalInstructions: string;
  symptoms: string[];
  allergies: string[];
  followUpNotes: string;
  followUp: string | null;
  appointmentId: string | null;
  /** How far the clinic's pharmacy has dispensed it; null when it cannot say. */
  dispenseStatus: PatientPortalDispenseStatus | null;
  /** When the patient last asked for a reorder that is still open. */
  refillRequestedAt: string | null;
  /**
   * Whether the pharmacy could dispense it again now. False once it is fully
   * dispensed with no authorised repeat left; then a reorder is refused and
   * the patient needs a review for a new prescription.
   */
  canReorder: boolean;
  /** Whether the clinic will send a refill home (it arranges the delivery). */
  homeDeliveryAvailable: boolean;
  /** The latest refill request and where it has got to; null when none. */
  latestRefill: PatientPortalLatestRefill | null;
}

export type PatientPortalRefillFulfilment = "pickup" | "delivery";

export interface PatientPortalLatestRefill {
  status: "Pending" | "Dispensed" | "Cancelled";
  fulfilmentMode: PatientPortalRefillFulfilment;
  deliveryAddress: string | null;
  requestedAt: string;
  handledAt: string | null;
  /** The pharmacy's parcel, once the refill is billed for delivery. */
  delivery: {
    code: string;
    status: "Pending" | "Dispatched" | "Delivered" | "Failed" | "Cancelled";
    dispatchedAt: string | null;
    deliveredAt: string | null;
    failureReason: string | null;
  } | null;
}

const REFILL_STATUSES = ["Pending", "Dispensed", "Cancelled"] as const;
const REFILL_DELIVERY_STATUSES = [
  "Pending",
  "Dispatched",
  "Delivered",
  "Failed",
  "Cancelled",
] as const;

function asNullableString(value: unknown): string | null {
  return value == null || value === "" ? null : String(value);
}

/** The API's latest refill, or null for anything it does not recognise. */
export function asLatestRefill(value: unknown): PatientPortalLatestRefill | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const status = REFILL_STATUSES.find((item) => item === record.status);
  if (!status) {
    return null;
  }
  const delivery =
    record.delivery && typeof record.delivery === "object"
      ? (record.delivery as Record<string, unknown>)
      : null;
  const deliveryStatus = delivery
    ? REFILL_DELIVERY_STATUSES.find((item) => item === delivery.status)
    : undefined;
  return {
    status,
    fulfilmentMode: record.fulfilmentMode === "delivery" ? "delivery" : "pickup",
    deliveryAddress: asNullableString(record.deliveryAddress),
    requestedAt: String(record.requestedAt ?? ""),
    handledAt: asNullableString(record.handledAt),
    delivery:
      delivery && deliveryStatus
        ? {
            code: String(delivery.code ?? ""),
            status: deliveryStatus,
            dispatchedAt: asNullableString(delivery.dispatchedAt),
            deliveredAt: asNullableString(delivery.deliveredAt),
            failureReason: asNullableString(delivery.failureReason),
          }
        : null,
  };
}

export type PatientPortalDispenseStatus =
  | "Pending"
  | "Partially Dispensed"
  | "Dispensed";

const DISPENSE_STATUSES: readonly PatientPortalDispenseStatus[] = [
  "Pending",
  "Partially Dispensed",
  "Dispensed",
];

function asDispenseStatus(value: unknown): PatientPortalDispenseStatus | null {
  return DISPENSE_STATUSES.find((status) => status === value) ?? null;
}

export interface PatientPortalRecord {
  id: string;
  title: string;
  type: string;
  date: string;
  /** HH:mm in the clinic timezone, when known. */
  time?: string | null;
  clinicName: string;
  doctorName: string;
  result: string;
  status: string;
  fileType: string;
  fileUrl?: string | null;
  /** The patient document behind a document record. */
  documentId?: string;
  /** Only documents the patient added themselves can be deleted by them. */
  canDelete?: boolean;
}

type UnknownRecord = Record<string, unknown>;

export interface PatientPortalEmrVital {
  id: string;
  date: string;
  bp: string;
  pulse: number;
  spo2: number;
  temp: number;
  weight: number;
  height: number;
  bmi: number;
  sugar: number | null;
  clinic: string;
  doctor: string;
}

export interface PatientPortalEmrCondition {
  id: string;
  name: string;
  status: string;
  diagnosedDate: string;
  doctor: string;
  severity: string;
  notes: string;
}

export interface PatientPortalEmrMedication {
  id: string;
  name: string;
  dosage: string;
  frequency: string;
  prescribedBy: string;
  startDate: string;
  condition: string;
  status: string;
  refillDate: string | null;
}

export interface PatientPortalEmrImmunization {
  id: string;
  name: string;
  date: string;
  dose: string;
  provider: string;
  nextDue: string | null;
}

export interface PatientPortalEmrVisitNote {
  id: string;
  date: string;
  doctor: string;
  department: string;
  clinic: string;
  chiefComplaint: string;
  examination: string;
  assessment: string;
  plan: string;
}

export interface PatientPortalEmrFamilyHistory {
  relation: string;
  age: number | null;
  conditions: string[];
  status: string;
}

export interface PatientPortalData {
  patient: {
    id: string;
    patientNumber: string;
    name: string;
    email: string;
    phone: string;
    gender: string;
    dateOfBirth: string;
    age: number;
    bloodGroup: string;
    address: string;
    city: string;
    state: string;
    pincode: string;
    emergencyContact: string;
    emergencyPhone: string;
    relationship: string;
    insuranceProvider: string;
    policyNumber: string;
    insuranceExpiry: string;
    allergies: string[];
    medicalHistory: string[];
    currentMedications: string[];
    avatar: string;
    avatarUrl: string;
    /** What registration and the intake form recorded at the clinic. */
    alternatePhone: string;
    occupation: string;
    familyRelation: string;
    guardianName: string;
    guardianRelationship: string;
    referralSource: string;
    concernAreas: string[];
    concernDetail: string;
    concernDuration: string;
    concernAreaAffected: string;
    pastTreatments: string;
    pregnancyStatus: string;
    photoConsentRecord: boolean;
    photoConsentEducation: boolean;
    photoConsentMarketing: boolean;
    aiAssistConsent: boolean;
    aiRecordingConsent: boolean;
    intakeDeclarationAccepted: boolean;
    intakeCapturedAt: string;
    intakeCompletedByName: string;
    primaryDoctor: string;
    branch: string;
    registeredDate: string;
  };
  appointments: PatientPortalAppointment[];
  invoices: PatientPortalInvoice[];
  prescriptions: PatientPortalPrescription[];
  records: PatientPortalRecord[];
  clinics: PatientPortalClinic[];
  clinicDoctors: PatientPortalDoctor[];
  recentActivity: PatientPortalRecentActivity[];
  emr: {
    vitals: PatientPortalEmrVital[];
    conditions: PatientPortalEmrCondition[];
    medications: PatientPortalEmrMedication[];
    immunizations: PatientPortalEmrImmunization[];
    visitNotes: PatientPortalEmrVisitNote[];
    familyHistory: PatientPortalEmrFamilyHistory[];
  };
}

export interface PatientBookingTenant {
  id: string;
  name: string;
  slug: string;
}

export interface PatientBookingDoctorMeta {
  id: string;
  name: string;
  avatar: string;
  fullName: string;
  department: string;
  specialization: string | null;
  fee: number;
  experience: number;
  languages: string[];
  videoConsult: boolean;
  rating: number;
  nextAvailable: string;
  departmentId: string | null;
  departmentName: string | null;
  branchId: string | null;
  branchName: string | null;
  locations: PatientBookingDoctorLocation[];
  /** What the doctor offers, priced in staff onboarding; empty means `fee`. */
  consultationTypes: PatientBookingConsultationType[];
}

export interface PatientBookingConsultationType {
  id: string;
  name: string;
  durationMinutes: number;
  amount: number;
}

export interface PatientBookingDoctorLocation {
  branchId: string;
  branchName: string;
  departmentId: string;
  departmentName: string;
}

export interface PatientBookingAvailabilitySlot {
  scheduleId: string;
  scheduleSessionId: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  visitType: string;
  bookedCount: number;
  maxPatientsPerSlot: number;
  availableCount: number;
  isAvailable: boolean;
}

export interface PatientBookingAvailability {
  doctorId: string;
  branchId: string;
  appointmentDate: string;
  visitType: string;
  slots: PatientBookingAvailabilitySlot[];
}

export interface ReschedulePatientPortalAppointmentInput {
  appointmentDate: string;
  startTime: string;
  notes?: string;
}

export interface CreatePatientBookingPayload {
  tenantId: string;
  doctorId: string;
  departmentId: string;
  branchId: string;
  appointmentDate: string;
  startTime: string;
  visitType?: string;
  reason?: string;
  notes?: string;
  /** The doctor's consultation type the patient chose; billed at its amount. */
  consultationTypeId?: string;
}

export interface PatientProcedureBookingOption {
  id: string;
  code: string;
  name: string;
  description: string | null;
  departmentId: string | null;
  departmentName: string | null;
  bookingType: "catalog" | "package";
  visitType: "Procedure" | "Surgery";
  estimatedDurationMinutes: number;
  price: number;
  procedureCount?: number;
  /**
   * A package's procedures at their own prices — display only, shown struck
   * through next to `price`.
   */
  individualTotal?: number;
  /** A package's room charge, part of its subtotal. */
  roomCharges?: number;
  /** A package's own price, part of its subtotal. */
  packagePrice?: number;
  /** Package price + room charges, before GST. */
  packageSubtotal?: number;
  gstPercent?: number;
  gstAmount?: number;
  /** individualTotal - price, never below 0. */
  savings?: number;
  procedures?: PatientPackageProcedureSummary[];
}

export interface PatientPackageProcedureSummary {
  procedureId: string;
  procedureCode: string;
  procedureName: string;
  count: number;
}

export interface CreatePatientProcedureBookingPayload {
  tenantId: string;
  doctorId: string;
  branchId: string;
  appointmentDate: string;
  startTime: string;
  bookingType: "catalog" | "package";
  procedureId?: string;
  packageId?: string;
  notes?: string;
}

export interface PatientProcedureBookingResult {
  id: string;
  procedureBookingId: string;
  appointmentId: string;
  invoiceId: string | null;
  bookingType: "catalog" | "package";
  displayName: string;
  totalCost: number;
  visitType: "Procedure" | "Surgery";
}

export interface PatientBookingPaymentOrder {
  orderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
}

export interface VerifyPatientBookingPaymentPayload {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  paymentMethod?: string;
}

function calculateAge(dateOfBirth: string): number {
  if (!dateOfBirth) {
    return 0;
  }

  const date = new Date(dateOfBirth);
  if (Number.isNaN(date.getTime())) {
    return 0;
  }

  const diff = Date.now() - date.getTime();
  const ageDate = new Date(diff);
  return Math.abs(ageDate.getUTCFullYear() - 1970);
}

function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function asRecord(value: unknown): UnknownRecord {
  return typeof value === "object" && value !== null
    ? (value as UnknownRecord)
    : {};
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asNullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((item) => String(item)).filter(Boolean)
    : [];
}

function titleCaseSlug(slug: string): string {
  if (!slug) {
    return "Linked Clinic";
  }

  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(" ");
}

function mapAppointments(items: unknown): PatientPortalAppointment[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    const meeting = asRecord(record.meeting);
    return {
      id: asString(record.id),
      clinicName: asString(record.clinicName),
      clinicLogo: asString(record.clinicLogo),
      doctorName: asString(record.doctorName),
      doctorAvatar: asString(record.doctorAvatar),
      department: asString(record.department),
      date: asString(record.date),
      time: asString(record.time),
      type: asString(record.type),
      status: asString(record.status),
      clinicStatus: asString(record.clinicStatus),
      consultationFee: asNumber(record.consultationFee),
      appointmentType: asString(record.appointmentType),
      notes: asString(record.notes),
      prescriptionId:
        record.prescriptionId == null ? null : String(record.prescriptionId),
      invoiceId: record.invoiceId == null ? null : String(record.invoiceId),
      canReschedule: record.canReschedule === true,
      meeting: record.meeting
        ? {
            provider: asString(meeting.provider),
            status: asString(meeting.status),
            joinUrl: meeting.joinUrl == null ? null : String(meeting.joinUrl),
          }
        : null,
    };
  });
}

function mapInvoices(items: unknown): PatientPortalInvoice[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    return {
      id: asString(record.id),
      invoiceNo: asString(record.invoiceNo),
      clinicName: asString(record.clinicName),
      doctorName: asString(record.doctorName),
      date: asString(record.date),
      dueDate: asString(record.dueDate),
      status: asString(record.status),
      items: Array.isArray(record.items)
        ? record.items.map((invoiceItem) => {
            const entry = asRecord(invoiceItem);
            return {
              description: asString(entry.description),
              amount: asNumber(entry.amount),
            };
          })
        : [],
      discount: asNumber(record.discount),
      total: asNumber(record.total),
      amountPaid: asNumber(record.amountPaid),
      amountDue:
        record.amountDue == null
          ? asString(record.status) === "Paid"
            ? 0
            : asNumber(record.total)
          : asNumber(record.amountDue),
      currency: asString(record.currency, "INR"),
      paymentMethod:
        record.paymentMethod == null ? null : String(record.paymentMethod),
      paidDate: record.paidDate == null ? null : String(record.paidDate),
      paidTime: record.paidTime == null ? null : String(record.paidTime),
      refundStatus:
        record.refundStatus == null ? null : String(record.refundStatus),
      refundAmount:
        record.refundAmount == null ? null : asNumber(record.refundAmount),
      refundRequestedDate:
        record.refundRequestedDate == null
          ? null
          : String(record.refundRequestedDate),
      refundProcessedDate:
        record.refundProcessedDate == null
          ? null
          : String(record.refundProcessedDate),
      appointmentId:
        record.appointmentId == null ? null : String(record.appointmentId),
    };
  });
}

function mapPrescriptions(items: unknown): PatientPortalPrescription[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    return {
      id: asString(record.id),
      doctorName: asString(record.doctorName),
      doctorAvatar: asString(record.doctorAvatar),
      department: asString(record.department),
      clinicName: asString(record.clinicName),
      date: asString(record.date),
      time: asString(record.time),
      tenantId: asString(record.tenantId),
      tenantSlug: asString(record.tenantSlug),
      doctorId: asString(record.doctorId),
      branchId: asString(record.branchId),
      branchName: asString(record.branchName),
      departmentId: asString(record.departmentId),
      departmentName: asString(record.departmentName),
      diagnosis: asString(record.diagnosis),
      medicines: Array.isArray(record.medicines)
        ? record.medicines.map((medicine) => {
            const entry = asRecord(medicine);
            return {
              name: asString(entry.name),
              type: entry.type == null ? null : String(entry.type),
              dosage: asString(entry.dosage),
              frequency:
                entry.frequency == null ? null : String(entry.frequency),
              route: entry.route == null ? null : String(entry.route),
              duration: asString(entry.duration),
              instructions: asString(entry.instructions),
              quantity: entry.quantity == null ? null : String(entry.quantity),
              refills: entry.refills == null ? null : String(entry.refills),
            };
          })
        : [],
      advice: asString(record.advice),
      clinicalNotes: asString(record.clinicalNotes),
      examination: asString(record.examination),
      generalInstructions: asString(record.generalInstructions),
      symptoms: asStringArray(record.symptoms),
      allergies: asStringArray(record.allergies),
      followUpNotes: asString(record.followUpNotes),
      followUp: record.followUp == null ? null : String(record.followUp),
      appointmentId:
        record.appointmentId == null ? null : String(record.appointmentId),
      dispenseStatus: asDispenseStatus(record.dispenseStatus),
      refillRequestedAt:
        record.refillRequestedAt == null
          ? null
          : String(record.refillRequestedAt),
      // Only an explicit false blocks: an older backend sends nothing.
      canReorder: record.canReorder !== false,
      // Only an explicit true offers delivery: the clinic has to opt in.
      homeDeliveryAvailable: record.homeDeliveryAvailable === true,
      latestRefill: asLatestRefill(record.latestRefill),
    };
  });
}

function mapRecords(items: unknown): PatientPortalRecord[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    return {
      id: asString(record.id),
      title: asString(record.title),
      type: asString(record.type),
      date: asString(record.date),
      clinicName: asString(record.clinicName),
      doctorName: asString(record.doctorName),
      result: asString(record.result),
      status: asString(record.status),
      fileType: asString(record.fileType),
      time: record.time == null ? null : String(record.time),
      fileUrl: record.fileUrl == null ? null : normalizeAssetUrl(asString(record.fileUrl)),
      documentId:
        typeof record.documentId === "string" ? record.documentId : undefined,
      canDelete: record.canDelete === true,
    };
  });
}

function mapDoctors(items: unknown): PatientPortalDoctor[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    const name = asString(record.name);
    return {
      id: asString(record.id),
      name,
      avatar: asString(record.avatar, initials(name)),
      department: asString(record.department, "General Medicine"),
      clinicId: asString(record.clinicId),
      fee: asNumber(record.fee),
      experience: asNumber(record.experience),
      nextAvailable: asString(record.nextAvailable),
      rating: asNumber(record.rating, 4.8),
      languages: asStringArray(record.languages).length
        ? asStringArray(record.languages)
        : ["English"],
      videoConsult: asBoolean(record.videoConsult),
    };
  });
}

function mapClinics(
  rawClinics: unknown,
  doctors: PatientPortalDoctor[],
): PatientPortalClinic[] {
  const clinics = Array.isArray(rawClinics) ? rawClinics : [];
  const mappedClinics = clinics.map((item) => {
    const record = asRecord(item);
    const clinicId = asString(record.id);
    const clinicDoctors = doctors.filter(
      (doctor) => doctor.clinicId === clinicId,
    );
    const specialties = [
      ...new Set(
        clinicDoctors.map((doctor) => doctor.department).filter(Boolean),
      ),
    ];
    const name = asString(record.name);
    const slug = asString(record.slug);

    return {
      id: clinicId,
      name,
      slug,
      currency: asString(record.currency, "INR"),
      address: titleCaseSlug(slug),
      logo: initials(name),
      rating: clinicDoctors.length
        ? Number(
            (
              clinicDoctors.reduce((sum, doctor) => sum + doctor.rating, 0) /
              clinicDoctors.length
            ).toFixed(1),
          )
        : 4.8,
      doctors: clinicDoctors.length,
      specialties: specialties.length ? specialties : ["General Medicine"],
    };
  });

  if (mappedClinics.length) {
    return mappedClinics;
  }

  return [
    ...new Set(doctors.map((doctor) => doctor.clinicId).filter(Boolean)),
  ].map((clinicId) => {
    const clinicDoctors = doctors.filter(
      (doctor) => doctor.clinicId === clinicId,
    );
    const name = clinicDoctors[0]?.department
      ? `${clinicDoctors[0].department} Clinic`
      : "Linked Clinic";
    const specialties = [
      ...new Set(
        clinicDoctors.map((doctor) => doctor.department).filter(Boolean),
      ),
    ];

    return {
      id: clinicId,
      name,
      slug: "",
      currency: "INR",
      address: "Linked Clinic",
      logo: initials(name),
      rating: clinicDoctors.length
        ? Number(
            (
              clinicDoctors.reduce((sum, doctor) => sum + doctor.rating, 0) /
              clinicDoctors.length
            ).toFixed(1),
          )
        : 4.8,
      doctors: clinicDoctors.length,
      specialties: specialties.length ? specialties : ["General Medicine"],
    };
  });
}

function mapRecentActivity(items: unknown): PatientPortalRecentActivity[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    return {
      id: asString(record.id),
      type: asString(record.type, "activity"),
      text: asString(record.text),
      date: asString(record.date),
      time: asString(record.time),
    };
  });
}

function mapEmrVitals(items: unknown): PatientPortalEmrVital[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    return {
      id: asString(record.id),
      date: asString(record.date),
      bp: asString(record.bp),
      pulse: asNumber(record.pulse),
      spo2: asNumber(record.spo2),
      temp: asNumber(record.temp),
      weight: asNumber(record.weight),
      height: asNumber(record.height),
      bmi: asNumber(record.bmi),
      sugar: asNullableNumber(record.sugar),
      clinic: asString(record.clinic),
      doctor: asString(record.doctor),
    };
  });
}

function mapEmrConditions(items: unknown): PatientPortalEmrCondition[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    return {
      id: asString(record.id),
      name: asString(record.name),
      status: asString(record.status),
      diagnosedDate: asString(record.diagnosedDate),
      doctor: asString(record.doctor),
      severity: asString(record.severity),
      notes: asString(record.notes),
    };
  });
}

function mapEmrMedications(items: unknown): PatientPortalEmrMedication[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    return {
      id: asString(record.id),
      name: asString(record.name),
      dosage: asString(record.dosage),
      frequency: asString(record.frequency),
      prescribedBy: asString(record.prescribedBy),
      startDate: asString(record.startDate),
      condition: asString(record.condition),
      status: asString(record.status),
      refillDate: record.refillDate == null ? null : String(record.refillDate),
    };
  });
}

function mapEmrImmunizations(items: unknown): PatientPortalEmrImmunization[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    return {
      id: asString(record.id),
      name: asString(record.name),
      date: asString(record.date),
      dose: asString(record.dose),
      provider: asString(record.provider),
      nextDue: record.nextDue == null ? null : String(record.nextDue),
    };
  });
}

function mapEmrVisitNotes(items: unknown): PatientPortalEmrVisitNote[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    return {
      id: asString(record.id),
      date: asString(record.date),
      doctor: asString(record.doctor),
      department: asString(record.department),
      clinic: asString(record.clinic),
      chiefComplaint: asString(record.chiefComplaint),
      examination: asString(record.examination),
      assessment: asString(record.assessment),
      plan: asString(record.plan),
    };
  });
}

function mapEmrFamilyHistory(items: unknown): PatientPortalEmrFamilyHistory[] {
  if (!Array.isArray(items)) {
    return [];
  }

  return items.map((item) => {
    const record = asRecord(item);
    return {
      relation: asString(record.relation),
      age:
        typeof record.age === "number" && Number.isFinite(record.age)
          ? record.age
          : null,
      conditions: asStringArray(record.conditions),
      status: asString(record.status),
    };
  });
}

/** The registration and intake fields, empty — for a patient not yet loaded. */
export const EMPTY_PORTAL_PATIENT_DETAILS = {
  alternatePhone: "",
  occupation: "",
  familyRelation: "",
  guardianName: "",
  guardianRelationship: "",
  referralSource: "",
  concernAreas: [],
  concernDetail: "",
  concernDuration: "",
  concernAreaAffected: "",
  pastTreatments: "",
  pregnancyStatus: "",
  photoConsentRecord: false,
  photoConsentEducation: false,
  photoConsentMarketing: false,
  aiAssistConsent: false,
  aiRecordingConsent: false,
  intakeDeclarationAccepted: false,
  intakeCapturedAt: "",
  intakeCompletedByName: "",
  primaryDoctor: "",
  branch: "",
  registeredDate: "",
} satisfies Partial<PatientPortalData["patient"]>;

export const emptyPatientPortalData: PatientPortalData = {
  patient: {
    ...EMPTY_PORTAL_PATIENT_DETAILS,
    id: "",
    patientNumber: "",
    name: "",
    email: "",
    phone: "",
    gender: "",
    dateOfBirth: "",
    age: 0,
    bloodGroup: "",
    address: "",
    city: "",
    state: "",
    pincode: "",
    emergencyContact: "",
    emergencyPhone: "",
    relationship: "",
    insuranceProvider: "",
    policyNumber: "",
    insuranceExpiry: "",
    allergies: [],
    medicalHistory: [],
    currentMedications: [],
    avatar: "",
    avatarUrl: "",
  },
  appointments: [],
  invoices: [],
  prescriptions: [],
  records: [],
  clinics: [],
  clinicDoctors: [],
  recentActivity: [],
  emr: {
    vitals: [],
    conditions: [],
    medications: [],
    immunizations: [],
    visitNotes: [],
    familyHistory: [],
  },
};

export async function getPatientPortalDashboard(): Promise<PatientPortalData> {
  const response = await clientApi<Record<string, unknown>>(
    "/patient-portal/dashboard",
  );
  const patient = asRecord(response.patient);
  const clinicDoctors = mapDoctors(response.clinicDoctors);
  const clinics = mapClinics(response.clinics, clinicDoctors);

  return {
    patient: {
      id: String(patient.id ?? ""),
      patientNumber: String(patient.patientNumber ?? ""),
      name: String(patient.fullName ?? ""),
      email: String(patient.email ?? ""),
      phone: String(patient.phone ?? ""),
      gender: String(patient.gender ?? ""),
      dateOfBirth: String(patient.dateOfBirth ?? ""),
      age: calculateAge(String(patient.dateOfBirth ?? "")),
      bloodGroup: String(patient.bloodGroup ?? ""),
      address: String(patient.address ?? ""),
      city: String(patient.city ?? ""),
      state: String(patient.state ?? ""),
      pincode: String(patient.pincode ?? ""),
      emergencyContact: String(patient.emergencyContact ?? ""),
      emergencyPhone: String(patient.emergencyPhone ?? ""),
      relationship: String(patient.relationship ?? ""),
      insuranceProvider: String(patient.insuranceProvider ?? ""),
      policyNumber: String(patient.policyNumber ?? ""),
      insuranceExpiry: String(patient.insuranceExpiry ?? ""),
      allergies: Array.isArray(patient.allergies)
        ? (patient.allergies as string[])
        : [],
      medicalHistory: Array.isArray(patient.medicalHistory)
        ? (patient.medicalHistory as string[])
        : [],
      currentMedications: Array.isArray(patient.currentMedications)
        ? (patient.currentMedications as string[])
        : [],
      avatar: initials(String(patient.fullName ?? "")),
      avatarUrl: normalizeAssetUrl(asString(patient.avatarUrl)),
      alternatePhone: asString(patient.alternatePhone),
      occupation: asString(patient.occupation),
      familyRelation: asString(patient.familyRelation),
      guardianName: asString(patient.guardianName),
      guardianRelationship: asString(patient.guardianRelationship),
      referralSource: asString(patient.referralSource),
      concernAreas: Array.isArray(patient.concernAreas)
        ? (patient.concernAreas as string[])
        : [],
      concernDetail: asString(patient.concernDetail),
      concernDuration: asString(patient.concernDuration),
      concernAreaAffected: asString(patient.concernAreaAffected),
      pastTreatments: asString(patient.pastTreatments),
      pregnancyStatus: asString(patient.pregnancyStatus),
      photoConsentRecord: patient.photoConsentRecord === true,
      photoConsentEducation: patient.photoConsentEducation === true,
      photoConsentMarketing: patient.photoConsentMarketing === true,
      aiAssistConsent: patient.aiAssistConsent === true,
      aiRecordingConsent: patient.aiRecordingConsent === true,
      intakeDeclarationAccepted: patient.intakeDeclarationAccepted === true,
      intakeCapturedAt: asString(patient.intakeCapturedAt),
      intakeCompletedByName: asString(patient.intakeCompletedByName),
      primaryDoctor: asString(patient.primaryDoctor),
      branch: asString(patient.branch),
      registeredDate: asString(patient.createdAt),
    },
    appointments: mapAppointments(response.appointments),
    invoices: mapInvoices(response.invoices),
    prescriptions: mapPrescriptions(response.prescriptions),
    records: mapRecords(response.records),
    clinics,
    clinicDoctors,
    recentActivity: mapRecentActivity(response.recentActivity),
    emr: {
      vitals: mapEmrVitals(
        (response.emr as Record<string, unknown> | undefined)?.vitals,
      ),
      conditions: mapEmrConditions(
        (response.emr as Record<string, unknown> | undefined)?.conditions,
      ),
      medications: mapEmrMedications(
        (response.emr as Record<string, unknown> | undefined)?.medications,
      ),
      immunizations: mapEmrImmunizations(
        (response.emr as Record<string, unknown> | undefined)?.immunizations,
      ),
      visitNotes: mapEmrVisitNotes(
        (response.emr as Record<string, unknown> | undefined)?.visitNotes,
      ),
      familyHistory: mapEmrFamilyHistory(
        (response.emr as Record<string, unknown> | undefined)?.familyHistory,
      ),
    },
  };
}

export async function updatePatientPortalProfile(
  payload: Record<string, unknown>,
): Promise<void> {
  await clientApi("/patient-auth/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function getPatientBookingTenants(): Promise<
  PatientBookingTenant[]
> {
  const response = await clientApi<unknown[]>(
    "/patient-portal/booking/tenants",
  );
  if (!Array.isArray(response)) {
    return [];
  }

  return response.map((item) => {
    const record = asRecord(item);
    return {
      id: asString(record.id),
      name: asString(record.name),
      slug: asString(record.slug),
    };
  });
}

/**
 * Where a booking read goes.
 *
 * The clinic website reads doctors, services and free slots BEFORE the visitor
 * has identified themselves, so it uses the unauthenticated `public/` twins,
 * which resolve the clinic from the request host and therefore take no tenant
 * id at all. The signed-in portal keeps the guarded routes. Both answer the
 * same shape, so only the URL differs — the mappers below are shared.
 */
function bookingBrowseUrl(
  segment: string,
  tenantId: string,
  publicBrowse: boolean | undefined,
  extra?: Record<string, string>,
): string {
  const params = new URLSearchParams(extra ?? {});
  if (publicBrowse) {
    const query = params.toString();
    return `/patient-portal/public/booking/${segment}${query ? `?${query}` : ""}`;
  }

  params.set("tenantId", tenantId);
  return `/patient-portal/booking/${segment}?${params.toString()}`;
}

export async function getPatientBookingDoctors(
  tenantId: string,
  options?: { publicBrowse?: boolean },
): Promise<PatientBookingDoctorMeta[]> {
  const response = await clientApi<unknown[]>(
    bookingBrowseUrl("doctors", tenantId, options?.publicBrowse),
  );

  if (!Array.isArray(response)) {
    return [];
  }

  return response.map((item) => {
    const record = asRecord(item);
    const fullName = asString(record.fullName);
    const specialization =
      record.specialization == null ? null : String(record.specialization);
    const departmentName =
      record.departmentName == null ? null : String(record.departmentName);
    return {
      id: asString(record.id),
      name: fullName,
      avatar: initials(fullName),
      fullName,
      department: specialization ?? departmentName ?? "General Medicine",
      specialization,
      fee: asNumber(record.fee),
      experience: asNumber(record.experience),
      languages: asStringArray(record.languages),
      videoConsult: asBoolean(record.videoConsult),
      rating: 4.8,
      nextAvailable: "",
      departmentId:
        record.departmentId == null ? null : String(record.departmentId),
      departmentName,
      branchId: record.branchId == null ? null : String(record.branchId),
      branchName: record.branchName == null ? null : String(record.branchName),
      locations: Array.isArray(record.locations)
        ? record.locations
            .map((location) => {
              const entry = asRecord(location);
              return {
                branchId: asString(entry.branchId),
                branchName: asString(entry.branchName),
                departmentId: asString(entry.departmentId),
                departmentName: asString(entry.departmentName),
              };
            })
            .filter(
              (location) =>
                location.branchId &&
                location.branchName &&
                location.departmentId &&
                location.departmentName,
            )
        : [],
      consultationTypes: Array.isArray(record.consultationTypes)
        ? record.consultationTypes
            .map((type) => {
              const entry = asRecord(type);
              return {
                id: asString(entry.id),
                name: asString(entry.name),
                durationMinutes: asNumber(entry.durationMinutes),
                amount: asNumber(entry.amount),
              };
            })
            .filter((type) => type.id && type.name)
        : [],
    };
  });
}

export async function getPatientBookingAvailability(input: {
  tenantId: string;
  doctorId: string;
  branchId: string;
  appointmentDate: string;
  visitType?: string;
  publicBrowse?: boolean;
}): Promise<PatientBookingAvailability> {
  const extra: Record<string, string> = {
    doctorId: input.doctorId,
    branchId: input.branchId,
    appointmentDate: input.appointmentDate,
  };
  if (input.visitType) {
    extra.visitType = input.visitType;
  }

  const response = await clientApi<Record<string, unknown>>(
    bookingBrowseUrl("availability", input.tenantId, input.publicBrowse, extra),
  );

  const slotsRaw = Array.isArray(response.slots) ? response.slots : [];
  return {
    doctorId: asString(response.doctorId),
    branchId: asString(response.branchId),
    appointmentDate: asString(response.appointmentDate),
    visitType: asString(response.visitType),
    slots: slotsRaw.map((slot) => {
      const record = asRecord(slot);
      return {
        scheduleId: asString(record.scheduleId),
        scheduleSessionId: asString(record.scheduleSessionId),
        appointmentDate: asString(record.appointmentDate),
        startTime: asString(record.startTime),
        endTime: asString(record.endTime),
        visitType: asString(record.visitType),
        bookedCount: asNumber(record.bookedCount),
        maxPatientsPerSlot: asNumber(record.maxPatientsPerSlot),
        availableCount: asNumber(record.availableCount),
        isAvailable: asBoolean(record.isAvailable),
      };
    }),
  };
}

function mapProcedureBookingOptions(
  response: unknown[],
): PatientProcedureBookingOption[] {
  return response.map((item) => {
    const record = asRecord(item);
    const procedures = Array.isArray(record.procedures)
      ? record.procedures.map((procedure) => {
          const procedureRecord = asRecord(procedure);
          return {
            procedureId: asString(procedureRecord.procedureId),
            procedureCode: asString(procedureRecord.procedureCode),
            procedureName: asString(procedureRecord.procedureName),
            count: asNumber(procedureRecord.count, 1),
          };
        })
      : undefined;
    return {
      id: asString(record.id),
      code: asString(record.code),
      name: asString(record.name),
      description:
        record.description == null ? null : String(record.description),
      departmentId:
        record.departmentId == null ? null : String(record.departmentId),
      departmentName:
        record.departmentName == null ? null : String(record.departmentName),
      bookingType: record.bookingType === "package" ? "package" : "catalog",
      visitType: record.visitType === "Surgery" ? "Surgery" : "Procedure",
      estimatedDurationMinutes: asNumber(record.estimatedDurationMinutes),
      price: asNumber(record.price),
      procedureCount:
        record.procedureCount == null ? undefined : asNumber(record.procedureCount),
      individualTotal:
        record.individualTotal == null
          ? undefined
          : asNumber(record.individualTotal),
      roomCharges:
        record.roomCharges == null ? undefined : asNumber(record.roomCharges),
      packagePrice:
        record.packagePrice == null ? undefined : asNumber(record.packagePrice),
      packageSubtotal:
        record.packageSubtotal == null
          ? undefined
          : asNumber(record.packageSubtotal),
      gstPercent:
        record.gstPercent == null ? undefined : asNumber(record.gstPercent),
      gstAmount:
        record.gstAmount == null ? undefined : asNumber(record.gstAmount),
      savings: record.savings == null ? undefined : asNumber(record.savings),
      procedures,
    };
  });
}

export async function getPatientBookingProcedureCatalog(
  tenantId: string,
  options?: { publicBrowse?: boolean },
): Promise<PatientProcedureBookingOption[]> {
  const response = await clientApi<unknown[]>(
    bookingBrowseUrl("procedures/catalog", tenantId, options?.publicBrowse),
  );
  return Array.isArray(response) ? mapProcedureBookingOptions(response) : [];
}

export async function getPatientBookingProcedurePackages(
  tenantId: string,
  options?: { publicBrowse?: boolean },
): Promise<PatientProcedureBookingOption[]> {
  const response = await clientApi<unknown[]>(
    bookingBrowseUrl("procedures/packages", tenantId, options?.publicBrowse),
  );
  return Array.isArray(response) ? mapProcedureBookingOptions(response) : [];
}

export async function createPatientBooking(
  payload: CreatePatientBookingPayload,
  options?: { idempotencyKey?: string },
): Promise<PatientPortalAppointment> {
  const headers = new Headers();
  if (options?.idempotencyKey) {
    headers.set("idempotency-key", options.idempotencyKey);
  }

  const response = await clientApi<Record<string, unknown>>(
    "/patient-portal/booking/appointments",
    {
      method: "POST",
      body: JSON.stringify(payload),
      headers,
    },
  );

  const mapped = mapAppointments([response]);
  return (
    mapped[0] ?? {
      id: "",
      clinicName: "",
      clinicLogo: "",
      doctorName: "",
      doctorAvatar: "",
      department: "",
      date: "",
      time: "",
      type: "",
      status: "",
      consultationFee: 0,
      appointmentType: "",
      notes: "",
      prescriptionId: null,
      invoiceId: null,
      canReschedule: false,
      meeting: null,
    }
  );
}

export async function createPatientProcedureBooking(
  payload: CreatePatientProcedureBookingPayload,
): Promise<PatientProcedureBookingResult> {
  const response = await clientApi<Record<string, unknown>>(
    "/patient-portal/booking/procedures",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );

  return {
    id: asString(response.id),
    procedureBookingId: asString(response.procedureBookingId),
    appointmentId: asString(response.appointmentId),
    invoiceId: response.invoiceId == null ? null : String(response.invoiceId),
    bookingType: response.bookingType === "package" ? "package" : "catalog",
    displayName: asString(response.displayName),
    totalCost: asNumber(response.totalCost),
    visitType: response.visitType === "Surgery" ? "Surgery" : "Procedure",
  };
}

export async function getPatientAppointmentRescheduleAvailability(
  appointmentId: string,
  input: { appointmentDate: string },
): Promise<PatientBookingAvailability> {
  const params = new URLSearchParams({
    appointmentDate: input.appointmentDate,
  });

  const response = await clientApi<Record<string, unknown>>(
    `/patient-portal/booking/appointments/${appointmentId}/availability?${params.toString()}`,
  );

  const slotsRaw = Array.isArray(response.slots) ? response.slots : [];
  return {
    doctorId: asString(response.doctorId),
    branchId: asString(response.branchId),
    appointmentDate: asString(response.appointmentDate),
    visitType: asString(response.visitType),
    slots: slotsRaw.map((slot) => {
      const record = asRecord(slot);
      return {
        scheduleId: asString(record.scheduleId),
        scheduleSessionId: asString(record.scheduleSessionId),
        appointmentDate: asString(record.appointmentDate),
        startTime: asString(record.startTime),
        endTime: asString(record.endTime),
        visitType: asString(record.visitType),
        bookedCount: asNumber(record.bookedCount),
        maxPatientsPerSlot: asNumber(record.maxPatientsPerSlot),
        availableCount: asNumber(record.availableCount),
        isAvailable: asBoolean(record.isAvailable),
      };
    }),
  };
}

export async function reschedulePatientAppointment(
  appointmentId: string,
  payload: ReschedulePatientPortalAppointmentInput,
): Promise<PatientPortalAppointment> {
  const response = await clientApi<Record<string, unknown>>(
    `/patient-portal/booking/appointments/${appointmentId}/reschedule`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );

  const mapped = mapAppointments([response]);
  return (
    mapped[0] ?? {
      id: appointmentId,
      clinicName: "",
      clinicLogo: "",
      doctorName: "",
      doctorAvatar: "",
      department: "",
      date: payload.appointmentDate,
      time: payload.startTime,
      type: "",
      status: "",
      consultationFee: 0,
      appointmentType: "",
      notes: payload.notes ?? "",
      prescriptionId: null,
      invoiceId: null,
      canReschedule: false,
      meeting: null,
    }
  );
}

export async function cancelPatientAppointment(
  appointmentId: string,
): Promise<PatientPortalAppointment> {
  const response = await clientApi<Record<string, unknown>>(
    `/patient-portal/booking/appointments/${appointmentId}/cancel`,
    {
      method: "PATCH",
    },
  );

  const mapped = mapAppointments([response]);
  return (
    mapped[0] ?? {
      id: appointmentId,
      clinicName: "",
      clinicLogo: "",
      doctorName: "",
      doctorAvatar: "",
      department: "",
      date: "",
      time: "",
      type: "",
      status: "Cancelled",
      consultationFee: 0,
      appointmentType: "",
      notes: "",
      prescriptionId: null,
      invoiceId: null,
      canReschedule: false,
      meeting: null,
    }
  );
}

/**
 * Whether the server considers this invoice settled.
 *
 * Read back before a payment retry: a booking can be fully paid while the client
 * believes it failed, because verification runs after the money has moved.
 * Anything other than a clear "paid" answers false, so an unknown status never
 * reads as success.
 */
/**
 * Ask our server to check with the payment gateway where this invoice's online
 * payment stands, recording any payment the browser never reported.
 */
export async function checkPatientInvoicePayment(
  invoiceId: string,
): Promise<"paid" | "processing" | "unpaid"> {
  const response = await clientApi<{ state?: unknown }>(
    `/patient-portal/invoices/${invoiceId}/payments/check`,
    { method: "POST" },
  );
  const state = response?.state;
  return state === "paid" || state === "processing" ? state : "unpaid";
}

export async function isPatientInvoiceSettled(
  invoiceId: string,
): Promise<boolean> {
  const response = await clientApi<Record<string, unknown>>(
    `/patient-portal/invoices/${invoiceId}`,
    { cache: "no-store" },
  );
  const [invoice] = mapInvoices([response]);
  return invoice?.status?.toLowerCase() === "paid";
}

export async function createPatientBookingPaymentOrder(
  invoiceId: string,
): Promise<PatientBookingPaymentOrder> {
  return clientApi<PatientBookingPaymentOrder>(
    `/patient-portal/booking/invoices/${invoiceId}/payments/create-order`,
    {
      method: "POST",
    },
  );
}

export async function verifyPatientBookingPayment(
  invoiceId: string,
  payload: VerifyPatientBookingPaymentPayload,
): Promise<PatientPortalInvoice> {
  const response = await clientApi<Record<string, unknown>>(
    `/patient-portal/booking/invoices/${invoiceId}/payments/verify`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );

  const mapped = mapInvoices([response]);
  return (
    mapped[0] ?? {
      id: invoiceId,
      invoiceNo: "",
      clinicName: "",
      doctorName: "",
      date: "",
      dueDate: "",
      status: "",
      items: [],
      discount: 0,
      total: 0,
      currency: "INR",
      paymentMethod: null,
      paidDate: null,
      refundStatus: null,
      refundAmount: null,
      refundRequestedDate: null,
      refundProcessedDate: null,
      appointmentId: null,
    }
  );
}

export async function createPatientInvoicePaymentOrder(
  invoiceId: string,
): Promise<PatientBookingPaymentOrder> {
  return clientApi<PatientBookingPaymentOrder>(
    `/patient-portal/invoices/${invoiceId}/payments/create-order`,
    {
      method: "POST",
    },
  );
}

export async function verifyPatientInvoicePayment(
  invoiceId: string,
  payload: VerifyPatientBookingPaymentPayload,
): Promise<PatientPortalInvoice> {
  const response = await clientApi<Record<string, unknown>>(
    `/patient-portal/invoices/${invoiceId}/payments/verify`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );

  const mapped = mapInvoices([response]);
  return (
    mapped[0] ?? {
      id: invoiceId,
      invoiceNo: "",
      clinicName: "",
      doctorName: "",
      date: "",
      dueDate: "",
      status: "",
      items: [],
      discount: 0,
      total: 0,
      currency: "INR",
      paymentMethod: null,
      paidDate: null,
      refundStatus: null,
      refundAmount: null,
      refundRequestedDate: null,
      refundProcessedDate: null,
      appointmentId: null,
    }
  );
}

export function getPatientInvoicePdfUrl(
  invoiceId: string,
  disposition: "inline" | "attachment" = "attachment",
): string {
  const params = new URLSearchParams({ disposition });
  return `/api/v1/patient-portal/invoices/${invoiceId}/pdf?${params.toString()}`;
}

export interface PatientPrescriptionReorderResult {
  requested: boolean;
  requestedAt: string;
}

/**
 * Asks the clinic to dispense a prescription again. There is no pharmacy order
 * pipeline behind the portal — this puts the request on the patient's
 * communication register and on the bells of whoever dispenses.
 */
export async function requestPatientPrescriptionReorder(
  prescriptionId: string,
  note?: string,
  fulfilment?: {
    mode: PatientPortalRefillFulfilment;
    address?: string;
    phone?: string;
  },
): Promise<PatientPrescriptionReorderResult> {
  const body: Record<string, string> = note?.trim() ? { note: note.trim() } : {};
  // Pickup is the server's default, so only a delivery says anything.
  if (fulfilment?.mode === "delivery") {
    body.fulfilmentMode = "delivery";
    body.deliveryAddress = fulfilment.address?.trim() ?? "";
    if (fulfilment.phone?.trim()) {
      body.deliveryPhone = fulfilment.phone.trim();
    }
  }
  return clientApi<PatientPrescriptionReorderResult>(
    `/patient-portal/prescriptions/${prescriptionId}/reorder`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function getPatientPrescriptionPdfUrl(
  prescriptionId: string,
  disposition: "inline" | "attachment" = "attachment",
): string {
  const params = new URLSearchParams({ disposition });
  return `/api/v1/patient-portal/prescriptions/${prescriptionId}/pdf?${params.toString()}`;
}

export function getPatientAppointmentSummaryPdfUrl(
  appointmentId: string,
  disposition: "inline" | "attachment" = "attachment",
): string {
  const params = new URLSearchParams({ disposition });
  return `/api/v1/patient-portal/appointments/${appointmentId}/summary/pdf?${params.toString()}`;
}

export function getPatientVitalPdfUrl(
  vitalId: string,
  disposition: "inline" | "attachment" = "attachment",
): string {
  const params = new URLSearchParams({ disposition });
  return `/api/v1/patient-portal/vitals/${vitalId}/pdf?${params.toString()}`;
}

export function getPatientLabReportPdfUrl(
  orderId: string,
  disposition: "inline" | "attachment" = "attachment",
): string {
  const params = new URLSearchParams({ disposition });
  return `/api/v1/patient-portal/lab-reports/${orderId}/pdf?${params.toString()}`;
}

export function getPatientEmrPdfUrl(
  disposition: "inline" | "attachment" = "attachment",
): string {
  const params = new URLSearchParams({ disposition });
  return `/api/v1/patient-portal/emr/pdf?${params.toString()}`;
}

/** An advised plan as the patient sees it (no staff-only working). */
export interface PatientPortalAdvisedPlan {
  id: string;
  estimateNo: string;
  name: string;
  planType: string;
  status: string;
  advisedByName: string | null;
  advisedOn: string;
  validTill: string;
  discountPercent: string;
  note: string | null;
  invoiceNumber: string | null;
  items: Array<{
    name: string;
    area: string | null;
    sessions: number;
    rate: number;
    gstPercent: number;
    intervalWeeks: number | null;
    intervalDays: number | null;
  }>;
}

/** The clinic's patient record (its Patient Detail), one per clinic. */
export interface PatientPortalHealthRecord {
  tenantId: string;
  clinicName: string;
  journey: PatientJourney;
  advisedPlans: PatientPortalAdvisedPlan[];
  /**
   * The clinic's last contact (YYYY-MM-DD): a call or message the clinic
   * logged, or a chat message either way. Null when there has been none.
   */
  lastContactDate?: string | null;
}

export async function getPatientPortalHealthRecords(): Promise<
  PatientPortalHealthRecord[]
> {
  return clientApi<PatientPortalHealthRecord[]>(
    "/patient-portal/health-record",
    { cache: "no-store" },
  );
}

/**
 * The patient uploads a report from an outside lab. Filed with their clinic,
 * read by AI and shown to the doctor; the lab verifies it into the order.
 */
export async function uploadPatientPortalLabReport(input: {
  tenantId: string;
  externalLabName?: string;
  reportDate?: string;
  file: File;
}): Promise<void> {
  const formData = new FormData();
  // Fields before the file, as the multipart reader takes them in order.
  formData.append("tenantId", input.tenantId);
  if (input.externalLabName?.trim()) {
    formData.append("externalLabName", input.externalLabName.trim());
  }
  if (input.reportDate) formData.append("reportDate", input.reportDate);
  formData.append("file", input.file);
  await clientApi("/patient-portal/lab-reports", {
    method: "POST",
    body: formData,
  });
}

/** The patient adds a document of their own, filed at the clinic they choose. */
export async function uploadPatientPortalDocument(input: {
  tenantId: string;
  title?: string;
  file: File;
}): Promise<{ id: string; title: string }> {
  const formData = new FormData();
  // Fields before the file, as the multipart reader takes them in order.
  formData.append("tenantId", input.tenantId);
  if (input.title?.trim()) formData.append("title", input.title.trim());
  formData.append("file", input.file);
  return clientApi<{ id: string; title: string }>("/patient-portal/documents", {
    method: "POST",
    body: formData,
  });
}

/** Removes a document the patient added; the server refuses the clinic's files. */
export async function deletePatientPortalDocument(
  documentId: string,
): Promise<void> {
  await clientApi(`/patient-portal/documents/${encodeURIComponent(documentId)}`, {
    method: "DELETE",
  });
}
