"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarPlus,
  Clock,
  Download,
  Edit,
  ExternalLink,
  Eye,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  Syringe,
  Trash2,
  Zap,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { departmentsService } from "@/services/departments.service";
import {
  procedureCatalogService,
  type ProcedureCatalogDetail,
  type ProcedureCatalogListItem,
  type ProcedureCatalogSummary,
} from "@/services/procedure-catalog.service";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  PROCEDURE_ANESTHESIA_OPTIONS,
  PROCEDURE_CATEGORY_OPTIONS,
  mapProcedureCatalogSortingToApi,
} from "./procedure-catalog.helpers";
import { useProcedureRouteModals } from "./ProcedureRouteModalHost";
import { confirmAction } from "@/components/ui/confirm-dialog";

const CATEGORY_COLORS: Record<string, { color: string; bg: string }> = {
  Minor: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Major: { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
  "Day Care": { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  Surgical: { color: "#8b5cf6", bg: "rgba(139,92,246,0.12)" },
  Diagnostic: { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
};

type DepartmentOption = {
  id: string;
  name: string;
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

function toOptionalText(value: unknown) {
  return typeof value === "string" ? value : "";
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

export function ProcedureCatalogPage({
  /**
   * A screen to open immediately, when the browser is sitting on that screen's
   * own URL. Absent for the list's own URL, which is the common case.
   */
  initialModalRoute,
}: {
  initialModalRoute?: string;
} = {}) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading, can } = useAuth();
  const canUpdate =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:procedure.catalog:update");
  const canCreate = can("procedure.catalog", "create");
  const canChangeStatus = can("procedure.catalog", "status");
  const canDelete = can("procedure.catalog", "delete");
  const canExport = can("procedure.catalog", "export");
  const canBook = can("procedure.workflow", "create");

  const [procedures, setProcedures] = useState<ProcedureCatalogListItem[]>([]);
  const [summary, setSummary] = useState<ProcedureCatalogSummary | null>(null);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [anesthesiaFilter, setAnesthesiaFilter] = useState("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [reloading, setReloading] = useState(false);
  const [quickViewId, setQuickViewId] = useState<string | null>(null);
  const [quickViewProcedure, setQuickViewProcedure] =
    useState<ProcedureCatalogDetail | null>(null);
  const [quickViewLoading, setQuickViewLoading] = useState(false);
  const [pendingDelete, setPendingDelete] =
    useState<ProcedureCatalogListItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    debouncedSearch,
    categoryFilter,
    departmentFilter,
    statusFilter,
    anesthesiaFilter,
    sorting,
  ]);

  const loadSummary = useCallback(async () => {
    const data = await procedureCatalogService.getSummary();
    setSummary(data);
  }, []);

  const loadDepartments = useCallback(async () => {
    const response = await departmentsService.getDepartmentOptions();
    setDepartments(
      response.map((department) => ({
        id: department.id,
        name: department.name,
      })),
    );
  }, []);

  const loadProcedures = useCallback(
    async (showReloadState = false) => {
      try {
        if (showReloadState) {
          setReloading(true);
        } else {
          setLoading(true);
        }

        const response = await procedureCatalogService.listProcedures(
          {
            search: debouncedSearch,
            category: categoryFilter as
              | "all"
              | (typeof PROCEDURE_CATEGORY_OPTIONS)[number],
            departmentId:
              departmentFilter === "all" ? undefined : departmentFilter,
            status: statusFilter as "all" | "Active" | "Inactive",
            anesthesiaType: anesthesiaFilter as
              | "all"
              | (typeof PROCEDURE_ANESTHESIA_OPTIONS)[number],
          },
          {
            page: currentPage,
            pageSize,
          },
          mapProcedureCatalogSortingToApi(sorting),
        );

        setProcedures(response.data);
        setTotalRows(response.meta.totalItems ?? response.data.length);
        setTotalPages(response.meta.totalPages ?? 1);
        if (
          response.meta.currentPage &&
          response.meta.currentPage !== currentPage
        ) {
          setCurrentPage(response.meta.currentPage);
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load procedures",
        );
      } finally {
        setLoading(false);
        setReloading(false);
      }
    },
    [
      anesthesiaFilter,
      categoryFilter,
      currentPage,
      debouncedSearch,
      departmentFilter,
      pageSize,
      sorting,
      statusFilter,
    ],
  );

  // Add / view / edit open over this list instead of replacing it;
  // each one is permission-checked against its own route.
  const { openRoute, routeModals } = useProcedureRouteModals({
    initialRoute: initialModalRoute,
    listPath: "/procedures/catalog",
    onChanged: () => void loadProcedures(),
  });

  useEffect(() => {
    void Promise.all([loadSummary(), loadDepartments()]);
  }, [loadDepartments, loadSummary]);

  useEffect(() => {
    void loadProcedures();
  }, [loadProcedures]);

  const handleRefresh = useCallback(async () => {
    await Promise.all([loadProcedures(true), loadSummary()]);
    toast.success("Procedure catalog refreshed");
  }, [loadProcedures, loadSummary]);

  const openQuickView = useCallback(async (procedureId: string) => {
    try {
      setQuickViewId(procedureId);
      setQuickViewLoading(true);
      const detail = await procedureCatalogService.getProcedureById(procedureId);
      setQuickViewProcedure(detail);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load procedure",
      );
      setQuickViewId(null);
      setQuickViewProcedure(null);
    } finally {
      setQuickViewLoading(false);
    }
  }, []);

  const closeQuickView = useCallback((open: boolean) => {
    if (!open) {
      setQuickViewId(null);
      setQuickViewProcedure(null);
      setQuickViewLoading(false);
    }
  }, []);

  const handleStatusToggle = useCallback(
    async (procedure: ProcedureCatalogListItem) => {
      if (procedure.isActive) {
        const confirmed = await confirmAction({
          title: `Deactivate ${procedure.name}?`,
          description: "The procedure can no longer be advised or booked until it is activated again.",
          confirmLabel: "Deactivate",
          destructive: false,
        });
        if (!confirmed) return;
      }
      try {
        const updated = await procedureCatalogService.updateProcedureStatus(
          procedure.id,
          { isActive: !procedure.isActive },
        );
        setProcedures((current) =>
          current.map((item) => (item.id === procedure.id ? updated : item)),
        );
        setQuickViewProcedure((current) =>
          current?.id === procedure.id ? updated : current,
        );
        await loadSummary();
        toast.success(
          updated.isActive
            ? `${updated.code} activated`
            : `${updated.code} deactivated`,
        );
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to update procedure status",
        );
      }
    },
    [loadSummary],
  );

  const handleDelete = useCallback(async () => {
    if (!pendingDelete) {
      return;
    }

    try {
      setDeleting(true);
      await procedureCatalogService.deleteProcedure(pendingDelete.id);
      setProcedures((current) =>
        current.filter((item) => item.id !== pendingDelete.id),
      );
      if (quickViewProcedure?.id === pendingDelete.id) {
        setQuickViewId(null);
        setQuickViewProcedure(null);
      }
      await Promise.all([loadSummary(), loadProcedures(true)]);
      toast.success(`${pendingDelete.name} deleted`);
      setPendingDelete(null);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete procedure",
      );
    } finally {
      setDeleting(false);
    }
  }, [loadProcedures, loadSummary, pendingDelete, quickViewProcedure?.id]);

  const handleExport = useCallback(async () => {
    try {
      await procedureCatalogService.exportProcedures(
        {
          search: debouncedSearch,
          category: categoryFilter as
            | "all"
            | (typeof PROCEDURE_CATEGORY_OPTIONS)[number],
          departmentId:
            departmentFilter === "all" ? undefined : departmentFilter,
          status: statusFilter as "all" | "Active" | "Inactive",
          anesthesiaType: anesthesiaFilter as
            | "all"
            | (typeof PROCEDURE_ANESTHESIA_OPTIONS)[number],
        },
        mapProcedureCatalogSortingToApi(sorting),
      );
      toast.success("Procedures exported");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to export procedures",
      );
    }
  }, [
    anesthesiaFilter,
    categoryFilter,
    debouncedSearch,
    departmentFilter,
    sorting,
    statusFilter,
  ]);

  const resetFilters = useCallback(() => {
    setSearch("");
    setDebouncedSearch("");
    setCategoryFilter("all");
    setDepartmentFilter("all");
    setStatusFilter("all");
    setAnesthesiaFilter("all");
    setSorting([]);
    setCurrentPage(1);
  }, []);

  const columns: ColumnDef<ProcedureCatalogListItem>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Procedure",
        enableSorting: true,
        cell: ({ row }) => {
          const procedure = row.original;
          const categoryStyle =
            CATEGORY_COLORS[procedure.category] ?? CATEGORY_COLORS.Minor;

          return (
            <div>
              <button
                onClick={(event) => {
                  event.stopPropagation();
                  openRoute(`/procedures/catalog/${procedure.id}`);
                }}
                className="text-sm text-gray-900 dark:text-white hover:underline"
                style={{ fontWeight: 600 }}
              >
                {procedure.name}
              </button>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                  {procedure.code}
                </span>
                <Badge
                  variant="outline"
                  className="text-[0.5625rem] border-0 px-1.5 py-0"
                  style={{
                    backgroundColor: categoryStyle.bg,
                    color: categoryStyle.color,
                    fontWeight: 600,
                  }}
                >
                  {procedure.category}
                </Badge>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "department",
        header: "Department",
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.departmentName}
          </span>
        ),
      },
      {
        accessorKey: "estimatedDurationMinutes",
        header: "Duration",
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.estimatedDurationMinutes} min
          </span>
        ),
      },
      {
        accessorKey: "baseCost",
        header: "Base Cost",
        enableSorting: true,
        cell: ({ row }) => (
          <span
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {formatCurrency(row.original.baseCost)}
          </span>
        ),
      },
      {
        accessorKey: "anesthesiaType",
        header: "Anesthesia",
        enableSorting: true,
        cell: ({ row }) => {
          const procedure = row.original;
          return (
            <Badge
              variant="outline"
              className="text-[0.625rem] border-0 px-1.5 py-0"
              style={{
                backgroundColor: procedure.anesthesiaRequired
                  ? "color-mix(in srgb, var(--brand-primary) 10%, transparent)"
                  : "rgba(107,114,128,0.1)",
                color: procedure.anesthesiaRequired ? "var(--brand-primary)" : "#6b7280",
                fontWeight: 500,
              }}
            >
              {procedure.anesthesiaType}
            </Badge>
          );
        },
      },
      {
        accessorKey: "isActive",
        header: "Status",
        enableSorting: true,
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className="text-[0.6875rem] border-0 px-2"
            style={{
              backgroundColor: row.original.isActive
                ? "rgba(16,185,129,0.12)"
                : "rgba(107,114,128,0.12)",
              color: row.original.isActive ? "#10b981" : "#6b7280",
              fontWeight: 500,
            }}
          >
            {row.original.isActive ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const procedure = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  onClick={() => {
                    void openQuickView(procedure.id);
                  }}
                >
                  <Eye className="w-3.5 h-3.5 mr-2" /> Quick View
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => openRoute(`/procedures/catalog/${procedure.id}`)}
                >
                  <ExternalLink className="w-3.5 h-3.5 mr-2" /> Full Details
                </DropdownMenuItem>
                {procedure.isActive && canBook ? (
                  <DropdownMenuItem
                    onClick={() =>
                      navigateTo(
                        `/procedures/schedule/new?type=catalog&id=${procedure.id}`,
                      )
                    }
                  >
                    <CalendarPlus className="w-3.5 h-3.5 mr-2" /> Book
                  </DropdownMenuItem>
                ) : null}
                {(canUpdate || canChangeStatus || canDelete) && (
                  <>
                    <DropdownMenuSeparator />
                    {canUpdate && (
                      <DropdownMenuItem
                        onClick={() =>
                          openRoute(`/procedures/catalog/${procedure.id}/edit`)
                        }
                      >
                        <Edit className="w-3.5 h-3.5 mr-2" /> Edit
                      </DropdownMenuItem>
                    )}
                    {canChangeStatus && (
                      <DropdownMenuItem
                        onClick={() => {
                          void handleStatusToggle(procedure);
                        }}
                      >
                        <Zap className="w-3.5 h-3.5 mr-2" />{" "}
                        {procedure.isActive ? "Deactivate" : "Activate"}
                      </DropdownMenuItem>
                    )}
                    {canDelete && (
                      <DropdownMenuItem
                        onClick={() => setPendingDelete(procedure)}
                        className="text-red-600 focus:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                      </DropdownMenuItem>
                    )}
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [
      openRoute,
      canUpdate,
      canChangeStatus,
      canDelete,
      canBook,
      handleStatusToggle,
      navigateTo,
      openQuickView,
    ],
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col xl:flex-row gap-3">
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search procedure name, code..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-full xl:w-[170px] h-9 text-sm">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {PROCEDURE_CATEGORY_OPTIONS.map((category) => (
              <SelectItem key={category} value={category}>
                {category}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={departmentFilter} onValueChange={setDepartmentFilter}>
          <SelectTrigger className="w-full xl:w-[190px] h-9 text-sm">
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
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full xl:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Active">Active</SelectItem>
            <SelectItem value="Inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>
        <Select value={anesthesiaFilter} onValueChange={setAnesthesiaFilter}>
          <SelectTrigger className="w-full xl:w-[170px] h-9 text-sm">
            <SelectValue placeholder="Anesthesia" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Anesthesia</SelectItem>
            {PROCEDURE_ANESTHESIA_OPTIONS.map((anesthesia) => (
              <SelectItem key={anesthesia} value={anesthesia}>
                {anesthesia}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          size="sm"
          className="h-9"
          onClick={resetFilters}
        >
          Reset
        </Button>
      </div>
    </Card>
  );

  const quickViewProcedureData = quickViewProcedure;

  return (
    <>
      <PageHeader
        title="Procedure Catalog"
        breadcrumbs={[
          { label: "Procedures", onClick: () => navigateTo("/procedures/catalog") },
          { label: "Catalog" },
        ]}
        actions={[
          ...(canExport
            ? [
                {
                  label: "Export",
                  icon: Download,
                  onClick: () => {
                    void handleExport();
                  },
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(canCreate
            ? [
                {
                  label: "Add Procedure",
                  icon: Plus,
                  onClick: () => openRoute("/procedures/catalog/add"),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={handleRefresh}
        isReloading={reloading}
        reloadTooltip="Refresh"
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard
            label="Total Procedures"
            value={String(summary?.totalProcedures ?? 0)}
          />
          <StatCard
            label="Active"
            value={String(summary?.activeProcedures ?? 0)}
            color="#10b981"
          />
          <StatCard
            label="Minor Procedures"
            value={String(summary?.minorProcedures ?? 0)}
            color="var(--brand-primary)"
          />
          <StatCard
            label="Avg Duration"
            value={`${summary?.averageDurationMinutes ?? 0} min`}
          />
        </div>

        <DataTable
          columns={columns}
          data={procedures}
          loading={loading}
          loadingText="Refreshing procedures..."
          onRowClick={(procedure) => {
            void openQuickView(procedure.id);
          }}
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {procedures.length} of {totalRows} procedures
            </div>
          }
          mobileCard={(procedure) => {
            const categoryStyle =
              CATEGORY_COLORS[procedure.category] ?? CATEGORY_COLORS.Minor;

            return (
              <Card
                className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                onClick={() => {
                  void openQuickView(procedure.id);
                }}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-sm text-gray-900 dark:text-white truncate"
                      style={{ fontWeight: 500 }}
                    >
                      {procedure.name}
                    </p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                        {procedure.code}
                      </span>
                      <Badge
                        variant="outline"
                        className="text-[0.5625rem] border-0 px-1.5 py-0"
                        style={{
                          backgroundColor: categoryStyle.bg,
                          color: categoryStyle.color,
                          fontWeight: 600,
                        }}
                      >
                        {procedure.category}
                      </Badge>
                    </div>
                  </div>
                  <Badge
                    className="text-[0.625rem] border-0 px-1.5 py-0 shrink-0"
                    style={{
                      backgroundColor: procedure.isActive
                        ? "rgba(16,185,129,0.12)"
                        : "rgba(107,114,128,0.12)",
                      color: procedure.isActive ? "#10b981" : "#6b7280",
                      fontWeight: 500,
                    }}
                  >
                    {procedure.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  <div className="flex items-center gap-2">
                    <span>{procedure.departmentName}</span>
                    <span className="flex items-center gap-0.5">
                      <Clock className="w-3 h-3" />{" "}
                      {procedure.estimatedDurationMinutes} min
                    </span>
                  </div>
                  <span style={{ fontWeight: 500, color: "var(--brand-primary)" }}>
                    {formatCurrency(procedure.baseCost)}
                  </span>
                </div>
              </Card>
            );
          }}
          emptyState={
            <div className="text-center py-12">
              <Syringe className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No procedures found
              </p>
            </div>
          }
        />
      </div>

      <Sheet open={Boolean(quickViewId)} onOpenChange={closeQuickView}>
        <SheetContent className="w-full sm:max-w-md !gap-0 !p-0 overflow-hidden">
          {(quickViewLoading || !quickViewProcedureData) && (
            <SheetHeader variant="brand">
              <SheetTitle>Procedure quick view</SheetTitle>
            </SheetHeader>
          )}

          {quickViewLoading || !quickViewProcedureData ? (
            <div className="flex flex-1 items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)]" />
            </div>
          ) : (
            <div className="flex flex-col h-full overflow-hidden">
              <SheetHeader variant="brand">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
                      <Syringe className="w-5 h-5 text-white/90" />
                    </div>
                    <div className="min-w-0">
                      <SheetTitle className="truncate">
                        {quickViewProcedureData.name}
                      </SheetTitle>
                      <SheetDescription>
                      {quickViewProcedureData.code} ·{" "}
                        {quickViewProcedureData.departmentName}
                      </SheetDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge
                      variant="outline"
                      className={`text-[0.625rem] border-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
                      style={{
                        color:
                          CATEGORY_COLORS[quickViewProcedureData.category]?.color ??
                          "#6b7280",
                        fontWeight: 600,
                      }}
                    >
                      {quickViewProcedureData.category}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={`text-[0.625rem] border-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
                      style={{
                        color: quickViewProcedureData.isActive
                          ? "#10b981"
                          : "#6b7280",
                        fontWeight: 500,
                      }}
                    >
                      {quickViewProcedureData.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                </div>
              </SheetHeader>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="text-center p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                  <div
                    className="text-2xl"
                    style={{ fontWeight: 700, color: "var(--brand-primary)" }}
                  >
                    {formatCurrency(quickViewProcedureData.baseCost)}
                  </div>
                  <div
                    className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider mt-1"
                    style={{ fontWeight: 500 }}
                  >
                    Base Cost
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {[
                    {
                      label: "Duration",
                      value: `${quickViewProcedureData.estimatedDurationMinutes} min`,
                    },
                    {
                      label: "Anesthesia",
                      value: quickViewProcedureData.anesthesiaType,
                    },
                    {
                      label: "Materials",
                      value: `${quickViewProcedureData.materialsCount} items`,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="text-center p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800"
                    >
                      <div
                        className="text-base text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {item.value}
                      </div>
                      <div
                        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                        style={{ fontWeight: 500 }}
                      >
                        {item.label}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2">
                  <h4
                    className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500"
                    style={{ fontWeight: 600 }}
                  >
                    Description
                  </h4>
                  <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                    <p className="text-xs text-gray-700 dark:text-zinc-300 leading-relaxed">
                      {toOptionalText(quickViewProcedureData.description) ||
                        "No description added"}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4
                    className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500"
                    style={{ fontWeight: 600 }}
                  >
                    Equipment Required (
                    {quickViewProcedureData.equipmentRequired.length})
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {quickViewProcedureData.equipmentRequired.length > 0 ? (
                      quickViewProcedureData.equipmentRequired.map((item, index) => (
                        <Badge
                          key={`${item.label}-${index}`}
                          variant="outline"
                          className="text-[0.625rem] border-gray-200 dark:border-zinc-700"
                        >
                          {item.label}
                          {item.quantity > 1 ? ` x${item.quantity}` : ""}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-gray-500 dark:text-zinc-400">
                        No equipment added
                      </span>
                    )}
                  </div>
                </div>

                {quickViewProcedureData.materialsRequired.length > 0 && (
                  <div className="space-y-2">
                    <h4
                      className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500"
                      style={{ fontWeight: 600 }}
                    >
                      Materials & Consumables (
                      {quickViewProcedureData.materialsRequired.length})
                    </h4>
                    <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                      {quickViewProcedureData.materialsRequired.map((material) => (
                        <div
                          key={`${material.name}-${material.unit}`}
                          className="flex items-center justify-between px-3 py-2 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                        >
                          <div className="min-w-0 flex-1">
                            <p
                              className="text-xs text-gray-900 dark:text-white truncate"
                              style={{ fontWeight: 500 }}
                            >
                              {material.name}
                            </p>
                            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                        {material.category} · {material.quantity}{" "}
                              {material.unit}
                            </p>
                          </div>
                          <span
                            className="text-xs text-gray-600 dark:text-zinc-300 shrink-0 ml-2"
                            style={{ fontWeight: 500 }}
                          >
                            {formatCurrency(material.quantity * material.unitCost)}
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between px-3 py-2 bg-gray-50 dark:bg-zinc-900 border-t border-gray-200 dark:border-zinc-800">
                        <span
                          className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                          style={{ fontWeight: 600 }}
                        >
                          Total
                        </span>
                        <span
                          className="text-xs"
                          style={{ fontWeight: 700, color: "var(--brand-primary)" }}
                        >
                          {formatCurrency(
                            quickViewProcedureData.estimatedMaterialsCost,
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <h4
                    className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500"
                    style={{ fontWeight: 600 }}
                  >
                    Pre-Op Checklist ({quickViewProcedureData.preOpChecklist.length})
                  </h4>
                  {quickViewProcedureData.preOpChecklist.length > 0 ? (
                    <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                      {quickViewProcedureData.preOpChecklist.map((item, index) => (
                        <div
                          key={`${item}-${index}`}
                          className="flex items-center gap-2.5 px-3 py-2 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                        >
                          <div className="h-4 w-4 rounded border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 shrink-0" />
                          <span className="text-xs text-gray-700 dark:text-zinc-300">
                            {item}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-gray-500 dark:text-zinc-400">
                      No pre-op checklist items added
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  <h4
                    className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500"
                    style={{ fontWeight: 600 }}
                  >
                    Post-Op Instructions ({quickViewProcedureData.postOpInstructions.length})
                  </h4>
                  {quickViewProcedureData.postOpInstructions.length > 0 ? (
                    <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                      {quickViewProcedureData.postOpInstructions.map((item, index) => (
                        <div
                          key={`${item}-${index}`}
                          className="flex items-start gap-2.5 px-3 py-2 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                        >
                          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 shrink-0 mt-0.5">
                            {index + 1}.
                          </span>
                          <span className="text-xs text-gray-700 dark:text-zinc-300">
                            {item}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-gray-500 dark:text-zinc-400">
                      No post-op instructions added
                    </span>
                  )}
                </div>
              </div>

              <div className="shrink-0 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-3">
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 gap-1.5"
                    onClick={() => {
                      closeQuickView(false);
                      openRoute(`/procedures/catalog/${quickViewProcedureData.id}`);
                    }}
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Full Details
                  </Button>
                  {canUpdate && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 gap-1.5"
                      onClick={() => {
                        closeQuickView(false);
                        navigateTo(
                          `/procedures/catalog/${quickViewProcedureData.id}/edit`,
                        );
                      }}
                    >
                      <Edit className="w-3.5 h-3.5" /> Edit
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setPendingDelete(null);
          }
        }}
      >
        <AlertDialogContent className="dark:bg-zinc-950 dark:border-zinc-800">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Procedure</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete
                ? `Are you sure you want to delete "${pendingDelete.name}"? This action cannot be undone.`
                : "Are you sure you want to delete this procedure?"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600"
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                void handleDelete();
              }}
            >
              {deleting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  Deleting...
                </>
              ) : (
                "Delete"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {routeModals}
    </>
  );
}
