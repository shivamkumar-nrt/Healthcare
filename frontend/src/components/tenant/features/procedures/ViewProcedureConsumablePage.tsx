"use client";

import { useEffect, useState } from "react";
import { Edit, Package, Plus } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  procedureInventoryService,
  type ProcedureConsumable,
  type ProcedureConsumableStockTransaction,
} from "@/services/procedure-inventory.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import { useAuth } from "@/contexts/AuthContext";
import {
  formatProcedureCurrency,
  InventoryDetailSection,
  InventoryField,
  InventoryStatusBadge,
  toDisplayText,
} from "./procedure-inventory-ui";

const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  "In Stock": { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  "Low Stock": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  "Out of Stock": { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
  "Near Expiry": { color: "#f97316", bg: "rgba(249,115,22,0.12)" },
  Expired: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
};

export function ViewProcedureConsumablePage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canUpdate = can("procedure.consumables", "update");
  const canAdjust = can("procedure.consumables", "adjust");
  const [item, setItem] = useState<ProcedureConsumable | null>(null);
  const [transactions, setTransactions] = useState<ProcedureConsumableStockTransaction[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [detail, txResponse] = await Promise.all([
          procedureInventoryService.getConsumableById(id),
          procedureInventoryService.listConsumableStockTransactions(id, {
            page: 1,
            limit: 20,
          }),
        ]);
        setItem(detail);
        setTransactions(txResponse.data);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load consumable",
        );
        navigateTo("/procedure-master/consumables", { replace: true });
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [id, navigateTo]);

  if (loading) {
    return <ProcedurePageSkeleton variant="detail" />;
  }

  if (!item) {
    return null;
  }

  return (
    <>
      <PageHeader
        title="Consumable Details"
        breadcrumbs={[
          { label: "Procedure Master", onClick: () => navigateTo("/procedure-master/rooms") },
          { label: "Consumables", onClick: () => navigateTo("/procedure-master/consumables") },
          { label: item.code },
        ]}
        actions={[
          ...(canUpdate
            ? [
                {
                  label: "Edit",
                  icon: Edit,
                  onClick: () =>
                    navigateTo(`/procedure-master/consumables/${item.id}/edit`),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback
                  className="text-white text-xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  <Package className="w-8 h-8" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 700 }}
                  >
                    {item.name}
                  </h2>
                  <InventoryStatusBadge label={item.status} styles={STATUS_COLORS} />
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {item.code} - {item.category}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-gray-200 dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-800">
            {[
              { label: "Stock", value: `${item.stockQty} ${item.unit}` },
              { label: "Reorder", value: item.reorderLevel },
              { label: "Issue Price", value: formatProcedureCurrency(item.issuePrice) },
              { label: "Supplier", value: toDisplayText(item.supplierName) },
            ].map((entry) => (
              <div key={entry.label} className="bg-white dark:bg-black p-4 text-center">
                <InventoryField label={entry.label} value={entry.value} />
              </div>
            ))}
          </div>

          <InventoryDetailSection
            title="Stock Controls"
            description="Quantity and threshold values used for inventory alerts."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <InventoryField label="Minimum Stock" value={item.minStockLevel} />
              <InventoryField label="Maximum Stock" value={item.maxStockLevel} />
              <InventoryField label="Purchase Price" value={formatProcedureCurrency(item.purchasePrice)} />
              <InventoryField label="Issue Price" value={formatProcedureCurrency(item.issuePrice)} />
            </div>
          </InventoryDetailSection>

          <InventoryDetailSection
            title="Supplier & Batch"
            description="Batch, expiry, manufacturer, and storage location."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <InventoryField label="Supplier" value={toDisplayText(item.supplierName)} />
              <InventoryField label="Location" value={toDisplayText(item.locationLabel)} />
              <InventoryField label="Manufacturer" value={toDisplayText(item.manufacturer)} />
              <InventoryField label="Batch No" value={toDisplayText(item.batchNo)} />
              <InventoryField label="Expiry Date" value={toDisplayText(item.expiryDate)} />
            </div>
          </InventoryDetailSection>
        </div>

        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="p-4 md:p-6 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
              Stock Transactions
            </h3>
            {canAdjust && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await procedureInventoryService.createConsumableStockAdjustment(id, {
                      type: "Adjustment",
                      quantity: 1,
                      reason: "Manual adjustment from detail page",
                    });
                    toast.success("Stock adjusted");
                    const [detail, txResponse] = await Promise.all([
                      procedureInventoryService.getConsumableById(id),
                      procedureInventoryService.listConsumableStockTransactions(id, {
                        page: 1,
                        limit: 20,
                      }),
                    ]);
                    setItem(detail);
                    setTransactions(txResponse.data);
                  } catch (error) {
                    toast.error(
                      error instanceof Error ? error.message : "Failed to adjust stock",
                    );
                  }
                }}
              >
                <Plus className="w-3.5 h-3.5 mr-1.5" /> Adjust Stock
              </Button>
            )}
          </div>
          <div className="p-4 md:p-6 space-y-3">
            {transactions.length > 0 ? (
              transactions.map((transaction) => (
                <div
                  key={transaction.id}
                  className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4"
                >
                  <div className="text-sm text-gray-900 dark:text-white font-medium">
                    {transaction.type}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-zinc-400">
                    Qty {transaction.quantity} - {transaction.transactionDate}
                  </div>
                  <div className="text-xs text-gray-600 dark:text-zinc-300 mt-2">
                    {toDisplayText(transaction.reason, "No reason")}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No stock transactions found
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
