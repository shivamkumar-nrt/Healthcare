"use client";

import { normalizeAssetUrl } from "@/lib/asset-url";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";

export interface PatientListItem {
  id: string;
  patientNumber: string;
  name: string;
  email: string;
  phone: string;
  gender: string;
  dateOfBirth: string;
  /** Null when the patient has no recorded date of birth. */
  age: number | null;
  bloodGroup: string;
  lastVisit: string | null;
  nextAppointment: string | null;
  totalVisits: number;
  status: "Active" | "Inactive";
  registeredDate: string;
  primaryDoctor: string;
  branch: string;
  /** Photo URL when the patient has one (uploaded via the patient portal). */
  avatarUrl?: string;
}

export interface PatientDetail extends PatientListItem {
  address: string;
  city: string;
  state: string;
  pincode: string;
  emergencyContact: string;
  emergencyPhone: string;
  relationship: string;
  /** How this patient relates to the family on the same number. */
  familyRelation: string;
  insuranceProvider: string;
  policyNumber: string;
  insuranceExpiry: string;
  allergies: string[];
  medicalHistory: string[];
  currentMedications: string[];
  notes: string;
  // ── Patient intake form ──
  alternatePhone: string;
  occupation: string;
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
  /** "Does not wish AI to be used", stored as answered (04-11-2026). */
  aiDeclined: boolean;
  /** The intake declaration & data privacy consent (DPDP Act, 2023). */
  intakeDeclarationAccepted: boolean;
  guardianName: string;
  guardianRelationship: string;
  intakeCapturedAt: string;
  /** The staff member who completed the intake with the patient. */
  intakeCompletedByName: string;
  visitHistory: Array<{ date: string; doctor: string; type: string; notes: string }>;
  prescriptions: Array<{ id: string; date: string; doctor: string; medications: string; status: string }>;
  labReports: Array<{ id: string; date: string; test: string; result: string; status: string; lab: string }>;
  invoices: Array<{ id: string; date: string; amount: number; status: string; description: string }>;
  vitalsHistory: Array<{
    date: string;
    time: string;
    recordedBy: string;
    bp: string;
    pulse: number;
    temp: number;
    spo2: number;
    weight: number;
    height: number;
    respiratoryRate: number;
    painScore: number;
  }>;
}

export interface PatientFormInput {
  fullName: string;
  /**
   * A new person on a mobile number the clinic already has. Without it the
   * server refuses a number in use, so the existing patient is chosen instead.
   */
  registerAsFamilyMember?: boolean;
  /** Who they are in the family on the number: Self, Spouse, Child... */
  familyRelation?: string;
  email?: string;
  phone?: string;
  gender?: string;
  dateOfBirth?: string;
  bloodGroup?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
  relationship?: string;
  insuranceProvider?: string;
  policyNumber?: string;
  insuranceExpiry?: string;
  allergies?: string[];
  medicalHistory?: string[];
  currentMedications?: string[];
  primaryDoctor?: string;
  branch?: string;
  notes?: string;
  // ── Patient intake form ──
  alternatePhone?: string;
  occupation?: string;
  referralSource?: string;
  concernAreas?: string[];
  concernDetail?: string;
  concernDuration?: string;
  concernAreaAffected?: string;
  pastTreatments?: string;
  pregnancyStatus?: string;
  photoConsentRecord?: boolean;
  photoConsentEducation?: boolean;
  photoConsentMarketing?: boolean;
  aiAssistConsent?: boolean;
  aiRecordingConsent?: boolean;
  aiDeclined?: boolean;
  intakeDeclarationAccepted?: boolean;
  guardianName?: string;
  guardianRelationship?: string;
}

export interface ListPatientsFilters {
  search?: string;
  status?: "all" | "Active" | "Inactive";
  gender?: "all" | "Male" | "Female" | "Other";
  bloodGroup?: string;
}

export interface ListPatientsPagination {
  page?: number;
  pageSize?: number;
}

export interface ListPatientsSort {
  field:
    | "patientNumber"
    | "fullName"
    | "email"
    | "phone"
    | "bloodGroup"
    | "status"
    | "lastVisit"
    | "nextAppointment"
    | "totalVisits"
    | "createdAt"
    | "updatedAt";
  direction: "ASC" | "DESC";
}

