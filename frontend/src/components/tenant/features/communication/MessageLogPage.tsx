"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  CircleSlash,
  History,
  RotateCcw,
  Search,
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
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { communicationService } from "@/services/communication.service";
import {
  CHANNEL_LABELS,
  describeReason,
  formatLogTime,
  LOG_STATUS_LABELS,
  LOG_STATUSES,
  TEMPLATE_CHANNELS,
  type CommunicationEventSummary,
  type CommunicationLogEntry,
  type CommunicationLogSummary,
} from "./communication.helpers";

const SORT_KEYS: Record<string, string> = {
  createdAt: "createdAt",
  eventLabel: "eventId",
  channel: "channel",
  status: "status",
};

const STATUS_STYLES: Record<string, string> = {
  SENT: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 border-transparent",
  FAILED:
    "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-transparent",
  SKIPPED:
    "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400 border-transparent",
};

const WORDING_LABELS: Record<string, string> = {
  custom: "Clinic's own",
  default: "Default",
  none: "—",
};

/**
 * Communication → Message Log: every WhatsApp / SMS / email the clinic sent,
 * tried or skipped. The log holds no message text and only masked numbers,
 * so search is by the last digits of a number or the masked email.
 */
export function MessageLogPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [eventFilter, setEventFilter] = useState("all");
  const [channelFilter, setChannelFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageSize, setPageSize] = useState(20);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [rows, setRows] = useState<CommunicationLogEntry[]>([]);
  const [summary, setSummary] = useState<CommunicationLogSummary | null>(null);
  const [events, setEvents] = useState<CommunicationEventSummary[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchQuery), 350);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    debouncedSearch,
    eventFilter,
    channelFilter,
    statusFilter,
    fromDate,
    toDate,
    pageSize,
  ]);

  // The event filter lists the templated messages; the log may hold others
  // (staff notices, one-time codes), which "All messages" still shows.
  useEffect(() => {
    communicationService
      .listTemplates()
      .then(setEvents)
      .catch(() => setEvents([]));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sort = sorting[0];
      const [page, totals] = await Promise.all([
        communicationService.listLogs({
          page: currentPage,
          limit: pageSize,
          search: debouncedSearch,
          eventId: eventFilter,
          channel: channelFilter,
          status: statusFilter,
          fromDate,
          toDate,
          sortBy:
            sort && SORT_KEYS[sort.id]
              ? `${SORT_KEYS[sort.id]}:${sort.desc ? "DESC" : "ASC"}`
              : "createdAt:DESC",
        }),
        communicationService.logSummary(7),
      ]);
      setRows(page.data);
      setTotalRows(page.meta.totalItems ?? page.data.length);
      setTotalPages(Math.max(1, page.meta.totalPages ?? 1));
      setSummary(totals);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load the message log",
      );
    } finally {
      setLoading(false);
    }
  }, [
    channelFilter,
    currentPage,
    debouncedSearch,
    eventFilter,
    fromDate,
    pageSize,
    sorting,
    statusFilter,
    toDate,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  const resetFilters = () => {
    setSearchQuery("");
    setDebouncedSearch("");
    setEventFilter("all");
    setChannelFilter("all");
    setStatusFilter("all");
    setFromDate("");
    setToDate("");
    setCurrentPage(1);
  };

  const hasActiveFilters =
    Boolean(searchQuery) ||
    eventFilter !== "all" ||
    channelFilter !== "all" ||
    statusFilter !== "all" ||
    Boolean(fromDate) ||
    Boolean(toDate);

  const columns: ColumnDef<CommunicationLogEntry>[] = [
    {
      id: "createdAt",
      accessorKey: "createdAt",
      header: "Time",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400 whitespace-nowrap">
          {formatLogTime(row.original.createdAt)}
        </span>
      ),
    },
    {
      id: "eventLabel",
      accessorKey: "eventLabel",
      header: "Message",
      cell: ({ row }) => (
        <div>
          <span
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 500 }}
          >
            {row.original.eventLabel}
          </span>
          {row.original.source === "communication_reminders" && (
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              Automatic reminder
            </p>
          )}
          {row.original.source === "communication_templates" && (
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              Test message
            </p>
          )}
        </div>
      ),
    },
    {
      id: "channel",
      accessorKey: "channel",
      header: "Channel",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-900 dark:text-white">
            {CHANNEL_LABELS[row.original.channel] ?? row.original.channel}
          </span>
          {row.original.deliveryMode === "template" && (
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              Approved template
            </p>
          )}
        </div>
      ),
    },
    {
      id: "recipientMasked",
      accessorKey: "recipientMasked",
      header: "To",
      enableSorting: false,
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400 font-mono">
          {row.original.recipientMasked ?? "—"}
        </span>
      ),
    },
    {
      id: "status",
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <div>
          <Badge
            className={`text-[0.6875rem] ${STATUS_STYLES[row.original.status] ?? ""}`}
          >
            {LOG_STATUS_LABELS[row.original.status] ?? row.original.status}
          </Badge>
          {row.original.status !== "SENT" && (
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 mt-0.5">
              {describeReason(row.original.reason)}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "templateSource",
      accessorKey: "templateSource",
      header: "Wording",
      enableSorting: false,
      cell: ({ row }) => (
        <span className="text-xs text-gray-500 dark:text-zinc-400">
          {WORDING_LABELS[row.original.templateSource] ?? "—"}
        </span>
      ),
    },
  ];

  const filterPanel = (
    <Card className="p-4">
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Last digits or email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
        <Select value={eventFilter} onValueChange={setEventFilter}>
          <SelectTrigger className="h-9 text-sm">
            <SelectValue placeholder="Message" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Messages</SelectItem>
            {events.map((event) => (
              <SelectItem key={event.eventId} value={event.eventId}>
                {event.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={channelFilter} onValueChange={setChannelFilter}>
          <SelectTrigger className="h-9 text-sm">
            <SelectValue placeholder="Channel" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Channels</SelectItem>
            {[...TEMPLATE_CHANNELS, "push" as const].map((channel) => (
              <SelectItem key={channel} value={channel}>
                {CHANNEL_LABELS[channel]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {LOG_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {LOG_STATUS_LABELS[status]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Input
            type="date"
            aria-label="From"
            value={fromDate}
            max={toDate || undefined}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 text-sm"
          />
          <Input
            type="date"
            aria-label="To"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 text-sm"
          />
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

  const mobileCard = (entry: CommunicationLogEntry) => (
    <div className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
      <div className="flex items-start justify-between mb-2">
        <div>
          <p
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {entry.eventLabel}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            {CHANNEL_LABELS[entry.channel] ?? entry.channel} ·{" "}
            {entry.recipientMasked ?? "—"}
          </p>
        </div>
        <Badge
          className={`text-[0.6875rem] ${STATUS_STYLES[entry.status] ?? ""}`}
        >
          {LOG_STATUS_LABELS[entry.status] ?? entry.status}
        </Badge>
      </div>
      <div className="flex items-center justify-between text-xs text-gray-500 dark:text-zinc-500">
        <span>{formatLogTime(entry.createdAt)}</span>
        {entry.status !== "SENT" && <span>{describeReason(entry.reason)}</span>}
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Message Log"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={loading}
        reloadTooltip="Refresh"
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
          {[
            {
              label: "Sent",
              value: summary?.sent ?? 0,
              icon: CheckCircle2,
              alert: false,
            },
            {
              label: "Failed",
              value: summary?.failed ?? 0,
              icon: XCircle,
              alert: (summary?.failed ?? 0) > 0,
            },
            {
              label: "Skipped",
              value: summary?.skipped ?? 0,
              icon: CircleSlash,
              alert: false,
            },
          ].map((kpi) => (
            <Card
              key={kpi.label}
              className={`p-4 bg-white dark:bg-black border-gray-200 dark:border-zinc-800 ${kpi.alert ? "border-red-200 dark:border-red-800" : ""}`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {kpi.label}
                  </p>
                  <p
                    className={`text-2xl mt-1 ${kpi.alert ? "text-red-500" : "text-gray-900 dark:text-white"}`}
                    style={{ fontWeight: 700 }}
                  >
                    {kpi.value}
                  </p>
                  <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                    Last 7 days
                  </p>
                </div>
                <div
                  className={`w-10 h-10 rounded-lg flex items-center justify-center ${kpi.alert ? "bg-red-100 dark:bg-red-900/20" : "bg-gray-100 dark:bg-zinc-900"}`}
                >
                  <kpi.icon
                    className={`w-5 h-5 ${kpi.alert ? "text-red-500" : "text-gray-600 dark:text-zinc-400"}`}
                  />
                </div>
              </div>
            </Card>
          ))}
        </div>

        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          loadingText="Refreshing message log..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          mobileCard={mobileCard}
          emptyState={
            <div className="text-center py-12">
              <History className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">
                No messages found
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
