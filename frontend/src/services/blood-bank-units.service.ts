import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import {
  toPlainFilterQuery,
} from "@/components/tenant/features/blood-bank/inventory.helpers";
import { withQuery } from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type {
  ApiOperationData,
  ApiOperationPaginated,
  ApiOperationRequest,
} from "@/types/openapi.helpers";
import type { PaginatedData } from "@/types/api";

export type BloodBankUnit =
  ApiOperationPaginated<"TenantBloodBankUnitsController_list">["data"][number];
export type BloodBankProcessPayload =
  ApiOperationRequest<"TenantBloodBankComponentsController_process">;
export type BloodBankProcessResult =
  ApiOperationData<"TenantBloodBankComponentsController_process">;

/**
 * The traceability schema is declared as free-form objects in OpenAPI, so these
 * mirror `dto/blood-bank-traceability.dto.ts` by hand (dates arrive as ISO strings).
 */
export interface TracePatientRef {
  id: string;
  patientNumber: string;
  fullName: string;
}

export interface TraceRecord {
  id: string;
  number: string;
  status: string;
  componentId: string | null;
  requestId: string | null;
  occurredAt: string | null;
}

export interface BloodBankTraceability {
  unit: {
    id: string;
    unitNumber: string;
    bloodGroup: string;
    volumeMl: number | null;
    collectedAt: string;
    status: string;
    releasedAt: string | null;
    rejectionReason: string | null;
    labelPrintCount: number;
    bloodBank: { id: string; name: string } | null;
  };
  donor: {
    id: string;
    donorNumber: string;
    bloodGroup: string;
    identity: { fullName: string; contactNumber: string | null } | null;
  } | null;
  collection: {
    id: string;
    collectionNumber: string;
    status: string;
    collectedAt: string;
    collectorUserId: string;
    collectionType: string | null;
    donationType: string | null;
  } | null;
  tests: Array<{
    id: string;
    testType: string;
    resultStatus: string;
    performedByUserId: string | null;
    performedAt: string | null;
    verifiedByUserId: string | null;
    verifiedAt: string | null;
  }>;
  components: Array<{
    id: string;
    componentNumber: string;
    componentCode: string;
    status: string;
    volumeMl: number | null;
    bloodBankId: string;
    storageLocationName: string | null;
    processedAt: string;
    expiresAt: string;
  }>;
  inventory: Record<string, number>;
  requests: Array<{
    id: string;
    requestNumber: string;
    status: string;
    componentCode: string;
    patient: TracePatientRef | null;
  }>;
  crossMatches: TraceRecord[];
  reservations: TraceRecord[];
  issues: TraceRecord[];
  transfusions: TraceRecord[];
  reactions: TraceRecord[];
  returns: TraceRecord[];
  transfers: TraceRecord[];
  expiryEvents: TraceRecord[];
  disposals: TraceRecord[];
  wastages: TraceRecord[];
  timeline: Array<{
    id: string;
    eventType: string;
    componentId: string | null;
    fromStatus: string | null;
    toStatus: string | null;
    actorUserId: string | null;
    refType: string | null;
    refId: string | null;
    occurredAt: string;
  }>;
  access: { donorIdentity: boolean; patientIdentity: boolean };
}

export const bloodBankUnitsService = {
  list(query: string): Promise<PaginatedData<BloodBankUnit>> {
    return clientPaginatedApi<BloodBankUnit>(
      withQuery(ApiEndpoints.BloodBank.Units, toPlainFilterQuery(query)),
      { cache: "no-store" },
    );
  },
  get(id: string): Promise<BloodBankUnit> {
    return clientApi<BloodBankUnit>(ApiEndpoints.BloodBank.UnitById(id), {
      cache: "no-store",
    });
  },
  traceability(id: string): Promise<BloodBankTraceability> {
    return clientApi<BloodBankTraceability>(
      ApiEndpoints.BloodBank.UnitTraceability(id),
      { cache: "no-store" },
    );
  },
  processUnit(payload: BloodBankProcessPayload): Promise<BloodBankProcessResult> {
    return clientApi<BloodBankProcessResult>(
      ApiEndpoints.BloodBank.ComponentsProcess,
      { method: "POST", body: JSON.stringify(payload) },
    );
  },
};