function toUiStatus(value: string): "Active" | "Inactive" {
  return value === "INACTIVE" ? "Inactive" : "Active";
}

function normalizeText(value: string | null | undefined): string {
  return value ?? "";
}

function mapPatient(item: Record<string, unknown>): PatientListItem {
  return {
    id: String(item.id),
    avatarUrl:
      normalizeAssetUrl(
        typeof item.avatarUrl === "string" ? item.avatarUrl : null,
      ) || undefined,
    patientNumber: normalizeText(item.patientNumber as string | null),
    name: normalizeText(item.fullName as string | null),
    email: normalizeText(item.email as string | null),
    phone: normalizeText(item.phone as string | null),
    gender: normalizeText(item.gender as string | null),
    dateOfBirth: normalizeText(item.dateOfBirth as string | null),
    // A patient with no date of birth has no age. Coercing that to 0 printed
    // them as a newborn on every list and card that reads this field.
    age: typeof item.age === "number" ? item.age : null,
    bloodGroup: normalizeText(item.bloodGroup as string | null),
    lastVisit: (item.lastVisit as string | null) ?? null,
    nextAppointment: (item.nextAppointment as string | null) ?? null,
    totalVisits: Number(item.totalVisits ?? 0),
    status: toUiStatus(String(item.status ?? "ACTIVE")),
    registeredDate: String(item.createdAt ?? ""),
    primaryDoctor: normalizeText(item.primaryDoctor as string | null),
    branch: normalizeText(item.branch as string | null),
  };
}

function buildListQuery(
  filters: ListPatientsFilters = {},
  pagination: ListPatientsPagination = {},
  sort?: ListPatientsSort,
): string {
  const query = new URLSearchParams();

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }
  if (filters.status && filters.status !== "all") {
    query.set(
      "filter.status",
      `$eq:${filters.status === "Inactive" ? "INACTIVE" : "ACTIVE"}`,
    );
  }
  if (filters.gender && filters.gender !== "all") {
    query.set("filter.gender", `$eq:${filters.gender}`);
  }
  if (filters.bloodGroup && filters.bloodGroup !== "all") {
    query.set("filter.bloodGroup", `$eq:${filters.bloodGroup}`);
  }

  query.set("page", String(pagination.page ?? 1));
  query.set("limit", String(pagination.pageSize ?? 10));
  query.append(
    "sortBy",
    `${sort?.field ?? "createdAt"}:${sort?.direction ?? "DESC"}`,
  );

  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

function mapPatientDetail(item: Record<string, unknown>): PatientDetail {
  return {
    ...mapPatient(item),
    avatarUrl: normalizeAssetUrl(
      typeof item.avatarUrl === "string" ? item.avatarUrl : null,
    ),
    address: normalizeText(item.address as string | null),
    city: normalizeText(item.city as string | null),
    state: normalizeText(item.state as string | null),
    pincode: normalizeText(item.pincode as string | null),
    emergencyContact: normalizeText(item.emergencyContact as string | null),
    emergencyPhone: normalizeText(item.emergencyPhone as string | null),
    relationship: normalizeText(item.relationship as string | null),
    familyRelation: normalizeText(item.familyRelation as string | null),
    insuranceProvider: normalizeText(item.insuranceProvider as string | null),
    policyNumber: normalizeText(item.policyNumber as string | null),
    insuranceExpiry: normalizeText(item.insuranceExpiry as string | null),
    allergies: Array.isArray(item.allergies) ? (item.allergies as string[]) : [],
    medicalHistory: Array.isArray(item.medicalHistory)
      ? (item.medicalHistory as string[])
      : [],
    currentMedications: Array.isArray(item.currentMedications)
      ? (item.currentMedications as string[])
      : [],
    notes: normalizeText(item.notes as string | null),
    alternatePhone: normalizeText(item.alternatePhone as string | null),
    occupation: normalizeText(item.occupation as string | null),
    referralSource: normalizeText(item.referralSource as string | null),
    concernAreas: Array.isArray(item.concernAreas)
      ? (item.concernAreas as string[])
      : [],
    concernDetail: normalizeText(item.concernDetail as string | null),
    concernDuration: normalizeText(item.concernDuration as string | null),
    concernAreaAffected: normalizeText(
      item.concernAreaAffected as string | null,
    ),
    pastTreatments: normalizeText(item.pastTreatments as string | null),
    pregnancyStatus: normalizeText(item.pregnancyStatus as string | null),
    photoConsentRecord: item.photoConsentRecord === true,
    photoConsentEducation: item.photoConsentEducation === true,
    photoConsentMarketing: item.photoConsentMarketing === true,
    aiAssistConsent: item.aiAssistConsent === true,
    aiRecordingConsent: item.aiRecordingConsent === true,
    aiDeclined: item.aiDeclined === true,
    intakeDeclarationAccepted: item.intakeDeclarationAccepted === true,
    guardianName: normalizeText(item.guardianName as string | null),
    guardianRelationship: normalizeText(
      item.guardianRelationship as string | null,
    ),
    intakeCapturedAt: normalizeText(item.intakeCapturedAt as string | null),
    intakeCompletedByName: normalizeText(
      item.intakeCompletedByName as string | null,
    ),
    visitHistory: Array.isArray(item.visitHistory)
      ? (item.visitHistory as PatientDetail["visitHistory"])
      : [],
    prescriptions: Array.isArray(item.prescriptions)
      ? (item.prescriptions as PatientDetail["prescriptions"])
      : [],
    labReports: Array.isArray(item.labReports)
      ? (item.labReports as PatientDetail["labReports"])
      : [],
    invoices: Array.isArray(item.invoices)
      ? (item.invoices as PatientDetail["invoices"])
      : [],
    vitalsHistory: Array.isArray(item.vitalsHistory)
      ? (item.vitalsHistory as PatientDetail["vitalsHistory"])
      : [],
  };
}

