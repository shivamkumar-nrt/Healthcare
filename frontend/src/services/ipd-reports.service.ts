"use client";

import { clientApi } from "@/lib/client-api";
import { reportQuery as query } from "@/components/tenant/features/ipd/reports.helpers";

export interface ReportPeriod {
  from: string;
  to: string;
  generatedAt: string;
}

export interface CensusReport extends ReportPeriod {
  now: { inpatients: number; beds: number; occupied: number; occupancyPercent: number | null };
  wards: { ward: string; beds: number; occupied: number; vacant: number; other: number; occupancyPercent: number | null }[];
  period: {
    admissions: number;
    discharged: number;
    leftAgainstAdvice: number;
    referredOut: number;
    expired: number;
    averageStayDays: number | null;
  };
  daily: { day: string; admissions: number; discharges: number }[];
}

export interface MarCounts {
  due: number;
  onTime: number;
  late: number;
  notGiven: number;
  missed: number;
  prnGiven: number;
  highAlertGiven: number;
  highAlertWithoutSecondCheck: number;
  onTimeRate: number | null;
  givenRate: number | null;
  missedRate: number | null;
}

export interface MarReport extends ReportPeriod {
  onTimeWindowMinutes: number;
  totals: MarCounts;
  wards: ({ ward: string } & MarCounts)[];
  notGivenReasons: { reason: string; count: number }[];
}

export interface VisitsReport extends ReportPeriod {
  doctors: { doctor: string; visits: number; patientsSeen: number; averageMinutes: number | null; notesSigned: number }[];
  daily: { day: string; visits: number }[];
  notSeenIn24Hours: {
    admissionId: string;
    admissionNumber: string;
    patient: string;
    ward: string;
    bed: string;
    doctor: string;
    lastVisitAt: string | null;
  }[];
}

/** One line of the revenue split: a doctor, or a department. */
export interface RevenueLine {
  name: string;
  lines: number;
  amount: number;
  tax: number;
  total: number;
}

export interface FinancialReport extends ReportPeriod {
  charges: { byType: { chargeType: string; lines: number; amount: number; tax: number; total: number }[]; total: number };
  revenueByDoctor: RevenueLine[];
  revenueByDepartment: RevenueLine[];
  deposits: { received: number; refunded: number; net: number };
  bills: { issued: number; netAmount: number; discountGiven: number };
  paymentsByMethod: { method: string; total: number }[];
  outstandingBills: {
    billId: string;
    billNumber: string;
    admissionNumber: string;
    patient: string;
    netAmount: number;
    paid: number;
    due: number;
  }[];
}

export interface ReadmissionsReport extends ReportPeriod {
  windowDays: number;
  totals: { admissions: number; readmissions: number; readmissionPercent: number | null };
  byWard: { ward: string; readmissions: number }[];
  readmissions: {
    admissionId: string;
    admissionNumber: string;
    patient: string;
    patientNumber: string;
    admittedOn: string;
    doctor: string;
    ward: string;
    diagnosis: string;
    icdCode: string;
    previousAdmissionId: string;
    previousAdmissionNumber: string;
    previousDischargedOn: string;
    previousOutcome: string;
    previousDiagnosis: string;
    daysSinceDischarge: number;
  }[];
}

export interface MlcRegisterReport extends ReportPeriod {
  totals: { cases: number; missingMlcNumber: number; policeNotInformed: number };
  cases: {
    admissionId: string;
    admissionNumber: string;
    mlcNumber: string;
    patient: string;
    patientNumber: string;
    gender: string;
    ageYears: number | null;
    admittedOn: string;
    dischargedOn: string | null;
    outcome: string;
    doctor: string;
    ward: string;
    bed: string;
    diagnosis: string;
    icdCode: string;
    policeStation: string;
    policeInformedOn: string | null;
    officerName: string;
  }[];
}

export type ReportKind =
  | "census"
  | "mar"
  | "visits"
  | "financial"
  | "readmissions"
  | "mlc-register";

/** A CSV the server built, so a statutory register is the same file every time. */
export interface ReportExportFile {
  fileName: string;
  contentType: string;
  base64: string;
}

/** The tables the server will export. Mirrors IPD_EXPORT_TABLES on the backend. */
export type ReportExportTable =
  | "census-wards"
  | "mar-wards"
  | "doctor-activity"
  | "charges-by-type"
  | "revenue-by-doctor"
  | "revenue-by-department"
  | "outstanding-bills"
  | "readmissions"
  | "mlc-register";

export const ipdReportsService = {
  get: <T,>(kind: ReportKind, from: string, to: string, windowDays?: number) =>
    clientApi<T>(`/ipd/reports/${kind}?${query({ from, to, windowDays })}`, {
      cache: "no-store",
    }),

  export: (table: ReportExportTable, from: string, to: string, windowDays?: number) =>
    clientApi<ReportExportFile>(
      `/ipd/reports/export?${query({ table, from, to, windowDays })}`,
      { cache: "no-store" },
    ),
};
