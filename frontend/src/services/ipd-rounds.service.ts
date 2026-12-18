"use client";

import { clientApi } from "@/lib/client-api";

export const IPD_VISIT_TYPES = [
  "Round",
  "Emergency call",
  "Consult",
  "Procedure review",
  "Discharge review",
] as const;
export type IpdVisitType = (typeof IPD_VISIT_TYPES)[number];

export const IPD_CLINICAL_NOTE_TYPES = [
  "Progress",
  "Admission",
  "Consult",
  "Procedure",
  "Discharge",
] as const;
export type IpdClinicalNoteType = (typeof IPD_CLINICAL_NOTE_TYPES)[number];

export type IpdClinicalNoteStatus = "Draft" | "Signed";

/** Mirrors the server's per-section limit. */
export const SOAP_SECTION_MAX_LENGTH = 8000;
export const ADDENDUM_MAX_LENGTH = 4000;

export interface DoctorVisit {
  id: string;
  admissionId: string;
  doctorId: string;
  doctorName: string;
  visitType: IpdVisitType;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number | null;
  remarks: string | null;
  source: string;
}

export interface VisitDay {
  /** Clinic-local calendar date, YYYY-MM-DD. */
  date: string;
  count: number;
  visits: {
    id: string;
    doctorId: string;
    doctorName: string;
    visitType: string;
    startedAt: string;
  }[];
}

export interface VisitSummary {
  totalVisits: number;
  visitsToday: number;
  distinctDoctors: number;
  lastVisit: {
    doctorId: string;
    doctorName: string;
    visitType: string;
    startedAt: string;
  } | null;
  days: VisitDay[];
  myOpenVisit: DoctorVisit | null;
}

export interface NoteAddendum {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface ClinicalNote {
  id: string;
  admissionId: string;
  visitId: string | null;
  authorId: string;
  authorName: string;
  noteType: IpdClinicalNoteType;
  subjective: string | null;
  objective: string | null;
  assessment: string | null;
  plan: string | null;
  status: IpdClinicalNoteStatus;
  signedAt: string | null;
  isPrivate: boolean;
  entryMode: string;
  createdAt: string;
  addenda: NoteAddendum[];
}

export interface SoapInput {
  subjective?: string;
  objective?: string;
  assessment?: string;
  plan?: string;
}

export interface CreateClinicalNotePayload extends SoapInput {
  noteType: IpdClinicalNoteType;
  visitId?: string;
  isPrivate?: boolean;
  /** The AI scribe draft this was dictated in. */
  aiDraftId?: string;
}

export interface UpdateClinicalNotePayload extends SoapInput {
  isPrivate?: boolean;
}

export const ipdRoundsService = {
  getVisitSummary: (admissionId: string) =>
    clientApi<VisitSummary>(`/ipd/admissions/${admissionId}/visits/summary`, {
      cache: "no-store",
    }),

  startVisit: (admissionId: string, payload: { visitType: IpdVisitType; remarks?: string }) =>
    clientApi<DoctorVisit>(`/ipd/admissions/${admissionId}/visits`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  endVisit: (visitId: string) =>
    clientApi<DoctorVisit>(`/ipd/visits/${visitId}/end`, { method: "POST" }),

  listVisits: (admissionId: string) =>
    clientApi<DoctorVisit[]>(`/ipd/admissions/${admissionId}/visits`, {
      cache: "no-store",
    }),

  listNotes: (admissionId: string) =>
    clientApi<ClinicalNote[]>(`/ipd/admissions/${admissionId}/clinical-notes`, {
      cache: "no-store",
    }),

  createNote: (admissionId: string, payload: CreateClinicalNotePayload) =>
    clientApi<ClinicalNote>(`/ipd/admissions/${admissionId}/clinical-notes`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateNote: (noteId: string, payload: UpdateClinicalNotePayload) =>
    clientApi<ClinicalNote>(`/ipd/clinical-notes/${noteId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  discardDraft: (noteId: string) =>
    clientApi<null>(`/ipd/clinical-notes/${noteId}`, { method: "DELETE" }),

  signNote: (noteId: string) =>
    clientApi<ClinicalNote>(`/ipd/clinical-notes/${noteId}/sign`, { method: "POST" }),

  addAddendum: (noteId: string, text: string) =>
    clientApi<NoteAddendum>(`/ipd/clinical-notes/${noteId}/addenda`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
};
