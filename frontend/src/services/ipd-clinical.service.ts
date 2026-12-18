"use client";

import { clientApi } from "@/lib/client-api";

export type IpdMedicationStatus =
  | "Pending"
  | "Administered"
  | "Held"
  | "Refused"
  | "Omitted"
  | "Missed"
  | "Cancelled";
export type IpdNursingNoteCategory =
  | "Assessment"
  | "Medication"
  | "Post-Op"
  | "Alert"
  | "Handover"
  | "Progress";
export type IpdNursingNotePriority = "Normal" | "High";

export interface VitalRecordResponseDto {
  id: string;
  admissionId: string;
  patientId: string;
  patientName: string;
  ward: string;
  bedNumber: string;
  recordedAt: string;
  recordedByName: string;
  /** "120/80", or null when BP was not taken: no vital is mandatory. */
  bp: string | null;
  pulse: number | null;
  temperature: number | null;
  spo2: number | null;
  respiratoryRate: number | null;
  painScore: number | null;
  weightKg: number | null;
  bloodSugar: number | null;
  notes: string | null;
  consciousness: string | null;
  onOxygen: boolean;
  oxygenFlowLpm: number | null;
  glucoseType: string | null;
  newsScore: number | null;
  newsBand: string | null;
  newsAdvice: string | null;
  newsMissing: string[];
}

/** Every vital is optional, but a set needs at least one, and BP is a pair. */
export interface CreateVitalRecordDto {
  systolic?: number;
  diastolic?: number;
  pulse?: number;
  temperature?: number;
  spo2?: number;
  respiratoryRate?: number;
  painScore?: number;
  weightKg?: number;
  bloodSugar?: number;
  notes?: string;
  consciousness?: "Alert" | "Confusion" | "Voice" | "Pain" | "Unresponsive";
  onOxygen?: boolean;
  oxygenFlowLpm?: number;
  glucoseType?: "Fasting" | "Random" | "After meal";
}

export interface MedicationAdministrationResponseDto {
  id: string;
  admissionId: string;
  patientId: string;
  patientName: string;
  ward: string;
  bedNumber: string;
  medicationName: string;
  route: string;
  scheduledAt: string;
  status: IpdMedicationStatus;
  administeredByName: string | null;
  administeredAt: string | null;
  notes: string | null;
  createdAt: string;
  orderId: string | null;
  /** "650 mg"; null on doses charted before orders existed. */
  dose: string | null;
  reasonCode: string | null;
  isPrn: boolean;
  isHighAlert: boolean;
  secondCheckedByName: string | null;
  secondCheckedAt: string | null;
}

export interface AdministerMedicationDto {
  status: "Administered" | "Held" | "Refused" | "Omitted" | "Missed";
  reasonCode?: string;
  notes?: string;
}

export interface NursingNoteResponseDto {
  id: string;
  admissionId: string;
  patientId: string;
  patientName: string;
  ward: string;
  bedNumber: string;
  nurseName: string;
  category: IpdNursingNoteCategory;
  priority: IpdNursingNotePriority;
  note: string;
  recordedAt: string;
  acknowledgedByName: string | null;
  acknowledgedAt: string | null;
}

export interface CreateNursingNoteDto {
  category: IpdNursingNoteCategory;
  priority?: IpdNursingNotePriority;
  note: string;
  /** The AI scribe draft this was dictated in. */
  aiDraftId?: string;
}

export const ipdClinicalService = {
  listVitals: (filters: { admissionId?: string; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (filters.admissionId) query.set("admissionId", filters.admissionId);
    if (filters.limit) query.set("limit", String(filters.limit));
    const qs = query.toString();
    return clientApi<VitalRecordResponseDto[]>(`/ipd/vitals${qs ? `?${qs}` : ""}`, {
      cache: "no-store",
    });
  },

  recordVitals: (admissionId: string, payload: CreateVitalRecordDto) =>
    clientApi<VitalRecordResponseDto>(`/ipd/admissions/${admissionId}/vitals`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  listMedications: (filters: { admissionId?: string; status?: IpdMedicationStatus } = {}) => {
    const query = new URLSearchParams();
    if (filters.admissionId) query.set("admissionId", filters.admissionId);
    if (filters.status) query.set("status", filters.status);
    const qs = query.toString();
    return clientApi<MedicationAdministrationResponseDto[]>(
      `/ipd/medications${qs ? `?${qs}` : ""}`,
      { cache: "no-store" },
    );
  },

  administerMedication: (id: string, payload: AdministerMedicationDto) =>
    clientApi<MedicationAdministrationResponseDto>(`/ipd/medications/${id}/administer`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  secondCheckMedication: (id: string) =>
    clientApi<MedicationAdministrationResponseDto>(`/ipd/medications/${id}/second-check`, {
      method: "POST",
    }),

  listNursingNotes: (filters: { admissionId?: string; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (filters.admissionId) query.set("admissionId", filters.admissionId);
    if (filters.limit) query.set("limit", String(filters.limit));
    const qs = query.toString();
    return clientApi<NursingNoteResponseDto[]>(`/ipd/nursing-notes${qs ? `?${qs}` : ""}`, {
      cache: "no-store",
    });
  },

  createNursingNote: (admissionId: string, payload: CreateNursingNoteDto) =>
    clientApi<NursingNoteResponseDto>(`/ipd/admissions/${admissionId}/nursing-notes`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
