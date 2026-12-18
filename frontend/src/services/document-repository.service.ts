"use client";

import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";

export type DocumentRepositoryLanguage = "ENGLISH" | "HINDI" | "HINGLISH";
export type DocumentRepositoryApprovalStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "ARCHIVED";
export type DocumentRepositoryAttachmentContext =
  | "PATIENT_RECORD"
  | "PRESCRIPTION"
  | "VISIT_SUMMARY";
export type DocumentRepositoryShareChannel = "WHATSAPP" | "EMAIL";
export type DocumentRepositoryDispatchStatus =
  | "LOGGED"
  | "SENT"
  | "SKIPPED"
  | "FAILED";
export type DocumentRepositoryPatientCopyStatus =
  | "DRAFT"
  | "APPROVED"
  | "SHARED";

export interface DocumentRepositoryFolder {
  key: string;
  label: string;
  subfolders: Array<{ key: string; label: string }>;
}

export interface DocumentRepositoryTemplate {
  id: string;
  title: string;
  folderKey: string;
  subfolderKey: string;
  language: DocumentRepositoryLanguage;
  version: string;
  approvalStatus: DocumentRepositoryApprovalStatus;
  tags: string[];
  placeholders: string[];
  content: string;
  isLocked: boolean;
  authorId: string | null;
  approvedById: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentRepositorySearchResult
  extends DocumentRepositoryTemplate {
  retrievalOnly: boolean;
  aiPolicy: string;
}

export interface DocumentRepositoryPatientCopy {
  id: string;
  templateId: string;
  patientId: string;
  appointmentId: string | null;
  title: string;
  templateVersion: string;
  fieldValues: Record<string, unknown>;
  renderedContent: string;
  status: DocumentRepositoryPatientCopyStatus;
  attachmentContext: DocumentRepositoryAttachmentContext;
  preparedById: string;
  approvedById: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface DocumentRepositoryShareLog {
  id: string;
  templateId: string;
  patientCopyId: string;
  patientId: string;
  appointmentId: string | null;
  channel: DocumentRepositoryShareChannel;
  recipient: string;
  transmittedById: string;
  approvedById: string | null;
  approvedAt: string | null;
  transmittedAt: string;
  dispatchStatus: DocumentRepositoryDispatchStatus;
  dispatchReason: string | null;
  dispatchedAt: string | null;
  originalTemplateSnapshot: Record<string, unknown>;
  finalCopySnapshot: Record<string, unknown>;
  signatureLogs: Array<Record<string, unknown>>;
}

export interface DocumentRepositoryShortcuts {
  mostUsed: DocumentRepositoryTemplate[];
  recentlyShared: DocumentRepositoryShareLog[];
}

export interface CreateDocumentRepositoryTemplatePayload {
  title: string;
  folderKey: string;
  subfolderKey: string;
  language?: DocumentRepositoryLanguage;
  version?: string;
  tags?: string[];
  placeholders?: string[];
  content: string;
}

export type UpdateDocumentRepositoryTemplatePayload =
  Partial<CreateDocumentRepositoryTemplatePayload> & {
    approvalStatus?: Exclude<DocumentRepositoryApprovalStatus, "APPROVED">;
  };

export interface PersonalizeDocumentRepositoryTemplatePayload {
  patientId: string;
  appointmentId?: string | null;
  title?: string;
  attachmentContext?: DocumentRepositoryAttachmentContext;
  fieldValues?: Record<string, unknown>;
}

export interface ShareDocumentRepositoryTemplatePayload
  extends PersonalizeDocumentRepositoryTemplatePayload {
  channel: DocumentRepositoryShareChannel;
  recipient: string;
  signatureLogs?: Array<Record<string, unknown>>;
}

export interface ShareExistingDocumentRepositoryCopyPayload {
  channel: DocumentRepositoryShareChannel;
  recipient: string;
  signatureLogs?: Array<Record<string, unknown>>;
}

export interface DocumentRepositoryListParams {
  page?: number;
  limit?: number;
  search?: string;
  folderKey?: string;
  subfolderKey?: string;
  language?: DocumentRepositoryLanguage;
  approvalStatus?: DocumentRepositoryApprovalStatus;
  patientId?: string;
  appointmentId?: string;
  templateId?: string;
  attachmentContext?: DocumentRepositoryAttachmentContext;
  dispatchStatus?: DocumentRepositoryDispatchStatus;
}

function buildQuery(params: DocumentRepositoryListParams = {}): string {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") {
      return;
    }
    if (
      key === "folderKey" ||
      key === "subfolderKey" ||
      key === "language" ||
      key === "approvalStatus" ||
      key === "patientId" ||
      key === "appointmentId" ||
      key === "templateId" ||
      key === "attachmentContext" ||
      key === "dispatchStatus"
    ) {
      query.set(`filter.${key}`, String(value));
      return;
    }
    query.set(key, String(value));
  });
  const text = query.toString();
  return text ? `?${text}` : "";
}

