"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
// @ts-nocheck
import { useParams } from "next/navigation";
import {
  Edit,
  ArrowLeft,
  ShoppingCart,
  Truck,
  Send,
  Ban,
  ClipboardCheck,
  Calendar,
  Clock,
  User,
  FileText,
  CheckCircle,
  AlertTriangle,
  Package,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { useEffect, useState } from "react";
import {
  pharmacyService,
  PharmacyPurchaseOrder,
  PharmacyPosSettings,
  PharmacySupplier,
  PharmacyWarehouseOption,
} from "@/services/pharmacy.service";
import { displayRef } from "@/lib/display-ref";
import { confirmAction } from "@/components/ui/confirm-dialog";

const poStatusConfig: Record<string, { color: string; bg: string }> = {
  Draft: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  Ordered: { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  "Partially Received": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Received: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Cancelled: { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

export function ViewPurchaseOrderPage() {
  const { id } = useParams();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canPurchase = can("pharmacy.inventory", "purchase");

  const [po, setPo] = useState<PharmacyPurchaseOrder | null>(null);
  const [supplier, setSupplier] = useState<PharmacySupplier | null>(null);
  const [posSettings, setPosSettings] = useState<PharmacyPosSettings | null>(null);
  const [warehouses, setWarehouses] = useState<PharmacyWarehouseOption[]>([]);
  const [receiveWarehouseId, setReceiveWarehouseId] = useState("");

  useEffect(() => {
    const loadData = async () => {
      if (typeof id !== "string") {
        return;
      }
      try {
        const [poResponse, settingsResponse, warehouseOptions] = await Promise.all([
          pharmacyService.getPurchaseOrderById(id),
          pharmacyService.getPosSettings(),
          pharmacyService.listWarehouseOptions(),
        ]);
        setPo(poResponse);
        setPosSettings(settingsResponse);
        setWarehouses(warehouseOptions);
        if (settingsResponse.stockSupplyMode === "godown") {
          setReceiveWarehouseId(
            settingsResponse.defaultWarehouseId ||
              warehouseOptions.find((warehouse) => warehouse.isDefault)?.id ||
              warehouseOptions[0]?.id ||
              "",
          );
        }

        const supplierResponse = await pharmacyService.getSupplierById(poResponse.supplierId);
        setSupplier(supplierResponse);
      } catch (error) {
        setPo(null);
        setSupplier(null);
        toast.error(error instanceof Error ? error.message : "Failed to load purchase order");
      }
    };

    loadData();
  }, [id]);

  const formatDate = (d: string | null) => {
    if (!d) return "—";
    return new Date(d + "T00:00:00").toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const formatCurrency = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

  if (!po) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <ShoppingCart className="w-12 h-12 mx-auto text-gray-200 dark:text-zinc-700 mb-3" />
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>
            Purchase Order Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The purchase order you're looking for doesn't exist.
          </p>
          <Button onClick={() => navigateTo("/pharmacy/purchase-orders")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Purchase Orders
          </Button>
        </div>
      </div>
    );
  }

  const cfg = poStatusConfig[po.status] || poStatusConfig["Draft"];
  const canEdit = po.status === "Draft";
  const canPlace = po.status === "Draft";
  const canReceive = po.status === "Ordered" || po.status === "Partially Received";
  const canCancel = po.status !== "Received" && po.status !== "Cancelled";

  // Delivery timeline
  const orderDateObj = new Date(po.orderDate + "T00:00:00");
  const expectedDateObj = po.expectedDelivery ? new Date(po.expectedDelivery + "T00:00:00") : orderDateObj;
  const today = new Date("2026-03-13T00:00:00");
  const isOverdue = !po.receivedDate && today > expectedDateObj && po.status !== "Cancelled" && po.status !== "Received";
  const daysUntilDelivery = Math.ceil((expectedDateObj.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  const actions: any[] = [];
  if (canPurchase && canPlace) {
    actions.push({
      label: "Place Order",
      icon: Send,
      onClick: async () => {
        try {
          await pharmacyService.updatePurchaseOrderStatus(po.id, "Ordered");
          toast.success(`${po.code} sent to supplier!`);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Failed to place order");
        }
      },
      variant: "primary",
    });
  }
  if (canPurchase && canReceive) {
    actions.push({
      label: "Mark Received",
      icon: ClipboardCheck,
      onClick: async () => {
        try {
          const items = po.items
            .filter((item) => item.receivedQty < item.qty)
            .map((item) => ({
              itemId: item.id,
              receivedQty: item.qty - item.receivedQty,
              unitPrice: item.unitPrice,
            }));
          if (items.length === 0) {
            toast.info("Nothing pending to receive");
            return;
          }
          if (posSettings?.stockSupplyMode === "godown" && !receiveWarehouseId) {
            toast.error("Select a receiving godown");
            return;
          }
          await pharmacyService.receivePurchaseOrder(po.id, {
            items,
            receivedDate: new Date().toISOString().slice(0, 10),
            warehouseId: posSettings?.stockSupplyMode === "godown" ? receiveWarehouseId : undefined,
          });
          toast.success(`${po.code} marked as received!`);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Failed to receive order");
        }
      },
      variant: "primary",
    });
  }
  if (canPurchase && canEdit) {
    actions.push({
      label: "Edit",
      icon: Edit,
      onClick: () => navigateTo(`/pharmacy/purchase-orders/${po.id}/edit`),
      variant: "outline",
    });
  }
  if (canPurchase && canCancel) {
    actions.push({
      label: "Cancel",
      icon: Ban,
      onClick: async () => {
        const confirmed = await confirmAction({
          title: `Cancel purchase order ${po.code}?`,
          description: "The order is closed and can no longer be received. This cannot be undone.",
          confirmLabel: "Cancel order",
          cancelLabel: "Keep order",
        });
        if (!confirmed) return;
        try {
          await pharmacyService.updatePurchaseOrderStatus(po.id, "Cancelled");
          toast.info(`${po.code} cancelled`);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Failed to cancel order");
        }
      },
      variant: "outline",
    });
  }

  return (
    <>
      <PageHeader
        title="Purchase Order"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: "Purchase Orders", onClick: () => navigateTo("/pharmacy/purchase-orders") },
          { label: po.code },
        ]}
        actions={actions}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {canReceive && posSettings?.stockSupplyMode === "godown" ? (
          <div className="mb-3 flex flex-col gap-2 rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-black md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                Receiving godown
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Purchase stock is received into a godown, which supplies the pharmacies.
              </p>
            </div>
            <Select value={receiveWarehouseId} onValueChange={setReceiveWarehouseId}>
              <SelectTrigger className="w-full md:w-[280px]">
                <SelectValue placeholder="Select godown" />
              </SelectTrigger>
              <SelectContent>
                {warehouses.map((warehouse) => (
                  <SelectItem key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                    {warehouse.isDefault ? " (Default)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* ═══════════ Profile Header ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback
                  className="text-white text-2xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  PO
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {po.code}
                  </h2>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge
                      variant="outline"
                      className="text-xs border-0 px-2.5 py-0.5"
                      style={{ backgroundColor: cfg.bg, color: cfg.color, fontWeight: 600 }}
                    >
                      {po.status}
                    </Badge>
                    <Badge variant="outline" className="text-xs border-gray-200 dark:border-zinc-700">
                      {po.items.length} item{po.items.length !== 1 ? "s" : ""}
                    </Badge>
                    {isOverdue && (
                      <Badge
                        variant="outline"
                        className="text-xs border-0"
                        style={{ backgroundColor: "rgba(239,68,68,0.08)", color: "#ef4444", fontWeight: 500 }}
                      >
                        <AlertTriangle className="w-3 h-3 mr-1" /> Overdue
                      </Badge>
                    )}
                  </div>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  <button
                    className="hover:underline"
                    onClick={() => navigateTo(`/pharmacy/suppliers/${po.supplierId}`)}
                  >
                    {po.supplierName}
                  </button>
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                  Ordered {formatDate(po.orderDate)} · Created by {po.createdBy}
                </p>
              </div>
              {/* Stats */}
              <div className="flex gap-3 shrink-0 flex-wrap">
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{formatCurrency(po.subtotal)}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Subtotal</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{formatCurrency(po.gstAmount)}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>GST</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg" style={{ fontWeight: 600, color: "var(--brand-primary)" }}>{formatCurrency(po.totalAmount)}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Total</div>
                </div>
              </div>
            </div>
          </div>

          {/* ═══════════ Delivery Timeline ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Delivery Timeline
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Order progress from placement to delivery.
              </p>
            </div>
            <div className="flex items-center gap-0 w-full">
              {/* Order Placed */}
              <div className="flex flex-col items-center text-center">
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center"
                  style={{ backgroundColor: "rgba(16,185,129,0.12)" }}
                >
                  <CheckCircle className="w-4 h-4" style={{ color: "#10b981" }} />
                </div>
                <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mt-1.5" style={{ fontWeight: 500 }}>Ordered</p>
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{formatDate(po.orderDate)}</p>
              </div>

              {/* Line */}
              <div className="flex-1 h-0.5 mx-2" style={{
                backgroundColor: po.status === "Received" || po.status === "Partially Received" || po.status === "Ordered"
                  ? "#10b981" : "#e5e7eb",
              }} />

              {/* Expected */}
              <div className="flex flex-col items-center text-center">
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center"
                  style={{
                    backgroundColor: isOverdue
                      ? "rgba(239,68,68,0.12)"
                      : po.status === "Received"
                        ? "rgba(16,185,129,0.12)"
                        : "color-mix(in srgb, var(--brand-primary) 12%, transparent)",
                  }}
                >
                  <Clock className="w-4 h-4" style={{
                    color: isOverdue ? "#ef4444" : po.status === "Received" ? "#10b981" : "var(--brand-primary)",
                  }} />
                </div>
                <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mt-1.5" style={{ fontWeight: 500 }}>Expected</p>
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{formatDate(po.expectedDelivery)}</p>
                {isOverdue && (
                  <p className="text-[0.625rem] mt-0.5" style={{ color: "#ef4444", fontWeight: 500 }}>
                    {Math.abs(daysUntilDelivery)} days overdue
                  </p>
                )}
                {!isOverdue && !po.receivedDate && po.status !== "Cancelled" && po.status !== "Received" && daysUntilDelivery > 0 && (
                  <p className="text-[0.625rem] mt-0.5" style={{ color: "var(--brand-primary)", fontWeight: 500 }}>
                    {daysUntilDelivery} days left
                  </p>
                )}
              </div>

              {/* Line */}
              <div className="flex-1 h-0.5 mx-2" style={{
                backgroundColor: po.status === "Received" ? "#10b981" : "#e5e7eb",
              }} />

              {/* Received */}
              <div className="flex flex-col items-center text-center">
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center"
                  style={{
                    backgroundColor: po.status === "Received"
                      ? "rgba(16,185,129,0.12)"
                      : po.status === "Cancelled"
                        ? "rgba(239,68,68,0.12)"
                        : "rgba(107,114,128,0.08)",
                  }}
                >
                  {po.status === "Cancelled" ? (
                    <Ban className="w-4 h-4" style={{ color: "#ef4444" }} />
                  ) : (
                    <Package className="w-4 h-4" style={{
                      color: po.status === "Received" ? "#10b981" : "#d1d5db",
                    }} />
                  )}
                </div>
                <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mt-1.5" style={{ fontWeight: 500 }}>
                  {po.status === "Cancelled" ? "Cancelled" : "Received"}
                </p>
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                  {po.receivedDate ? formatDate(po.receivedDate) : po.status === "Cancelled" ? "—" : "Pending"}
                </p>
              </div>
            </div>
          </div>

          {/* ═══════════ Order Details ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Order Details
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Supplier, dates, and order metadata.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Supplier</p>
                  <button
                    className="text-sm hover:underline"
                    style={{ fontWeight: 500, color: "var(--brand-primary)" }}
                    onClick={() => navigateTo(`/pharmacy/suppliers/${po.supplierId}`)}
                  >
                    {po.supplierName}
                  </button>
                  {supplier && (
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                      {supplier.contactPerson} · {supplier.phone}
                    </p>
                  )}
                </div>
                <Field label="Supplier ID" value={po.supplierId} />
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <Field label="Order Date" value={formatDate(po.orderDate)} />
                <Field label="Expected Delivery" value={formatDate(po.expectedDelivery)} />
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Received Date</p>
                  <p
                    className="text-sm"
                    style={{
                      fontWeight: 500,
                      color: po.receivedDate ? "#10b981" : undefined,
                    }}
                  >
                    {po.receivedDate ? formatDate(po.receivedDate) : "Pending"}
                  </p>
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="Created By" value={po.createdBy} />
                <Field label="Total Items" value={`${po.items.length} medicine${po.items.length !== 1 ? "s" : ""}`} />
              </div>
            </div>
          </div>

          {/* ═══════════ Items ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Order Items
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {po.items.length} item{po.items.length !== 1 ? "s" : ""} in this purchase order.
              </p>
            </div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              {/* Table Header */}
              <div className="grid grid-cols-[40px_1fr_80px_100px_110px] px-4 py-2.5 bg-gray-50 dark:bg-zinc-900/50 border-b border-gray-200 dark:border-zinc-800">
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>#</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Medicine</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Qty</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Rate</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Amount</span>
              </div>
              {/* Rows */}
              <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                {po.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-[40px_1fr_80px_100px_110px] px-4 py-3 items-center hover:bg-gray-50 dark:hover:bg-zinc-900/30 cursor-pointer transition-colors"
                    onClick={() => navigateTo(`/pharmacy/medicines/${item.medicineId}`)}
                  >
                    <span className="text-xs text-gray-400 dark:text-zinc-500">{idx + 1}</span>
                    <div className="min-w-0">
                      <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{item.medicineName}</p>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{displayRef(item.medicineId)}</p>
                    </div>
                    <div className="text-center">
                      <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{item.qty}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-xs text-gray-600 dark:text-zinc-300">{formatCurrency(item.unitPrice)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{formatCurrency(item.amount)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Totals */}
            <div className="mt-4 max-w-xs ml-auto space-y-1.5">
              <div className="flex justify-between text-xs px-1">
                <span className="text-gray-500 dark:text-zinc-400">Subtotal</span>
                <span className="text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{formatCurrency(po.subtotal)}</span>
              </div>
              <div className="flex justify-between text-xs px-1">
                <span className="text-gray-500 dark:text-zinc-400">GST</span>
                <span className="text-gray-700 dark:text-zinc-300">{formatCurrency(po.gstAmount)}</span>
              </div>
              <div className="flex justify-between items-center pt-2 mt-2 border-t-2 px-1" style={{ borderColor: "var(--brand-primary)" }}>
                <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>Total</span>
                <span className="text-lg" style={{ fontWeight: 800, color: "var(--brand-primary)" }}>
                  {formatCurrency(po.totalAmount)}
                </span>
              </div>
            </div>
          </div>

          {/* ═══════════ Overdue Alert ═══════════ */}
          {isOverdue && (
            <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
              <div
                className="flex items-start gap-3 p-3 rounded-lg"
                style={{
                  backgroundColor: "rgba(239,68,68,0.06)",
                  border: "1px solid rgba(239,68,68,0.15)",
                }}
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "#ef4444" }} />
                <div>
                  <p className="text-sm" style={{ fontWeight: 600, color: "#ef4444" }}>
                    Delivery Overdue
                  </p>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                    This order was expected by {formatDate(po.expectedDelivery)} but has not been received.
                    It is now {Math.abs(daysUntilDelivery)} days overdue. Contact the supplier to follow up.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ═══════════ Notes ═══════════ */}
          {po.notes && (
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                  Notes
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Additional information for this order.
                </p>
              </div>
              <div>
                <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900/50 border border-gray-200 dark:border-zinc-800">
                  <p className="text-sm text-gray-700 dark:text-zinc-300 leading-relaxed">{po.notes}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{label}</p>
      <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{value}</p>
    </div>
  );
}





