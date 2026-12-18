"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarPlus,
  Search,
  MoreHorizontal,
  Eye,
  Plus,
  Edit,
  ExternalLink,
  Package,
  Trash2,
  Zap,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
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
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { toast } from "sonner";
import {
  procedurePackagesService,
  type ProcedurePackage,
} from "@/services/procedure-packages.service";
import { departmentsService } from "@/services/departments.service";
import { mapProcedurePackagesSortingToApi } from "./procedure-packages.helpers";
import { useProcedureRouteModals } from "./ProcedureRouteModalHost";
import { useAuth } from "@/contexts/AuthContext";
import { confirmAction } from "@/components/ui/confirm-dialog";

type DepartmentOption = {
  id: string;
  name: string;
};

function formatCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 0,
    // GST can land on paise; show them rather than round the total away.
    maximumFractionDigits: 2,
  }).format(n);
}

export function ProcedurePackagesPage({
  /**
   * A screen to open immediately, when the browser is sitting on that screen's
   * own URL. Absent for the list's own URL, which is the common case.
   */
  initialModalRoute,
}: {
  initialModalRoute?: string;
} = {}) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();
  // Each action is shown only to users the server would allow it for, so
  // nobody clicks Edit just to be told "Permission denied".
  const { can } = useAuth();
  const canCreate = can("procedure.packages", "create");
  const canUpdate = can("procedure.packages", "update");
  const canChangeStatus = can("procedure.packages", "status");
  const canDelete = can("procedure.packages", "delete");
  const canBook = can("procedure.workflow", "create");
  // The server lists the header branch's packages plus those offered at every
  // branch (it reads the branch from the request header); a switch reloads.
  const activeBranchId = activeBranch?.id ?? null;

  const [packages, setPackages] = useState<ProcedurePackage[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    active: 0,
    avgPrice: 0,
    topDept: "N/A",
  });
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [reloading, setReloading] = useState(false);
  const [quickViewItem, setQuickViewItem] = useState<ProcedurePackage | null>(
    null,
  );
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [quickViewLoading, setQuickViewLoading] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, departmentFilter, sorting]);

  const loadSummary = useCallback(async () => {
    const data = await procedurePackagesService.getSummary();
    setSummary(data);
    // activeBranchId travels as the request header; listed to reload on switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBranchId]);

  const loadDepartments = useCallback(async () => {
    const response = await departmentsService.getDepartmentOptions();
    setDepartments(
      response.map((department) => ({
        id: department.id,
        name: department.name,
      })),
    );
  }, []);

  const loadPackages = useCallback(
    async (showReloadState = false) => {
      try {
        if (showReloadState) {
          setReloading(true);
        } else {
          setLoading(true);
        }

        const response = await procedurePackagesService.listPackages(
          {
            search: debouncedSearch,
            departmentId:
              departmentFilter === "all" ? undefined : departmentFilter,
          },
          {
            page: currentPage,
            pageSize,
          },
          mapProcedurePackagesSortingToApi(sorting),
        );

        setPackages(response.data);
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
          error instanceof Error ? error.message : "Failed to load packages",
        );
      } finally {
        setLoading(false);
        setReloading(false);
      }
    },
    // activeBranchId travels as the request header; listed to reload on switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      activeBranchId,
      currentPage,
      debouncedSearch,
      departmentFilter,
      pageSize,
      sorting,
    ],
  );

  // Add / view / edit open over this list instead of replacing it;
  // each one is permission-checked against its own route.
  const { openRoute, routeModals } = useProcedureRouteModals({
    initialRoute: initialModalRoute,
    listPath: "/procedure-master/packages",
    onChanged: () => void loadPackages(),
  });

  useEffect(() => {
    void Promise.all([loadSummary(), loadDepartments()]);
  }, [loadDepartments, loadSummary]);

  useEffect(() => {
    void loadPackages();
  }, [loadPackages]);

  const handleQuickView = useCallback(async (packageId: string) => {
    try {
      setIsQuickViewOpen(true);
      setQuickViewLoading(true);
      const detail = await procedurePackagesService.getPackageById(packageId);
      setQuickViewItem(detail);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load package",
      );
      setIsQuickViewOpen(false);
      setQuickViewItem(null);
    } finally {
      setQuickViewLoading(false);
    }
  }, []);

  const handleStatusToggle = useCallback(
    async (pkg: ProcedurePackage) => {
      if (pkg.isActive) {
        const confirmed = await confirmAction({
          title: `Deactivate package ${pkg.name}?`,
          description: "The package can no longer be sold or booked until it is activated again.",
          confirmLabel: "Deactivate",
          destructive: false,
        });
        if (!confirmed) return;
      }
      try {
        const updated = await procedurePackagesService.updatePackageStatus(
          pkg.id,
          { isActive: !pkg.isActive },
        );
        setPackages((current) =>
          current.map((item) => (item.id === pkg.id ? updated : item)),
        );
        setQuickViewItem((current) =>
          current?.id === pkg.id ? updated : current,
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
            : "Failed to update package status",
        );
      }
    },
    [loadSummary],
  );

  const handleDelete = useCallback(
    async (pkg: ProcedurePackage) => {
      const confirmed = await confirmAction({
        title: `Delete package ${pkg.name}?`,
        description: "The package can no longer be sold or booked. This cannot be undone.",
        confirmLabel: "Delete",
      });
      if (!confirmed) return;
      try {
        await procedurePackagesService.deletePackage(pkg.id);
        if (quickViewItem?.id === pkg.id) {
          setQuickViewItem(null);
          setIsQuickViewOpen(false);
        }
        await Promise.all([loadSummary(), loadPackages(true)]);
        toast.success(`${pkg.name} deleted`);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to delete package",
        );
      }
    },
    [loadPackages, loadSummary, quickViewItem?.id],
  );

  const columns: ColumnDef<ProcedurePackage, any>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Package",
        enableSorting: true,
        cell: ({ row }) => {
          const pkg = row.original;
          return (
            <div>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  openRoute(`/procedure-master/packages/${pkg.id}`);
                }}
                className="text-sm text-gray-900 dark:text-white hover:underline"
                style={{ fontWeight: 600 }}
              >
                {pkg.name}
              </button>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                {pkg.code} · {pkg.department}
                {pkg.branchName ? ` · ${pkg.branchName}` : ""}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "procedures",
        header: "Procedures",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.procedures.reduce(
              (sum, procedure) => sum + procedure.count,
              0,
            )}
          </span>
        ),
      },
      {
        id: "labTests",
        header: "Lab Tests",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.labTests.length}
          </span>
        ),
      },
      {
        accessorKey: "packagePrice",
        header: "Package Price",
        enableSorting: true,
        cell: ({ row }) => (
          <span
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {formatCurrency(row.original.packagePrice)}
          </span>
        ),
      },
      {
        // What the patient is actually asked for: package price + room + GST.
        // The services' own total sits under it, struck through, when the
        // package is cheaper than buying them one by one.
        id: "finalPrice",
        header: "Final Price",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex flex-col leading-tight">
            <span
              className="text-sm"
              style={{ fontWeight: 600, color: "var(--brand-primary)" }}
            >
              {formatCurrency(row.original.finalPrice)}
            </span>
            {row.original.individualTotal > row.original.finalPrice ? (
              <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 line-through">
                {formatCurrency(row.original.individualTotal)}
              </span>
            ) : null}
            {row.original.gstPercent > 0 ? (
              <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                incl. {row.original.gstPercent}% GST
              </span>
            ) : null}
          </div>
        ),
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
        enableSorting: false,
        cell: ({ row }) => {
          const pkg = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={() => void handleQuickView(pkg.id)}>
                  <Eye className="w-3.5 h-3.5 mr-2" /> Quick View
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    openRoute(`/procedure-master/packages/${pkg.id}`)
                  }
                >
                  <ExternalLink className="w-3.5 h-3.5 mr-2" /> Full Details
                </DropdownMenuItem>
                {pkg.isActive && canBook ? (
                  <DropdownMenuItem
                    onClick={() =>
                      navigateTo(
                        `/procedures/schedule/new?type=package&id=${pkg.id}`,
                      )
                    }
                  >
                    <CalendarPlus className="w-3.5 h-3.5 mr-2" /> Book
                  </DropdownMenuItem>
                ) : null}
                {canUpdate || canChangeStatus || canDelete ? (
                  <DropdownMenuSeparator />
                ) : null}
                {canUpdate ? (
                  <DropdownMenuItem
                    onClick={() =>
                      openRoute(`/procedure-master/packages/${pkg.id}/edit`)
                    }
                  >
                    <Edit className="w-3.5 h-3.5 mr-2" /> Edit
                  </DropdownMenuItem>
                ) : null}
                {canChangeStatus ? (
                  <DropdownMenuItem
                    onClick={() => void handleStatusToggle(pkg)}
                  >
                    <Zap className="w-3.5 h-3.5 mr-2" />{" "}
                    {pkg.isActive ? "Deactivate" : "Activate"}
                  </DropdownMenuItem>
                ) : null}
                {canDelete ? (
                  <DropdownMenuItem
                    className="text-red-600 dark:text-red-400"
                    onClick={() => void handleDelete(pkg)}
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [
      openRoute,
      handleDelete,
      handleQuickView,
      handleStatusToggle,
      navigateTo,
      canUpdate,
      canChangeStatus,
      canDelete,
      canBook,
    ],
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search package name, code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
        </div>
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
  );

  return (
    <>
      <PageHeader
        title="Procedure Packages"
        breadcrumbs={[
          {
            label: "Procedure Master",
            onClick: () => navigateTo("/procedure-master/rooms"),
          },
          { label: "Packages" },
        ]}
        actions={
          canCreate
            ? [
                {
                  label: "Create Package",
                  icon: Plus,
                  onClick: () => openRoute("/procedure-master/packages/add"),
                  variant: "primary",
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Total Packages" value={summary.total.toString()} />
          <StatCard
            label="Active"
            value={summary.active.toString()}
            color="#10b981"
          />
          <StatCard
            label="Avg Price"
            value={formatCurrency(summary.avgPrice)}
            color="var(--brand-primary)"
          />
          <StatCard label="Top Department" value={summary.topDept} />
        </div>

        <DataTable
          columns={columns}
          data={packages}
          onRowClick={(pkg) => void handleQuickView(pkg.id)}
          loading={loading || reloading}
          loadingText={
            loading ? "Loading packages..." : "Refreshing packages..."
          }
          manualPagination
          manualSorting
          pageCount={totalPages}
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={setPageSize}
          onSortingChange={setSorting}
          mobileCard={(pkg) => (
            <Card className="p-3">
              <div className="mb-2">
                <div className="flex items-center gap-2 mb-1">
                  <Badge
                    variant="outline"
                    className="text-[0.625rem] border-0 px-1.5 py-0"
                    style={{
                      backgroundColor: pkg.isActive
                        ? "rgba(16,185,129,0.12)"
                        : "rgba(107,114,128,0.12)",
                      color: pkg.isActive ? "#10b981" : "#6b7280",
                      fontWeight: 500,
                    }}
                  >
                    {pkg.isActive ? "Active" : "Inactive"}
                  </Badge>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                    {pkg.code}
                  </span>
                </div>
                <p
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 500 }}
                >
                  {pkg.name}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                  {pkg.department}
                </p>
                <div className="flex items-center gap-3 mt-1.5">
                  <span
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {formatCurrency(pkg.finalPrice)}
                  </span>
                  {pkg.individualTotal > pkg.finalPrice ? (
                    <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 line-through">
                      {formatCurrency(pkg.individualTotal)}
                    </span>
                  ) : null}
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                    {pkg.gstPercent > 0
                      ? `incl. ${pkg.gstPercent}% GST`
                      : "package + room"}
                  </span>
                </div>
              </div>
            </Card>
          )}
          emptyState={
            <div className="text-center py-12">
              <Package className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No packages found
              </p>
            </div>
          }
        />
      </div>

      <Sheet
        open={isQuickViewOpen}
        onOpenChange={(open) => {
          setIsQuickViewOpen(open);
          if (!open) {
            setQuickViewItem(null);
            setQuickViewLoading(false);
          }
        }}
      >
        <SheetContent className="w-full sm:max-w-md !gap-0 !p-0 overflow-hidden">
          {(quickViewLoading || !quickViewItem) && (
            <SheetHeader variant="brand">
              <SheetTitle>Package quick view</SheetTitle>
            </SheetHeader>
          )}

          {quickViewLoading || !quickViewItem ? (
            <div className="flex flex-1 items-center justify-center text-sm text-gray-500 dark:text-zinc-400">
              Loading package details...
            </div>
          ) : (
            (() => {
              const pkg = quickViewItem;
              return (
                <div className="flex flex-col h-full overflow-hidden">
                  <SheetHeader variant="brand">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
                          <Package
                            className="w-5 h-5 text-white/90"
                          />
                        </div>
                        <div className="min-w-0">
                          <SheetTitle className="truncate">
                            {pkg.name}
                          </SheetTitle>
                          <SheetDescription>
                            {pkg.code} · {pkg.department}
                          </SheetDescription>
                        </div>
                      </div>
                    </div>
                  </SheetHeader>

                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    <div className="text-center p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                      {/* The headline is the whole bill (package + room + GST),
                          its parts written underneath; the services' own
                          total is struck through — shown, never charged. */}
                      <div className="text-xs text-gray-400 dark:text-zinc-500 line-through">
                        {formatCurrency(pkg.individualTotal)}
                      </div>
                      <div
                        className="text-2xl"
                        style={{
                          fontWeight: 700,
                          color: "var(--brand-primary)",
                        }}
                      >
                        {formatCurrency(pkg.finalPrice)}
                      </div>
                      <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mt-1">
                        {formatCurrency(pkg.packagePrice)} package
                        {pkg.roomCharges > 0
                          ? ` + ${formatCurrency(pkg.roomCharges)} room`
                          : ""}
                        {pkg.gstAmount > 0
                          ? ` + ${formatCurrency(pkg.gstAmount)} GST (${pkg.gstPercent}%)`
                          : ""}
                      </div>
                      {pkg.savings > 0 ? (
                        <div className="text-[0.625rem] font-medium text-emerald-600 dark:text-emerald-400 mt-0.5">
                          You save {formatCurrency(pkg.savings)}
                        </div>
                      ) : null}
                    </div>

                    <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                      <p className="text-xs text-gray-700 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap break-words">
                        {pkg.description}
                      </p>
                    </div>

                    <div className="space-y-2">
                      <h4
                        className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500"
                        style={{ fontWeight: 600 }}
                      >
                        Procedures ({pkg.procedures.length})
                      </h4>
                      <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                        {pkg.procedures.map((procedure) => (
                          <div
                            key={procedure.procedureId}
                            className="flex items-center justify-between px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                          >
                            <span
                              className="text-xs text-gray-900 dark:text-white"
                              style={{ fontWeight: 500 }}
                            >
                              {procedure.name}
                            </span>
                            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                              x{procedure.count}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="text-center p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                        <div
                          className="text-xs text-gray-900 dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {pkg.roomCharges > 0
                            ? formatCurrency(pkg.roomCharges)
                            : "N/A"}
                        </div>
                        <div
                          className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                          style={{ fontWeight: 500 }}
                        >
                          Room Charges
                        </div>
                      </div>
                      <div className="text-center p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                        <div
                          className="text-xs text-gray-900 dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {pkg.validity} days
                        </div>
                        <div
                          className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                          style={{ fontWeight: 500 }}
                        >
                          Validity
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-3">
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 gap-1.5"
                        onClick={() => {
                          setIsQuickViewOpen(false);
                          openRoute(`/procedure-master/packages/${pkg.id}`);
                        }}
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Full Details
                      </Button>
                      {canUpdate ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1 gap-1.5"
                          onClick={() => {
                            setIsQuickViewOpen(false);
                            openRoute(
                              `/procedure-master/packages/${pkg.id}/edit`,
                            );
                          }}
                        >
                          <Edit className="w-3.5 h-3.5" /> Edit
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })()
          )}
        </SheetContent>
      </Sheet>

      {routeModals}
    </>
  );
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
