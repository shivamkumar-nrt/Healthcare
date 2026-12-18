"use client";

import { buildClientApiUrl, clientApi } from "@/lib/client-api";

/** Bed statuses as the API stores them (Hospital Infrastructure beds). */
export const IPD_BED_STATUSES = [
  "Vacant",
  "Occupied",
  "Reserved",
  "Under Cleaning",
  "Out of Service",
] as const;
export type IpdBedStatus = (typeof IPD_BED_STATUSES)[number];
export type IpdAdmissionType = "Emergency" | "Planned" | "Referral";
export type IpdAdmissionStatus = "Active" | "Discharged" | "Transferred" | "LAMA" | "Expired";
export type IpdPaymentMode = "Cash" | "Insurance" | "Corporate";
export const IPD_CONSENT_GIVERS = ["Patient", "Attendant"] as const;
export type IpdConsentGiver = (typeof IPD_CONSENT_GIVERS)[number];

/** A bed with where it is (Building > Floor > Ward > Room) and its ward's daily rate. */
export interface IpdBedResponseDto {
  id: string;
  branchId: string;
  bedNumber: string;
  category: string;
  features: string[];
  status: IpdBedStatus;
  statusNote: string | null;
  statusChangedAt: string | null;
  roomId: string;
  roomName: string;
  roomType: string;
  /** Active beds in the room; 1 means a private room. */
  roomBedCount: number;
  wardId: string;
  wardName: string;
  wardType: string | null;
  ratePerDay: number;
  floorId: string;
  floorName: string;
  floorNumber: number;
  buildingId: string;
  buildingName: string;
  currentAdmissionId: string | null;
  reservedForPatientId: string | null;
  reservedForPatientName: string | null;
}

export interface IpdBedOccupant {
  admissionId: string;
  admissionNumber: string;
  patientId: string;
  patientName: string;
  patientUhid: string | null;
  patientGender: string | null;
  patientAge: number | null;
  doctorName: string;
  provisionalDiagnosis: string;
  admittedOn: string;
  expectedDischarge: string | null;
  isMlc: boolean;
  /** Isolation precautions in place now (BR-18.2); empty when none. */
  isolation?: string[];
}

export interface IpdBedBoardItem extends IpdBedResponseDto {
  occupant: IpdBedOccupant | null;
}

export interface ListIpdBedsFilters {
  branchId?: string;
  buildingId?: string;
  wardId?: string;
  status?: IpdBedStatus;
}

export interface IpdWardOccupancy {
  wardId: string;
  wardName: string;
  wardType: string | null;
  buildingName: string;
  floorName: string;
  ratePerDay: number;
  total: number;
  occupied: number;
  vacant: number;
  reserved: number;
  cleaning: number;
  outOfService: number;
}

export interface IpdOccupancySummary {
  totalBeds: number;
  occupied: number;
  vacant: number;
  reserved: number;
  cleaning: number;
  outOfService: number;
  /** Occupied beds as a % of beds in service. */
  occupancyRate: number;
  wards: IpdWardOccupancy[];
}

export interface IpdBedStay {
  id: string;
  bedId: string;
  bedNumber: string;
  roomName: string | null;
  wardName: string | null;
  floorName: string | null;
  buildingName: string | null;
  startReason: "Admission" | "Transfer";
  allocatedAt: string;
  releasedAt: string | null;
  releaseReason: "Transfer" | "Discharged" | "LAMA" | "Transferred" | "Expired" | null;
  notes: string | null;
  /** Daily rate captured when the stay began. */
  ratePerDay: number;
  days: number;
  amount: number;
}

export interface IpdBedStays {
  stays: IpdBedStay[];
  totalDays: number;
  totalAmount: number;
}

export interface TransferAdmissionPayload {
  toBedId: string;
  reason: string;
  transferredAt?: string;
}

export const IPD_DISCHARGE_OUTCOMES = ["Discharged", "LAMA", "Transferred", "Expired"] as const;
export type IpdDischargeOutcome = (typeof IPD_DISCHARGE_OUTCOMES)[number];

export interface DischargeAdmissionPayload {
  outcome: IpdDischargeOutcome;
  dischargedOn?: string;
  /** Expired only. */
  timeOfDeath?: string;
  causeOfDeath?: string;
  deathCertificateRef?: string;
  /** Needed to go ahead while a clearance is still blocking. */
  overrideReason?: string;
}

