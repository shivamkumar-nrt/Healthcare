"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { SHEET_BRAND_HEADER_ICON_BUTTON_CLASS } from "@/components/ui/sheet-styles";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  patientNotificationsService,
  type PatientNotificationItem,
} from "@/services/patient-notifications.service";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface PatientNotificationSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onUnreadChange: (hasUnread: boolean) => void;
}

export function PatientNotificationSheet({
  isOpen,
  onClose,
  onUnreadChange,
}: PatientNotificationSheetProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState("all");
  const [isLoading, setIsLoading] = useState(false);
  const [notifications, setNotifications] = useState<PatientNotificationItem[]>(
    [],
  );
  const refreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const unreadNotifications = useMemo(
    () => notifications.filter((notification) => !notification.isRead),
    [notifications],
  );

  const displayedNotifications =
    activeTab === "all" ? notifications : unreadNotifications;

  const syncUnreadState = useCallback(
    (items: PatientNotificationItem[]) => {
      onUnreadChange(items.some((notification) => !notification.isRead));
    },
    [onUnreadChange],
  );

  const loadNotifications = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await patientNotificationsService.getNotifications(
        1,
        50,
      );
      setNotifications(response.data);
      syncUnreadState(response.data);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load notifications";
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  }, [syncUnreadState]);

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

    const unsubscribe = patientNotificationsService.subscribeToStream(() => {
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
        const updated = await patientNotificationsService.markAsRead(id);
        setNotifications((prev) => {
          const next = prev.map((notification) =>
            notification.id === id ? updated : notification,
          );
          syncUnreadState(next);
          return next;
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Failed to mark notification as read";
        toast.error(message);
      }
    },
    [syncUnreadState],
  );

  const handleMarkAllAsRead = useCallback(async () => {
    try {
      await patientNotificationsService.markAllAsRead();
      setNotifications((prev) => {
        const timestamp = new Date().toISOString();
        const next = prev.map((notification) => ({
          ...notification,
          isRead: true,
          readAt: notification.readAt ?? timestamp,
        }));
        syncUnreadState(next);
        return next;
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to mark all notifications as read";
      toast.error(message);
    }
  }, [syncUnreadState]);

  const handleDelete = useCallback(
    async (id: string) => {
      if (
        !(await confirmAction({
          title: "Delete this notification?",
          description: "This cannot be undone.",
          confirmLabel: "Delete",
        }))
      )
        return;
      try {
        await patientNotificationsService.deleteNotification(id);
        setNotifications((prev) => {
          const next = prev.filter((notification) => notification.id !== id);
          syncUnreadState(next);
          return next;
        });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Failed to delete notification";
        toast.error(message);
      }
    },
    [syncUnreadState],
  );

  const openNotification = useCallback(
    async (notification: PatientNotificationItem) => {
      if (!notification.isRead) {
        await handleMarkAsRead(notification.id);
      }

      if (notification.actionUrl) {
        onClose();
        router.push(notification.actionUrl);
      }
    },
    [handleMarkAsRead, onClose, router],
  );

  const getIcon = (notification: PatientNotificationItem) => {
    switch (notification.type) {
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

  const formatNotificationTime = (createdAt: string) => {
    return formatDistanceToNow(new Date(createdAt), {
      addSuffix: true,
    });
  };

  return (
    <Sheet open={isOpen} onOpenChange={(open) => (!open ? onClose() : null)}>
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
            className={`h-8 w-8 ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </Button>
          <SheetDescription className="sr-only">
            View patient portal notifications across linked clinics.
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
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none text-gray-500 dark:text-zinc-400 data-[state=active]:text-gray-900 data-[state=active]:dark:text-white"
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
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] text-gray-500 dark:text-zinc-400 data-[state=active]:text-gray-900 data-[state=active]:dark:text-white"
              >
                Unread
                {unreadNotifications.length > 0 && (
                  <span className="ml-2 text-xs text-gray-500 dark:text-zinc-500">
                    {unreadNotifications.length}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>

            <TabsContent
              value="all"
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
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex-shrink-0 mt-0.5">
                            {getIcon(notification)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2 mb-1">
                              <div className="min-w-0">
                                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                                  {notification.title}
                                </h3>
                                {notification.clinicName && (
                                  <p className="text-xs text-gray-500 dark:text-zinc-500 mt-0.5">
                                    {notification.clinicName}
                                  </p>
                                )}
                              </div>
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
                              {notification.actionUrl && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    void openNotification(notification)
                                  }
                                  className="h-7 px-3 text-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)] hover:bg-gray-200 dark:hover:bg-zinc-800 gap-1"
                                >
                                  {notification.actionLabel ?? "Open"}
                                  <ExternalLink className="w-3 h-3" />
                                </Button>
                              )}
                              {!notification.isRead && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    void handleMarkAsRead(notification.id)
                                  }
                                  className="h-7 px-3 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800"
                                >
                                  Mark as read
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  void handleDelete(notification.id)
                                }
                                className="h-7 w-7 p-0 text-gray-500 dark:text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-gray-200 dark:hover:bg-zinc-800"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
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
                        className="px-4 py-4 hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors bg-blue-50/30 dark:bg-blue-950/10"
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex-shrink-0 mt-0.5">
                            {getIcon(notification)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2 mb-1">
                              <div className="min-w-0">
                                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                                  {notification.title}
                                </h3>
                                {notification.clinicName && (
                                  <p className="text-xs text-gray-500 dark:text-zinc-500 mt-0.5">
                                    {notification.clinicName}
                                  </p>
                                )}
                              </div>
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
                              {notification.actionUrl && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    void openNotification(notification)
                                  }
                                  className="h-7 px-3 text-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)] hover:bg-gray-200 dark:hover:bg-zinc-800 gap-1"
                                >
                                  {notification.actionLabel ?? "Open"}
                                  <ExternalLink className="w-3 h-3" />
                                </Button>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  void handleMarkAsRead(notification.id)
                                }
                                className="h-7 px-3 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800"
                              >
                                Mark as read
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  void handleDelete(notification.id)
                                }
                                className="h-7 w-7 p-0 text-gray-500 dark:text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-gray-200 dark:hover:bg-zinc-800"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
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

        {unreadNotifications.length > 0 && (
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
      </SheetContent>
    </Sheet>
  );
}
