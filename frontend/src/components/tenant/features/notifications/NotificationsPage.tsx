"use client";

import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import {
  AlertCircle,
  Bell,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Info,
  RotateCcw,
  Search,
  Trash2,
  XCircle,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ConfirmDeleteDialog } from "@/components/tenant/dashboard/components/ConfirmDeleteDialog";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  hasNotificationTarget,
  useOpenNotification,
} from "@/components/tenant/dashboard/shell/useOpenNotification";
import { useAuth } from "@/contexts/AuthContext";
import { isLiveChatPanelNotice } from "@/lib/live-chat-open";
import {
  notificationsService,
  type NotificationItem,
  type NotificationReadState,
} from "@/services/notifications.service";
import { confirmAction } from "@/components/ui/confirm-dialog";

const SORT_KEYS: Record<string, string> = {
  title: "title",
  type: "type",
  createdAt: "createdAt",
};

const TYPE_LABELS: Record<NotificationItem["type"], string> = {
  info: "Info",
  success: "Success",
  warning: "Warning",
  error: "Error",
};

const TYPE_STYLES: Record<NotificationItem["type"], string> = {
  info: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 border-transparent",
  success:
    "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 border-transparent",
  warning:
    "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400 border-transparent",
  error:
    "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-transparent",
};

function NotificationTypeIcon({ type }: { type: NotificationItem["type"] }) {
  switch (type) {
    case "success":
      return <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400" />;
    case "warning":
      return <AlertCircle className="w-4 h-4 text-yellow-600 dark:text-yellow-400" />;
    case "error":
      return <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />;
    default:
      return <Info className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
  }
}

const formatReceived = (createdAt: string) =>
  format(new Date(createdAt), "dd MMM yyyy, hh:mm a");

/**
 * Account → Notifications: every notification the signed-in user received,
 * a page at a time. The bell's panel shows the latest; "View all" lands here.
 */