export const IPD_ATTENDANT_RELATIONSHIPS = [
  "Spouse",
  "Parent",
  "Child",
  "Sibling",
  "Other",
] as const;
export const IPD_ATTENDANT_GENDERS = ["Male", "Female", "Other"] as const;
export const IPD_ATTENDANT_ID_PROOF_TYPES = [
  "Aadhaar",
  "PAN",
  "Voter ID",
  "Driving Licence",
  "Passport",
] as const;
export type IpdAttendantIdProofType = (typeof IPD_ATTENDANT_ID_PROOF_TYPES)[number];

export interface CreateAttendantDto {
  name: string;
  phone: string;
  relationship: (typeof IPD_ATTENDANT_RELATIONSHIPS)[number];
  gender: (typeof IPD_ATTENDANT_GENDERS)[number];
  age: number;
  idProofType: IpdAttendantIdProofType;
  idNumber: string;
  address: string;
}

/** An attendant as the API returns it — the ID number is only ever masked. */
export interface AttendantResponseDto {
  id: string;
  name: string;
  phone: string;
  relationship: string;
  gender: string;
  age: number;
  idProofType: string;
  idNumberMasked: string;
  address: string;
  status: string;
  validFrom: string;
}

export interface CreateAdmissionDto {
  patientId: string;
  doctorId: string;
  departmentId?: string;
  bedId: string;
  branchId: string;
  admissionType: IpdAdmissionType;
  admittedOn?: string;
  expectedDischarge?: string;
  provisionalDiagnosis: string;
  icdCode?: string;
  chiefComplaints?: string[];
  referralSource?: string;
  /** The OPD/Emergency visit the patient was admitted from (BR-02.2). */
  appointmentId?: string;
  paymentMode: IpdPaymentMode;
  insuranceProvider?: string;
  policyNumber?: string;
  advanceDeposit?: number;
  totalCharges?: number;
  emergencyContact: string;
  emergencyPhone: string;
  relationship?: string;
  notes?: string;
  consentObtained: boolean;
  consentGivenBy: IpdConsentGiver;
  consentSignerName: string;
  isMlc?: boolean;
  mlcNumber?: string;
  mlcPoliceStation?: string;
  mlcInformedOn?: string;
  mlcOfficerName?: string;
  attendant: CreateAttendantDto;
  /** The autosaved draft this was filled in from; deleted with the admission. */
  draftId?: string;
}

export const IPD_DOCUMENT_SIGNERS = ["Patient", "Attendant", "Other"] as const;
export type IpdDocumentSigner = (typeof IPD_DOCUMENT_SIGNERS)[number];

/** A signed consent document kept with an admission. */
export interface AdmissionDocument {
  id: string;
  admissionId: string;
  documentType: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  signedBy: IpdDocumentSigner;
  signerName: string | null;
  uploadedByName: string | null;
  uploadedAt: string;
}

/** The New Admission form as autosaved: field values exactly as typed. */
export type AdmissionDraftData = Record<string, string | boolean>;

export interface SaveAdmissionDraftPayload {
  branchId?: string;
  step: number;
  reachedStep: number;
  completedSteps: number[];
  emergencySameAsAttendant: boolean;
  data: AdmissionDraftData;
}

export interface AdmissionDraftSummary {
  id: string;
  branchId: string | null;
  step: number;
  patientId: string | null;
  patientName: string | null;
  patientUhid: string | null;
  bedLabel: string | null;
  admissionType: string | null;
  provisionalDiagnosis: string | null;
  updatedAt: string;
  expiresAt: string;
}

export interface AdmissionDraft extends AdmissionDraftSummary {
  reachedStep: number;
  completedSteps: number[];
  emergencySameAsAttendant: boolean;
  data: AdmissionDraftData;
}

/** Editable fields of an active admission; `null` clears a nullable one. */
export interface UpdateAdmissionDto {
  doctorId?: string;
  departmentId?: string | null;
  admissionType?: IpdAdmissionType;
  expectedDischarge?: string | null;
  provisionalDiagnosis?: string;
  icdCode?: string | null;
  chiefComplaints?: string[] | null;
  referralSource?: string | null;
  paymentMode?: IpdPaymentMode;
  insuranceProvider?: string | null;
  policyNumber?: string | null;
  advanceDeposit?: number;
  totalCharges?: number;
  emergencyContact?: string;
  emergencyPhone?: string;
  relationship?: string | null;
  notes?: string | null;
  isMlc?: boolean;
  mlcNumber?: string;
  mlcPoliceStation?: string;
  mlcInformedOn?: string | null;
  mlcOfficerName?: string | null;
}