export const documentRepositoryService = {
  listFolders(): Promise<{ folders: DocumentRepositoryFolder[] }> {
    return clientApi("/document-repository/folders", { cache: "no-store" });
  },

  listTemplates(
    params?: DocumentRepositoryListParams,
  ): Promise<PaginatedData<DocumentRepositoryTemplate>> {
    return clientPaginatedApi(
      `/document-repository/templates${buildQuery(params)}`,
      { cache: "no-store" },
    );
  },

  searchTemplates(
    params?: DocumentRepositoryListParams & { query?: string },
  ): Promise<PaginatedData<DocumentRepositorySearchResult>> {
    return clientPaginatedApi(
      `/document-repository/search${buildQuery(params)}`,
      { cache: "no-store" },
    );
  },

  createTemplate(
    payload: CreateDocumentRepositoryTemplatePayload,
  ): Promise<DocumentRepositoryTemplate> {
    return clientApi("/document-repository/templates", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateTemplate(
    templateId: string,
    payload: UpdateDocumentRepositoryTemplatePayload,
  ): Promise<DocumentRepositoryTemplate> {
    return clientApi(`/document-repository/templates/${templateId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  approveTemplate(templateId: string): Promise<DocumentRepositoryTemplate> {
    return clientApi(`/document-repository/templates/${templateId}/approve`, {
      method: "POST",
    });
  },

  deleteTemplate(templateId: string): Promise<DocumentRepositoryTemplate> {
    return clientApi(`/document-repository/templates/${templateId}`, {
      method: "DELETE",
    });
  },

  personalizeTemplate(
    templateId: string,
    payload: PersonalizeDocumentRepositoryTemplatePayload,
  ): Promise<DocumentRepositoryPatientCopy> {
    return clientApi(`/document-repository/templates/${templateId}/personalize`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  shareTemplate(
    templateId: string,
    payload: ShareDocumentRepositoryTemplatePayload,
  ): Promise<DocumentRepositoryShareLog> {
    return clientApi(`/document-repository/templates/${templateId}/share`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  listPatientCopies(
    params?: DocumentRepositoryListParams,
  ): Promise<PaginatedData<DocumentRepositoryPatientCopy>> {
    return clientPaginatedApi(
      `/document-repository/patient-copies${buildQuery(params)}`,
      { cache: "no-store" },
    );
  },

  sharePatientCopy(
    patientCopyId: string,
    payload: ShareExistingDocumentRepositoryCopyPayload,
  ): Promise<DocumentRepositoryShareLog> {
    return clientApi(`/document-repository/patient-copies/${patientCopyId}/share`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  listShareLogs(
    params?: DocumentRepositoryListParams,
  ): Promise<PaginatedData<DocumentRepositoryShareLog>> {
    return clientPaginatedApi(
      `/document-repository/share-logs${buildQuery(params)}`,
      { cache: "no-store" },
    );
  },

  getShortcuts(): Promise<DocumentRepositoryShortcuts> {
    return clientApi("/document-repository/shortcuts", { cache: "no-store" });
  },
};
