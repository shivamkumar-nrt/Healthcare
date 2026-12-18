"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import {
  X,
  Bell,
  CheckCircle2,
  AlertCircle,
  Info,
  XCircle,
  Clock,
  ExternalLink,
  Trash2,
  ListChecks,
} from "lucide-react";
import { ConfirmDeleteDialog } from "@/components/tenant/dashboard/components/ConfirmDeleteDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  notificationsService,
  type NotificationItem,
} from "@/services/notifications.service";
import { isLiveChatPanelNotice } from "@/lib/live-chat-open";
import { useAuth } from "@/contexts/AuthContext";
import {
  hasNotificationTarget,
  useOpenNotification,
} from "./useOpenNotification";
import {
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SIDE_PANEL_BRAND_HEADER_CLASS,
  SIDE_PANEL_BRAND_TITLE_CLASS,
} from "@/components/ui/sheet-styles";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface NotificationSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

type NotificationTab = "all" | "unread";

/** How many notifications the panel fetches at a time. */
export const NOTIFICATION_SIDEBAR_PAGE_SIZE = 20;

/** The full, paginated list the panel's "View all" opens. */
export const NOTIFICATIONS_PAGE_PATH = "/account/notifications";

/** Appends a later page, dropping rows already shown (new arrivals shift pages). */
function mergeNotificationPage(
  current: NotificationItem[],
  next: NotificationItem[],
): NotificationItem[] {
  const seen = new Set(current.map((notification) => notification.id));
  return [...current, ...next.filter((notification) => !seen.has(notification.id))];
}

