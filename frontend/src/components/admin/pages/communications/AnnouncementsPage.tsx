"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  Plus,
  MoreVertical,
  Edit,
  Trash2,
  Eye,
  Megaphone,
  Settings2,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { ColumnDef, SortingState, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/admin/ui/DataTable";
import { toast } from "sonner";
import {
  announcementsService,
  type AnnouncementItem,
} from "@/services/announcements.service";
import { QuickViewAnnouncement } from "./QuickViewAnnouncement";
import { confirmAction } from "@/components/ui/confirm-dialog";

const SORTABLE_FIELDS = new Set([
  "title",
  "type",
  "status",
  "audience",
  "viewsCount",
  "startAt",
  "endAt",
  "updatedAt",
  "createdAt",
]);

function toDateLabel(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }
  return parsed.toLocaleDateString();
}

function stripHtml(value: string): string {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function toTitleCase(value: string): string {
  return value
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function AnnouncementsPage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canAnnouncementCreate = can("announcement", "create");
  const canAnnouncementUpdate = can("announcement", "update");
  const canAnnouncementDelete = can("announcement", "delete");

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [audienceFilter, setAudienceFilter] = useState("all");
  const [table, setTable] = useState<Table<AnnouncementItem> | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [pageCount, setPageCount] = useState(0);
  const [totalRows, setTotalRows] = useState(0);
  const [sorting, setSorting] = useState<SortingState>([
    { id: "updatedAt", desc: true },
  ]);
  const [loading, setLoading] = useState(true);
  const [quickViewAnnouncement, setQuickViewAnnouncement] =
    useState<AnnouncementItem | null>(null);
  const [quickViewOpen, setQuickViewOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadAnnouncements = useCallback(async () => {
    try {
      setLoading(true);
      const primarySort = sorting[0];
      const sortField =
        primarySort && SORTABLE_FIELDS.has(primarySort.id)
          ? (primarySort.id as
              | "title"
              | "type"
              | "status"
              | "audience"
              | "viewsCount"
              | "startAt"
              | "endAt"
              | "updatedAt"
              | "createdAt")
          : "updatedAt";
      const sortDirection = primarySort?.desc ? "DESC" : "ASC";

      const response = await announcementsService.getAnnouncements(
        {
          search: debouncedSearch,
          type: typeFilter,
          status: statusFilter,
          audience: audienceFilter,
        },
        {
          page: pageIndex + 1,
          pageSize,
        },
        {
          field: sortField,
          direction: sortDirection,
        },
      );

      setAnnouncements(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setPageCount(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load announcements",
      );
    } finally {
      setLoading(false);
    }
  }, [
    audienceFilter,
    debouncedSearch,
    pageIndex,
    pageSize,
    sorting,
    statusFilter,
    typeFilter,
  ]);

  useEffect(() => {
    void loadAnnouncements();
  }, [loadAnnouncements]);

  const handleDelete = useCallback(
    async (id: string) => {
      if (
        !(await confirmAction({
          title: "Delete this announcement?",
          description: "This cannot be undone.",
          confirmLabel: "Delete",
        }))
      )
        return;
      try {
        await announcementsService.deleteAnnouncement(id);
        toast.success("Announcement deleted");
        await loadAnnouncements();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to delete announcement",
        );
      }
    },
    [loadAnnouncements],
  );

  const handleQuickView = useCallback((announcement: AnnouncementItem) => {
    setQuickViewAnnouncement(announcement);
    setQuickViewOpen(true);
  }, []);

  const getTypeBadgeStyle = (type: string) => {
    switch (type) {
      case "critical":
        return "bg-red-500/10 text-red-500 hover:bg-red-500/20 border-red-500/20";
      case "warning":
        return "bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500/20 border-yellow-500/20";
      case "info":
        return "bg-blue-500/10 text-blue-500 hover:bg-blue-500/20 border-blue-500/20";
      default:
        return "bg-zinc-800 text-zinc-300 border-zinc-700";
    }
  };

  const columns: ColumnDef<AnnouncementItem>[] = useMemo(
    () => [
      {
        accessorKey: "title",
        header: "Announcement",
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)] flex items-center justify-center text-white flex-shrink-0">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                {row.original.title}
              </p>
              <p className="text-xs text-gray-600 dark:text-zinc-400 line-clamp-1">
                {stripHtml(row.original.message)}
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "type",
        header: "Type",
        cell: ({ row }) => (
          <Badge
            variant="secondary"
            className={getTypeBadgeStyle(row.original.type)}
          >
            {toTitleCase(row.original.type)}
          </Badge>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge
            variant={row.original.status === "active" ? "default" : "secondary"}
            className={
              row.original.status === "active"
                ? "bg-green-500/10 text-green-500 hover:bg-green-500/20 border-green-500/20"
                : "bg-zinc-800 text-zinc-300 border-zinc-700"
            }
          >
            {toTitleCase(row.original.status)}
          </Badge>
        ),
      },
      {
        accessorKey: "audience",
        header: "Audience",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {toTitleCase(row.original.audience)}
          </span>
        ),
      },
      {
        accessorKey: "viewsCount",
        header: "Views",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.viewsCount.toLocaleString()}
          </span>
        ),
      },
      {
        accessorKey: "startAt",
        header: "Duration",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {toDateLabel(row.original.startAt)}
            </p>
            <p className="text-xs text-gray-600 dark:text-zinc-400">
              to {toDateLabel(row.original.endAt)}
            </p>
          </div>
        ),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm">
                <MoreVertical className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => handleQuickView(row.original)}
              >
                <Eye className="w-4 h-4 mr-2" />
                Quick View
              </DropdownMenuItem>
              {canAnnouncementUpdate && (
                <DropdownMenuItem
                  onClick={() =>
                    router.push(`/communications/announcements/${row.original.id}/edit`)
                  }
                >
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {canAnnouncementDelete && (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => void handleDelete(row.original.id)}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
        enableSorting: false,
        enableHiding: false,
      },
    ],
    [canAnnouncementDelete, canAnnouncementUpdate, handleDelete, handleQuickView, router],
  );

  return (
    <>
      <PageHeader
        title="Announcement"
        breadcrumbs={[
          {
            label: "Communications",
            onClick: () => {},
          },
          { label: "Announcement" },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void loadAnnouncements(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh announcements",
            disabled: loading,
          },
          ...(canAnnouncementCreate
            ? [
                {
                  label: "Create Announcement",
                  icon: Plus,
                  onClick: () => router.push("/communications/announcements/create"),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search announcements..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPageIndex(0);
                  }}
                  className="pl-10"
                />
              </div>

              <Select
                value={typeFilter}
                onValueChange={(value) => {
                  setTypeFilter(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                  <SelectItem value="warning">Warning</SelectItem>
                  <SelectItem value="info">Info</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={statusFilter}
                onValueChange={(value) => {
                  setStatusFilter(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="scheduled">Scheduled</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={audienceFilter}
                onValueChange={(value) => {
                  setAudienceFilter(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[200px]">
                  <SelectValue placeholder="All Audiences" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Audiences</SelectItem>
                  <SelectItem value="all_users">All Users</SelectItem>
                  <SelectItem value="admins">Administrators</SelectItem>
                  <SelectItem value="tenants">Tenant Users</SelectItem>
                  <SelectItem value="specific_role">Specific Role</SelectItem>
                </SelectContent>
              </Select>

              {table && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="w-full md:w-auto">
                      <Settings2 className="w-4 h-4 mr-2" />
                      View
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-[200px]">
                    {table
                      .getAllColumns()
                      .filter((column) => column.getCanHide())
                      .map((column) => (
                        <DropdownMenuCheckboxItem
                          key={column.id}
                          className="capitalize"
                          checked={column.getIsVisible()}
                          onCheckedChange={(value) => column.toggleVisibility(!!value)}
                        >
                          {column.id}
                        </DropdownMenuCheckboxItem>
                      ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </Card>
        }
      />

      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={announcements}
          onTableReady={setTable}
          manualPagination
          manualSorting
          pageIndex={pageIndex}
          pageSize={pageSize}
          pageCount={pageCount}
          totalRows={totalRows}
          onPageChange={setPageIndex}
          onPageSizeChange={(value) => {
            setPageSize(value);
            setPageIndex(0);
          }}
          onSortingChange={(next) => {
            setSorting(next);
            setPageIndex(0);
          }}
          loading={loading}
        />
      </div>

      <QuickViewAnnouncement
        announcement={quickViewAnnouncement}
        open={quickViewOpen}
        onClose={() => setQuickViewOpen(false)}
        canEdit={canAnnouncementUpdate}
        onEdit={(announcementId) => {
          setQuickViewOpen(false);
          router.push(`/communications/announcements/${announcementId}/edit`);
        }}
      />
    </>
  );
}
