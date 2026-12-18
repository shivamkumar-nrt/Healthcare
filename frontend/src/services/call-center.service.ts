import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";

export type CallDirection = "inbound" | "outbound";
export type CallStatus =
  | "queued"
  | "ringing"
  | "completed"
  | "missed"
  | "failed";

export interface CallCenterCall {
  id: string;
  callNumber: string;
  direction: CallDirection;
  status: CallStatus;
  contactName: string;
  contactPhone: string;
  patientId: string | null;
  patientNumber: string | null;
  agentUserId: string | null;
  agentName: string | null;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  outcome: string | null;
  notes: string | null;
  recordingUrl: string | null;
  transcript: Array<Record<string, unknown>>;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface CallCenterStats {
  totalCalls: number;
  completedCalls: number;
  missedCalls: number;
  averageDurationSeconds: number;
}

export interface CallCenterFilters {
  search?: string;
  direction?: string;
  status?: string;
}

function buildCallsQuery(filters: CallCenterFilters = {}) {
  const params = new URLSearchParams();
  if (filters.search?.trim()) {
    params.set("search", filters.search.trim());
  }
  if (filters.direction && filters.direction !== "all") {
    params.set("filter.direction", `$eq:${filters.direction}`);
  }
  if (filters.status && filters.status !== "all") {
    params.set("filter.status", `$eq:${filters.status}`);
  }
  params.set("page", "1");
  params.set("limit", "100");
  params.append("sortBy", "startedAt:DESC");
  return `?${params.toString()}`;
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

export const callCenterService = {
  getDashboard: async (): Promise<CallCenterStats> => {
    return clientApi<CallCenterStats>(ApiEndpoints.CallCenter.Dashboard, {
      cache: "no-store",
    });
  },

  getCalls: async (
    filters: CallCenterFilters = {},
  ): Promise<PaginatedData<CallCenterCall>> => {
    return clientPaginatedApi<CallCenterCall>(
      `${ApiEndpoints.CallCenter.Calls}${buildCallsQuery(filters)}`,
      { cache: "no-store" },
    );
  },

  getCallById: async (id: string): Promise<CallCenterCall> => {
    return clientApi<CallCenterCall>(ApiEndpoints.CallCenter.CallById(id), {
      cache: "no-store",
    });
  },

  createCall: async (payload: {
    direction: CallDirection;
    contactName: string;
    contactPhone: string;
    status?: CallStatus;
    notes?: string;
    metadata?: Record<string, unknown>;
  }): Promise<CallCenterCall> => {
    return clientApi<CallCenterCall>(ApiEndpoints.CallCenter.Calls, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateNotes: async (
    id: string,
    payload: { notes: string; outcome?: string },
  ): Promise<CallCenterCall> => {
    return clientApi<CallCenterCall>(ApiEndpoints.CallCenter.CallNotes(id), {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  exportCalls: async () => {
    const response = await clientApi<{
      fileName: string;
      contentType: string;
      base64: string;
    }>(ApiEndpoints.CallCenter.CallsExport, { cache: "no-store" });
    downloadBase64File(response.fileName, response.contentType, response.base64);
  },
};
