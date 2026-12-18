"use client";

import {
  X,
  ArrowLeft,
  Bell,
  CheckCircle2,
  AlertCircle,
  Info,
  XCircle,
  Clock,
  ExternalLink,
  Trash2,
  Megaphone,
} from "lucide-react";
import { ConfirmDeleteDialog } from "@/components/tenant/dashboard/components/ConfirmDeleteDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
  SheetHeader,
} from "@/components/ui/sheet";
import { SHEET_BRAND_HEADER_ICON_BUTTON_CLASS } from "@/components/ui/sheet-styles";
import { notificationsService, type NotificationItem } from "@/services/notifications.service";
import { announcementsService, type AnnouncementItem } from "@/services/announcements.service";
import { subscriptionsService } from "@/services/subscriptions.service";
import { formatDistanceToNow } from "date-fns";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface NotificationSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const isTenantLifecycleNotification = (notification: NotificationItem) =>
  notification.entityType?.startsWith("tenant_lifecycle_");

const isSubscriptionLifecycleNotification = (notification: NotificationItem) =>
  notification.entityType?.startsWith("subscription_lifecycle_");

const isLifecycleNotification = (notification: NotificationItem) =>
  isTenantLifecycleNotification(notification) ||
  isSubscriptionLifecycleNotification(notification);

const SUBSCRIPTION_NUMBER_REGEX = /SUB-\d{4}-\d+/i;

