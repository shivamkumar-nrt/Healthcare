import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";

export type SupportTicketPriority = "low" | "medium" | "high" | "urgent";
export type SupportTicketStatus =
  | "open"
  | "in_progress"
  | "resolved"
  | "closed";
export type SupportTicketCategory =
  | "technical"
  | "billing"
  | "general"
  | "feature_request";

export interface SupportTicketAttachment {
  id: string;
  fileName: string;
  fileUrl: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface SupportTicketMessage {
  id: string;
  message: string;
  isInternal: boolean;
  authorUserId: string | null;
  authorPatientId?: string | null;
  authorName: string | null;
  authorEmail: string | null;
  attachments: SupportTicketAttachment[];
  createdAt: string;
}

export interface SupportTicketEvent {
  id: string;
  eventType: string;
  actorUserId: string | null;
  actorName: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  subject: string;
  description: string;
  status: SupportTicketStatus;
  priority: SupportTicketPriority;
  category: SupportTicketCategory;
  tenantId: string;
  requesterUserId: string | null;
  requesterName: string | null;
  requesterEmail: string | null;
  /** `patient` when raised from the patient portal; older responses omit it. */
  requesterType?: "staff" | "patient";
  requesterPatientId?: string | null;
  tenantName?: string | null;
  assignedToUserId: string | null;
  assignedToName: string | null;
  assignedToEmail: string | null;
  messagesCount: number;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketDetail extends SupportTicket {
  messages: SupportTicketMessage[];
  events: SupportTicketEvent[];
}

/** "Patient · <clinic>" for a ticket raised from the patient portal. */
export function supportRequesterOriginLabel(
  ticket: Pick<SupportTicket, "requesterType" | "tenantName">,
): string {
  if (ticket.requesterType !== "patient") return "Clinic staff";
  return ticket.tenantName ? `Patient · ${ticket.tenantName}` : "Patient";
}

export interface SupportTicketFilters {
  search?: string;
  status?: string;
  priority?: string;
  category?: string;
}

export interface SupportTicketPagination {
  page?: number;
  pageSize?: number;
}

export interface SupportTicketSort {
  field:
    | "ticketNumber"
    | "subject"
    | "status"
    | "priority"
    | "category"
    | "lastMessageAt"
    | "updatedAt"
    | "createdAt";
  direction: "ASC" | "DESC";
}

export interface CreateSupportTicketPayload {
  subject: string;
  description: string;
  priority: SupportTicketPriority;
  category: SupportTicketCategory;
  tenantId?: string;
  requesterName?: string;
  requesterEmail?: string;
  attachments?: File[];
}

export interface CreateSupportTicketMessagePayload {
  message: string;
  isInternal?: boolean;
  attachments?: File[];
}

export interface UpdateSupportTicketPayload {
  status?: SupportTicketStatus;
  priority?: SupportTicketPriority;
  assignedToUserId?: string | null;
}

function buildMultipartBody(
  payload: Record<string, string | boolean | File[] | undefined>,
): FormData {
  const formData = new FormData();

  Object.entries(payload).forEach(([key, value]) => {
    if (value === undefined || value === null) {
      return;
    }

    if (Array.isArray(value)) {
      value.forEach((file) => formData.append(key, file));
      return;
    }

    formData.append(key, String(value));
  });

  return formData;
}

function buildTicketQuery(
  filters: SupportTicketFilters = {},
  pagination: SupportTicketPagination = {},
  sort?: SupportTicketSort,
) {
  const params = new URLSearchParams();

  if (filters.search?.trim()) {
    params.set("search", filters.search.trim());
  }
  if (filters.status && filters.status !== "all") {
    params.set("filter.status", `$eq:${filters.status}`);
  }
  if (filters.priority && filters.priority !== "all") {
    params.set("filter.priority", `$eq:${filters.priority}`);
  }
  if (filters.category && filters.category !== "all") {
    params.set("filter.category", `$eq:${filters.category}`);
  }

  params.set("page", String(pagination.page ?? 1));
  params.set("limit", String(pagination.pageSize ?? 10));
  params.append(
    "sortBy",
    `${sort?.field ?? "updatedAt"}:${sort?.direction ?? "DESC"}`,
  );

  const query = params.toString();
  return query ? `?${query}` : "";
}

function downloadBase64File(
  fileName: string,
  contentType: string,
  base64: string,
) {
  const link = document.createElement("a");
  link.href = `data:${contentType};base64,${base64}`;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
}

export const supportTicketsService = {
  getTickets: async (
    filters: SupportTicketFilters = {},
    pagination: SupportTicketPagination = {},
    sort?: SupportTicketSort,
  ): Promise<PaginatedData<SupportTicket>> => {
    return clientPaginatedApi<SupportTicket>(
      `${ApiEndpoints.SupportTickets.List}${buildTicketQuery(
        filters,
        pagination,
        sort,
      )}`,
      { cache: "no-store" },
    );
  },

  getTicketById: async (id: string): Promise<SupportTicketDetail> => {
    return clientApi<SupportTicketDetail>(
      ApiEndpoints.SupportTickets.ById(id),
      {
        cache: "no-store",
      },
    );
  },

  createMessage: async (
    ticketId: string,
    payload: CreateSupportTicketMessagePayload,
  ): Promise<SupportTicketDetail> => {
    const body = buildMultipartBody({
      message: payload.message,
      isInternal: payload.isInternal ?? false,
      attachments: payload.attachments,
    });

    return clientApi<SupportTicketDetail>(
      ApiEndpoints.SupportTickets.Messages(ticketId),
      {
        method: "POST",
        body,
      },
    );
  },

  updateTicket: async (
    ticketId: string,
    payload: UpdateSupportTicketPayload,
  ): Promise<SupportTicket> => {
    return clientApi<SupportTicket>(
      ApiEndpoints.SupportTickets.ById(ticketId),
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  exportTickets: async () => {
    const response = await clientApi<{
      fileName: string;
      contentType: string;
      base64: string;
    }>(ApiEndpoints.SupportTickets.Export, { cache: "no-store" });
    downloadBase64File(
      response.fileName,
      response.contentType,
      response.base64,
    );
  },

  getAdminTickets: async (
    filters: SupportTicketFilters = {},
    pagination: SupportTicketPagination = {},
    sort?: SupportTicketSort,
  ) => {
    const endpoint = `${ApiEndpoints.SupportTickets.AdminList}${buildTicketQuery(
      filters,
      pagination,
      sort,
    )}`;

    return clientPaginatedApi<SupportTicket>(endpoint);
  },

  getAdminTicketById: async (id: string): Promise<SupportTicketDetail> => {
    return clientApi<SupportTicketDetail>(
      ApiEndpoints.SupportTickets.AdminById(id),
    );
  },

  createTicket: async (
    payload: CreateSupportTicketPayload,
  ): Promise<SupportTicket> => {
    const body = buildMultipartBody({
      subject: payload.subject,
      description: payload.description,
      priority: payload.priority,
      category: payload.category,
      requesterName: payload.requesterName,
      requesterEmail: payload.requesterEmail,
      attachments: payload.attachments,
    });

    return clientApi<SupportTicket>(ApiEndpoints.SupportTickets.List, {
      method: "POST",
      body,
    });
  },

  createAdminTicket: async (
    payload: CreateSupportTicketPayload,
  ): Promise<SupportTicket> => {
    const body = buildMultipartBody({
      tenantId: payload.tenantId,
      subject: payload.subject,
      description: payload.description,
      priority: payload.priority,
      category: payload.category,
      requesterName: payload.requesterName,
      requesterEmail: payload.requesterEmail,
      attachments: payload.attachments,
    });

    return clientApi<SupportTicket>(ApiEndpoints.SupportTickets.AdminList, {
      method: "POST",
      body,
    });
  },

  createAdminMessage: async (
    ticketId: string,
    payload: CreateSupportTicketMessagePayload,
  ): Promise<SupportTicketDetail> => {
    const body = buildMultipartBody({
      message: payload.message,
      isInternal: payload.isInternal ?? false,
      attachments: payload.attachments,
    });

    return clientApi<SupportTicketDetail>(
      ApiEndpoints.SupportTickets.AdminMessages(ticketId),
      {
        method: "POST",
        body,
      },
    );
  },

  updateAdminTicket: async (
    ticketId: string,
    payload: UpdateSupportTicketPayload,
  ): Promise<SupportTicket> => {
    return clientApi<SupportTicket>(
      ApiEndpoints.SupportTickets.AdminById(ticketId),
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },
};

export function createSupportTicketSocket(): WebSocket {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return new WebSocket(
    `${protocol}//${window.location.host}/ws/support-tickets`,
  );
}
