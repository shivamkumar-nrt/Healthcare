import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";

export interface EmailTemplateEntity {
  id: string;
  name: string;
  identifier: string;
  layoutKey: string;
  subject: string;
  fromName: string | null;
  fromEmail: string | null;
  replyTo: string | null;
  previewText: string | null;
  htmlContent: string;
  category: string;
  status: string;
  isActive: boolean;
  sentCount: number;
  openRate: number;
  createdAt: string;
  updatedAt: string;
}

export interface EmailTemplateIdentifierOption {
  identifier: string;
  label: string;
  description: string;
  variables: Array<{
    key: string;
    description: string;
    sampleValue: string | number;
  }>;
}

export interface EmailTemplateLayoutPresetOption {
  key: string;
  label: string;
  description: string;
}

export interface EmailTemplateFilters {
  search?: string;
  category?: string;
  status?: string;
  identifier?: string;
  isActive?: "all" | "true" | "false";
}

export interface EmailTemplatePaginationParams {
  page?: number;
  pageSize?: number;
}

export interface EmailTemplateSort {
  field:
    | "name"
    | "identifier"
    | "category"
    | "status"
    | "isActive"
    | "updatedAt"
    | "createdAt";
  direction: "ASC" | "DESC";
}

export interface CreateEmailTemplatePayload {
  name: string;
  identifier: string;
  layoutKey: string;
  subject: string;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
  previewText?: string;
  htmlContent: string;
  category: string;
  status: string;
  isActive: boolean;
}

export type UpdateEmailTemplatePayload = Partial<CreateEmailTemplatePayload>;

export interface PreviewEmailTemplatePayload {
  identifier: string;
  layoutKey: string;
  subject: string;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
  previewText?: string;
  htmlContent: string;
}

export interface PreviewEmailTemplateResponse {
  subject: string;
  html: string;
  fromName: string;
  fromEmail: string;
  replyTo?: string;
}

export const emailTemplatesService = {
  getTemplates: async (
    filters: EmailTemplateFilters = {},
    pagination: EmailTemplatePaginationParams = {},
    sort?: EmailTemplateSort,
  ) => {
    const params = new URLSearchParams();
    if (filters.search?.trim()) {
      params.set("search", filters.search.trim());
    }
    if (filters.category && filters.category !== "all") {
      params.set("filter.category", `$eq:${filters.category}`);
    }
    if (filters.status && filters.status !== "all") {
      params.set("filter.status", `$eq:${filters.status}`);
    }
    if (filters.identifier && filters.identifier !== "all") {
      params.set("filter.identifier", `$eq:${filters.identifier}`);
    }
    if (filters.isActive === "true") {
      params.set("filter.isActive", "$eq:true");
    } else if (filters.isActive === "false") {
      params.set("filter.isActive", "$eq:false");
    }

    params.set("page", String(pagination.page ?? 1));
    params.set("limit", String(pagination.pageSize ?? 10));
    if (sort) {
      params.append("sortBy", `${sort.field}:${sort.direction}`);
    } else {
      params.append("sortBy", "updatedAt:DESC");
    }

    const query = params.toString();
    const endpoint = query
      ? `${ApiEndpoints.EmailTemplates.List}?${query}`
      : ApiEndpoints.EmailTemplates.List;

    return clientPaginatedApi<EmailTemplateEntity>(endpoint);
  },

  getTemplateById: async (id: string): Promise<EmailTemplateEntity> => {
    return clientApi<EmailTemplateEntity>(ApiEndpoints.EmailTemplates.ById(id));
  },

  createTemplate: async (
    payload: CreateEmailTemplatePayload,
  ): Promise<EmailTemplateEntity> => {
    return clientApi<EmailTemplateEntity>(ApiEndpoints.EmailTemplates.List, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateTemplate: async (
    id: string,
    payload: UpdateEmailTemplatePayload,
  ): Promise<EmailTemplateEntity> => {
    return clientApi<EmailTemplateEntity>(ApiEndpoints.EmailTemplates.ById(id), {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  activateTemplate: async (id: string): Promise<EmailTemplateEntity> => {
    return clientApi<EmailTemplateEntity>(ApiEndpoints.EmailTemplates.Activate(id), {
      method: "PATCH",
    });
  },

  deleteTemplate: async (id: string): Promise<{ deleted: boolean }> => {
    return clientApi<{ deleted: boolean }>(ApiEndpoints.EmailTemplates.ById(id), {
      method: "DELETE",
    });
  },

  getIdentifiers: async (): Promise<EmailTemplateIdentifierOption[]> => {
    return clientApi<EmailTemplateIdentifierOption[]>(
      ApiEndpoints.EmailTemplates.Identifiers,
    );
  },

  getLayoutPresets: async (): Promise<EmailTemplateLayoutPresetOption[]> => {
    return clientApi<EmailTemplateLayoutPresetOption[]>(
      ApiEndpoints.EmailTemplates.LayoutPresets,
    );
  },

  previewTemplate: async (
    payload: PreviewEmailTemplatePayload,
  ): Promise<PreviewEmailTemplateResponse> => {
    return clientApi<PreviewEmailTemplateResponse>(ApiEndpoints.EmailTemplates.Preview, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
};
