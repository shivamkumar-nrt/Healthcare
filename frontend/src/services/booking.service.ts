"use client";

import { clientApi } from "@/lib/client-api";

/** One procedure a package covers, from the template it was bought from. */
export interface PatientPackageProcedure {
  procedureId: string;
  procedureName: string;
  count: number;
}

export interface PatientPackageSummary {
  id: string;
  /**
   * The procedure package it was bought from; null when recorded free-hand,
   * absent from older API builds.
   */
  procedurePackageId?: string | null;
  packageName: string;
  status: "active" | "completed" | "expired";
  sittingsPurchased: number;
  sittingsCompleted: number;
  sittingsRemaining: number;
  lastSittingDate: string | null;
  gapDays: number;
  nextEligibleDate: string | null;
  expiryDate: string;
  assignedDoctorName: string | null;
  /**
   * What the sittings cover. Empty for a package recorded free-hand at the desk
   * rather than bought from a template, and absent from older API builds — so
   * always read it defensively.
   */
  procedures?: PatientPackageProcedure[];
  /**
   * Still owed on the bill the package was sold on — e.g. the half not paid
   * up front. 0 (or absent, on older API builds) when nothing is owed.
   */
  balanceDue?: number;
  balanceInvoiceNumber?: string | null;
}

/**
 * Consolidated pre-booking patient snapshot powering the Reception Booking
 * screen. Mirrors the backend `PatientBookingSnapshotResponseDto`
 * (GET /booking/patients/:patientId/snapshot).
 */
export interface PatientBookingSnapshot {
  patient: {
    id: string;
    fullName: string;
    patientNumber: string;
    gender: string | null;
    age: number | null;
    phone: string | null;
  };
  lastVisit: string | null;
  lastDoctorSeen: string | null;
  lastProcedure: string | null;
  upcomingAppointments: number;
  outstandingBalance: number;
  advisedFollowUp: string | null;
  packageTrackingAvailable: boolean;
  activePackages: PatientPackageSummary[];
  expiredPackages: PatientPackageSummary[];
  pendingSittings: number;
}

export type BookingProviderType = "doctor" | "therapist" | "aesthetic-consultant";

/** A bookable provider (doctor or therapist) in the shared doctor-meta shape. */
export interface BookingProvider {
  id: string;
  fullName: string;
  specialization: string | null;
  departmentId: string | null;
  departmentName: string | null;
  branchId: string | null;
  branchName: string | null;
  fee: number;
  experience: number;
  /**
   * The consultations they offer, from staff onboarding: a doctor's consult
   * types, or a therapist's fee types for the therapist fee on a procedure.
   */
  consultationTypes?: ProviderConsultationType[];
}

/** A consultation a doctor offers and what it costs. */
export interface ProviderConsultationType {
  id: string;
  name: string;
  durationMinutes: number;
  amount: number;
}

export type ReceptionVisitTimingMode =
  "sequential" | "parallel" | "independent";

export interface ReceptionVisitConsultInput {
  doctorId: string;
  departmentId: string;
  branchId: string;
  appointmentDate: string;
  startTime: string;
  /** The consultation's length; defaults to the doctor's slot length. */
  durationMinutes?: number;
  visitType?: string;
  consultType?: string;
  reason?: string;
  notes?: string;
  /** Services to charge on the consultation appointment. */
  services?: ReceptionVisitServiceInput[];
}

export interface ReceptionVisitProcedureInput {
  kind: "catalog" | "package-sitting";
  branchId: string;
  /** Required, except on an Aesthetic Consultation where it is optional. */
  therapistId?: string;
  /** The Aesthetic Consultant; required on an Aesthetic Consultation. */
  consultantId?: string;
  /** One of the therapist's own fee types; the API prices it and bills it. */
  therapistFeeType?: string;
  /** Required for a new (catalog) procedure; resolved server-side for a sitting. */
  procedureId?: string;
  scheduledDate: string;
  scheduledTime: string;
  durationMinutes: number;
  roomId?: string;
  roomLabel?: string;
  patientPackageId?: string;
  specialInstructions?: string;
  /** Billable extras for the session, on top of the procedure itself. */
  services?: ReceptionVisitServiceInput[];
}

/** A service booked onto one half of the visit. */
export interface ReceptionVisitServiceInput {
  procedureCatalogId?: string;
  name?: string;
  quantity: number;
  unitPrice: number;
}