export function NotificationSidebar({
  isOpen,
  onClose,
}: NotificationSidebarProps) {
  const router = useRouter();
  const { can } = useAuth();
  const canNotificationUpdate = can("notification", "update");
  const canNotificationDelete = can("notification", "delete");
  const [activeTab, setActiveTab] = useState("all");
  const [isLoading, setIsLoading] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [announcementPreview, setAnnouncementPreview] = useState<AnnouncementItem | null>(
    null,
  );
  const [announcementPreviewLoading, setAnnouncementPreviewLoading] = useState(false);
  const refreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const unreadNotifications = useMemo(
    () => notifications.filter((notification) => !notification.isRead),
    [notifications],
  );

  const displayedNotifications =
    activeTab === "all"
      ? notifications
      : notifications.filter((notification) => !notification.isRead);

  const loadNotifications = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await notificationsService.getNotifications(1, 50);
      setNotifications(response.data);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load notifications";
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    void loadNotifications();
  }, [isOpen, loadNotifications]);

  useEffect(() => {
    if (!isOpen) {
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
        refreshTimeoutRef.current = null;
      }
      return;
    }

    const unsubscribe = notificationsService.subscribeToStream(() => {
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
      }

      refreshTimeoutRef.current = setTimeout(() => {
        void loadNotifications();
      }, 250);
    });

    return () => {
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
        refreshTimeoutRef.current = null;
      }
      unsubscribe();
    };
  }, [isOpen, loadNotifications]);

  const handleMarkAsRead = useCallback(
    async (id: string) => {
      try {
        const updated = await notificationsService.markAsRead(id);
        setNotifications((prev) =>
          prev.map((notification) =>
            notification.id === id ? updated : notification,
          ),
        );
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Failed to mark notification as read";
        toast.error(message);
      }
    },
    [],
  );

  const handleMarkAllAsRead = useCallback(async () => {
    try {
      await notificationsService.markAllAsRead();
      setNotifications((prev) =>
        prev.map((notification) => ({
          ...notification,
          isRead: true,
          readAt: notification.readAt ?? new Date().toISOString(),
        })),
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to mark all notifications as read";
      toast.error(message);
    }
  }, []);

  const handleDelete = useCallback(async (id: string) => {
    if (
      !(await confirmAction({
        title: "Delete this notification?",
        description: "This cannot be undone.",
        confirmLabel: "Delete",
      }))
    )
      return;
    try {
      await notificationsService.deleteNotification(id);
      setNotifications((prev) =>
        prev.filter((notification) => notification.id !== id),
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to delete notification";
      toast.error(message);
    }
  }, []);

  const openAnnouncementPreview = useCallback(
    async (notification: NotificationItem) => {
      if (!notification.entityId) {
        toast.error("Announcement details are unavailable");
        return;
      }
      try {
        setAnnouncementPreviewLoading(true);
        const announcement = await announcementsService.getAnnouncementById(
          notification.entityId,
        );
        setAnnouncementPreview(announcement);
        if (!notification.isRead) {
          await handleMarkAsRead(notification.id);
        }
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Failed to load announcement details";
        toast.error(message);
      } finally {
        setAnnouncementPreviewLoading(false);
      }
    },
    [handleMarkAsRead],
  );

  const closeAnnouncementPreview = useCallback(() => {
    setAnnouncementPreview(null);
  }, []);

  const getIcon = (notification: NotificationItem) => {
    if (notification.entityType === "announcement") {
      if (notification.type === "warning") {
        return <Megaphone className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />;
      }
      if (notification.type === "error") {
        return <Megaphone className="w-5 h-5 text-red-600 dark:text-red-400" />;
      }
      return <Megaphone className="w-5 h-5 text-[var(--brand-primary)]" />;
    }

    const { type } = notification;
    switch (type) {
      case "success":
        return (
          <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
        );
      case "warning":
        return (
          <AlertCircle className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
        );
      case "error":
        return <XCircle className="w-5 h-5 text-red-600 dark:text-red-400" />;
      case "info":
      default:
        return <Info className="w-5 h-5 text-blue-600 dark:text-blue-400" />;
    }
  };

  const handleClose = useCallback(() => {
    setAnnouncementPreview(null);
    setAnnouncementPreviewLoading(false);
    onClose();
  }, [onClose]);

  const formatNotificationTime = (createdAt: string) => {
    return formatDistanceToNow(new Date(createdAt), {
      addSuffix: true,
    });
  };

  const getAnnouncementTypeClasses = (type?: string) => {
    if (type === "warning") {
      return "bg-yellow-50 dark:bg-yellow-950/15 border-yellow-200 dark:border-yellow-900/60";
    }
    if (type === "critical") {
      return "bg-red-50 dark:bg-red-950/15 border-red-200 dark:border-red-900/60";
    }
    return "bg-blue-50 dark:bg-blue-950/15 border-blue-200 dark:border-blue-900/60";
  };

  const openNotificationTarget = useCallback(
    async (notification: NotificationItem) => {
      const normalizeRoute = (url: string | null | undefined) => {
        if (!url) {
          return null;
        }
        let normalized = url.trim();
        if (!normalized.startsWith("/")) {
          normalized = `/${normalized}`;
        }
        if (normalized.startsWith("/admin/")) {
          normalized = normalized.slice("/admin".length);
        }
        if (normalized.startsWith("/tanants/")) {
          normalized = `/tenants/${normalized.slice("/tanants/".length)}`;
        } else if (normalized === "/tanants") {
          normalized = "/tenants";
        }
        return normalized;
      };

      if (notification.entityType === "announcement") {
        await openAnnouncementPreview(notification);
        return;
      }

      const isLifecycle = isLifecycleNotification(notification);
      let destination = normalizeRoute(notification.actionUrl);

      if (isTenantLifecycleNotification(notification)) {
        const entityId = notification.entityId?.trim() ?? "";
        if (entityId && !entityId.startsWith("SUB-")) {
          // Tenant lifecycle notifications must open tenant details.
          destination = `/tenants/${entityId}`;
        } else if (
          !destination ||
          destination === "/tenants" ||
          destination === "/tenants/tenants"
        ) {
          destination = null;
        }
      } else if (isSubscriptionLifecycleNotification(notification)) {
        const entityId = notification.entityId?.trim() ?? "";
        const resolvedSubscriptionId = async () => {
          if (entityId && !entityId.startsWith("SUB-")) {
            return entityId;
          }

          const fromMessage = notification.message.match(SUBSCRIPTION_NUMBER_REGEX)?.[0];
          const fromEntity = entityId.startsWith("SUB-") ? entityId : null;
          const subscriptionNumber = (fromMessage ?? fromEntity)?.toUpperCase();
          if (!subscriptionNumber) {
            return null;
          }

          try {
            const result = await subscriptionsService.getSubscriptions(
              { search: subscriptionNumber },
              { page: 1, pageSize: 1 },
            );
            return result.data[0]?.id ?? null;
          } catch {
            return null;
          }
        };

        const subscriptionId = await resolvedSubscriptionId();
        if (subscriptionId) {
          destination = `/subscriptions/${subscriptionId}`;
        } else if (destination?.startsWith("/subscriptions/")) {
          // Keep valid subscription details URL from backend.
        } else {
          destination = null;
        }
      }

      if (destination) {
        router.push(destination);
        if (!notification.isRead) {
          await handleMarkAsRead(notification.id);
        }
      } else if (isLifecycle) {
        toast.error("Tenant details link is unavailable for this notification");
      }
    },
    [handleMarkAsRead, openAnnouncementPreview, router],
  );

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <SheetContent
        side="right"
        className="w-full sm:w-[420px] p-0 gap-0 border-l border-gray-200 dark:border-zinc-800 bg-white dark:bg-black [&>button]:hidden sm:max-w-none text-black dark:text-white flex flex-col h-full"
      >
        <SheetHeader
          variant="brand"
          className="flex-row items-center justify-between pr-4"
        >
          <div className="flex items-center gap-3">
            <Bell className="w-5 h-5 text-white/90" />
            <SheetTitle>
              Notifications
            </SheetTitle>
            {unreadNotifications.length > 0 && (
              <Badge className="bg-red-500 text-white hover:bg-red-600 h-5 min-w-[20px] flex items-center justify-center px-1.5 border-none">
                {unreadNotifications.length}
              </Badge>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleClose}
            className={`h-8 w-8 ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
          >
            <X className="w-4 h-4" />
          </Button>
          <SheetDescription className="sr-only">
            View your notifications
          </SheetDescription>
        </SheetHeader>

        <div className="border-b border-gray-200 dark:border-zinc-800 flex-1 overflow-hidden flex flex-col">
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="w-full flex flex-col flex-1 overflow-hidden"
          >
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto flex-shrink-0">
              <TabsTrigger
                value="all"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none text-gray-500 dark:text-gray-400 data-[state=active]:text-gray-900 data-[state=active]:dark:text-white"
              >
                All
                {notifications.length > 0 && (
                  <span className="ml-2 text-xs text-gray-500 dark:text-zinc-500">
                    {notifications.length}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger
                value="unread"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] text-gray-500 dark:text-gray-400 data-[state=active]:text-gray-900 data-[state=active]:dark:text-white"
              >
                Unread
                {unreadNotifications.length > 0 && (
                  <span className="ml-2 text-xs text-gray-500 dark:text-zinc-500">
                    {unreadNotifications.length}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="all" className="mt-0 p-0 flex-1 overflow-hidden">
              <ScrollArea className="h-full">
                {isLoading ? (
                  <div className="flex flex-col items-center justify-center py-16 px-4">
                    <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                      Loading notifications...
                    </p>
                  </div>
                ) : displayedNotifications.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 px-4">
                    <Bell className="w-12 h-12 text-gray-300 dark:text-zinc-700 mb-3" />
                    <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                      No notifications yet
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-200 dark:divide-zinc-800">
                    {displayedNotifications.map((notification) => (
                      <div
                        key={notification.id}
                        className={`px-4 py-4 hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors ${
                          !notification.isRead
                            ? "bg-blue-50/30 dark:bg-blue-950/10"
                            : ""
                        } ${isLifecycleNotification(notification) ? "cursor-pointer" : ""}`}
                        onClick={() => {
                          if (isLifecycleNotification(notification)) {
                            void openNotificationTarget(notification);
                          }
                        }}
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex-shrink-0 mt-0.5">
                            {getIcon(notification)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2 mb-1">
                              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                                {notification.title}
                              </h3>
                              {!notification.isRead && (
                                <span className="flex-shrink-0 w-2 h-2 bg-[var(--brand-primary)] rounded-full mt-1.5" />
                              )}
                            </div>
                            <p className="text-sm text-gray-600 dark:text-zinc-400 mb-2 leading-relaxed">
                              {notification.message}
                            </p>
                            <div className="flex items-center gap-2 mb-3">
                              <Clock className="w-3 h-3 text-gray-500 dark:text-zinc-500" />
                              <span className="text-xs text-gray-500 dark:text-zinc-500">
                                {formatNotificationTime(notification.createdAt)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {notification.actionLabel &&
                                notification.actionUrl &&
                                !isLifecycleNotification(notification) && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void openNotificationTarget(notification);
                                  }}
                                  className="h-7 px-3 text-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)] hover:bg-gray-200 dark:hover:bg-zinc-800 gap-1"
                                >
                                  {notification.entityType === "announcement"
                                    ? "Open"
                                    : notification.actionLabel}
                                  {notification.entityType !== "announcement" && (
                                    <ExternalLink className="w-3 h-3" />
                                  )}
                                </Button>
                              )}
                              {canNotificationUpdate && !notification.isRead && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleMarkAsRead(notification.id);
                                  }}
                                  className="h-7 px-3 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800"
                                >
                                  Mark as read
                                </Button>
                              )}
                              {canNotificationDelete && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setPendingDeleteId(notification.id);
                                  }}
                                  className="h-7 w-7 p-0 text-gray-500 dark:text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-gray-200 dark:hover:bg-zinc-800"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </ScrollArea>
            </TabsContent>

            <TabsContent
              value="unread"
              className="mt-0 p-0 flex-1 overflow-hidden"
            >
              <ScrollArea className="h-full">
                {isLoading ? (
                  <div className="flex flex-col items-center justify-center py-16 px-4">
                    <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                      Loading notifications...
                    </p>
                  </div>
                ) : displayedNotifications.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 px-4">
                    <CheckCircle2 className="w-12 h-12 text-green-500 dark:text-green-400 mb-3" />
                    <p className="text-sm font-medium text-gray-900 dark:text-white mb-1">
                      All caught up!
                    </p>
                    <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                      No unread notifications
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-200 dark:divide-zinc-800">
                    {displayedNotifications.map((notification) => (
                      <div
                        key={notification.id}
                        className={`px-4 py-4 hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors bg-blue-50/30 dark:bg-blue-950/10 ${
                          isLifecycleNotification(notification) ? "cursor-pointer" : ""
                        }`}
                        onClick={() => {
                          if (isLifecycleNotification(notification)) {
                            void openNotificationTarget(notification);
                          }
                        }}
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex-shrink-0 mt-0.5">
                            {getIcon(notification)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2 mb-1">
                              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                                {notification.title}
                              </h3>
                              <span className="flex-shrink-0 w-2 h-2 bg-[var(--brand-primary)] rounded-full mt-1.5" />
                            </div>
                            <p className="text-sm text-gray-600 dark:text-zinc-400 mb-2 leading-relaxed">
                              {notification.message}
                            </p>
                            <div className="flex items-center gap-2 mb-3">
                              <Clock className="w-3 h-3 text-gray-500 dark:text-zinc-500" />
                              <span className="text-xs text-gray-500 dark:text-zinc-500">
                                {formatNotificationTime(notification.createdAt)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {notification.actionLabel &&
                                notification.actionUrl &&
                                !isLifecycleNotification(notification) && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void openNotificationTarget(notification);
                                  }}
                                  className="h-7 px-3 text-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)] hover:bg-gray-200 dark:hover:bg-zinc-800 gap-1"
                                >
                                  {notification.entityType === "announcement"
                                    ? "Open"
                                    : notification.actionLabel}
                                  {notification.entityType !== "announcement" && (
                                    <ExternalLink className="w-3 h-3" />
                                  )}
                                </Button>
                              )}
                              {canNotificationUpdate && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleMarkAsRead(notification.id);
                                  }}
                                  className="h-7 px-3 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800"
                                >
                                  Mark as read
                                </Button>
                              )}
                              {canNotificationDelete && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setPendingDeleteId(notification.id);
                                  }}
                                  className="h-7 w-7 p-0 text-gray-500 dark:text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-gray-200 dark:hover:bg-zinc-800"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </div>

        {canNotificationUpdate && unreadNotifications.length > 0 && (
          <div className="px-4 py-3 bg-gray-50 dark:bg-zinc-900 border-t border-gray-200 dark:border-zinc-800 flex-shrink-0">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleMarkAllAsRead()}
              className="w-full text-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)] hover:bg-gray-200 dark:hover:bg-zinc-800 h-9"
            >
              Mark all as read
            </Button>
          </div>
        )}

        {(announcementPreview || announcementPreviewLoading) && (
          <div className="absolute inset-0 z-20 bg-white dark:bg-black flex flex-col h-full">
            <div className="px-4 py-4 border-b border-gray-200 dark:border-zinc-800 flex items-center gap-2">
              <Button
                variant="ghost"
                size="icon"
                onClick={closeAnnouncementPreview}
                className="h-8 w-8"
              >
                <ArrowLeft className="w-4 h-4" />
              </Button>
              <div className="min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500">Announcement</p>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                  {announcementPreview?.title ?? "Loading..."}
                </h3>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto">
              {announcementPreviewLoading || !announcementPreview ? (
                <div className="p-4 text-sm text-gray-500 dark:text-zinc-500">
                  Loading announcement...
                </div>
              ) : (
                <div className="p-4">
                  <div
                    className={`prose prose-sm dark:prose-invert max-w-none text-gray-800 dark:text-zinc-200 prose-p:leading-7 prose-headings:font-semibold prose-headings:text-gray-900 dark:prose-headings:text-white prose-strong:text-gray-900 dark:prose-strong:text-white prose-a:text-[var(--brand-primary)] prose-li:my-1 rounded-lg border p-3 ${getAnnouncementTypeClasses(announcementPreview.type)}`}
                    dangerouslySetInnerHTML={{ __html: announcementPreview.message }}
                  />
                </div>
              )}
            </div>
          </div>
        )}
        <ConfirmDeleteDialog
          open={pendingDeleteId !== null}
          title="Delete notification?"
          description="This notification will be removed permanently."
          onClose={() => setPendingDeleteId(null)}
          onConfirm={async () => {
            if (pendingDeleteId) await handleDelete(pendingDeleteId);
            setPendingDeleteId(null);
          }}
        />
      </SheetContent>
    </Sheet>
  );
}