export async function getPatients(
  filters: ListPatientsFilters = {},
  pagination: ListPatientsPagination = {},
  sort?: ListPatientsSort,
): Promise<PaginatedData<PatientListItem>> {
  const response = await clientPaginatedApi<Record<string, unknown>>(
    `/patients${buildListQuery(filters, pagination, sort)}`,
    { cache: "no-store" },
  );

  return {
    ...response,
    data: response.data.map(mapPatient),
  };
}

/**
 * Sets the patient's profile photo (a `data:image/...` URL) or, with an empty
 * string, removes it.
 */
export async function updatePatientAvatar(
  id: string,
  avatar: string,
): Promise<void> {
  await clientApi(`/patients/${id}/avatar`, {
    method: "PATCH",
    body: JSON.stringify({ avatar }),
  });
}

/**
 * What the AI read off a filled paper intake form. Nothing is saved by the
 * call; these values only pre-fill the Add Patient form for staff to check.
 */
export interface PatientIntakeExtraction {
  name: string;
  /** YYYY-MM-DD, or empty when it could not be read. */
  dateOfBirth: string;
  /** The form's Age box, shown when the date of birth is missing. */
  age: string;
  gender: string;
  phone: string;
  alternatePhone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  /** "A+" … "O-"; empty for "Don't know" or nothing ticked. */
  bloodGroup: string;
  occupation: string;
  emergencyContact: string;
  emergencyPhone: string;
  /** One of the Add Patient form's emergency contact relationships. */
  emergencyRelationship: string;
  referralSource: string;
  concernAreas: string[];
  concernDetail: string;
  concernDuration: string;
  concernAreaAffected: string;
  medicalHistory: string[];
  allergies: string;
  currentMedications: string;
  pastTreatments: string;
  pregnancyStatus: string;
  photoConsentRecord: boolean;
  photoConsentEducation: boolean;
  photoConsentMarketing: boolean;
  aiAssistConsent: boolean;
  aiRecordingConsent: boolean;
  guardianName: string;
  guardianRelationship: string;
  noKnownConditions: boolean;
  noKnownAllergies: boolean;
  aiDeclined: boolean;
  declarationSigned: boolean;
  /** Field keys the reviewer must check: unreadable or failed a check. */
  uncertainFields: string[];
}

export async function extractPatientIntakeForm(
  file: File,
): Promise<{ values: PatientIntakeExtraction; source: string }> {
  const formData = new FormData();
  formData.append("file", file);
  return clientApi<{ values: PatientIntakeExtraction; source: string }>(
    "/patients/intake-extraction",
    { method: "POST", body: formData },
  );
}

export async function getPatientById(id: string): Promise<PatientDetail> {
  const response = await clientApi<Record<string, unknown>>(`/patients/${id}`);
  return mapPatientDetail(response);
}

