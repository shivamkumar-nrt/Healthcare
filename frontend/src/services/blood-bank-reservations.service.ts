import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import {
  buildPlainListQuery,
  withQuery,
} from "@/components/tenant/features/blood-bank/blood-bank.helpers";
import type { PaginatedData } from "@/types/api";

export type ReservationStatus = "ACTIVE" | "RELEASED" | "CONSUMED" | "EXPIRED";

// Hand-written: the generated response types nullable fields as `Record<string, never>`.
export interface BloodReservation {
  id: string;
  reservationNumber: string;
  requestId: string;
  patientId: string;
  componentId: string;
  crossMatchId: string | null;
  reservedByUserId: string;
  reservedAt: string;
  expiresAt: string | null;
  status: ReservationStatus;
  releasedAt: string | null;
  releasedByUserId: string | null;
  releaseReason: string | null;
}

export interface ReservationCreatePayload {
  requestId: string;
  componentId: string;
  crossMatchId: string;
}

export const bloodBankReservationsService = {
  list(query: string): Promise<PaginatedData<BloodReservation>> {
    return clientPaginatedApi<BloodReservation>(
      withQuery(ApiEndpoints.BloodBank.Reservations, query),
      { cache: "no-store" },
    );
  },
  listForRequest(requestId: string): Promise<PaginatedData<BloodReservation>> {
    return this.list(
      buildPlainListQuery({
        page: 1,
        limit: 100,
        sortBy: "reservedAt:DESC",
        filters: { requestId },
      }),
    );
  },
  create(payload: ReservationCreatePayload): Promise<BloodReservation> {
    return clientApi<BloodReservation>(ApiEndpoints.BloodBank.Reservations, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  release(id: string, reason: string): Promise<BloodReservation> {
    return clientApi<BloodReservation>(
      ApiEndpoints.BloodBank.ReservationRelease(id),
      { method: "POST", body: JSON.stringify({ reason }) },
    );
  },
};
