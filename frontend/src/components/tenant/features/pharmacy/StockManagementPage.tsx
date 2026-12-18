"use client";
import { useEffect, useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  createStockMovementColumns,
  StockMovementEmptyState,
  StockMovementMobileCard,
} from "@/components/tenant/features/pharmacy/pharmacy-stock-movement-ui";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  PharmacyLocationOption,
  PharmacyMedicine,
  PharmacyStockTransaction,
} from "@/services/pharmacy.service";
import { toast } from "sonner";
import { useStockSupplyMode } from "@/components/tenant/features/pharmacy/use-stock-supply-mode";

export function StockManagementPage() {
  // Godown figures and actions show only in godown mode.
  const { mode: supplyMode } = useStockSupplyMode();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canStock =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:stock");

  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [selectedPharmacyId, setSelectedPharmacyId] = useState("all");
  const [medicines, setMedicines] = useState<PharmacyMedicine[]>([]);
  const [pharmacies, setPharmacies] = useState<PharmacyLocationOption[]>([]);
  const [transactions, setTransactions] = useState<PharmacyStockTransaction[]>(
    [],
  );
  const [enableMultiplePharmacies, setEnableMultiplePharmacies] =
    useState<boolean | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const loadData = async () => {
      try {
        setIsLoading(true);
        const settingsResponse = await pharmacyService.getPosSettings();
        const isMultiPharmacy = settingsResponse.enableMultiplePharmacies;
        setEnableMultiplePharmacies(isMultiPharmacy);
        const [medicinesResponse, txResponse, pharmacyOptions] = await Promise.all([
            pharmacyService.listMedicines({ page: 1, limit: 100 }),
            pharmacyService.listStockTransactions({
              search: searchQuery,
              type: typeFilter,
              pharmacyId:
                isMultiPharmacy && selectedPharmacyId !== "all"
                  ? selectedPharmacyId
                  : undefined,
              warehouseOnly:
                isMultiPharmacy && supplyMode === "godown"
                  ? selectedPharmacyId === "all"
                  : undefined,
              page: 1,
              limit: 100,
              sortBy: "transactionDate:DESC",
            }),
            isMultiPharmacy
              ? pharmacyService.listPharmacyOptions()
              : Promise.resolve([]),
          ]);
        setMedicines(medicinesResponse.data);
        setTransactions(txResponse.data);
        setPharmacies(pharmacyOptions);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load stock data",
        );
      } finally {
        setIsLoading(false);
      }
    };

    void loadData();
  }, [searchQuery, typeFilter, selectedPharmacyId]);

  const stats = useMemo(() => {
    const lowStock = medicines.filter((m) => m.status === "Low Stock").length;
    const outOfStock = medicines.filter(
      (m) => m.status === "Out of Stock",
    ).length;
    const totalValue = medicines.reduce(
      (sum, medicine) =>
        sum +
        (medicine.totalStockQty ?? medicine.stockQty) * medicine.purchasePrice,
      0,
    );
    const totalItems = medicines.reduce(
      (sum, medicine) => sum + (medicine.totalStockQty ?? medicine.stockQty),
      0,
    );
    const warehouseItems = medicines.reduce(
      (sum, medicine) => sum + (medicine.warehouseStockQty ?? 0),
      0,
    );
    const pharmacyItems = medicines.reduce(
      (sum, medicine) => sum + (medicine.pharmacyStockQty ?? 0),
      0,
    );

    return {
      lowStock,
      outOfStock,
      totalValue,
      totalItems,
      warehouseItems,
      pharmacyItems,
    };
  }, [medicines]);

  const movementColumns = useMemo(() => createStockMovementColumns(), []);
  const isMultiPharmacyMode = enableMultiplePharmacies === true;

  const formatCurrency = (value: number) =>
    `Rs ${value.toLocaleString("en-IN", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`;

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by medicine, reference, notes..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select value={typeFilter} onValueChange={setTypeFilter}>
        <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
          <SelectValue placeholder="Transaction Type" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Types</SelectItem>
          <SelectItem value="Stock In">Stock In</SelectItem>
          <SelectItem value="Stock Out">Stock Out</SelectItem>
          <SelectItem value="Dispensed">Dispensed</SelectItem>
          <SelectItem value="Returned">Returned</SelectItem>
          <SelectItem value="Expired Removal">Expired Removal</SelectItem>
          <SelectItem value="Adjustment">Adjustment</SelectItem>
        </SelectContent>
      </Select>
      {isMultiPharmacyMode ? (
        <Select value={selectedPharmacyId} onValueChange={setSelectedPharmacyId}>
          <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
            <SelectValue placeholder="Pharmacy" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {supplyMode === "godown" ? "Godowns" : "All pharmacies"}
            </SelectItem>
            {pharmacies.map((pharmacy) => (
              <SelectItem key={pharmacy.id} value={pharmacy.id}>
                {pharmacy.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );

  return (
    <>
      <PageHeader
        title="Stock Management"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: "Stock Management" },
        ]}
        actions={[
          ...(canStock
            ? [
                {
                  label: "Export Report",
                  icon: Download,
                  onClick: async () => {
                    try {
                      await pharmacyService.exportStockTransactions({
                        search: searchQuery,
                        type: typeFilter,
                        pharmacyId:
                          isMultiPharmacyMode && selectedPharmacyId !== "all"
                            ? selectedPharmacyId
                            : undefined,
                        warehouseOnly:
                          isMultiPharmacyMode && supplyMode === "godown"
                            ? selectedPharmacyId === "all"
                            : undefined,
                        sortBy: "transactionDate:DESC",
                      });
                      toast.success("Stock report export downloaded");
                    } catch (error) {
                      toast.error(
                        error instanceof Error
                          ? error.message
                          : "Failed to export stock report",
                      );
                    }
                  },
                  variant: "outline" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatCard
            label="Total Stock"
            value={stats.totalItems.toLocaleString()}
          />
          {supplyMode === "godown" ? (
            <StatCard
              label="Godown Stock"
              value={stats.warehouseItems.toLocaleString()}
              color="var(--brand-primary)"
            />
          ) : null}
          <StatCard
            label="Pharmacy Stock"
            value={stats.pharmacyItems.toLocaleString()}
            color="#10b981"
          />
          <StatCard
            label="Inventory Value"
            value={formatCurrency(stats.totalValue)}
            color="var(--brand-primary)"
          />
          <StatCard
            label="Low Stock"
            value={stats.lowStock}
            color={stats.lowStock > 0 ? "#f59e0b" : undefined}
          />
          <StatCard
            label="Out of Stock"
            value={stats.outOfStock}
            color={stats.outOfStock > 0 ? "#ef4444" : undefined}
          />
        </div>

        <DataTable
          columns={movementColumns}
          data={transactions}
          loading={isLoading}
          mobileCard={(transaction) => (
            <StockMovementMobileCard transaction={transaction} />
          )}
          emptyState={<StockMovementEmptyState />}
        />
      </div>
    </>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string | number;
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
