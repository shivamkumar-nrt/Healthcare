"use client";

import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";

export interface PatientNotificationItem {
  id: string;
  title: string;
  message: string;
  type: "success" | "warning" | "error" | "info";
  clinicName: string | null;
  entityType: string | null;
  entityId: string | null;
  actionLabel: string | null;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PatientNotificationPaginationResult {
  data: PatientNotificationItem[];
  meta: {
    itemsPerPage: number;
    totalItems?: number;
    currentPage?: number;
    totalPages?: number;
  };
  links: {
    first?: string | null;
    previous?: string | null;
    current?: string | null;
    next?: string | null;
    last?: string | null;
  };
}

export interface PatientNotificationStreamEvent {
  type: "patient-notification.changed";
  reason: "created" | "updated" | "deleted" | "read" | "read_all";
  patientId: string;
  tenantId: string | null;
  notificationId?: string;
  timestamp: string;
}

export const patientNotificationsService = {
  getNotifications: async (page = 1, limit = 30) => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("limit", String(limit));
    params.append("sortBy", "createdAt:DESC");

    return clientPaginatedApi<PatientNotificationItem>(
      `${ApiEndpoints.PatientNotifications.List}?${params.toString()}`,
    ) as Promise<PatientNotificationPaginationResult>;
  },

  markAsRead: async (id: string): Promise<PatientNotificationItem> => {
    return clientApi<PatientNotificationItem>(
      ApiEndpoints.PatientNotifications.MarkRead(id),
      {
        method: "PATCH",
      },
    );
  },

  markAllAsRead: async (): Promise<{ updatedCount: number }> => {
    return clientApi<{ updatedCount: number }>(
      ApiEndpoints.PatientNotifications.MarkAllRead,
      {
        method: "PATCH",
      },
    );
  },

  deleteNotification: async (id: string): Promise<{ deleted: boolean }> => {
    return clientApi<{ deleted: boolean }>(
      ApiEndpoints.PatientNotifications.ById(id),
      {
        method: "DELETE",
      },
    );
  },

  subscribeToStream: (
    onChange: (event: PatientNotificationStreamEvent) => void,
  ) => {
    const eventSource = new EventSource(
      `/api/v1${ApiEndpoints.PatientNotifications.Stream}`,
    );

    const handleChange = (event: Event) => {
      const messageEvent = event as MessageEvent<string>;
      try {
        const payload = JSON.parse(
          messageEvent.data,
        ) as PatientNotificationStreamEvent;
        onChange(payload);
      } catch {
        // Ignore malformed payloads so the patient stream stays alive.
      }
    };

    eventSource.addEventListener("patient-notification.changed", handleChange);

    return () => {
      eventSource.removeEventListener(
        "patient-notification.changed",
        handleChange,
      );
      eventSource.close();
    };
  },
};