export interface AdmissionResponseDto {
  id: string;
  admissionNumber: string;
  patientId: string;
  patientName: string;
  patientUhid: string | null;
  patientPhone: string | null;
  patientAge: number | null;
  patientGender: string | null;
  patientBloodGroup: string | null;
  patientAllergies: string[] | null;
  doctorId: string;
  doctorName: string;
  departmentId: string | null;
  departmentName: string | null;
  branchId: string;
  bedId: string;
  bedNumber: string;
  /** The bed's ward name. */
  ward: string;
  /** The bed's category (General, ICU...). */
  bedType: string;
  wardId: string | null;
  roomName: string | null;
  floorName: string | null;
  buildingName: string | null;
  /** The ward's current daily rate. */
  ratePerDay: number;
  admissionType: IpdAdmissionType;
  status: IpdAdmissionStatus;
  admittedOn: string;
  expectedDischarge: string | null;
  dischargedOn: string | null;
  timeOfDeath?: string | null;
  causeOfDeath?: string | null;
  deathCertificateRef?: string | null;
  dischargeOverrideReason?: string | null;
  provisionalDiagnosis: string;
  icdCode: string | null;
  chiefComplaints: string[] | null;
  referralSource: string | null;
  appointmentId: string | null;
  paymentMode: IpdPaymentMode;
  insuranceProvider: string | null;
  policyNumber: string | null;
  advanceDeposit: number;
  totalCharges: number;
  emergencyContact: string;
  emergencyPhone: string;
  relationship: string | null;
  notes: string | null;
  consentObtained: boolean;
  consentGivenBy: IpdConsentGiver | null;
  consentSignerName: string | null;
  consentRecordedAt: string | null;
  isMlc: boolean;
  mlcNumber: string | null;
  mlcPoliceStation: string | null;
  mlcInformedOn: string | null;
  mlcOfficerName: string | null;
  createdAt: string;
  attendant: AttendantResponseDto | null;
}

export interface ListIpdAdmissionsFilters {
  status?: IpdAdmissionStatus;
  /** Ward name. */
  ward?: string;
  wardId?: string;
  branchId?: string;
  limit?: number;
}

