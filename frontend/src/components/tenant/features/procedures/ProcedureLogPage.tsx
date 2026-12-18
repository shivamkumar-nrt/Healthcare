"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  MoreHorizontal,
  Search,
  Syringe,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, MODAL_WIDE_SIZE_CLASS, } from "@/components/ui/dialog";
import { ModalBottomSpacer } from "@/components/tenant/dashboard/components/ModalCloseBar";
import { ModalHeaderBand } from "./ModalHeaderBand";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { departmentsService } from "@/services/departments.service";
import {
  procedureWorkflowService,
  type ProcedureScheduledCase,
} from "@/services/procedure-workflow.service";
import {
  procedureRecordService,
  type ProcedureCaseSummary,
} from "@/services/procedure-record.service";
import { ProcedureCaseDetailView } from "./ProcedureCaseDetailView";
import {
  averageDurationLabel,
  complicationLabel,
  durationSourceLabel,
  formatDurationMinutes,
  logPeopleCell,
  logRowDuration,
} from "./procedure-case-detail.helpers";
import { displayRef } from "@/lib/display-ref";

const OUTCOME_COLORS: Record<string, { color: string; bg: string }> = {
  Successful: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  "Partially Successful": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  "Complications Noted": { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
  Abandoned: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  "Checked Out": { color: "var(--cal-status-checked-out)", bg: "color-mix(in srgb, var(--cal-status-checked-out) 12%, transparent)" },
  Cancelled: { color: "var(--cal-status-cancelled)", bg: "color-mix(in srgb, var(--cal-status-cancelled) 12%, transparent)" },
  "Not Available": { color: "var(--cal-status-not-available)", bg: "color-mix(in srgb, var(--cal-status-not-available) 12%, transparent)" },
};

type DepartmentOption = {
  id: string;
  name: string;
};

function toText(value: unknown, fallback = "") {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function formatDate(dateStr: string) {
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

function getInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
    </div>
  );
}

export function ProcedureLogPage() {
  const { activeBranch, isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  // The API narrows the log to the header's branch (sent on every request);
  // switching branch has to refetch, or the old branch's rows stay on screen.
  const activeBranchId = activeBranch?.id ?? null;
  const [rows, setRows] = useState<ProcedureScheduledCase[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  /**
   * What each row's procedure record says - treating doctor, performer,
   * complication, duration. The sitting alone knows only who it was booked
   * with, which is how a therapist came to be printed under "Doctor".
   */
  const [summaries, setSummaries] = useState<
    Record<string, ProcedureCaseSummary>
  >({});
  /** The sitting whose details are open over the log. */
  const [detailCaseId, setDetailCaseId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, departmentFilter, outcomeFilter, sorting]);

  const loadDepartments = useCallback(async () => {
    try {
      const response = await departmentsService.getDepartmentOptions();
      setDepartments(
        response.map((department) => ({
          id: department.id,
          name: department.name,
        })),
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load departments",
      );
    }
  }, []);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const response = await procedureWorkflowService.listProcedureLog({
        search: debouncedSearch,
        status: outcomeFilter === "all" ? "Checked Out" : outcomeFilter,
        departmentId: departmentFilter,
        page: currentPage,
        limit: pageSize,
        sortBy: sorting[0]
          ? `${sorting[0].id}:${sorting[0].desc ? "DESC" : "ASC"}`
          : "createdAt:DESC",
      });
      setRows(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load procedure log",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, departmentFilter, outcomeFilter, pageSize, sorting]);

  useEffect(() => {
    void load();
  }, [load, activeBranchId]);

  useEffect(() => {
    const ids = rows.map((row) => row.id);
    if (!ids.length) {
      setSummaries({});
      return;
    }
    let active = true;
    void procedureRecordService
      .getCaseSummaries(ids)
      .then((list) => {
        if (!active) return;
        setSummaries(
          Object.fromEntries(list.map((item) => [item.scheduledCaseId, item])),
        );
      })
      .catch(() => {
        // The log still lists the sittings; the record-derived columns fall
        // back to "-" rather than failing the page.
        if (active) setSummaries({});
      });
    return () => {
      active = false;
    };
  }, [rows]);

  useEffect(() => {
    void loadDepartments();
  }, [loadDepartments]);

  const stats = useMemo(() => {
    const month = new Date().toISOString().slice(0, 7);
    const successful = rows.filter(
      (item) => toText(item.outcome, "Successful") === "Successful",
    ).length;
    const total = rows.length;
    const durations = rows.map(
      (item) => logRowDuration(item, summaries[item.id]).minutes,
    );

    return {
      total,
      thisMonth: rows.filter((item) => item.scheduledDate.startsWith(month))
        .length,
      successRate: total > 0 ? Math.round((successful / total) * 100) : 0,
      avgDuration: averageDurationLabel(durations),
    };
  }, [rows, summaries]);

  const columns: ColumnDef<ProcedureScheduledCase>[] = useMemo(
    () => [
      {
        accessorKey: "procedureName",
        header: "Procedure",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div>
              <button
                onClick={(event) => {
                  event.stopPropagation();
                  setDetailCaseId(item.id);
                }}
                className="text-sm text-gray-900 dark:text-white hover:underline"
                style={{ fontWeight: 600 }}
              >
                {item.procedureName}
              </button>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 font-mono mt-0.5">
                {displayRef(item.procedureCode, item.id)}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "patientName",
        header: "Patient",
        cell: ({ row }) => (
          <div className="flex items-center gap-2.5">
            <Avatar className="w-8 h-8">
              <AvatarFallback className="text-[0.625rem] bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-300">
                {getInitials(row.original.patientName)}
              </AvatarFallback>
            </Avatar>
            <div>
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                {row.original.patientName}
              </p>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {row.original.patientNumber}
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "doctorName",
        header: "Doctor / Performed by",
        cell: ({ row }) => {
          const people = logPeopleCell(row.original, summaries[row.original.id]);
          if (people.bookedWith) {
            return (
              <div>
                <span className="text-xs text-gray-600 dark:text-zinc-300">
                  {people.bookedWith}
                </span>
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                  Booked with · not documented
                </p>
              </div>
            );
          }
          return (
            <div>
              <span className="text-xs text-gray-700 dark:text-zinc-200">
                {people.doctor ?? "—"}
              </span>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                {people.performer
                  ? `Performed by ${people.performer}`
                  : "Performer not recorded"}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "scheduledDate",
        header: "Date",
        cell: ({ row }) => (
          <div>
            <span className="text-xs text-gray-600 dark:text-zinc-300 whitespace-nowrap">
              {formatDate(row.original.scheduledDate)}
            </span>
            {row.original.branchName ? (
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                {row.original.branchName}
              </p>
            ) : null}
          </div>
        ),
        enableSorting: true,
      },
      {
        accessorKey: "actualDurationMinutes",
        header: "Duration",
        cell: ({ row }) => {
          const duration = logRowDuration(
            row.original,
            summaries[row.original.id],
          );
          return (
            <span
              className="text-xs text-gray-600 dark:text-zinc-300 whitespace-nowrap"
              title={durationSourceLabel(duration.source) || "Not recorded"}
            >
              {formatDurationMinutes(duration.minutes)}
            </span>
          );
        },
      },
      {
        accessorKey: "outcome",
        header: "Outcome",
        cell: ({ row }) => {
          const outcome = toText(row.original.outcome, row.original.status);
          const style =
            OUTCOME_COLORS[outcome] ?? {
              color: "#6b7280",
              bg: "rgba(107,114,128,0.12)",
            };
          return (
            <Badge
              variant="outline"
              className="text-[0.6875rem] border-0 px-2"
              style={{
                backgroundColor: style.bg,
                color: style.color,
                fontWeight: 500,
              }}
            >
              {outcome}
            </Badge>
          );
        },
      },
      {
        accessorKey: "complications",
        header: "Complications",
        cell: ({ row }) => {
          const complication = complicationLabel(
            summaries[row.original.id] ?? null,
          );
          return (
            <div className="flex items-center gap-1">
              {complication.tone === "alert" ? (
                <AlertTriangle className="w-3 h-3 text-amber-500" />
              ) : null}
              <span
                className={
                  complication.tone === "alert"
                    ? "text-[0.625rem] text-amber-600"
                    : complication.tone === "ok"
                      ? "text-[0.625rem] text-emerald-600 dark:text-emerald-400"
                      : "text-[0.625rem] text-gray-400"
                }
              >
                {complication.label}
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: "totalCost",
        header: "Cost",
        cell: ({ row }) => (
          <span
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {formatCurrency(row.original.totalCost)}
          </span>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem
                onClick={() => setDetailCaseId(row.original.id)}
              >
                <ExternalLink className="w-3.5 h-3.5 mr-2" /> View Details
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [summaries],
  );

  return (
    <>
      <PageHeader
        title="Procedure Log"
        breadcrumbs={[
          { label: "Procedures", onClick: () => navigateTo("/procedures/catalog") },
          { label: "Procedure Log" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <Input
                    placeholder="Search patient, procedure, doctor..."
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    className="pl-9 h-9 text-sm"
                  />
                </div>
              </div>
              <Select value={outcomeFilter} onValueChange={setOutcomeFilter}>
                <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
                  <SelectValue placeholder="Outcome" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Outcomes</SelectItem>
                  <SelectItem value="Checked Out">Checked Out</SelectItem>
                  <SelectItem value="Cancelled">Cancelled</SelectItem>
                  <SelectItem value="Not Available">Not Available</SelectItem>
                </SelectContent>
              </Select>
              <Select value={departmentFilter} onValueChange={setDepartmentFilter}>
                <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
                  <SelectValue placeholder="Department" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Departments</SelectItem>
                  {departments.map((department) => (
                    <SelectItem key={department.id} value={department.id}>
                      {department.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </Card>
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Total Performed" value={stats.total.toString()} />
          <StatCard
            label="This Month"
            value={stats.thisMonth.toString()}
            color="var(--brand-primary)"
          />
          <StatCard
            label="Success Rate"
            value={`${stats.successRate}%`}
            color="#10b981"
          />
          <StatCard label="Avg Duration" value={stats.avgDuration} />
        </div>

        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          loadingText="Refreshing procedure log..."
          onRowClick={(row) => setDetailCaseId(row.id)}
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          mobileCard={(item) => {
            const outcome = toText(item.outcome, item.status);
            const style = OUTCOME_COLORS[outcome] ?? OUTCOME_COLORS["Checked Out"];
            const duration = logRowDuration(item, summaries[item.id]).minutes;
            const people = logPeopleCell(item, summaries[item.id]);

            return (
              <Card className="p-3">
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <Badge
                        variant="outline"
                        className="text-[0.625rem] border-0 px-1.5 py-0"
                        style={{
                          backgroundColor: style.bg,
                          color: style.color,
                          fontWeight: 500,
                        }}
                      >
                        {outcome}
                      </Badge>
                      <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 font-mono">
                        {displayRef(item.procedureCode, item.id)}
                      </span>
                    </div>
                    <p
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 500 }}
                    >
                      {item.procedureName}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                      {item.patientName} ·{" "}
                      {people.bookedWith ??
                        [people.doctor, people.performer]
                          .filter(Boolean)
                          .join(" / ")}
                    </p>
                    <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                      {formatDate(item.scheduledDate)} ·{" "}
                      {duration !== null
                        ? formatDurationMinutes(duration)
                        : "Duration —"}{" "}
                      ·{" "}
                      {formatCurrency(item.totalCost)}
                    </p>
                  </div>
                </div>
              </Card>
            );
          }}
          emptyState={
            <div className="text-center py-12">
              <Syringe className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No completed procedures found
              </p>
            </div>
          }
        />
      </div>

      {/* The full account of the sitting, over the log rather than instead
          of it, so filters and the page stay where they were. */}
      <Dialog
        open={Boolean(detailCaseId)}
        onOpenChange={(open) => {
          if (!open) setDetailCaseId(null);
        }}
      >
        <DialogContent
          /* Same rule as every procedure dialog: leaving is the close
             button, never a stray click or key. */
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
          showCloseButton={false}
          className={`flex ${MODAL_WIDE_SIZE_CLASS} flex-col gap-0 overflow-y-auto p-0`}
        >
          <ModalHeaderBand
            title="Procedure Details"
            description="The procedure as performed and documented."
            onClose={() => setDetailCaseId(null)}
          />
          {detailCaseId ? (
            <ProcedureCaseDetailView
              scheduledCaseId={detailCaseId}
              onClose={() => setDetailCaseId(null)}
            />
          ) : null}
          <ModalBottomSpacer />
        </DialogContent>
      </Dialog>
    </>
  );
}
