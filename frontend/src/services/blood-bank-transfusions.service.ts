import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type { PaginatedData } from "@/types/api";

export type BloodBankTransfusionStatus =
  | "STARTED"
  | "COMPLETED"
  | "STOPPED"
  | "REACTION";

/** Stored as the observation object plus `recordedAt` / `recordedByUserId`. */
export type BloodBankMonitoringEntry = Record<string, unknown>;

// Restated because the generated type models nullable columns as `Record<string, never> | null`.
export interface BloodBankTransfusion {
  id: string;
  transfusionNumber: string;
  patientId: string;
  requestId: string;
  issueId: string;
  componentId: string;
  unitId: string;
  startedAt: string;
  endedAt: string | null;
  status: BloodBankTransfusionStatus;
  recordedByUserId: string;
  monitoring: BloodBankMonitoringEntry[];
  remarks: string | null;
}

export interface BloodBankTransfusionPayload {
  issueId: string;
  startedAt?: string;
  remarks?: string;
}

export interface BloodBankMonitoringPayload {
  observation: Record<string, unknown>;
  recordedAt?: string;
}

export const bloodBankTransfusionsService = {
  list(query: string): Promise<PaginatedData<BloodBankTransfusion>> {
    return clientPaginatedApi<BloodBankTransfusion>(
      withQuery(ApiEndpoints.BloodBank.Transfusions, query),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankTransfusion> {
    return clientApi<BloodBankTransfusion>(
      ApiEndpoints.BloodBank.TransfusionById(id),
      { cache: "no-store" },
    );
  },
  start(payload: BloodBankTransfusionPayload): Promise<BloodBankTransfusion> {
    return clientApi<BloodBankTransfusion>(ApiEndpoints.BloodBank.Transfusions, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  addMonitoring(
    id: string,
    payload: BloodBankMonitoringPayload,
  ): Promise<BloodBankTransfusion> {
    return clientApi<BloodBankTransfusion>(
      ApiEndpoints.BloodBank.TransfusionAction(id, "monitoring"),
      { method: "POST", body: JSON.stringify(payload) },
    );
  },
  complete(id: string): Promise<BloodBankTransfusion> {
    return clientApi<BloodBankTransfusion>(
      ApiEndpoints.BloodBank.TransfusionAction(id, "complete"),
      { method: "POST" },
    );
  },
  stop(id: string, reason: string): Promise<BloodBankTransfusion> {
    return clientApi<BloodBankTransfusion>(
      ApiEndpoints.BloodBank.TransfusionAction(id, "stop"),
      { method: "POST", body: JSON.stringify({ reason }) },
    );
  },
  /** STARTED / REACTION transfusions, the ones a reaction can be reported against. */
  listForReaction(): Promise<PaginatedData<BloodBankTransfusion>> {
    return clientPaginatedApi<BloodBankTransfusion>(
      withQuery(ApiEndpoints.BloodBank.Transfusions, "limit=50&sortBy=startedAt:DESC"),
      { cache: "no-store" },
    );
  },
};
