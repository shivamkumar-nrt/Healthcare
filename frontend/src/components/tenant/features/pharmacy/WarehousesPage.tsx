"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  CheckCircle,
  Edit,
  ExternalLink,
  Eye,
  Mail,
  MoreHorizontal,
  Package,
  Phone,
  Plus,
  Search,
  Trash2,
  User,
  Warehouse,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import {
  pharmacyService,
  type PharmacyWarehouse,
} from "@/services/pharmacy.service";

const emptyValue = "-";

type PageAction = {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  variant: "outline" | "primary";
};

/** `onBrandBand`: white chips for the brand sheet header. */
function statusBadge(
  item: Pick<PharmacyWarehouse, "isActive" | "isDefault">,
  onBrandBand = false,
) {
  return (
    <div className="flex flex-wrap gap-1.5">
      <Badge
        variant="outline"
        className={`border-0 px-2 text-[0.6875rem] ${
          onBrandBand ? SHEET_BRAND_HEADER_CHIP_CLASS : ""
        }`}
        style={{
          backgroundColor: onBrandBand
            ? undefined
            : item.isActive
              ? "rgba(16,185,129,0.12)"
              : "rgba(107,114,128,0.12)",
          color: item.isActive ? "#10b981" : "#6b7280",
          fontWeight: 500,
        }}
      >
        {item.isActive ? "Active" : "Inactive"}
      </Badge>
      {item.isDefault ? (
        <Badge
          variant="outline"
          className={`border-0 px-2 text-[0.6875rem] ${
            onBrandBand ? SHEET_BRAND_HEADER_CHIP_CLASS : ""
          }`}
          style={{
            backgroundColor: onBrandBand
              ? undefined
              : "color-mix(in srgb, var(--brand-primary) 12%, transparent)",
            color: "var(--brand-primary)",
            fontWeight: 500,
          }}
        >
          Default
        </Badge>
      ) : null}
    </div>
  );
}

function detailItem(
  icon: LucideIcon,
  label: string,
  value: string | number | null | undefined,
) {
  const Icon = icon;
  return (
    <div className="flex items-start gap-2.5 rounded-lg bg-gray-50 p-2.5 dark:bg-zinc-900">
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gray-400" />
      <div className="min-w-0">
        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{label}</p>
        <p className="break-words text-xs text-gray-900 [overflow-wrap:anywhere] dark:text-white">
          {value || emptyValue}
        </p>
      </div>
    </div>
  );
}

function statTile(label: string, value: string | number, color?: string) {
  return (
    <div className="rounded-lg border border-gray-100 bg-gray-50 p-2.5 text-center dark:border-zinc-800 dark:bg-zinc-900">
      <div
        className="text-base text-gray-900 dark:text-white"
        style={{ color, fontWeight: 600 }}
      >
        {value}
      </div>
      <div className="text-[0.625rem] font-medium uppercase tracking-wider text-gray-500 dark:text-zinc-400">
        {label}
      </div>
    </div>
  );
}

