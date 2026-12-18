"use client";

import { clientApi } from "@/lib/client-api";

/**
 * The waiting-room token board. Tokens and doctor names only: the endpoint
 * never returns a patient's name or details, because the board is shown on a
 * public screen.
 */
export type QueueDisplayDoctor = {
  doctorId: string;
  doctorName: string;
  specialization: string | null;
  nowServing: string[];
  next: string[];
  waitingCount: number;
};

export type QueueDisplaySnapshot = {
  appointmentDate: string;
  branchName: string | null;
  generatedAt: string;
  doctors: QueueDisplayDoctor[];
};

export const queueDisplayService = {
  get: async (
    filters: { branchId?: string | null; nextLimit?: number } = {},
  ): Promise<QueueDisplaySnapshot> => {
    const params = new URLSearchParams();
    if (filters.branchId) {
      params.set("branchId", filters.branchId);
    }
    if (filters.nextLimit) {
      params.set("nextLimit", String(filters.nextLimit));
    }
    const query = params.toString();
    return clientApi<QueueDisplaySnapshot>(
      `/appointments/queue/display${query ? `?${query}` : ""}`,
      { cache: "no-store" },
    );
  },
};
