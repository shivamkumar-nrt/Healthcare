"use client";

import { buildClientApiUrl, clientApi, clientPaginatedApi, describeApiError } from "@/lib/client-api";
import { ACTIVE_BRANCH_HEADER, readActiveBranchId } from "@/lib/active-branch";
import type { PaginatedData } from "@/types/api";
import {
  buildClaimListQuery,
  fileNameFromContentDisposition,
  type ClaimDocumentType,
  type ClaimListFilters,
  type ClaimPayload,
  type ClaimStatus,
  type ClaimType,
  type StatusChangePayload,
} from "@/components/tenant/features/insurance/insurance-claims.helpers";

/*
 * TODO: regenerate api types — backend was unavailable.
 * These mirror the backend's InsuranceClaim*ResponseDto. A full
 * `npm run generate:api-types` against the current backend also rewrites
 * unrelated, in-progress DTOs (and breaks other screens' types), so the
 * insurance shapes are declared here until the shared file is regenerated.
 */
export interface InsuranceClaim {
  id: string;
  claimNumber: string;
  status: ClaimStatus;
  claimType: ClaimType;
  patientId: string;
  patientName: string;
  patientNumber: string | null;
  insurerName: string;
  tpaName: string | null;
  policyNumber: string;
  admissionReference: string | null;
  diagnosisCode: string | null;
  diagnosis: string | null;
  doctorId: string | null;
  doctorName: string | null;
  branchId: string | null;
  branchName: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
  appointmentId: string | null;
  claimedAmount: number;
  approvedAmount: number | null;
  settledAmount: number | null;
  remarks: string | null;
  settlementReference: string | null;
  expectedSettlementDate: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  settledAt: string | null;
  createdAt: string;
  updatedAt: string;
  documentCount: number;
}

export interface InsuranceClaimDocument {
  id: string;
  documentType: ClaimDocumentType;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedByName: string | null;
}

export interface InsuranceClaimTimelineEntry {
  id: string;
  action: string;
  note: string | null;
  by: string | null;
  at: string;
}

export interface InsuranceClaimDetail extends InsuranceClaim {
  documents: InsuranceClaimDocument[];
  timeline: InsuranceClaimTimelineEntry[];
  allowedTransitions: ClaimStatus[];
}

export interface InsuranceClaimSummary {
  totalClaims: number;
  pendingAmount: number;
  settledAmount: number;
  rejectedCount: number;
}

export interface InsuranceClaimPatientOption {
  id: string;
  name: string;
  patientNumber: string | null;
  insuranceProvider: string | null;
  policyNumber: string | null;
  insuranceExpiry: string | null;
}

export interface InsuranceClaimDoctorOption {
  id: string;
  name: string;
}

export interface InsuranceClaimInvoiceOption {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  total: number;
  appointmentId: string | null;
}

const BASE = "/insurance/claims";

/**
 * Uploads one document with progress. `fetch` cannot report upload progress,
 * so this uses XMLHttpRequest against the same relative `/api/v1` path the
 * rest of the app uses (the proxy adds auth and tenant headers).
 */
function uploadWithProgress(
  claimId: string,
  file: File,
  documentType: ClaimDocumentType,
  onProgress?: (percent: number) => void,
  signal?: AbortSignal,
): Promise<InsuranceClaimDocument> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    // Text fields first: the server reads parts in order.
    form.append("documentType", documentType);
    form.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", buildClientApiUrl(`${BASE}/${claimId}/documents`));
    const activeBranchId = readActiveBranchId();
    if (activeBranchId) xhr.setRequestHeader(ACTIVE_BRANCH_HEADER, activeBranchId);
    xhr.responseType = "json";

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      const body = (xhr.response ?? null) as {
        data?: InsuranceClaimDocument;
        message?: unknown;
        error?: unknown;
      } | null;
      if (xhr.status >= 200 && xhr.status < 300 && body?.data) {
        onProgress?.(100);
        resolve(body.data);
        return;
      }
      reject(
        new Error(
          describeApiError(xhr.status, body, xhr.getResponseHeader("retry-after")),
        ),
      );
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    xhr.onabort = () => reject(new Error("Upload cancelled"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

export const insuranceClaimsService = {
  list(filters: ClaimListFilters): Promise<PaginatedData<InsuranceClaim>> {
    return clientPaginatedApi<InsuranceClaim>(`${BASE}${buildClaimListQuery(filters)}`, {
      cache: "no-store",
    });
  },

  summary(): Promise<InsuranceClaimSummary> {
    return clientApi<InsuranceClaimSummary>(`${BASE}/summary`, { cache: "no-store" });
  },

  get(id: string): Promise<InsuranceClaimDetail> {
    return clientApi<InsuranceClaimDetail>(`${BASE}/${id}`, { cache: "no-store" });
  },

  create(payload: ClaimPayload): Promise<InsuranceClaimDetail> {
    return clientApi<InsuranceClaimDetail>(BASE, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  changeStatus(id: string, payload: StatusChangePayload): Promise<InsuranceClaimDetail> {
    return clientApi<InsuranceClaimDetail>(`${BASE}/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  uploadDocument: uploadWithProgress,

  removeDocument(claimId: string, documentId: string): Promise<{ id: string }> {
    return clientApi<{ id: string }>(`${BASE}/${claimId}/documents/${documentId}`, {
      method: "DELETE",
    });
  },

  /** Downloads through the authorised endpoint and saves it with its own name. */
  async downloadDocument(claimId: string, document: InsuranceClaimDocument): Promise<void> {
    const headers = new Headers();
    const activeBranchId = readActiveBranchId();
    if (activeBranchId) headers.set(ACTIVE_BRANCH_HEADER, activeBranchId);
    const response = await fetch(
      buildClientApiUrl(`${BASE}/${claimId}/documents/${document.id}/file`),
      { cache: "no-store", headers },
    );
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(describeApiError(response.status, body));
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    try {
      const link = window.document.createElement("a");
      link.href = url;
      link.download = fileNameFromContentDisposition(
        response.headers.get("content-disposition"),
        document.fileName,
      );
      window.document.body.append(link);
      link.click();
      link.remove();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  },

  lookupPatients(search: string): Promise<InsuranceClaimPatientOption[]> {
    const query = new URLSearchParams({ limit: "20" });
    if (search.trim()) query.set("search", search.trim());
    return clientApi<InsuranceClaimPatientOption[]>(
      `${BASE}/lookups/patients?${query.toString()}`,
      { cache: "no-store" },
    );
  },

  lookupDoctors(): Promise<InsuranceClaimDoctorOption[]> {
    return clientApi<InsuranceClaimDoctorOption[]>(`${BASE}/lookups/doctors`, {
      cache: "no-store",
    });
  },

  lookupInvoices(patientId: string): Promise<InsuranceClaimInvoiceOption[]> {
    return clientApi<InsuranceClaimInvoiceOption[]>(
      `${BASE}/lookups/invoices?patientId=${encodeURIComponent(patientId)}`,
      { cache: "no-store" },
    );
  },
};