function warehouseSearchText(warehouse: PharmacyWarehouse) {
  return [
    warehouse.name,
    warehouse.code,
    warehouse.contactPerson,
    warehouse.phone,
    warehouse.email,
    warehouse.managerName,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function toWarehousePayload(warehouse: PharmacyWarehouse, isActive: boolean) {
  return {
    name: warehouse.name,
    code: warehouse.code || undefined,
    description: warehouse.description || undefined,
    contactPerson: warehouse.contactPerson || undefined,
    phone: warehouse.phone || undefined,
    email: warehouse.email || undefined,
    managerName: warehouse.managerName || undefined,
    managerEmail: warehouse.managerEmail || undefined,
    managerPhone: warehouse.managerPhone || undefined,
    isActive,
    isDefault: warehouse.isDefault,
  };
}

export function WarehousesPage() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canManage = can("pharmacy", "multi-location");
  const [items, setItems] = useState<PharmacyWarehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [quickViewWarehouse, setQuickViewWarehouse] =
    useState<PharmacyWarehouse | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState<PharmacyWarehouse | null>(
    null,
  );
  const [isStatusDialogOpen, setIsStatusDialogOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setItems(await pharmacyService.listWarehouses(true));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load warehouses",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredItems = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLowerCase();
    return items.filter((warehouse) => {
      const matchesSearch =
        !normalizedSearch ||
        warehouseSearchText(warehouse).includes(normalizedSearch);
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "active" && warehouse.isActive) ||
        (statusFilter === "inactive" && !warehouse.isActive);
      return matchesSearch && matchesStatus;
    });
  }, [items, searchQuery, statusFilter]);

  const handleQuickView = useCallback((warehouse: PharmacyWarehouse) => {
    setQuickViewWarehouse(warehouse);
    setIsQuickViewOpen(true);
  }, []);

  const handleViewFull = useCallback(
    (id: string) => {
      setIsQuickViewOpen(false);
      navigateTo(`/pharmacy/warehouses/${id}`);
    },
    [navigateTo],
  );

  const handleEdit = useCallback(
    (id: string) => {
      setIsQuickViewOpen(false);
      navigateTo(`/pharmacy/warehouses/${id}/edit`);
    },
    [navigateTo],
  );

  const updateWarehouseStatus = useCallback(
    async (warehouse: PharmacyWarehouse, isActive: boolean) => {
      try {
        const updated = await pharmacyService.updateWarehouse(
          warehouse.id,
          toWarehousePayload(warehouse, isActive),
        );
        setItems((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
        setQuickViewWarehouse((current) =>
          current?.id === updated.id ? updated : current,
        );
        toast.success(
          `"${updated.name}" ${isActive ? "activated" : "deactivated"}`,
        );
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to update warehouse status",
        );
      }
    },
    [],
  );

  const requestStatusChange = useCallback(
    (warehouse: PharmacyWarehouse) => {
      if (!warehouse.isActive) {
        void updateWarehouseStatus(warehouse, true);
        return;
      }
      setStatusTarget(warehouse);
      setIsStatusDialogOpen(true);
    },
    [updateWarehouseStatus],
  );

  const confirmStatusChange = async () => {
    if (statusTarget) {
      await updateWarehouseStatus(statusTarget, false);
    }
    setIsStatusDialogOpen(false);
    setStatusTarget(null);
  };

  const columns: ColumnDef<PharmacyWarehouse>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Warehouse",
        cell: ({ row }) => {
          const warehouse = row.original;
          return (
            <div className="min-w-0">
              <button
                className="text-left text-sm font-medium text-gray-900 hover:underline dark:text-white"
                onClick={(event) => {
                  event.stopPropagation();
                  handleViewFull(warehouse.id);
                }}
              >
                {warehouse.name}
              </button>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                {warehouse.code || emptyValue}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "branchName",
        header: "Branch",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.branchName ?? "Central"}
          </span>
        ),
      },
      {
        accessorKey: "contactPerson",
        header: "Contact",
        cell: ({ row }) => (
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.contactPerson || emptyValue}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.phone || row.original.email || emptyValue}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "managerName",
        header: "Manager",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-700 dark:text-zinc-300">
              {row.original.managerName || emptyValue}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.managerPhone ||
                row.original.managerEmail ||
                emptyValue}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "totalStockQty",
        header: "Stock",
        cell: ({ row }) => (
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.totalStockQty}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.stockItemCount} items
            </p>
          </div>
        ),
      },
      {
        accessorKey: "isActive",
        header: "Status",
        cell: ({ row }) => statusBadge(row.original),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const warehouse = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => handleQuickView(warehouse)}>
                  <Eye className="mr-2 h-3.5 w-3.5" /> Quick View
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleViewFull(warehouse.id)}>
                  <ExternalLink className="mr-2 h-3.5 w-3.5" /> Full Details
                </DropdownMenuItem>
                {canManage && (
                  <>
                    <DropdownMenuItem onClick={() => handleEdit(warehouse.id)}>
                      <Edit className="mr-2 h-3.5 w-3.5" /> Edit
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => requestStatusChange(warehouse)}
                      className={
                        warehouse.isActive
                          ? "text-red-600 focus:text-red-600"
                          : undefined
                      }
                    >
                      {warehouse.isActive ? (
                        <>
                          <Trash2 className="mr-2 h-3.5 w-3.5" /> Deactivate
                        </>
                      ) : (
                        <>
                          <CheckCircle className="mr-2 h-3.5 w-3.5" /> Activate
                        </>
                      )}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canManage, handleEdit, handleQuickView, handleViewFull, requestStatusChange],
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col gap-3 md:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            placeholder="Search warehouses, contacts, managers..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="h-9 pl-9 text-sm"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 w-full text-sm md:w-[150px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  const pageActions: PageAction[] = canManage
    ? [
        {
          label: "Add Warehouse",
          icon: Plus,
          onClick: () => navigateTo("/pharmacy/warehouses/create"),
          variant: "primary",
        },
      ]
    : [];

  return (
    <>
      <PageHeader
        title={activeTab.label || "Warehouses"}
        breadcrumbs={[{ label: "Pharmacy" }, { label: "Warehouses" }]}
        actions={pageActions}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4">
        <DataTable
          columns={columns}
          data={filteredItems}
          loading={loading}
          loadingText="Refreshing warehouses..."
          onRowClick={handleQuickView}
          getRowId={(row) => row.id}
          mobileCard={(warehouse) => (
            <Card
              className="cursor-pointer p-3 transition-colors hover:bg-gray-50 dark:hover:bg-zinc-900/50"
              onClick={() => handleQuickView(warehouse)}
            >
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <div
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded"
                    style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" }}
                  >
                    <Warehouse className="h-4 w-4 text-[var(--brand-primary)]" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-gray-900 dark:text-white">
                      {warehouse.name}
                    </p>
                    <p className="truncate text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                      {warehouse.contactPerson || emptyValue} -{" "}
                      {warehouse.phone || warehouse.email || emptyValue}
                    </p>
                  </div>
                </div>
                {statusBadge(warehouse)}
              </div>
              <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                <span>{warehouse.totalStockQty} stock</span>
                <span>{warehouse.stockItemCount} items</span>
                <span className="text-gray-400 dark:text-zinc-500">
                  {warehouse.code || emptyValue}
                </span>
              </div>
            </Card>
          )}
          emptyState={
            <div className="py-12 text-center">
              <Warehouse className="mx-auto mb-3 h-10 w-10 text-gray-300 dark:text-zinc-600" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No warehouses found
              </p>
              <p className="mt-1 text-xs text-gray-400 dark:text-zinc-500">
                Try adjusting your search or filters
              </p>
            </div>
          }
        />
      </div>

      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full overflow-hidden !gap-0 !p-0 sm:max-w-md">
          {!quickViewWarehouse && (
            <SheetHeader variant="brand">
              <SheetTitle>Warehouse quick view</SheetTitle>
            </SheetHeader>
          )}

          {quickViewWarehouse ? (
            <div className="flex h-full flex-col overflow-hidden">
              <SheetHeader variant="brand">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
                      <Warehouse className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <SheetTitle className="truncate">
                        {quickViewWarehouse.name}
                      </SheetTitle>
                      <SheetDescription>
                        {quickViewWarehouse.code || emptyValue}
                      </SheetDescription>
                    </div>
                  </div>
                  {statusBadge(quickViewWarehouse, true)}
                </div>
              </SheetHeader>

              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                <div className="grid grid-cols-3 gap-2">
                  {statTile(
                    "Stock",
                    quickViewWarehouse.totalStockQty,
                    "var(--brand-primary)",
                  )}
                  {statTile("Items", quickViewWarehouse.stockItemCount)}
                  {statTile(
                    "Default",
                    quickViewWarehouse.isDefault ? "Yes" : "No",
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="text-[0.625rem] font-semibold uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                    Contact
                  </h4>
                  {detailItem(
                    User,
                    "Contact Person",
                    quickViewWarehouse.contactPerson,
                  )}
                  {detailItem(Phone, "Phone", quickViewWarehouse.phone)}
                  {detailItem(Mail, "Email", quickViewWarehouse.email)}
                </div>

                <div className="space-y-2">
                  <h4 className="text-[0.625rem] font-semibold uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                    Manager
                  </h4>
                  {detailItem(User, "Manager", quickViewWarehouse.managerName)}
                  {detailItem(
                    Mail,
                    "Manager Email",
                    quickViewWarehouse.managerEmail,
                  )}
                  {detailItem(
                    Phone,
                    "Manager Phone",
                    quickViewWarehouse.managerPhone,
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="text-[0.625rem] font-semibold uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                    Inventory
                  </h4>
                  {detailItem(
                    Package,
                    "Stock Quantity",
                    quickViewWarehouse.totalStockQty,
                  )}
                  {detailItem(
                    Package,
                    "Stock Items",
                    quickViewWarehouse.stockItemCount,
                  )}
                </div>
              </div>

              <div className="shrink-0 border-t border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 gap-1.5"
                    onClick={() => handleViewFull(quickViewWarehouse.id)}
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Full Details
                  </Button>
                  {canManage && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 gap-1.5"
                      onClick={() => handleEdit(quickViewWarehouse.id)}
                    >
                      <Edit className="h-3.5 w-3.5" /> Edit
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <Dialog open={isStatusDialogOpen} onOpenChange={setIsStatusDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5" /> Deactivate Warehouse
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to deactivate{" "}
              <strong>{statusTarget?.name}</strong>? Existing stock records stay
              intact, but this warehouse will no longer be available for active
              pharmacy workflows.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setIsStatusDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void confirmStatusChange()}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              <XCircle className="mr-1.5 h-4 w-4" /> Deactivate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
