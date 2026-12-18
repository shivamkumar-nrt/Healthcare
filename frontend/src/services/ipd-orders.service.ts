"use client";

import { clientApi } from "@/lib/client-api";

export const IPD_FREQUENCIES = [
  "STAT",
  "ONCE",
  "OD",
  "BD",
  "TDS",
  "QID",
  "HS",
  "Q4H",
  "Q6H",
  "Q8H",
  "Q12H",
  "PRN",
] as const;
export type IpdFrequency = (typeof IPD_FREQUENCIES)[number];

export const IPD_DOSE_UNITS = [
  "mg",
  "g",
  "mcg",
  "ml",
  "IU",
  "units",
  "tablet",
  "capsule",
  "drop",
  "puff",
  "patch",
  "sachet",
] as const;

export const IPD_ROUTES = [
  "Oral",
  "IV",
  "IM",
  "SC",
  "Sublingual",
  "Topical",
  "Inhalation",
  "Nasal",
  "Eye",
  "Ear",
  "Rectal",
  "Per tube",
] as const;

export const IPD_INSTRUCTION_ORDER_TYPES = ["Diet", "Nursing", "Activity", "Consult"] as const;
export type IpdInstructionOrderType = (typeof IPD_INSTRUCTION_ORDER_TYPES)[number];

export type IpdOrderPriority = "Routine" | "Urgent" | "STAT";
export type IpdOrderStatus = "Active" | "Held" | "Completed" | "Stopped";

export interface MedicineSearchResult {
  id: string;
  name: string;
  genericName: string | null;
  strength: string;
  dosageForm: string | null;
  isHighAlert: boolean;
}

export interface OrderSafety {
  patientAllergies: string[];
  allergies: { allergy: string; reason: string }[];
  interactions: { severity: string; effect: string; advice: string | null; withMedicine: string }[];
  duplicates: { orderId: string; medicineName: string }[];
  isHighAlert: boolean;
  requiresOverride: boolean;
}

export interface OrderMedication {
  medicineId: string;
  medicineName: string;
  genericName: string | null;
  doseAmount: number;
  doseUnit: string;
  route: string;
  frequency: IpdFrequency;
  frequencyLabel: string;
  durationDays: number | null;
  isPrn: boolean;
  prnIndication: string | null;
  indication: string | null;
  instructions: string | null;
  isHighAlert: boolean;
  overrideReason: string | null;
}

export interface LabTestOption {
  id: string;
  name: string;
  shortName: string;
  category: string;
  sampleType: string;
  price: number;
  fastingRequired: boolean;
}

export interface LabResultLine {
  parameter: string;
  value: string;
  unit: string;
  refRange: string;
  flag: "Normal" | "High" | "Low" | "Critical";
}

export interface IpdLabInfo {
  labOrderId: string;
  status: string;
  tests: { name: string; status: string; results: LabResultLine[] }[];
  hasCritical: boolean;
  hasAbnormal: boolean;
  clinicalInfo: string | null;
}

export interface IpdOrder {
  id: string;
  admissionId: string;
  orderType: string;
  status: IpdOrderStatus;
  priority: IpdOrderPriority;
  orderedByName: string;
  orderedAt: string;
  startAt: string;
  stopAt: string | null;
  instruction: string | null;
  medication: OrderMedication | null;
  doses: { pending: number; given: number; notGiven: number; nextDueAt: string | null } | null;
  lab: IpdLabInfo | null;
  statusHistory: { status: string; at: string; byName: string; reason: string | null }[];
}

export interface PlaceMedicationOrderPayload {
  medicineId: string;
  doseAmount: number;
  doseUnit: string;
  route: string;
  frequency: IpdFrequency;
  durationDays?: number;
  prnIndication?: string;
  indication?: string;
  instructions?: string;
  priority?: IpdOrderPriority;
  overrideReason?: string;
  /** The AI scribe draft this was dictated in. */
  aiDraftId?: string;
}

export const ipdOrdersService = {
  searchMedicines: (query: string) =>
    clientApi<MedicineSearchResult[]>(`/ipd/medicines/search?q=${encodeURIComponent(query)}`, {
      cache: "no-store",
    }),

  checkSafety: (admissionId: string, medicineId: string) =>
    clientApi<OrderSafety>(`/ipd/admissions/${admissionId}/orders/check`, {
      method: "POST",
      body: JSON.stringify({ medicineId }),
    }),

  list: (admissionId: string) =>
    clientApi<IpdOrder[]>(`/ipd/admissions/${admissionId}/orders`, { cache: "no-store" }),

  placeMedication: (admissionId: string, payload: PlaceMedicationOrderPayload) =>
    clientApi<IpdOrder>(`/ipd/admissions/${admissionId}/orders/medication`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  placeInstruction: (
    admissionId: string,
    payload: {
      orderType: IpdInstructionOrderType;
      instruction: string;
      priority?: IpdOrderPriority;
      aiDraftId?: string;
    },
  ) =>
    clientApi<IpdOrder>(`/ipd/admissions/${admissionId}/orders/instruction`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  searchLabTests: (query: string) =>
    clientApi<LabTestOption[]>(`/ipd/lab/tests?q=${encodeURIComponent(query)}`, { cache: "no-store" }),

  placeLab: (
    admissionId: string,
    payload: { testIds: string[]; priority?: IpdOrderPriority; clinicalInfo?: string },
  ) =>
    clientApi<IpdOrder>(`/ipd/admissions/${admissionId}/orders/lab`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  hold: (orderId: string, reason: string) =>
    clientApi<IpdOrder>(`/ipd/orders/${orderId}/hold`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  resume: (orderId: string) => clientApi<IpdOrder>(`/ipd/orders/${orderId}/resume`, { method: "POST" }),

  stop: (orderId: string, reason: string) =>
    clientApi<IpdOrder>(`/ipd/orders/${orderId}/stop`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  recordPrnDose: (orderId: string, reason: string) =>
    clientApi<{ doseId: string; status: string }>(`/ipd/orders/${orderId}/prn-doses`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
};
