"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  Edit,
  Eye,
  MoreHorizontal,
  Plus,
  Power,
  Search,
  Trash2,
  Truck,
  Upload,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { ConfirmDeleteDialog } from "@/components/tenant/dashboard/components/ConfirmDeleteDialog";
import { SimpleImportDialog } from "@/components/tenant/features/imports/SimpleImportDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
} from "@/components/ui/dropdown-menu";
import { procedureInventoryService, type ProcedureInventorySupplier } from "@/services/procedure-inventory.service";
import { useProcedureRouteModals } from "./ProcedureRouteModalHost";

const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  Active: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Inactive: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
};

function toText(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function ProcedureInventorySuppliersPage({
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
      "tenant:procedure.suppliers:create",
    );
  const canUpdate = can("procedure.suppliers", "update");
  const canDelete = can("procedure.suppliers", "delete");
  const canImport = can("procedure.suppliers", "import");
  const canExport = can("procedure.suppliers", "export");

  const [rows, setRows] = useState<ProcedureInventorySupplier[]>([]);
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

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const response = await procedureInventoryService.listSuppliers({
        search: debouncedSearch,
        status: statusFilter,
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
        error instanceof Error ? error.message : "Failed to load suppliers",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, pageSize, sorting, statusFilter]);

  // Add / view / edit open over this list instead of replacing it;
  // each one is permission-checked against its own route.
  const { openRoute, routeModals } = useProcedureRouteModals({
    initialRoute: initialModalRoute,
    listPath: "/procedure-master/suppliers",
    onChanged: () => void load(),
  });

  useEffect(() => {
    void load();
  }, [load]);

  const [pendingDelete, setPendingDelete] =
    useState<ProcedureInventorySupplier | null>(null);

  const confirmDelete = async (supplier: ProcedureInventorySupplier) => {
    try {
      await procedureInventoryService.deleteSupplier(supplier.id);
      toast.success("Supplier deleted");
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete supplier",
      );
    }
  };

  // The update API replaces the whole record, so the row is sent back as it
  // is with only the status flipped.
  const toggleActive = useCallback(
    async (supplier: ProcedureInventorySupplier) => {
      const nextActive = supplier.status === "Inactive";
      const confirmed = await confirmAction({
        title: `Mark supplier "${supplier.name}" ${nextActive ? "active" : "inactive"}?`,
        description: nextActive
          ? "The supplier becomes available for new purchase orders again."
          : "The supplier can no longer be chosen on new purchase orders.",
        confirmLabel: nextActive ? "Mark Active" : "Mark Inactive",
      });
      if (!confirmed) return;
      try {
        await procedureInventoryService.updateSupplier(supplier.id, {
          code: supplier.code,
          name: supplier.name,
          contactPerson: toText(supplier.contactPerson),
          phone: toText(supplier.phone),
          email: toText(supplier.email),
          address: toText(supplier.address),
          gstin: toText(supplier.gstin),
          licenseNumber: toText(supplier.licenseNumber),
          paymentTerms: toText(supplier.paymentTerms),
          status: nextActive ? "Active" : "Inactive",
          isActive: nextActive,
        });
        toast.success(
          `Supplier "${supplier.name}" marked ${nextActive ? "active" : "inactive"}`,
        );
        await load();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to update supplier",
        );
      }
    },
    [load],
  );

  const columns: ColumnDef<ProcedureInventorySupplier>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Supplier",
        cell: ({ row }) => (
          <div>
            <button
              onClick={() =>
                openRoute(`/procedure-master/suppliers/${row.original.id}`)
              }
              className="text-sm text-gray-900 dark:text-white hover:underline"
              style={{ fontWeight: 600 }}
            >
              {row.original.name}
            </button>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.code}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "contactPerson",
        header: "Contact",
        cell: ({ row }) => (
          <div className="text-xs text-gray-600 dark:text-zinc-300">
            <div>{toText(row.original.contactPerson) || "—"}</div>
            <div>{toText(row.original.phone) || "—"}</div>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const style = STATUS_COLORS[row.original.status] ?? STATUS_COLORS.Active;
          return (
            <span
              className="inline-flex items-center rounded-full px-2 py-0.5 text-[0.625rem]"
              style={{
                backgroundColor: style.bg,
                color: style.color,
                fontWeight: 500,
              }}
            >
              {row.original.status}
            </span>
          );
        },
      },
      {
        accessorKey: "totalOrders",
        header: "Orders",
        cell: ({ row }) => <span>{row.original.totalOrders}</span>,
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
                onClick={() => openRoute(`/procedure-master/suppliers/${row.original.id}`)}
              >
                <Eye className="w-3.5 h-3.5 mr-2" /> View
              </DropdownMenuItem>
              {canUpdate && (
                <DropdownMenuItem
                  onClick={() =>
                    openRoute(`/procedure-master/suppliers/${row.original.id}/edit`)
                  }
                >
                  <Edit className="w-3.5 h-3.5 mr-2" /> Edit
                </DropdownMenuItem>
              )}
              {canUpdate && (
                <DropdownMenuItem
                  onClick={() => void toggleActive(row.original)}
                >
                  <Power className="w-3.5 h-3.5 mr-2" />
                  {row.original.status === "Inactive"
                    ? "Mark Active"
                    : "Mark Inactive"}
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
    [openRoute, canUpdate, canDelete, toggleActive],
  );

  return (
    <>
      <PageHeader
        title="Suppliers"
        breadcrumbs={[
          { label: "Procedure Master", onClick: () => navigateTo("/procedure-master/rooms") },
          { label: "Suppliers" },
        ]}
        actions={[
          ...(canExport
            ? [
                {
                  label: "Export",
                  icon: Download,
                  onClick: () => void procedureInventoryService.exportSuppliers(),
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
                  label: "Add Supplier",
                  icon: Plus,
                  onClick: () => openRoute("/procedure-master/suppliers/add"),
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
                  placeholder="Search suppliers..."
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
                  <SelectItem value="Active">Active</SelectItem>
                  <SelectItem value="Inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </Card>
        }
      />

      <div className="px-4 pt-4 pb-6">
        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          loadingText="Refreshing suppliers..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          emptyState={
            <div className="text-center py-12">
              <Truck className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No suppliers found
              </p>
            </div>
          }
        />
      </div>

      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        title="Delete Supplier"
        description={
          pendingDelete
            ? `Are you sure you want to delete "${pendingDelete.name}"? This action cannot be undone.`
            : "Are you sure you want to delete this supplier?"
        }
        onClose={() => setPendingDelete(null)}
        onConfirm={() =>
          pendingDelete ? confirmDelete(pendingDelete) : undefined
        }
      />

      <SimpleImportDialog
        open={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
        title="Import Suppliers"
        description="Upload procedure supplier master data from a CSV or XLSX file."
        importLabel="Import suppliers"
        onDownloadTemplate={(format) =>
          procedureInventoryService.downloadSupplierImportTemplate(format)
        }
        onImport={(file) => procedureInventoryService.importSuppliers(file)}
        onImported={() => void load()}
      />

      {routeModals}
    </>
  );
}
