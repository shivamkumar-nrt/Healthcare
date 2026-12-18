"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Plus,
  MoreHorizontal,
  Eye,
  AlertCircle,
  CheckCircle2,
  Clock,
  Search,
  Settings2,
  Headphones,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
  supportRequesterOriginLabel,
  supportTicketsService,
  type SupportTicket,
  type SupportTicketPriority,
  type SupportTicketStatus,
} from "@/services/support-tickets.service";
import { statusToneBadge, statusToneSolid } from "@/lib/status-tone";

// Urgent stays the one filled chip on the screen — it was the only priority
// that did not read as a tint before, and that difference is the point of it.
const priorityConfig: Record<
  SupportTicketPriority,
  { label: string; className: string }
> = {
  low: { label: "Low", className: statusToneBadge("neutral") },
  medium: { label: "Medium", className: statusToneBadge("warning") },
  high: { label: "High", className: statusToneBadge("danger") },
  urgent: { label: "Urgent", className: statusToneSolid("danger") },
};

const statusConfig: Record<
  SupportTicketStatus,
  { label: string; icon: typeof AlertCircle; className: string }
> = {
  open: {
    label: "Open",
    icon: AlertCircle,
    className: statusToneBadge("info"),
  },
  in_progress: {
    label: "In Progress",
    icon: Clock,
    className: statusToneBadge("warning"),
  },
  resolved: {
    label: "Resolved",
    icon: CheckCircle2,
    className: statusToneBadge("success"),
  },
  closed: {
    label: "Closed",
    icon: CheckCircle2,
    className: statusToneBadge("neutral"),
  },
};

const sortableColumns = new Set([
  "ticketNumber",
  "subject",
  "status",
  "priority",
  "category",
  "lastMessageAt",
  "updatedAt",
  "createdAt",
]);

export function TicketsPage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canSupportTicketCreate = can("support_ticket", "create");

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [table, setTable] = useState<Table<SupportTicket> | null>(null);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [pageCount, setPageCount] = useState(0);
  const [totalRows, setTotalRows] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sorting, setSorting] = useState<SortingState>([
    { id: "updatedAt", desc: true },
  ]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadTickets = useCallback(async () => {
    try {
      setLoading(true);
      const primarySort = sorting[0];
      const sortField =
        primarySort && sortableColumns.has(primarySort.id)
          ? (primarySort.id as
              | "ticketNumber"
              | "subject"
              | "status"
              | "priority"
              | "category"
              | "lastMessageAt"
              | "updatedAt"
              | "createdAt")
          : "updatedAt";
      const sortDirection = primarySort?.desc ? "DESC" : "ASC";

      const response = await supportTicketsService.getAdminTickets(
        {
          search: debouncedSearch,
          status: statusFilter,
          priority: priorityFilter,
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

      setTickets(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setPageCount(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load tickets");
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, pageIndex, pageSize, priorityFilter, sorting, statusFilter]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const columns: ColumnDef<SupportTicket>[] = useMemo(
    () => [
      {
        accessorKey: "ticketNumber",
        header: "Ticket ID",
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
              <Headphones className="w-5 h-5 text-[var(--brand-primary)]" />
            </div>
            <span className="font-mono text-sm font-medium text-gray-900 dark:text-white">
              {row.original.ticketNumber}
            </span>
          </div>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "subject",
        header: "Subject",
        cell: ({ row }) => (
          <div className="max-w-sm">
            <p className="font-medium text-sm text-gray-900 dark:text-white truncate">
              {row.original.subject}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400 truncate">
              {row.original.description}
            </p>
          </div>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "requesterName",
        header: "Requester",
        cell: ({ row }) => (
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.requesterName || "-"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.requesterEmail || "-"}
            </p>
            {row.original.requesterType === "patient" && (
              <p className="text-xs font-medium text-[var(--brand-primary)]">
                {supportRequesterOriginLabel(row.original)}
              </p>
            )}
          </div>
        ),
        enableSorting: false,
        enableHiding: true,
      },
      {
        accessorKey: "priority",
        header: "Priority",
        cell: ({ row }) => (
          <Badge variant="secondary" className={priorityConfig[row.original.priority].className}>
            {priorityConfig[row.original.priority].label}
          </Badge>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const config = statusConfig[row.original.status];
          const Icon = config.icon;
          return (
            <Badge
              variant="secondary"
              className={`${config.className} flex items-center gap-1 w-fit`}
            >
              <Icon className="w-3 h-3" />
              {config.label}
            </Badge>
          );
        },
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "assignedToName",
        header: "Assigned To",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.assignedToName || "Unassigned"}
          </span>
        ),
        enableSorting: false,
        enableHiding: true,
      },
      {
        accessorKey: "messagesCount",
        header: "Messages",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.messagesCount}
          </span>
        ),
        enableSorting: false,
        enableHiding: true,
      },
      {
        accessorKey: "updatedAt",
        header: "Last Updated",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-400">
            {new Date(row.original.updatedAt).toLocaleDateString()}
          </span>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-gray-600 dark:text-zinc-400"
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => router.push(`/support/tickets/${row.original.id}`)}
              >
                <Eye className="mr-2 h-4 w-4" />
                View Details
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
        enableSorting: false,
        enableHiding: false,
      },
    ],
    [router],
  );

  return (
    <>
      <PageHeader
        title="Tickets"
        breadcrumbs={[{ label: "Support" }, { label: "Tickets" }]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void loadTickets(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh",
            disabled: loading,
          },
          ...(canSupportTicketCreate
            ? [
                {
                  label: "Create Ticket",
                  icon: Plus,
                  onClick: () => router.push("/support/tickets/create"),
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
                  placeholder="Search tickets..."
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.target.value);
                    setPageIndex(0);
                  }}
                  className="pl-10"
                />
              </div>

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
                  <SelectItem value="open">Open</SelectItem>
                  <SelectItem value="in_progress">In Progress</SelectItem>
                  <SelectItem value="resolved">Resolved</SelectItem>
                  <SelectItem value="closed">Closed</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={priorityFilter}
                onValueChange={(value) => {
                  setPriorityFilter(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Priority" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Priority</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="urgent">Urgent</SelectItem>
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

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={tickets}
          onTableReady={(instance) => setTable(instance)}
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
          mobileCard={(ticket) => (
            <Card className="p-3">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
                    <Headphones className="w-4 h-4 text-[var(--brand-primary)]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">
                      {ticket.ticketNumber}
                    </div>
                    <div className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {ticket.subject}
                    </div>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 flex-shrink-0 text-gray-600 dark:text-zinc-400"
                  onClick={() => router.push(`/support/tickets/${ticket.id}`)}
                >
                  <Eye className="w-4 h-4" />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs mb-2">
                <Badge variant="secondary" className={priorityConfig[ticket.priority].className}>
                  {priorityConfig[ticket.priority].label}
                </Badge>
                <Badge variant="secondary" className={statusConfig[ticket.status].className}>
                  {statusConfig[ticket.status].label}
                </Badge>
              </div>
              <div className="flex items-center justify-between text-xs text-gray-600 dark:text-zinc-400">
                <span>
                  {ticket.requesterName || "Unknown requester"}
                  {ticket.requesterType === "patient" &&
                    ` · ${supportRequesterOriginLabel(ticket)}`}
                </span>
                <span>{ticket.messagesCount} messages</span>
              </div>
            </Card>
          )}
        />
      </div>
    </>
  );
}

