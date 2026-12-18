"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  ClipboardCheck,
  Edit,
  Eye,
  MoreHorizontal,
  Plus,
  Search,
  Send,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  procedureInventoryService,
  type ProcedureInventoryPurchaseOrder,
} from "@/services/procedure-inventory.service";
import { ProcedurePurchaseOrderReceiveDialog } from "./ProcedurePurchaseOrderReceiveDialog";
import {
  canCancelProcedurePurchaseOrder,
  canPlaceProcedurePurchaseOrder,
  canReceiveProcedurePurchaseOrder,
} from "./procedure-purchase-orders.helpers";
import { useProcedureRouteModals } from "./ProcedureRouteModalHost";

const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  Draft: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  Ordered: { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  "Partially Received": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Received: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Cancelled: { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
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

export function ProcedurePurchaseOrdersPage({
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
      "tenant:procedure.purchase-orders:create",
    );
  const canUpdate = can("procedure.purchase-orders", "update");
  const canChangeStatus = can("procedure.purchase-orders", "status");
  const canReceive = can("procedure.purchase-orders", "receive");

  const [rows, setRows] = useState<ProcedureInventoryPurchaseOrder[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [receiveOrder, setReceiveOrder] =
    useState<ProcedureInventoryPurchaseOrder | null>(null);
  const [receiveDialogOpen, setReceiveDialogOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const response = await procedureInventoryService.listPurchaseOrders({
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
        error instanceof Error ? error.message : "Failed to load purchase orders",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, pageSize, sorting, statusFilter]);

  // Add / view / edit open over this list instead of replacing it;
  // each one is permission-checked against its own route.
  const { openRoute, routeModals } = useProcedureRouteModals({
    initialRoute: initialModalRoute,
    listPath: "/procedure-master/purchase-orders",
    onChanged: () => void load(),
  });

  useEffect(() => {
    void load();
  }, [load]);

  const handleStatusChange = useCallback(
    async (
      purchaseOrder: ProcedureInventoryPurchaseOrder,
      status: ProcedureInventoryPurchaseOrder["status"],
      successMessage: string,
    ) => {
      try {
        const updated = await procedureInventoryService.updatePurchaseOrderStatus(
          purchaseOrder.id,
          { status },
        );
        toast.success(successMessage.replace("{code}", updated.code));
        await load();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to update purchase order status",
        );
      }
    },
    [load],
  );

  const openReceiveDialog = useCallback(
    (purchaseOrder: ProcedureInventoryPurchaseOrder) => {
      setReceiveOrder(purchaseOrder);
      setReceiveDialogOpen(true);
    },
    [],
  );

  const columns: ColumnDef<ProcedureInventoryPurchaseOrder>[] = useMemo(
    () => [
      { accessorKey: "code", header: "Code" },
      { accessorKey: "supplierName", header: "Supplier" },
      { accessorKey: "orderDate", header: "Order Date" },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const style = STATUS_COLORS[row.original.status] ?? STATUS_COLORS.Draft;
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
        accessorKey: "totalAmount",
        header: "Total",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {formatCurrency(row.original.totalAmount)}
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
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                onClick={() =>
                  openRoute(`/procedure-master/purchase-orders/${row.original.id}`)
                }
              >
                <Eye className="w-3.5 h-3.5 mr-2" /> View
              </DropdownMenuItem>
              {canUpdate && canPlaceProcedurePurchaseOrder(row.original.status) ? (
                <DropdownMenuItem
                  onClick={() =>
                    openRoute(`/procedure-master/purchase-orders/${row.original.id}/edit`)
                  }
                >
                  <Edit className="w-3.5 h-3.5 mr-2" /> Edit
                </DropdownMenuItem>
              ) : null}
              {canChangeStatus &&
              canPlaceProcedurePurchaseOrder(row.original.status) ? (
                <DropdownMenuItem
                  onClick={() =>
                    void handleStatusChange(
                      row.original,
                      "Ordered",
                      'Purchase order "{code}" placed',
                    )
                  }
                >
                  <Send className="w-3.5 h-3.5 mr-2" /> Place Order
                </DropdownMenuItem>
              ) : null}
              {canReceive && canReceiveProcedurePurchaseOrder(row.original.status) ? (
                <DropdownMenuItem onClick={() => openReceiveDialog(row.original)}>
                  <ClipboardCheck className="w-3.5 h-3.5 mr-2" /> Receive
                </DropdownMenuItem>
              ) : null}
              {canChangeStatus &&
              canCancelProcedurePurchaseOrder(row.original.status) ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={async () => {
                      const confirmed = await confirmAction({
                        title: `Cancel purchase order ${row.original.code}?`,
                        description:
                          "The order is cancelled and cannot be received afterwards. This cannot be undone.",
                        confirmLabel: "Cancel Order",
                        cancelLabel: "Keep Order",
                      });
                      if (!confirmed) return;
                      void handleStatusChange(
                        row.original,
                        "Cancelled",
                        'Purchase order "{code}" cancelled',
                      );
                    }}
                    className="text-red-600 focus:text-red-600"
                  >
                    <Ban className="w-3.5 h-3.5 mr-2" /> Cancel
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [
      openRoute,
      canUpdate,
      canChangeStatus,
      canReceive,
      handleStatusChange,
      openReceiveDialog,
    ],
  );

  return (
    <>
      <PageHeader
        title="Purchase Orders"
        breadcrumbs={[
          { label: "Procedure Master", onClick: () => navigateTo("/procedure-master/rooms") },
          { label: "Purchase Orders" },
        ]}
        actions={
          canManage
            ? [
                {
                  label: "Create PO",
                  icon: Plus,
                  onClick: () => openRoute("/procedure-master/purchase-orders/add"),
                  variant: "primary" as const,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search purchase orders..."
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
                  <SelectItem value="Draft">Draft</SelectItem>
                  <SelectItem value="Ordered">Ordered</SelectItem>
                  <SelectItem value="Partially Received">Partially Received</SelectItem>
                  <SelectItem value="Received">Received</SelectItem>
                  <SelectItem value="Cancelled">Cancelled</SelectItem>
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
          loadingText="Refreshing purchase orders..."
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
      <ProcedurePurchaseOrderReceiveDialog
        order={receiveOrder}
        open={receiveDialogOpen}
        onOpenChange={setReceiveDialogOpen}
        onReceived={() => {
          void load();
        }}
      />

      {routeModals}
    </>
  );
}