export function NotificationSidebar({ isOpen, onClose }: NotificationSidebarProps) {
  const router = useRouter();
  const { can } = useAuth();
  const openNotification = useOpenNotification();
  const canUpdateNotifications = can("notification", "update");
  const canDeleteNotifications = can("notification", "delete");
  const [activeTab, setActiveTab] = useState<NotificationTab>("all");
  const [isLoading, setIsLoading] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<NotificationItem | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const refreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  // Drops a response that lands after the tab changed or a newer reload began.
  const requestIdRef = useRef(0);

  // The first chunk of the active tab, plus both tab totals. The unread tab is
  // filtered by the server, so its rows are not a slice of the "All" chunk.
  const loadNotifications = useCallback(
    async (showLoading = true) => {
      const requestId = ++requestIdRef.current;
      if (showLoading) {
        setIsLoading(true);
      }
      try {
        const [response, unread, allTotal] = await Promise.all([
          notificationsService.getNotifications(1, NOTIFICATION_SIDEBAR_PAGE_SIZE, {
            readState: activeTab,
          }),
          notificationsService.getUnreadCount(),
          activeTab === "all"
            ? Promise.resolve(null)
            : notificationsService
                .getNotifications(1, 1)
                .then((result) => result.meta.totalItems ?? 0),
        ]);
        if (requestId !== requestIdRef.current) {
          return;
        }
        const totalPages = response.meta.totalPages ?? 1;
        setNotifications(response.data);
        setCurrentPage(1);
        setHasMore(totalPages > 1);
        setUnreadCount(unread);
        setTotalCount(
          allTotal ?? response.meta.totalItems ?? response.data.length,
        );
      } catch (error) {
        if (requestId !== requestIdRef.current) {
          return;
        }
        const message =
          error instanceof Error ? error.message : "Failed to load notifications";
        toast.error(message);
      } finally {
        if (requestId === requestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [activeTab],
  );

  const loadMoreNotifications = useCallback(async () => {
    if (isLoading || isLoadingMore || !hasMore) {
      return;
    }
    const requestId = requestIdRef.current;
    const nextPage = currentPage + 1;
    setIsLoadingMore(true);
    try {
      const response = await notificationsService.getNotifications(
        nextPage,
        NOTIFICATION_SIDEBAR_PAGE_SIZE,
        { readState: activeTab },
      );
      if (requestId !== requestIdRef.current) {
        return;
      }
      setNotifications((prev) => mergeNotificationPage(prev, response.data));
      setCurrentPage(nextPage);
      setHasMore(nextPage < (response.meta.totalPages ?? nextPage));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load notifications";
      toast.error(message);
    } finally {
      setIsLoadingMore(false);
    }
  }, [activeTab, currentPage, hasMore, isLoading, isLoadingMore]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    void loadNotifications();
  }, [isOpen, loadNotifications]);

  // The next chunk loads as the end of the list scrolls into view.
  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!isOpen || !hasMore || !sentinel || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        void loadMoreNotifications();
      }
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, isOpen, loadMoreNotifications, notifications.length]);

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
        void loadNotifications(false);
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
          activeTab === "unread"
            ? prev.filter((notification) => notification.id !== id)
            : prev.map((notification) =>
                notification.id === id ? updated : notification,
              ),
        );
        setUnreadCount((count) => Math.max(0, count - 1));
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Failed to mark notification as read";
        toast.error(message);
      }
    },
    [activeTab],
  );

  const handleMarkAllAsRead = useCallback(async () => {
    try {
      await notificationsService.markAllAsRead();
      const timestamp = new Date().toISOString();
      setNotifications((prev) =>
        activeTab === "unread"
          ? []
          : prev.map((notification) => ({
              ...notification,
              isRead: true,
              readAt: notification.readAt ?? timestamp,
            })),
      );
      setUnreadCount(0);
      if (activeTab === "unread") {
        setHasMore(false);
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to mark all notifications as read";
      toast.error(message);
    }
  }, [activeTab]);

  const handleDelete = useCallback(
    async (notification: NotificationItem) => {
      if (
        !(await confirmAction({
          title: "Delete this notification?",
          description: "This cannot be undone.",
          confirmLabel: "Delete",
        }))
      )
        return;
      try {
        await notificationsService.deleteNotification(notification.id);
        setNotifications((prev) =>
          prev.filter((item) => item.id !== notification.id),
        );
        setTotalCount((count) => Math.max(0, count - 1));
        if (!notification.isRead) {
          setUnreadCount((count) => Math.max(0, count - 1));
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to delete notification";
        toast.error(message);
      }
    },
    [],
  );

  const openNotificationTarget = useCallback(
    async (notification: NotificationItem) => {
      if (!notification.isRead && canUpdateNotifications) {
        await handleMarkAsRead(notification.id);
      }

      if (openNotification(notification)) {
        onClose();
      }
    },
    [canUpdateNotifications, handleMarkAsRead, onClose, openNotification],
  );

  const openAllNotifications = useCallback(() => {
    onClose();
    router.push(NOTIFICATIONS_PAGE_PATH);
  }, [onClose, router]);

  const getIcon = (type: NotificationItem["type"]) => {
    switch (type) {
      case "success":
        return <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />;
      case "warning":
        return <AlertCircle className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />;
      case "error":
        return <XCircle className="w-5 h-5 text-red-600 dark:text-red-400" />;
      case "info":
        return <Info className="w-5 h-5 text-blue-600 dark:text-blue-400" />;
    }
  };

  const formatNotificationTime = (createdAt: string) => {
    return formatDistanceToNow(new Date(createdAt), {
      addSuffix: true,
    });
  };

  const renderNotification = (notification: NotificationItem) => {
    const isClickable = hasNotificationTarget(notification);

    return (
      <div
        key={notification.id}
        role={isClickable ? "button" : undefined}
        tabIndex={isClickable ? 0 : undefined}
        onClick={
          isClickable ? () => void openNotificationTarget(notification) : undefined
        }
        onKeyDown={
          isClickable
            ? (event) => {
                if (event.target !== event.currentTarget) {
                  return;
                }
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  void openNotificationTarget(notification);
                }
              }
            : undefined
        }
        className={`px-4 py-4 hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors ${
          isClickable ? "cursor-pointer" : ""
        } ${!notification.isRead ? "bg-blue-50/30 dark:bg-blue-950/10" : ""}`}
      >
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 mt-0.5">
            {getIcon(notification.type)}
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
            {/* The row opens the target; these buttons must not also do so. */}
            <div
              className="flex items-center gap-2"
              onClick={(event) => event.stopPropagation()}
            >
              {(notification.actionLabel || isLiveChatPanelNotice(notification)) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void openNotificationTarget(notification);
                  }}
                  className="h-7 px-3 text-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)] hover:bg-gray-200 dark:hover:bg-zinc-800 gap-1"
                >
                  {notification.actionLabel ?? "Open chat"}
                  <ExternalLink className="w-3 h-3" />
                </Button>
              )}
              {!notification.isRead && canUpdateNotifications && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleMarkAsRead(notification.id)}
                  className="h-7 px-3 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800"
                >
                  Mark as read
                </Button>
              )}
              {canDeleteNotifications && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setPendingDelete(notification)}
                  aria-label="Delete notification"
                  className="h-7 w-7 p-0 text-gray-500 dark:text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-gray-200 dark:hover:bg-zinc-800"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderList = (emptyState: ReactNode) => (
    <ScrollArea className="h-full">
      {isLoading && notifications.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 px-4">
          <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
            Loading notifications...
          </p>
        </div>
      ) : notifications.length === 0 ? (
        emptyState
      ) : (
        <>
          <div className="divide-y divide-gray-200 dark:divide-zinc-800">
            {notifications.map(renderNotification)}
          </div>
          {hasMore && (
            <div
              ref={loadMoreRef}
              className="flex justify-center px-4 py-3 border-t border-gray-200 dark:border-zinc-800"
            >
              <Button
                variant="ghost"
                size="sm"
                disabled={isLoadingMore}
                onClick={() => void loadMoreNotifications()}
                className="h-8 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800"
              >
                {isLoadingMore ? "Loading more..." : "Load more"}
              </Button>
            </div>
          )}
        </>
      )}
    </ScrollArea>
  );

  return (
    <>
      {/* Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/20 dark:bg-black/40 z-40 cursor-pointer"
          onClick={onClose}
        />
      )}

      {/* Sidebar */}
      <div
        className={`fixed top-0 right-0 h-full w-full md:w-[420px] bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 z-50 transform transition-transform duration-300 ease-in-out flex flex-col ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Header */}
        <div className={SIDE_PANEL_BRAND_HEADER_CLASS}>
          <div className="flex items-center gap-3">
            <Bell className="w-5 h-5 text-white/90" />
            <h2 className={SIDE_PANEL_BRAND_TITLE_CLASS}>
              Notifications
            </h2>
            {unreadCount > 0 && (
              <Badge className="bg-red-500 text-white hover:bg-red-600 h-5 min-w-[20px] flex items-center justify-center px-1.5">
                {unreadCount}
              </Badge>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className={`h-8 w-8 ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Tabs - Flex grow to take available space */}
        <div className="border-b border-gray-200 dark:border-zinc-800 flex-1 overflow-hidden flex flex-col">
          <Tabs
            value={activeTab}
            onValueChange={(value) => {
              // The other tab's rows are a different server list; don't flash them.
              setNotifications([]);
              setHasMore(false);
              setActiveTab(value as NotificationTab);
            }}
            className="w-full flex flex-col flex-1 overflow-hidden"
          >
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto flex-shrink-0">
              <TabsTrigger
                value="all"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none"
              >
                All
                {totalCount > 0 && (
                  <span className="ml-2 text-xs text-gray-500 dark:text-zinc-500">
                    {totalCount}
                  </span>
                )}
              </TabsTrigger>
              <TabsTrigger
                value="unread"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px]"
              >
                Unread
                {unreadCount > 0 && (
                  <span className="ml-2 text-xs text-gray-500 dark:text-zinc-500">
                    {unreadCount}
                  </span>
                )}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="all" className="mt-0 p-0 flex-1 overflow-hidden">
              {renderList(
                <div className="flex flex-col items-center justify-center py-16 px-4">
                  <Bell className="w-12 h-12 text-gray-300 dark:text-zinc-700 mb-3" />
                  <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                    No notifications yet
                  </p>
                </div>,
              )}
            </TabsContent>

            <TabsContent value="unread" className="mt-0 p-0 flex-1 overflow-hidden">
              {renderList(
                <div className="flex flex-col items-center justify-center py-16 px-4">
                  <CheckCircle2 className="w-12 h-12 text-green-500 dark:text-green-400 mb-3" />
                  <p className="text-sm font-medium text-gray-900 dark:text-white mb-1">
                    All caught up!
                  </p>
                  <p className="text-sm text-gray-500 dark:text-zinc-500 text-center">
                    No unread notifications
                  </p>
                </div>,
              )}
            </TabsContent>
          </Tabs>
        </div>

        {/* Fixed footer: the full list, and Mark all as read */}
        <div className="px-4 py-3 bg-gray-50 dark:bg-zinc-900 border-t border-gray-200 dark:border-zinc-800 flex-shrink-0 flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={openAllNotifications}
            className="flex-1 text-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)] hover:bg-gray-200 dark:hover:bg-zinc-800 h-9 gap-1.5"
          >
            <ListChecks className="w-4 h-4" />
            View all notifications
          </Button>
          {unreadCount > 0 && canUpdateNotifications && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void handleMarkAllAsRead()}
              className="flex-1 text-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)] hover:bg-gray-200 dark:hover:bg-zinc-800 h-9"
            >
              Mark all as read
            </Button>
          )}
        </div>
      </div>
      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        title="Delete notification?"
        description="This notification will be removed permanently."
        onClose={() => setPendingDelete(null)}
        onConfirm={async () => {
          if (pendingDelete) await handleDelete(pendingDelete);
          setPendingDelete(null);
        }}
      />
    </>
  );
}
