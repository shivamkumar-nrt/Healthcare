import { ApiEndpoints } from "@/config/api";
import {
  buildClientApiUrl,
  clientApi,
  clientPaginatedApi,
} from "@/lib/client-api";

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: "success" | "warning" | "error" | "info";
  entityType: string | null;
  entityId: string | null;
  actionLabel: string | null;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationPaginationResult {
  data: NotificationItem[];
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

export interface NotificationStreamEvent {
  type: "notification.changed";
  reason: "created" | "updated" | "deleted" | "read" | "read_all";
  tenantId: string;
  userId: string;
  notificationId?: string;
  announcementId?: string;
  timestamp: string;
}

export type NotificationReadState = "all" | "unread" | "read";

export interface NotificationListFilters {
  readState?: NotificationReadState;
  type?: NotificationItem["type"] | "all";
  search?: string;
  sortBy?: string;
}

export const notificationsService = {
  getNotifications: async (
    page = 1,
    limit = 30,
    filters: NotificationListFilters = {},
  ) => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("limit", String(limit));
    params.append("sortBy", filters.sortBy ?? "createdAt:DESC");
    if (filters.readState === "unread") {
      params.set("filter.readAt", "$null");
    } else if (filters.readState === "read") {
      params.set("filter.readAt", "$not:$null");
    }
    if (filters.type && filters.type !== "all") {
      params.set("filter.type", `$eq:${filters.type}`);
    }
    const search = filters.search?.trim();
    if (search) {
      params.set("search", search);
    }

    return clientPaginatedApi<NotificationItem>(
      `${ApiEndpoints.Notifications.List}?${params.toString()}`,
    ) as Promise<NotificationPaginationResult>;
  },

  markAsRead: async (id: string): Promise<NotificationItem> => {
    return clientApi<NotificationItem>(ApiEndpoints.Notifications.MarkRead(id), {
      method: "PATCH",
    });
  },

  markAllAsRead: async (): Promise<{ updatedCount: number }> => {
    return clientApi<{ updatedCount: number }>(
      ApiEndpoints.Notifications.MarkAllRead,
      {
        method: "PATCH",
      },
    );
  },

  /** The unread total for the bell's badge, whatever the page size. */
  getUnreadCount: async (): Promise<number> => {
    const result = await clientApi<{ count: number }>(
      ApiEndpoints.Notifications.UnreadCount,
      { cache: "no-store" },
    );
    return result.count;
  },

  deleteNotification: async (id: string): Promise<{ deleted: boolean }> => {
    return clientApi<{ deleted: boolean }>(ApiEndpoints.Notifications.ById(id), {
      method: "DELETE",
    });
  },

  subscribeToStream: (onChange: (event: NotificationStreamEvent) => void) => {
    const eventSource = new EventSource(
      buildClientApiUrl(ApiEndpoints.Notifications.Stream),
    );

    const handleChange = (event: Event) => {
      const messageEvent = event as MessageEvent<string>;
      try {
        const payload = JSON.parse(messageEvent.data) as NotificationStreamEvent;
        onChange(payload);
      } catch {
        // Ignore malformed payloads to keep stream alive.
      }
    };

    eventSource.addEventListener("notification.changed", handleChange);

    return () => {
      eventSource.removeEventListener("notification.changed", handleChange);
      eventSource.close();
    };
  },
};