export interface ReceptionVisitServiceResult {
  procedureCatalogId: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface ReceptionVisitPayload {
  patientId: string;
  timingMode?: ReceptionVisitTimingMode;
  gapOverride?: boolean;
  sendConfirmation?: boolean;
  clientRequestId?: string;
  consult?: ReceptionVisitConsultInput;
  procedure?: ReceptionVisitProcedureInput;
}

export interface ReceptionVisitConsultResult {
  appointmentId: string;
  tokenNumber: string | null;
  doctorId: string;
  branchId: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  visitType: string;
  fee: number;
  services?: ReceptionVisitServiceResult[];
}

export interface ReceptionVisitProcedureResult {
  scheduledCaseId: string;
  kind: "catalog" | "package-sitting";
  procedureId: string;
  procedureName: string;
  therapistId: string | null;
  consultantId: string | null;
  branchId: string;
  roomId: string | null;
  roomLabel: string | null;
  scheduledDate: string;
  scheduledTime: string;
  durationMinutes: number;
  fee: number;
  patientPackageId: string | null;
  sittingNumber: number | null;
  sittingsRemaining: number | null;
  additionalServices?: ReceptionVisitServiceResult[];
}

export interface ReceptionVisitResult {
  visitId: string;
  reference: string;
  timingMode: ReceptionVisitTimingMode;
  patientId: string;
  consult: ReceptionVisitConsultResult | null;
  procedure: ReceptionVisitProcedureResult | null;
  appointmentIds: string[];
  totals: {
    consultFee: number;
    procedureFee: number;
    /** Services booked on either half. Absent on visits booked before these. */
    servicesFee?: number;
    total: number;
    currency: string;
  };
  confirmation: {
    message: string;
    whatsappTo: string | null;
    emailTo: string | null;
  };
  confirmationSent: boolean;
}

/** The edit payload: the booking payload, plus why a dropped half went. */
export type UpdateVisitPayload = ReceptionVisitPayload & {
  cancelReason?: string;
};

export interface VisitEditServiceLine {
  procedureCatalogId: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
  source: string;
}

/** What the wizard opens on when a booking is edited. */
export interface VisitEditState {
  visitId: string | null;
  reference: string | null;
  patientId: string;
  timingMode: string;
  consult: {
    appointmentId: string;
    doctorId: string;
    departmentId: string;
    branchId: string;
    appointmentDate: string;
    startTime: string;
    durationMinutes: number;
    consultType: string | null;
    notes: string | null;
    status: string;
    services: VisitEditServiceLine[];
  } | null;
  procedure: {
    scheduledCaseId: string;
    kind: "catalog" | "package-sitting";
    procedureId: string;
    procedureName: string;
    /** The default Aesthetic Consultation, booked with a consultant. */
    isAestheticConsultation?: boolean;
    therapistId: string | null;
    consultantId?: string | null;
    branchId: string;
    roomId: string | null;
    roomLabel: string | null;
    scheduledDate: string;
    scheduledTime: string;
    durationMinutes: number;
    patientPackageId: string | null;
    price: number;
    status: string;
    services: VisitEditServiceLine[];
    /** The therapist fee type booked; its line is not among `services`. */
    therapistFeeType?: string | null;
  } | null;
}

export const bookingService = {
  getPatientSnapshot: (patientId: string) =>
    clientApi<PatientBookingSnapshot>(
      `/booking/patients/${patientId}/snapshot`,
      { cache: "no-store" },
    ),

  listProviders: (
    input: { type?: BookingProviderType; branchId?: string } = {},
  ) => {
    const params = new URLSearchParams();
    if (input.type) {
      params.set("type", input.type);
    }
    if (input.branchId) {
      params.set("branchId", input.branchId);
    }
    const queryString = params.toString();
    return clientApi<BookingProvider[]>(
      `/booking/providers${queryString ? `?${queryString}` : ""}`,
      { cache: "no-store" },
    );
  },

  createVisit: (payload: ReceptionVisitPayload) =>
    clientApi<ReceptionVisitResult>("/booking/visits", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  /** A booked visit as the wizard opens it for editing, by its consultation. */
  getVisitForEdit: (appointmentId: string) =>
    clientApi<VisitEditState>(
      `/booking/visits/by-appointment/${appointmentId}`,
      { method: "GET", cache: "no-store" },
    ),

  /**
   * Changes a booked visit: present halves are updated, a booked half that is
   * now absent is cancelled (with `cancelReason`), a new half is booked.
   */
  updateVisit: (appointmentId: string, payload: UpdateVisitPayload) =>
    clientApi<ReceptionVisitResult>(
      `/booking/visits/by-appointment/${appointmentId}`,
      { method: "PUT", body: JSON.stringify(payload) },
    ),

  confirmVisit: (visitId: string, resend = false) =>
    clientApi<{ sent: boolean; alreadySent: boolean }>(
      `/booking/visits/${visitId}/confirm${resend ? "?resend=true" : ""}`,
      { method: "POST" },
    ),

  listPatientPackages: (patientId: string) =>
    clientApi<PatientPackageSummary[]>(
      `/booking/patients/${patientId}/packages`,
      { cache: "no-store" },
    ),

  bookPackageSitting: (
    patientId: string,
    packageId: string,
    scheduledDate?: string,
  ) =>
    clientApi<PatientPackageSummary>(
      `/booking/patients/${patientId}/packages/${packageId}/sittings`,
      {
        method: "POST",
        body: JSON.stringify(scheduledDate ? { scheduledDate } : {}),
      },
    ),
};
