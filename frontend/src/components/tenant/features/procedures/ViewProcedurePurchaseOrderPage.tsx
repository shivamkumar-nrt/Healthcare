"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, ClipboardCheck, ClipboardList, Edit, Send } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  procedureInventoryService,
  type ProcedureInventoryPurchaseOrder,
} from "@/services/procedure-inventory.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import {
  formatProcedureCurrency,
  InventoryDetailSection,
  InventoryField,
  InventoryStatusBadge,
  toDisplayText,
} from "./procedure-inventory-ui";
import { ProcedurePurchaseOrderReceiveDialog } from "./ProcedurePurchaseOrderReceiveDialog";
import {
  canCancelProcedurePurchaseOrder,
  canPlaceProcedurePurchaseOrder,
  canReceiveProcedurePurchaseOrder,
} from "./procedure-purchase-orders.helpers";

const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  Draft: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  Ordered: { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  "Partially Received": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Received: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Cancelled: { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

export function ViewProcedurePurchaseOrderPage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading, can } = useAuth();
  const canUpdate =
    !permissionsLoading &&
    hasPermissionSlug(
      permissionSlugs,
      "tenant:procedure.purchase-orders:update",
    );
  const canChangeStatus = can("procedure.purchase-orders", "status");
  const canReceive = can("procedure.purchase-orders", "receive");
  const [item, setItem] = useState<ProcedureInventoryPurchaseOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [receiveDialogOpen, setReceiveDialogOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setItem(await procedureInventoryService.getPurchaseOrderById(id));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load purchase order",
      );
      navigateTo("/procedure-master/purchase-orders", { replace: true });
    } finally {
      setLoading(false);
    }
  }, [id, navigateTo]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleStatusChange = useCallback(
    async (
      status: ProcedureInventoryPurchaseOrder["status"],
      successMessage: string,
    ) => {
      if (!item) {
        return;
      }

      try {
        const updated = await procedureInventoryService.updatePurchaseOrderStatus(
          item.id,
          { status },
        );
        toast.success(successMessage.replace("{code}", updated.code));
        setItem(updated);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to update purchase order status",
        );
      }
    },
    [item],
  );

  if (loading) {
    return <ProcedurePageSkeleton variant="detail" />;
  }

  if (!item) {
    return null;
  }

  const actions = [
    ...(canChangeStatus && canPlaceProcedurePurchaseOrder(item.status)
      ? [
          {
            label: "Place Order",
            icon: Send,
            onClick: () =>
              void handleStatusChange(
                "Ordered",
                'Purchase order "{code}" placed',
              ),
            variant: "primary" as const,
          },
        ]
      : []),
    ...(canReceive && canReceiveProcedurePurchaseOrder(item.status)
      ? [
          {
            label: "Receive",
            icon: ClipboardCheck,
            onClick: () => setReceiveDialogOpen(true),
            variant: "primary" as const,
          },
        ]
      : []),
    ...(canUpdate && canPlaceProcedurePurchaseOrder(item.status)
      ? [
          {
            label: "Edit",
            icon: Edit,
            onClick: () =>
              navigateTo(`/procedure-master/purchase-orders/${item.id}/edit`),
            variant: "outline" as const,
          },
        ]
      : []),
    ...(canChangeStatus && canCancelProcedurePurchaseOrder(item.status)
      ? [
          {
            label: "Cancel",
            icon: Ban,
            onClick: () =>
              void handleStatusChange(
                "Cancelled",
                'Purchase order "{code}" cancelled',
              ),
            variant: "outline" as const,
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title="Purchase Order Details"
        breadcrumbs={[
          { label: "Procedure Master", onClick: () => navigateTo("/procedure-master/rooms") },
          {
            label: "Purchase Orders",
            onClick: () => navigateTo("/procedure-master/purchase-orders"),
          },
          { label: item.code },
        ]}
        actions={actions}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 pt-4 pb-6">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback
                  className="text-white text-xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  <ClipboardList className="w-8 h-8" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 700 }}
                  >
                    {item.code}
                  </h2>
                  <InventoryStatusBadge label={item.status} styles={STATUS_COLORS} />
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {item.supplierName}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-gray-200 dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-800">
            {[
              { label: "Order Date", value: item.orderDate },
              { label: "Expected", value: toDisplayText(item.expectedDelivery) },
              { label: "Received", value: toDisplayText(item.receivedDate) },
              { label: "Total", value: formatProcedureCurrency(item.totalAmount) },
            ].map((entry) => (
              <div key={entry.label} className="bg-white dark:bg-black p-4 text-center">
                <InventoryField label={entry.label} value={entry.value} />
              </div>
            ))}
          </div>

          <InventoryDetailSection
            title="Order Summary"
            description="Supplier, dates, status, and amount breakdown."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <InventoryField label="Supplier" value={item.supplierName} />
              <InventoryField label="Status" value={item.status} />
              <InventoryField label="Subtotal" value={formatProcedureCurrency(item.subtotal)} />
              <InventoryField label="GST Amount" value={formatProcedureCurrency(item.gstAmount)} />
              <InventoryField label="Total Amount" value={formatProcedureCurrency(item.totalAmount)} />
              <InventoryField label="Notes" value={toDisplayText(item.notes)} />
            </div>
          </InventoryDetailSection>

          <InventoryDetailSection
            title="Line Items"
            description="Consumables, ordered quantities, received quantities, and pricing."
          >
            <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
              <table className="min-w-full text-sm">
                <thead className="bg-gray-50 dark:bg-zinc-900/60 text-xs text-gray-500 dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Consumable</th>
                    <th className="px-4 py-3 text-right font-medium">Qty</th>
                    <th className="px-4 py-3 text-right font-medium">Received</th>
                    <th className="px-4 py-3 text-right font-medium">Unit Price</th>
                    <th className="px-4 py-3 text-right font-medium">GST</th>
                    <th className="px-4 py-3 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-zinc-800">
                  {item.items.map((line) => (
                    <tr key={line.id}>
                      <td className="px-4 py-3 text-gray-900 dark:text-white">
                        {line.consumableName}
                      </td>
                      <td className="px-4 py-3 text-right text-gray-600 dark:text-zinc-300">
                        {line.qty}
                        {line.unit ? ` ${line.unit}` : ""}
                      </td>
                      <td className="px-4 py-3 text-right text-gray-600 dark:text-zinc-300">
                        {line.receivedQty}
                        {line.unit ? ` ${line.unit}` : ""}
                      </td>
                      <td className="px-4 py-3 text-right text-gray-600 dark:text-zinc-300">
                        {formatProcedureCurrency(line.unitPrice)}
                      </td>
                      <td className="px-4 py-3 text-right text-gray-600 dark:text-zinc-300">
                        {line.gstPercent}%
                      </td>
                      <td className="px-4 py-3 text-right text-gray-900 dark:text-white font-medium">
                        {formatProcedureCurrency(line.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </InventoryDetailSection>
        </div>
      </div>
      <ProcedurePurchaseOrderReceiveDialog
        order={item}
        open={receiveDialogOpen}
        onOpenChange={setReceiveDialogOpen}
        onReceived={setItem}
      />
    </>
  );
}
