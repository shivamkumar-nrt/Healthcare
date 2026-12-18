"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  Edit,
  Eye,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { ConfirmDeleteDialog } from "@/components/tenant/dashboard/components/ConfirmDeleteDialog";
import { SimpleImportDialog } from "@/components/tenant/features/imports/SimpleImportDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
} from "@/components/ui/dropdown-menu";
import {
  procedureInventoryService,
  type ProcedureConsumable,
} from "@/services/procedure-inventory.service";
import { useProcedureRouteModals } from "./ProcedureRouteModalHost";

const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  "In Stock": { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  "Low Stock": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  "Out of Stock": { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
  "Near Expiry": { color: "#f97316", bg: "rgba(249,115,22,0.12)" },
  Expired: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
};

function formatCurrency(value: number) {
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function toText(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function ProcedureConsumablesPage({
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
  const canManage =
    !permissionsLoading &&
    hasPermissionSlug(
      permissionSlugs,
      "tenant:procedure.consumables:create",
    );
  const canUpdate = can("procedure.consumables", "update");
  const canDelete = can("procedure.consumables", "delete");
  const canImport = can("procedure.consumables", "import");
  // Export is its own permission; showing it to everyone sent most users
  // straight into "Permission denied".
  const canExport =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:procedure.consumables:export");

  const [rows, setRows] = useState<ProcedureConsumable[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    inStock: 0,
    lowStock: 0,
    outOfStock: 0,
    nearExpiry: 0,
    inventoryValue: 0,
  });
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [pendingDelete, setPendingDelete] =
    useState<ProcedureConsumable | null>(null);

  const confirmDelete = async (row: ProcedureConsumable) => {
    try {
      await procedureInventoryService.deleteConsumable(row.id);
      toast.success("Consumable deleted");
      await loadData();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete consumable",
      );
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [categoryFilter, debouncedSearch, sorting, statusFilter]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [listResponse, summaryResponse] = await Promise.all([
        procedureInventoryService.listConsumables({
          search: debouncedSearch,
          status: statusFilter,
          category: categoryFilter,
          page: currentPage,
          limit: pageSize,
          sortBy: sorting[0]
            ? `${sorting[0].id}:${sorting[0].desc ? "DESC" : "ASC"}`
            : "createdAt:DESC",
        }),
        procedureInventoryService.getConsumableSummary(),
      ]);
      setRows(listResponse.data);
      setSummary(summaryResponse);
      setTotalRows(listResponse.meta.totalItems ?? listResponse.data.length);
      setTotalPages(listResponse.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load consumables",
      );
    } finally {
      setLoading(false);
    }
  }, [
    categoryFilter,
    currentPage,
    debouncedSearch,
    pageSize,
    sorting,
    statusFilter,
  ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Add / view / edit open over this list instead of replacing it;
  // each one is permission-checked against its own route.
  const { openRoute, routeModals } = useProcedureRouteModals({
    initialRoute: initialModalRoute,
    listPath: "/procedure-master/consumables",
    onChanged: () => void loadData(),
  });

  const columns: ColumnDef<ProcedureConsumable>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Consumable",
        cell: ({ row }) => (
          <div>
            <button
              onClick={() =>
                openRoute(`/procedure-master/consumables/${row.original.id}`)
              }
              className="text-sm text-gray-900 dark:text-white hover:underline"
              style={{ fontWeight: 600 }}
            >
              {row.original.name}
            </button>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.code} · {row.original.category}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "stockQty",
        header: "Stock",
        cell: ({ row }) => (
          <div>
            <div className="text-sm text-gray-900 dark:text-white">
              {row.original.stockQty}
            </div>
            <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
              Available: {row.original.availableQty}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "unit",
        header: "Unit",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.unit}
          </span>
        ),
      },
      {
        accessorKey: "issuePrice",
        header: "Issue Price",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {formatCurrency(row.original.issuePrice)}
          </span>
        ),
      },
      {
        accessorKey: "supplierName",
        header: "Supplier",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {toText(row.original.supplierName) || "—"}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const style =
            STATUS_COLORS[row.original.status] ?? STATUS_COLORS["In Stock"];
          return (
            <Badge
              variant="outline"
              className="text-[0.625rem] border-0 px-2"
              style={{
                backgroundColor: style.bg,
                color: style.color,
                fontWeight: 500,
              }}
            >
              {row.original.status}
            </Badge>
          );
        },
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
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                onClick={() =>
                  openRoute(`/procedure-master/consumables/${row.original.id}`)
                }
              >
                <Eye className="w-3.5 h-3.5 mr-2" /> View
              </DropdownMenuItem>
              {canUpdate && (
                <DropdownMenuItem
                  onClick={() =>
                    navigateTo(
                      `/procedure-master/consumables/${row.original.id}/edit`,
                    )
                  }
                >
                  <Edit className="w-3.5 h-3.5 mr-2" /> Edit
                </DropdownMenuItem>
              )}
              {canDelete && (
                <>
                  <DropdownMenuItem
                    onClick={() => setPendingDelete(row.original)}
                    className="text-red-600 focus:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [openRoute, canUpdate, canDelete, navigateTo],
  );

  return (
    <>
      <PageHeader
        title="Consumables"
        breadcrumbs={[
          {
            label: "Procedure Master",
            onClick: () => navigateTo("/procedure-master/rooms"),
          },
          { label: "Consumables" },
        ]}
        actions={[
          ...(canExport
            ? [
                {
                  label: "Export",
                  icon: Download,
                  onClick: () => void procedureInventoryService.exportConsumables(),
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(canImport
            ? [
                {
                  label: "Import",
                  icon: Upload,
                  onClick: () => setIsImportDialogOpen(true),
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(canManage
            ? [
                {
                  label: "Add Consumable",
                  icon: Plus,
                  onClick: () => openRoute("/procedure-master/consumables/add"),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search consumables..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="h-9 text-sm w-full md:w-[180px]">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  <SelectItem value="Consumable">Consumable</SelectItem>
                  <SelectItem value="Disposable">Disposable</SelectItem>
                  <SelectItem value="Implant">Implant</SelectItem>
                  <SelectItem value="Suture">Suture</SelectItem>
                  <SelectItem value="Medicine">Medicine</SelectItem>
                  <SelectItem value="Anesthesia">Anesthesia</SelectItem>
                </SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-9 text-sm w-full md:w-[180px]">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="In Stock">In Stock</SelectItem>
                  <SelectItem value="Low Stock">Low Stock</SelectItem>
                  <SelectItem value="Out of Stock">Out of Stock</SelectItem>
                  <SelectItem value="Near Expiry">Near Expiry</SelectItem>
                  <SelectItem value="Expired">Expired</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </Card>
        }
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          {[
            { label: "Total", value: summary.total, color: "var(--brand-primary)" },
            { label: "In Stock", value: summary.inStock, color: "#10b981" },
            { label: "Low Stock", value: summary.lowStock, color: "#f59e0b" },
            {
              label: "Out of Stock",
              value: summary.outOfStock,
              color: "#ef4444",
            },
            {
              label: "Near Expiry",
              value: summary.nearExpiry,
              color: "#f97316",
            },
            {
              label: "Value",
              value: formatCurrency(summary.inventoryValue),
              color: "#8b5cf6",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5"
            >
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                {item.label}
              </div>
              <div
                className="text-2xl text-gray-900 dark:text-white"
                style={{ fontWeight: 700, color: item.color }}
              >
                {item.value}
              </div>
            </div>
          ))}
        </div>

        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          loadingText="Refreshing consumables..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
        />
      </div>

      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        title="Delete Consumable"
        description={
          pendingDelete
            ? `Are you sure you want to delete "${pendingDelete.name}"? This action cannot be undone.`
            : "Are you sure you want to delete this consumable?"
        }
        onClose={() => setPendingDelete(null)}
        onConfirm={() =>
          pendingDelete ? confirmDelete(pendingDelete) : undefined
        }
      />

      <SimpleImportDialog
        open={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
        title="Import Consumables"
        description="Upload procedure consumable master data from a CSV or XLSX file."
        importLabel="Import consumables"
        onDownloadTemplate={(format) =>
          procedureInventoryService.downloadConsumableImportTemplate(format)
        }
        onImport={(file) => procedureInventoryService.importConsumables(file)}
        onImported={() => void loadData()}
      />

      {routeModals}
    </>
  );
}