function buildBedsQuery(filters: ListIpdBedsFilters = {}): string {
  const query = new URLSearchParams();
  if (filters.branchId) query.set("branchId", filters.branchId);
  if (filters.buildingId) query.set("buildingId", filters.buildingId);
  if (filters.wardId) query.set("wardId", filters.wardId);
  if (filters.status) query.set("status", filters.status);
  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

function buildAdmissionsQuery(filters: ListIpdAdmissionsFilters = {}): string {
  const query = new URLSearchParams();
  if (filters.status) query.set("status", filters.status);
  if (filters.ward) query.set("ward", filters.ward);
  if (filters.wardId) query.set("wardId", filters.wardId);
  if (filters.branchId) query.set("branchId", filters.branchId);
  if (filters.limit) query.set("limit", String(filters.limit));
  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

export function calculateAdmissionStayDays(
  admittedOn: string,
  referenceDate?: string | null,
): number {
  const admittedDate = new Date(admittedOn);
  const refDate = referenceDate ? new Date(referenceDate) : new Date();
  const calendarDaysElapsed = Math.floor(
    (Date.UTC(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()) -
      Date.UTC(
        admittedDate.getFullYear(),
        admittedDate.getMonth(),
        admittedDate.getDate(),
      )) /
      (1000 * 60 * 60 * 24),
  );
  return Math.max(1, calendarDaysElapsed + 1);
}

export const ipdAdmissionsService = {
  listBeds: (filters: ListIpdBedsFilters = {}) =>
    clientApi<IpdBedResponseDto[]>(`/ipd/beds${buildBedsQuery(filters)}`, {
      cache: "no-store",
    }),

  listAdmissions: (filters: ListIpdAdmissionsFilters = {}) =>
    clientApi<AdmissionResponseDto[]>(
      `/ipd/admissions${buildAdmissionsQuery(filters)}`,
      { cache: "no-store" },
    ),

  getAdmission: (id: string) =>
    clientApi<AdmissionResponseDto>(`/ipd/admissions/${id}`, {
      cache: "no-store",
    }),

  createAdmission: (payload: CreateAdmissionDto) =>
    clientApi<AdmissionResponseDto>("/ipd/admissions", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateAdmission: (id: string, payload: UpdateAdmissionDto) =>
    clientApi<AdmissionResponseDto>(`/ipd/admissions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  transferAdmission: (id: string, payload: TransferAdmissionPayload) =>
    clientApi<AdmissionResponseDto>(`/ipd/admissions/${id}/transfer`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  dischargeAdmission: (id: string, payload: DischargeAdmissionPayload) =>
    clientApi<AdmissionResponseDto>(`/ipd/admissions/${id}/discharge`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getBedStays: (id: string) =>
    clientApi<IpdBedStays>(`/ipd/admissions/${id}/bed-stays`, {
      cache: "no-store",
    }),

  getBedBoard: (filters: Pick<ListIpdBedsFilters, "branchId" | "buildingId"> = {}) =>
    clientApi<IpdBedBoardItem[]>(`/ipd/bed-board${buildBedsQuery(filters)}`, {
      cache: "no-store",
    }),

  getOccupancySummary: (branchId?: string) =>
    clientApi<IpdOccupancySummary>(
      `/ipd/occupancy-summary${buildBedsQuery({ branchId })}`,
      { cache: "no-store" },
    ),

  reserveBed: (bedId: string, payload: { patientId: string; note?: string }) =>
    clientApi<IpdBedResponseDto>(`/ipd/beds/${bedId}/reservation`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  cancelReservation: (bedId: string) =>
    clientApi<IpdBedResponseDto>(`/ipd/beds/${bedId}/reservation`, {
      method: "DELETE",
    }),

  listConsentDocuments: (admissionId: string) =>
    clientApi<AdmissionDocument[]>(`/ipd/admissions/${admissionId}/consent-documents`, {
      cache: "no-store",
    }),

  /** Fields go before the file so the server has them when the file arrives. */
  uploadConsentDocument: (
    admissionId: string,
    file: File,
    details: { signedBy: IpdDocumentSigner; signerName?: string },
  ) => {
    const formData = new FormData();
    formData.append("signedBy", details.signedBy);
    if (details.signerName?.trim()) formData.append("signerName", details.signerName.trim());
    formData.append("file", file);
    return clientApi<AdmissionDocument>(`/ipd/admissions/${admissionId}/consent-documents`, {
      method: "POST",
      body: formData,
    });
  },

  deleteConsentDocument: (admissionId: string, documentId: string) =>
    clientApi<null>(`/ipd/admissions/${admissionId}/consent-documents/${documentId}`, {
      method: "DELETE",
    }),

  /** Opened in a new tab; the session cookie authorises it, nothing is public. */
  consentDocumentUrl: (admissionId: string, documentId: string) =>
    buildClientApiUrl(`/ipd/admissions/${admissionId}/consent-documents/${documentId}/file`),

  listAdmissionDrafts: () =>
    clientApi<AdmissionDraftSummary[]>("/ipd/admission-drafts", { cache: "no-store" }),

  getAdmissionDraft: (id: string) =>
    clientApi<AdmissionDraft>(`/ipd/admission-drafts/${id}`, { cache: "no-store" }),

  createAdmissionDraft: (payload: SaveAdmissionDraftPayload) =>
    clientApi<AdmissionDraft>("/ipd/admission-drafts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateAdmissionDraft: (id: string, payload: SaveAdmissionDraftPayload) =>
    clientApi<AdmissionDraft>(`/ipd/admission-drafts/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  /**
   * Start an admission from an OPD or Emergency visit (BR-02.2). The draft
   * comes back prefilled from the consultation; nothing is admitted yet.
   */
  startAdmissionFromAppointment: (appointmentId: string) =>
    clientApi<AdmissionDraft>(
      `/ipd/admission-drafts/from-appointment/${appointmentId}`,
      { method: "POST" },
    ),

  deleteAdmissionDraft: (id: string) =>
    clientApi<null>(`/ipd/admission-drafts/${id}`, { method: "DELETE" }),

  /** `Vacant` marks a bed cleaned or back in service; `Out of Service` needs a reason. */
  updateBedStatus: (
    bedId: string,
    payload: { status: "Vacant" | "Out of Service"; note?: string },
  ) =>
    clientApi<IpdBedResponseDto>(`/ipd/beds/${bedId}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
};
