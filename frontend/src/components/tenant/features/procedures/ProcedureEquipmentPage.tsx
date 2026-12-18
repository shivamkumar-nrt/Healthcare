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
  Wrench,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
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
import { procedureInventoryService, type ProcedureEquipment } from "@/services/procedure-inventory.service";
import { useProcedureRouteModals } from "./ProcedureRouteModalHost";
import { confirmAction } from "@/components/ui/confirm-dialog";

function toText(value: unknown) {
  return typeof value === "string" ? value : "";
}

const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  Available: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  "In Use": { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  "Under Maintenance": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Retired: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
};

export function ProcedureEquipmentPage({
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
      "tenant:procedure.equipment:create",
    );
  const canUpdate = can("procedure.equipment", "update");
  const canDelete = can("procedure.equipment", "delete");
  const canImport = can("procedure.equipment", "import");
  // Export is its own permission; showing it to everyone sent most users
  // straight into "Permission denied".
  const canExport =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:procedure.equipment:export");

  const [rows, setRows] = useState<ProcedureEquipment[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    available: 0,
    inUse: 0,
    underMaintenance: 0,
    retired: 0,
  });
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, sorting, statusFilter]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [listResponse, summaryResponse] = await Promise.all([
        procedureInventoryService.listEquipment({
          search: debouncedSearch,
          status: statusFilter,
          page: currentPage,
          limit: pageSize,
          sortBy: sorting[0]
            ? `${sorting[0].id}:${sorting[0].desc ? "DESC" : "ASC"}`
            : "createdAt:DESC",
        }),
        procedureInventoryService.getEquipmentSummary(),
      ]);
      setRows(listResponse.data);
      setSummary(summaryResponse);
      setTotalRows(listResponse.meta.totalItems ?? listResponse.data.length);
      setTotalPages(listResponse.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load equipment",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, pageSize, sorting, statusFilter]);

  // Add / view / edit open over this list instead of replacing it;
  // each one is permission-checked against its own route.
  const { openRoute, routeModals } = useProcedureRouteModals({
    initialRoute: initialModalRoute,
    listPath: "/procedure-master/equipment",
    onChanged: () => void loadData(),
  });

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const columns: ColumnDef<ProcedureEquipment>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Equipment",
        cell: ({ row }) => (
          <div>
            <button
              onClick={() =>
                openRoute(`/procedure-master/equipment/${row.original.id}`)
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
        accessorKey: "departmentName",
        header: "Department",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {toText(row.original.departmentName) || "—"}
          </span>
        ),
      },
      {
        accessorKey: "branchName",
        header: "Branch",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {toText(row.original.branchName) || "—"}
          </span>
        ),
      },
      {
        accessorKey: "locationLabel",
        header: "Location",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {toText(row.original.locationLabel) || "—"}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const style =
            STATUS_COLORS[row.original.status] ?? STATUS_COLORS.Available;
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
                onClick={() => openRoute(`/procedure-master/equipment/${row.original.id}`)}
              >
                <Eye className="w-3.5 h-3.5 mr-2" /> View
              </DropdownMenuItem>
              {canUpdate && (
                <>
                  <DropdownMenuItem
                    onClick={() =>
                      openRoute(`/procedure-master/equipment/${row.original.id}/edit`)
                    }
                  >
                    <Edit className="w-3.5 h-3.5 mr-2" /> Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={async () => {
                      try {
                        await procedureInventoryService.updateEquipmentStatus(
                          row.original.id,
                          { status: "Under Maintenance" },
                        );
                        toast.success("Equipment moved to maintenance");
                        await loadData();
                      } catch (error) {
                        toast.error(
                          error instanceof Error
                            ? error.message
                            : "Failed to update equipment",
                        );
                      }
                    }}
                  >
                    <Wrench className="w-3.5 h-3.5 mr-2" /> Maintenance
                  </DropdownMenuItem>
                </>
              )}
              {canDelete && (
                <>
                  <DropdownMenuItem
                    onClick={async () => {
                      const confirmed = await confirmAction({
                        title: `Retire ${row.original.name}?`,
                        description: "The equipment is taken out of use and can no longer be assigned to rooms. This cannot be undone.",
                        confirmLabel: "Retire",
                      });
                      if (!confirmed) return;
                      try {
                        await procedureInventoryService.deleteEquipment(
                          row.original.id,
                        );
                        toast.success("Equipment retired");
                        await loadData();
                      } catch (error) {
                        toast.error(
                          error instanceof Error
                            ? error.message
                            : "Failed to retire equipment",
                        );
                      }
                    }}
                    className="text-red-600 focus:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-2" /> Retire
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [openRoute, canUpdate, canDelete, loadData],
  );

  return (
    <>
      <PageHeader
        title="Equipment"
        breadcrumbs={[
          { label: "Procedure Master", onClick: () => navigateTo("/procedure-master/rooms") },
          { label: "Equipment" },
        ]}
        actions={[
          ...(canExport
            ? [
                {
                  label: "Export",
                  icon: Download,
                  onClick: () => void procedureInventoryService.exportEquipment(),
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
                  label: "Add Equipment",
                  icon: Plus,
                  onClick: () => openRoute("/procedure-master/equipment/add"),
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
                  placeholder="Search equipment..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-9 text-sm w-full md:w-[180px]">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="Available">Available</SelectItem>
                  <SelectItem value="In Use">In Use</SelectItem>
                  <SelectItem value="Under Maintenance">
                    Under Maintenance
                  </SelectItem>
                  <SelectItem value="Retired">Retired</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </Card>
        }
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { label: "Total", value: summary.total, color: "var(--brand-primary)" },
            { label: "Available", value: summary.available, color: "#10b981" },
            { label: "In Use", value: summary.inUse, color: "var(--brand-primary)" },
            {
              label: "Maintenance",
              value: summary.underMaintenance,
              color: "#f59e0b",
            },
            { label: "Retired", value: summary.retired, color: "#6b7280" },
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
          loadingText="Refreshing equipment..."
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

      <SimpleImportDialog
        open={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
        title="Import Equipment"
        description="Upload procedure equipment master data from a CSV or XLSX file."
        importLabel="Import equipment"
        onDownloadTemplate={(format) =>
          procedureInventoryService.downloadEquipmentImportTemplate(format)
        }
        onImport={(file) => procedureInventoryService.importEquipment(file)}
        onImported={() => void loadData()}
      />

      {routeModals}
    </>
  );
}