/** A patient already registered at this clinic on a mobile number. */
export interface PatientOnPhone {
  id: string;
  patientNumber: string;
  fullName: string;
  age: number | null;
  gender: string | null;
  familyRelation: string | null;
}

/** Who is registered here on `phone` - the family on that number. */
export async function getPatientsOnPhone(
  phone: string,
): Promise<PatientOnPhone[]> {
  return clientApi<PatientOnPhone[]>(
    `/patients/family?phone=${encodeURIComponent(phone)}`,
    { cache: "no-store" },
  );
}

export async function createPatient(input: PatientFormInput): Promise<PatientDetail> {
  const response = await clientApi<Record<string, unknown>>("/patients", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return mapPatientDetail(response);
}

export async function updatePatient(
  id: string,
  input: PatientFormInput,
): Promise<PatientDetail> {
  const response = await clientApi<Record<string, unknown>>(`/patients/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return mapPatientDetail(response);
}

/**
 * Updates ONLY the patient's persistent note. Backed by the clinician-scoped
 * `PATCH /patients/:id/notes` route (gated on OPD consultation permissions),
 * so a treating doctor can record a patient note without full patient-edit
 * rights. An empty string clears the note.
 */
export async function updatePatientNotes(
  id: string,
  notes: string,
): Promise<PatientDetail> {
  try {
    const response = await clientApi<Record<string, unknown>>(
      `/patients/${id}/notes`,
      {
        method: "PATCH",
        body: JSON.stringify({ notes }),
      },
    );
    return mapPatientDetail(response);
  } catch (error) {
    // Bridge for environments where the dedicated clinician-scoped notes route
    // (`PATCH /patients/:id/notes`) is not live yet (backend not redeployed →
    // 404 "Cannot PATCH ..."). Fall back to the standard patient-update
    // endpoint. Its DTO requires `fullName` (everything else is optional and,
    // when omitted, the server keeps the existing value), so we fetch the
    // patient and re-submit its REAL current name unchanged alongside the new
    // note — a no-op for the name, so nothing is clobbered. Works for users with
    // patient-edit rights (admin/reception); once the scoped route is deployed
    // this branch is never taken and doctors save via the scoped route.
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    const isRouteUnavailable =
      message.includes("cannot patch") || message.includes("not found");
    if (!isRouteUnavailable) {
      throw error;
    }
    const current = await getPatientById(id);
    const response = await clientApi<Record<string, unknown>>(
      `/patients/${id}`,
      {
        method: "PATCH",
        // `current.name` is the mapped `fullName`; re-submitting it is a no-op.
        body: JSON.stringify({ fullName: current.name, notes }),
      },
    );
    return mapPatientDetail(response);
  }
}

export async function updatePatientStatus(
  id: string,
  status: "Active" | "Inactive",
): Promise<PatientDetail> {
  const response = await clientApi<Record<string, unknown>>(
    `/patients/${id}/status`,
    {
      method: "PATCH",
      body: JSON.stringify({ status: status === "Inactive" ? "INACTIVE" : "ACTIVE" }),
    },
  );
  return mapPatientDetail(response);
}

export async function deletePatient(id: string): Promise<void> {
  await clientApi(`/patients/${id}`, {
    method: "DELETE",
  });
}

export interface PatientPrescriptionDocument {
  id: string;
  patientId: string;
  appointmentId: string | null;
  documentType: string;
  title: string;
  fileUrl: string;
  mimeType: string;
  fileSize: number;
  createdAt: string;
}

/** Prescriptions the patient brought from outside, uploaded by the doctor. */
export async function listExternalPrescriptions(
  patientId: string,
): Promise<PatientPrescriptionDocument[]> {
  return clientApi<PatientPrescriptionDocument[]>(
    `/patients/${patientId}/documents/prescriptions`,
    { cache: "no-store" },
  );
}

export async function uploadExternalPrescription(
  patientId: string,
  appointmentId: string,
  file: File,
): Promise<PatientPrescriptionDocument> {
  const formData = new FormData();
  formData.append("file", file);
  return clientApi<PatientPrescriptionDocument>(
    `/patients/${patientId}/documents/prescription-upload?appointmentId=${encodeURIComponent(
      appointmentId,
    )}`,
    {
      method: "POST",
      body: formData,
    },
  );
}
