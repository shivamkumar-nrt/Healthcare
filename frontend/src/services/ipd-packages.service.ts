"use client";

import { clientApi } from "@/lib/client-api";

/** Charge types a package can cover; mirrors PACKAGE_COVERABLE_TYPES on the server. */
export const PACKAGE_COVERABLE_TYPES = [
  "Bed",
  "DoctorVisit",
  "Nursing",
  "Procedure",
  "Lab",
  "Radiology",
  "Pharmacy",
  "Consumable",
  "Other",
] as const;
export type PackageCoverableType = (typeof PACKAGE_COVERABLE_TYPES)[number];

export interface IpdPackage {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price: number;
  gstPercent: number;
  total: number;
  includedDays: number | null;
  includedChargeTypes: string[];
  branchId: string | null;
  branchName: string | null;
  isActive: boolean;
  timesUsed: number;
}

export interface PackageDeviation {
  packageTotal: number;
  coveredTotal: number;
  variance: number;
  overrun: boolean;
  excludedTotal: number;
  beyondDaysTotal: number;
  extraBedDays: number;
  billableTotal: number;
}

export interface AdmissionPackage {
  id: string;
  packageId: string;
  code: string;
  name: string;
  price: number;
  gstPercent: number;
  includedDays: number | null;
  includedChargeTypes: string[];
  firstDay: string;
  lastDay: string | null;
  status: "Active" | "Removed";
  appliedByName: string;
  appliedAt: string;
  removedByName: string | null;
  removedAt: string | null;
  removeReason: string | null;
}

export interface AdmissionPackageState {
  active: AdmissionPackage | null;
  deviation: PackageDeviation | null;
  warnings: string[];
  canChange: boolean;
  lockedReason: string | null;
  history: AdmissionPackage[];
}

export interface UpsertPackagePayload {
  id?: string;
  code: string;
  name: string;
  description?: string;
  price: number;
  gstPercent?: number;
  includedDays?: number | null;
  includedChargeTypes: PackageCoverableType[];
  branchId?: string;
  isActive?: boolean;
}

export const ipdPackagesService = {
  list: (all = false) =>
    clientApi<IpdPackage[]>(`/ipd/billing/packages${all ? "?all=true" : ""}`, { cache: "no-store" }),

  upsert: (payload: UpsertPackagePayload) =>
    clientApi<IpdPackage>("/ipd/billing/packages", { method: "PUT", body: JSON.stringify(payload) }),

  retire: (id: string) =>
    clientApi<IpdPackage>(`/ipd/billing/packages/${id}/retire`, { method: "POST" }),

  forAdmission: (admissionId: string) =>
    clientApi<AdmissionPackageState>(`/ipd/admissions/${admissionId}/package`, { cache: "no-store" }),

  apply: (admissionId: string, packageId: string) =>
    clientApi<AdmissionPackageState>(`/ipd/admissions/${admissionId}/package`, {
      method: "POST",
      body: JSON.stringify({ packageId }),
    }),

  remove: (admissionId: string, reason: string) =>
    clientApi<AdmissionPackageState>(`/ipd/admissions/${admissionId}/package/remove`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
};