export function NotificationsPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { can } = useAuth();
  const openNotification = useOpenNotification();
  const canUpdateNotifications = can("notification", "update");
  const canDeleteNotifications = can("notification", "delete");

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [readState, setReadState] = useState<NotificationReadState>("all");
  const [typeFilter, setTypeFilter] = useState<NotificationItem["type"] | "all">(
    "all",
  );
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageSize, setPageSize] = useState(20);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [unreadCount, setUnreadCount] = useState(0);
  const [rows, setRows] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<NotificationItem | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchQuery), 350);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, readState, typeFilter, pageSize]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sort = sorting[0];
      const [page, unread] = await Promise.all([
        notificationsService.getNotifications(currentPage, pageSize, {
          readState,
          type: typeFilter,
          search: debouncedSearch,
          sortBy:
            sort && SORT_KEYS[sort.id]
              ? `${SORT_KEYS[sort.id]}:${sort.desc ? "DESC" : "ASC"}`
              : "createdAt:DESC",
        }),
        notificationsService.getUnreadCount(),
      ]);
      setRows(page.data);
      setTotalRows(page.meta.totalItems ?? page.data.length);
      setTotalPages(Math.max(1, page.meta.totalPages ?? 1));
      setUnreadCount(unread);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load notifications",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, pageSize, readState, sorting, typeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  // A new or changed notification refreshes the current page in place.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = notificationsService.subscribeToStream(() => {
      if (timer) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => void load(), 250);
    });
    return () => {
      if (timer) {
        clearTimeout(timer);
      }
      unsubscribe();
    };
  }, [load]);

  const handleMarkAsRead = useCallback(async (notification: NotificationItem) => {
    if (notification.isRead) {
      return;
    }
    try {
      const updated = await notificationsService.markAsRead(notification.id);
      setRows((prev) =>
        prev.map((row) => (row.id === notification.id ? updated : row)),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to mark notification as read",
      );
    }
  }, []);

  const handleMarkAllAsRead = useCallback(async () => {
    try {
      await notificationsService.markAllAsRead();
      toast.success("All notifications marked as read");
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to mark all notifications as read",
      );
    }
  }, [load]);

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
        toast.success("Notification deleted");
        // Step back a page when the last row of the last page goes.
        if (rows.length === 1 && currentPage > 1) {
          setCurrentPage((page) => page - 1);
        } else {
          await load();
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to delete notification",
        );
      }
    },
    [currentPage, load, rows.length],
  );

  const openTarget = useCallback(
    async (notification: NotificationItem) => {
      if (!hasNotificationTarget(notification)) {
        return;
      }
      if (!notification.isRead && canUpdateNotifications) {
        await handleMarkAsRead(notification);
      }
      openNotification(notification);
    },
    [canUpdateNotifications, handleMarkAsRead, openNotification],
  );

  const resetFilters = () => {
    setSearchQuery("");
    setDebouncedSearch("");
    setReadState("all");
    setTypeFilter("all");
    setCurrentPage(1);
  };

  const hasActiveFilters =
    Boolean(searchQuery) || readState !== "all" || typeFilter !== "all";

  const renderActions = (notification: NotificationItem) => (
    <div className="flex items-center justify-end gap-1">
      {hasNotificationTarget(notification) && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void openTarget(notification)}
          className="h-7 px-2 text-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)] gap-1"
        >
          {notification.actionLabel ??
            (isLiveChatPanelNotice(notification) ? "Open chat" : "Open")}
          <ExternalLink className="w-3 h-3" />
        </Button>
      )}
      {!notification.isRead && canUpdateNotifications && (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => void handleMarkAsRead(notification)}
          className="h-7 w-7 text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white"
          title="Mark as read"
          aria-label="Mark as read"
        >
          <CheckCheck className="w-3.5 h-3.5" />
        </Button>
      )}
      {canDeleteNotifications && (
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setPendingDelete(notification)}
          className="h-7 w-7 text-gray-500 dark:text-zinc-500 hover:text-red-600 dark:hover:text-red-400"
          title="Delete"
          aria-label="Delete notification"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </Button>
      )}
    </div>
  );

  const columns: ColumnDef<NotificationItem>[] = [
    {
      id: "title",
      accessorKey: "title",
      header: "Notification",
      cell: ({ row }) => (
        <div className="flex items-start gap-2.5 min-w-[240px] max-w-xl">
          <div className="mt-0.5 flex-shrink-0">
            <NotificationTypeIcon type={row.original.type} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: row.original.isRead ? 500 : 600 }}
              >
                {row.original.title}
              </span>
              {!row.original.isRead && (
                <span className="flex-shrink-0 w-2 h-2 bg-[var(--brand-primary)] rounded-full" />
              )}
            </div>
            <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5 line-clamp-2">
              {row.original.message}
            </p>
          </div>
        </div>
      ),
    },
    {
      id: "type",
      accessorKey: "type",
      header: "Type",
      cell: ({ row }) => (
        <Badge className={`text-[0.6875rem] ${TYPE_STYLES[row.original.type] ?? ""}`}>
          {TYPE_LABELS[row.original.type] ?? row.original.type}
        </Badge>
      ),
    },
    {
      id: "status",
      accessorKey: "isRead",
      header: "Status",
      enableSorting: false,
      cell: ({ row }) => (
        <span
          className={`text-xs ${
            row.original.isRead
              ? "text-gray-500 dark:text-zinc-500"
              : "text-[var(--brand-primary)]"
          }`}
          style={{ fontWeight: row.original.isRead ? 400 : 600 }}
        >
          {row.original.isRead ? "Read" : "Unread"}
        </span>
      ),
    },
    {
      id: "createdAt",
      accessorKey: "createdAt",
      header: "Received",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400 whitespace-nowrap">
          {formatReceived(row.original.createdAt)}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: ({ row }) => renderActions(row.original),
    },
  ];

  const filterPanel = (
    <Card className="p-4">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="relative md:col-span-2">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search title or message..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
        <Select
          value={readState}
          onValueChange={(value) => setReadState(value as NotificationReadState)}
        >
          <SelectTrigger className="h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="unread">Unread</SelectItem>
            <SelectItem value="read">Read</SelectItem>
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Select
            value={typeFilter}
            onValueChange={(value) =>
              setTypeFilter(value as NotificationItem["type"] | "all")
            }
          >
            <SelectTrigger className="h-9 text-sm">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              {(Object.keys(TYPE_LABELS) as NotificationItem["type"][]).map(
                (type) => (
                  <SelectItem key={type} value={type}>
                    {TYPE_LABELS[type]}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9 shrink-0"
            onClick={resetFilters}
            disabled={!hasActiveFilters}
            title="Reset filters"
            aria-label="Reset filters"
          >
            <RotateCcw className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </Card>
  );

  const mobileCard = (notification: NotificationItem) => (
    <div
      className={`p-3 border border-gray-200 dark:border-zinc-800 rounded-lg ${
        notification.isRead
          ? "bg-white dark:bg-zinc-950"
          : "bg-blue-50/30 dark:bg-blue-950/10"
      } ${hasNotificationTarget(notification) ? "cursor-pointer" : ""}`}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button")) {
          return;
        }
        void openTarget(notification);
      }}
    >
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex-shrink-0">
          <NotificationTypeIcon type={notification.type} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <p
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {notification.title}
            </p>
            {!notification.isRead && (
              <span className="flex-shrink-0 w-2 h-2 bg-[var(--brand-primary)] rounded-full mt-1.5" />
            )}
          </div>
          <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
            {notification.message}
          </p>
          <div className="flex items-center justify-between mt-2">
            <span className="text-xs text-gray-500 dark:text-zinc-500">
              {formatReceived(notification.createdAt)}
            </span>
            {renderActions(notification)}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Notifications"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={loading}
        reloadTooltip="Refresh"
        actions={
          canUpdateNotifications && unreadCount > 0
            ? [
                {
                  label: `Mark all as read (${unreadCount})`,
                  icon: CheckCheck,
                  onClick: () => void handleMarkAllAsRead(),
                  variant: "outline",
                },
              ]
            : undefined
        }
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          loadingText="Refreshing notifications..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          onRowClick={(notification) => void openTarget(notification)}
          mobileCard={mobileCard}
          emptyState={
            <div className="text-center py-12">
              <Bell className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">
                No notifications found
              </p>
            </div>
          }
        />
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
