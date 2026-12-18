"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useState, useMemo, useEffect, useCallback } from "react";
import {
  Search,
  MoreHorizontal,
  Eye,
  Plus,
  Edit,
  Trash2,
  AlertTriangle,
  Download,
  Upload,
  Package,
  Pill,
  Ban,
  CheckCircle,
  XCircle,
  Clock,
  MapPin,
  ArrowLeftRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";

import { ColumnDef, RowSelectionState, SortingState } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { QuickViewMedicine } from "../../../components/QuickViewMedicine";
import { MedicineImportDialog } from "@/components/tenant/features/pharmacy/MedicineImportDialog";
import { PharmacyTransferDialog } from "@/components/tenant/features/pharmacy/PharmacyTransferDialog";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { medicineCategories } from "@/components/tenant/features/pharmacy/data/pharmacy";
import {
  isMedicineColumnServerSortable,
  mapMedicineSortingToApi,
} from "@/components/tenant/features/pharmacy/medicine-list.helpers";
import { pharmacyService, PharmacyMedicine } from "@/services/pharmacy.service";
import { useStockSupplyMode } from "@/components/tenant/features/pharmacy/use-stock-supply-mode";

const statusConfig: Record<
  string,
  { color: string; bg: string; icon: typeof CheckCircle }
> = {
  "In Stock": {
    color: "#10b981",
    bg: "rgba(16,185,129,0.12)",
    icon: CheckCircle,
  },
  "Low Stock": {
    color: "#f59e0b",
    bg: "rgba(245,158,11,0.12)",
    icon: AlertTriangle,
  },
  "Out of Stock": {
    color: "#ef4444",
    bg: "rgba(239,68,68,0.12)",
    icon: XCircle,
  },
  Expired: { color: "#6b7280", bg: "rgba(107,114,128,0.12)", icon: Ban },
  "Near Expiry": { color: "#f97316", bg: "rgba(249,115,22,0.12)", icon: Clock },
};

export function MedicineListPage() {
  // Godown figures and actions show only in godown mode.
  const { mode: supplyMode } = useStockSupplyMode();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canStock =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:stock");
  const canExpiry =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:expiry");
  const canMultiLocation =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy:multi-location");

  const [medicines, setMedicines] = useState<PharmacyMedicine[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  /**
   * §3 asks for stock "company wise", and the manufacturer was the one
   * dimension with no way to filter on it. The options come from
   * `medicines/facets` rather than a static list — that endpoint has been
   * counting manufacturers all along and nothing read them, and a hardcoded
   * list of drug companies is wrong the day a clinic adds a supplier.
   */
  const [manufacturerFilter, setManufacturerFilter] = useState("all");
  const [manufacturerOptions, setManufacturerOptions] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [scheduleFilter, setScheduleFilter] = useState("all");
  const [isLoading, setIsLoading] = useState(false);
  const [summary, setSummary] = useState({
    total: 0,
    inStock: 0,
    lowStock: 0,
    outOfStock: 0,
    nearExpiry: 0,
    inventoryValue: 0,
  });
  const [quickViewMedicine, setQuickViewMedicine] =
    useState<PharmacyMedicine | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deletingMedicine, setDeletingMedicine] =
    useState<PharmacyMedicine | null>(null);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [isTransferDialogOpen, setIsTransferDialogOpen] = useState(false);
  const [medicineRowSelection, setMedicineRowSelection] =
    useState<RowSelectionState>({});
  const [sorting, setSorting] = useState<SortingState>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 400);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // The companies actually in use, counted by the API. A list that cannot be
  // loaded leaves the filter offering "All Companies" and nothing else, which
  // is the behaviour the screen had before the filter existed.
  useEffect(() => {
    let cancelled = false;
    void pharmacyService
      .listMedicineFacets()
      .then((facets) => {
        if (!cancelled) {
          setManufacturerOptions(
            facets.manufacturers.map((entry) => entry.value),
          );
        }
      })
      .catch(() => {
        if (!cancelled) setManufacturerOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    categoryFilter,
    manufacturerFilter,
    debouncedSearchQuery,
    scheduleFilter,
    sorting,
    statusFilter,
  ]);

  const handleQuickView = useCallback((medicine: PharmacyMedicine) => {
    setQuickViewMedicine(medicine);
    setIsQuickViewOpen(true);
  }, []);

  const handleViewFull = useCallback(
    (id: string) => {
      setIsQuickViewOpen(false);
      navigateTo(`/pharmacy/medicines/${id}`);
    },
    [navigateTo],
  );

  const handleEdit = useCallback(
    (id: string) => {
      setIsQuickViewOpen(false);
      navigateTo(`/pharmacy/medicines/${id}/edit`);
    },
    [navigateTo],
  );

  const handleDelete = useCallback((medicine: PharmacyMedicine) => {
    setDeletingMedicine(medicine);
    setIsDeleteDialogOpen(true);
  }, []);

  const loadMedicines = useCallback(async () => {
    try {
      setIsLoading(true);
      const [response, summaryResponse] = await Promise.all([
        pharmacyService.listMedicines({
          search: debouncedSearchQuery,
          category: categoryFilter,
          manufacturer: manufacturerFilter,
          status: statusFilter,
          schedule: scheduleFilter,
          page: currentPage,
          limit: pageSize,
          sortBy: mapMedicineSortingToApi(sorting),
        }),
        pharmacyService.getMedicineSummary(),
      ]);
      setMedicines(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(Math.max(response.meta.totalPages ?? 1, 1));
      if (
        response.meta.currentPage &&
        response.meta.currentPage !== currentPage
      ) {
        setCurrentPage(response.meta.currentPage);
      }
      setSummary(summaryResponse);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load medicines",
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    categoryFilter,
    currentPage,
    debouncedSearchQuery,
    pageSize,
    scheduleFilter,
    sorting,
    statusFilter,
  ]);

  useEffect(() => {
    void loadMedicines();
  }, [loadMedicines]);

  useEffect(() => {
    setMedicineRowSelection((current) => {
      const visibleMedicineIds = new Set(medicines.map((medicine) => medicine.id));
      const next = Object.fromEntries(
        Object.entries(current).filter(([medicineId]) =>
          visibleMedicineIds.has(medicineId),
        ),
      );
      return Object.keys(next).length === Object.keys(current).length
        ? current
        : next;
    });
  }, [medicines]);

  const selectedMedicines = useMemo(() => {
    const medicineById = new Map(
      medicines.map((medicine) => [medicine.id, medicine]),
    );
    return Object.keys(medicineRowSelection)
      .map((medicineId) => medicineById.get(medicineId))
      .filter(Boolean) as PharmacyMedicine[];
  }, [medicineRowSelection, medicines]);

  const confirmDelete = async () => {
    if (deletingMedicine) {
      try {
        await pharmacyService.deleteMedicine(deletingMedicine.id);
        toast.success(`${deletingMedicine.name} deleted successfully`);
        await loadMedicines();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to delete medicine",
        );
      }
    }
    setIsDeleteDialogOpen(false);
    setDeletingMedicine(null);
  };

  // ── Summary Stats ──
  const stats = summary;

  const formatCurrency = (n: number) =>
    "₹" +
    n.toLocaleString("en-IN", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });

  const columns: ColumnDef<PharmacyMedicine, any>[] = useMemo(
    () => [
      ...(canStock
        ? [
            {
              id: "select",
              enableSorting: false,
              header: ({ table }) => (
                <Checkbox
                  aria-label="Select all medicines"
                  checked={
                    table.getIsAllPageRowsSelected()
                      ? true
                      : table.getIsSomePageRowsSelected()
                        ? "indeterminate"
                        : false
                  }
                  onCheckedChange={(value) =>
                    table.toggleAllPageRowsSelected(Boolean(value))
                  }
                />
              ),
              cell: ({ row }) => (
                <Checkbox
                  aria-label={`Select ${row.original.name}`}
                  checked={row.getIsSelected()}
                  onCheckedChange={(value) => row.toggleSelected(Boolean(value))}
                  onClick={(event) => event.stopPropagation()}
                />
              ),
              meta: {
                headerClassName: "w-10",
                className: "w-10",
              },
            } satisfies ColumnDef<PharmacyMedicine, any>,
          ]
        : []),
      {
        accessorKey: "name",
        header: "Medicine",
        enableSorting: isMedicineColumnServerSortable("name"),
        cell: ({ row }) => {
          const m = row.original;
          return (
            <div className="flex items-center gap-2.5">
              <div
                className="w-8 h-8 rounded flex items-center justify-center shrink-0"
                style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" }}
              >
                <Pill className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
              </div>
              <div className="min-w-0">
                <button
                  onClick={() => handleQuickView(m)}
                  className="text-sm text-gray-900 dark:text-white hover:underline text-left whitespace-nowrap"
                  style={{ fontWeight: 500 }}
                >
                  {m.name}
                </button>
                <div className="text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">
                  {m.genericName} &middot; {m.code}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "category",
        header: "Form",
        enableSorting: isMedicineColumnServerSortable("category"),
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.category}
          </span>
        ),
      },
      {
        accessorKey: "manufacturer",
        header: "Manufacturer",
        enableSorting: isMedicineColumnServerSortable("manufacturer"),
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.manufacturer}
          </span>
        ),
      },
      {
        accessorKey: "batchNo",
        header: "Batch",
        enableSorting: isMedicineColumnServerSortable("batchNo"),
        cell: ({ row }) => (
          <span className="text-xs text-gray-500 dark:text-zinc-400 font-mono">
            {row.original.batchNo}
          </span>
        ),
      },
      {
        accessorKey: "stockQty",
        header: "Total Stock",
        enableSorting: isMedicineColumnServerSortable("stockQty"),
        cell: ({ row }) => {
          const m = row.original;
          const totalStock = m.totalStockQty ?? m.stockQty;
          const isLow = totalStock > 0 && totalStock <= m.minStockLevel;
          return (
            <div className="text-right">
              <span
                className="text-sm"
                style={{
                  fontWeight: 600,
                  color:
                    totalStock === 0
                      ? "#ef4444"
                      : isLow
                        ? "#f59e0b"
                        : undefined,
                }}
              >
                {totalStock}
              </span>
              <div className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {supplyMode === "godown"
                  ? `WH ${m.warehouseStockQty ?? 0} · PH ${m.pharmacyStockQty ?? 0}`
                  : `PH ${m.pharmacyStockQty ?? 0}`}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "mrp",
        header: "MRP",
        enableSorting: isMedicineColumnServerSortable("mrp"),
        cell: ({ row }) => (
          <div className="text-right">
            <span
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 500 }}
            >
              {formatCurrency(row.original.mrp)}
            </span>
            <div className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              Buy: {formatCurrency(row.original.purchasePrice)}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "expiryDate",
        header: "Expiry",
        enableSorting: isMedicineColumnServerSortable("expiryDate"),
        cell: ({ row }) => {
          const m = row.original;
          const exp = new Date(m.expiryDate);
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          const diffDays = Math.floor(
            (exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24),
          );
          const isExpired = diffDays <= 0;
          const isNear = diffDays > 0 && diffDays <= 90;
          return (
            <span
              className="text-xs"
              style={{
                fontWeight: 500,
                color: isExpired ? "#ef4444" : isNear ? "#f97316" : undefined,
              }}
            >
              {exp.toLocaleDateString("en-IN", {
                month: "short",
                year: "numeric",
              })}
              {isExpired && <span className="ml-1 text-[0.625rem]">(Expired)</span>}
              {isNear && (
                <span className="ml-1 text-[0.625rem]">({diffDays}d)</span>
              )}
            </span>
          );
        },
      },
      {
        accessorKey: "rackLocation",
        header: "Rack",
        enableSorting: isMedicineColumnServerSortable("rackLocation"),
        cell: ({ row }) => (
          <div className="flex items-center gap-1 text-xs text-gray-500 dark:text-zinc-400">
            <MapPin className="w-3 h-3" />
            {row.original.rackLocation}
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        enableSorting: isMedicineColumnServerSortable("status"),
        cell: ({ row }) => {
          const s = row.original.status;
          const cfg = statusConfig[s] || statusConfig["In Stock"];
          return (
            <Badge
              variant="outline"
              className="text-[0.6875rem] border-0 gap-1 px-2"
              style={{
                backgroundColor: cfg.bg,
                color: cfg.color,
                fontWeight: 500,
              }}
            >
              {s}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const m = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => handleQuickView(m)}>
                  <Eye className="w-3.5 h-3.5 mr-2" /> Quick View
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleViewFull(m.id)}>
                  <Package className="w-3.5 h-3.5 mr-2" /> View Details
                </DropdownMenuItem>
                {canStock && (
                  <>
                    <DropdownMenuItem onClick={() => handleEdit(m.id)}>
                      <Edit className="w-3.5 h-3.5 mr-2" /> Edit
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => handleDelete(m)}
                      className="text-red-600 focus:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canStock, handleDelete, handleEdit, handleQuickView, handleViewFull],
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search medicines, generic names, batch..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Forms</SelectItem>
            {medicineCategories.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={manufacturerFilter}
          onValueChange={setManufacturerFilter}
        >
          <SelectTrigger className="w-full md:w-[170px] h-9 text-sm">
            <SelectValue placeholder="Company" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Companies</SelectItem>
            {manufacturerOptions.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Status" />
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
        <Select value={scheduleFilter} onValueChange={setScheduleFilter}>
          <SelectTrigger className="w-full md:w-[130px] h-9 text-sm">
            <SelectValue placeholder="Schedule" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Schedules</SelectItem>
            <SelectItem value="OTC">OTC</SelectItem>
            <SelectItem value="H">Schedule H</SelectItem>
            <SelectItem value="H1">Schedule H1</SelectItem>
            <SelectItem value="X">Schedule X</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  // ── Stats Cards ──
  const statsCards = [
    { label: "Total Medicines", value: stats.total },
    { label: "In Stock", value: stats.inStock, color: "#10b981" },
    { label: "Low Stock", value: stats.lowStock, color: "#f59e0b" },
    { label: "Out of Stock", value: stats.outOfStock, color: "#ef4444" },
    { label: "Near Expiry", value: stats.nearExpiry, color: "#f97316" },
    {
      label: "Inventory Value",
      value: formatCurrency(stats.inventoryValue),
      color: "#8b5cf6",
    },
  ];

  const pageActions: Array<{
    label: string;
    icon: typeof Download;
    onClick: () => void | Promise<void>;
    variant: "outline" | "primary";
    disabled?: boolean;
  }> = [];

  if (canStock || canExpiry) {
    pageActions.push({
      label: "Export",
      icon: Download,
      onClick: async () => {
        try {
          await pharmacyService.exportMedicines({
            search: debouncedSearchQuery,
            category: categoryFilter,
            status: statusFilter,
            schedule: scheduleFilter,
            page: 1,
            limit: 100,
            sortBy: mapMedicineSortingToApi(sorting),
          });
          toast.success("Medicines exported!");
        } catch (error) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Failed to export medicines",
          );
        }
      },
      variant: "outline",
    });
  }

  // Godown → pharmacy transfer exists only when the clinic runs godowns.
  // The transfer saves under multi-location; picking its rows needs stock.
  if (canStock && canMultiLocation && supplyMode === "godown") {
    pageActions.push({
      label: "Transfer",
      icon: ArrowLeftRight,
      onClick: () => {
        setIsTransferDialogOpen(true);
      },
      variant: "outline",
      disabled: selectedMedicines.length === 0,
    });
  }

  if (canStock && supplyMode === "godown") {
    pageActions.push(
      {
        label: "Import",
        icon: Upload,
        onClick: () => {
          setIsImportDialogOpen(true);
        },
        variant: "outline",
      },
      {
        label: "Add Items",
        icon: Plus,
        onClick: () => navigateTo("/pharmacy/medicines/create"),
        variant: "primary",
      },
    );
  }

  return (
    <>
      <PageHeader
        title="Items"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Items" },
        ]}
        actions={pageActions}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {statsCards.map((s) => (
            <div
              key={s.label}
              className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800"
            >
              <div
                className="text-lg text-gray-900 dark:text-white"
                style={{ fontWeight: 600, color: s.color }}
              >
                {s.value}
              </div>
              <div
                className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                style={{ fontWeight: 500 }}
              >
                {s.label}
              </div>
            </div>
          ))}
        </div>

        {/* Data Table */}
        <DataTable
          columns={columns}
          data={medicines}
          loading={isLoading}
          loadingText="Refreshing medicines..."
          onRowClick={handleQuickView}
          getRowId={(row) => row.id}
          enableRowSelection={canStock}
          rowSelection={medicineRowSelection}
          onRowSelectionChange={setMedicineRowSelection}
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          mobileCard={(m) => {
            const cfg = statusConfig[m.status] || statusConfig["In Stock"];
            const totalStock = m.totalStockQty ?? m.stockQty;
            const isLow = totalStock > 0 && totalStock <= m.minStockLevel;
            const isSelected = Boolean(medicineRowSelection[m.id]);
            return (
              <Card
                className={`p-3 cursor-pointer transition-colors ${
                  isSelected
                    ? "bg-[var(--brand-primary)]/10 hover:bg-[var(--brand-primary)]/15"
                    : "hover:bg-gray-50 dark:hover:bg-zinc-900/50"
                }`}
                onClick={() => handleQuickView(m)}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div
                      className="w-8 h-8 rounded flex items-center justify-center shrink-0"
                      style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" }}
                    >
                      <Pill className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
                    </div>
                    <div className="min-w-0">
                      <p
                        className="text-sm text-gray-900 dark:text-white truncate"
                        style={{ fontWeight: 500 }}
                      >
                        {m.name}
                      </p>
                      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">
                        {m.genericName} · {m.category}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {canStock ? (
                      <Checkbox
                        aria-label={`Select ${m.name}`}
                        checked={isSelected}
                        onClick={(event) => event.stopPropagation()}
                        onCheckedChange={(value) =>
                          setMedicineRowSelection((current) => {
                            const next = { ...current };
                            if (value) {
                              next[m.id] = true;
                            } else {
                              delete next[m.id];
                            }
                            return next;
                          })
                        }
                      />
                    ) : null}
                    <Badge
                      className="text-[0.625rem] border-0 px-1.5 py-0 shrink-0"
                      style={{
                        backgroundColor: cfg.bg,
                        color: cfg.color,
                        fontWeight: 500,
                      }}
                    >
                      {m.status}
                    </Badge>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    <span>MRP: {formatCurrency(m.mrp)}</span>
                    <span
                      style={{
                        fontWeight: 600,
                        color:
                          totalStock === 0
                            ? "#ef4444"
                            : isLow
                              ? "#f59e0b"
                              : undefined,
                      }}
                    >
                      Total: {totalStock}
                      {supplyMode === "godown"
                        ? ` · WH ${m.warehouseStockQty ?? 0} · PH ${m.pharmacyStockQty ?? 0}`
                        : ` · PH ${m.pharmacyStockQty ?? 0}`}
                    </span>
                    <span className="flex items-center gap-0.5">
                      <MapPin className="w-3 h-3" /> {m.rackLocation}
                    </span>
                  </div>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                    {m.batchNo}
                  </span>
                </div>
              </Card>
            );
          }}
          emptyState={
            <div className="text-center py-12">
              <Pill className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No medicines found
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                Try adjusting your search or filters
              </p>
            </div>
          }
        />
      </div>

      {/* Quick View */}
      <QuickViewMedicine
        medicine={quickViewMedicine}
        isOpen={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onViewFull={handleViewFull}
        onEdit={handleEdit}
      />

      {/* Delete Dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5" /> Delete Medicine
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <strong>{deletingMedicine?.name}</strong>? This will also remove
              all stock records. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setIsDeleteDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={confirmDelete}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <Trash2 className="w-4 h-4 mr-1.5" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MedicineImportDialog
        open={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
        onImported={loadMedicines}
      />

      <PharmacyTransferDialog
        open={isTransferDialogOpen}
        onOpenChange={setIsTransferDialogOpen}
        mode="warehouse-to-pharmacy"
        medicines={selectedMedicines.map((medicine) => ({
          id: medicine.id,
          name: medicine.name,
          code: medicine.code,
        }))}
        onTransferred={async () => {
          setMedicineRowSelection({});
          await loadMedicines();
        }}
      />
    </>
  );
}
