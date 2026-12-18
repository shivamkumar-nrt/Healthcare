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
  ShoppingCart,
  Truck,
  CheckCircle,
  Clock,
  Download,
  Ban,
  Send,
  ClipboardCheck,
  ExternalLink,
  Calendar,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";

import { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useBarcodeScanner } from "@/components/tenant/features/pharmacy/use-barcode-scanner";
import {
  pharmacyService,
  PharmacyPosSettings,
  PharmacyPurchaseOrder,
  PharmacyWarehouseOption,
} from "@/services/pharmacy.service";
import { confirmAction } from "@/components/ui/confirm-dialog";

const poStatusConfig: Record<string, { color: string; bg: string }> = {
  Draft: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  Ordered: { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  "Partially Received": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Received: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Cancelled: { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

export function PurchaseOrdersPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canPurchase =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:purchase");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [purchaseOrders, setPurchaseOrders] = useState<PharmacyPurchaseOrder[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [quickViewPO, setQuickViewPO] = useState<PharmacyPurchaseOrder | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [posSettings, setPosSettings] = useState<PharmacyPosSettings | null>(null);
  const [warehouses, setWarehouses] = useState<PharmacyWarehouseOption[]>([]);
  const [receiveWarehouseId, setReceiveWarehouseId] = useState("");

  /**
   * Which order lines somebody has physically sighted, by order id (§3, §14.3).
   *
   * Goods receipt was a single "mark received" click, which is fast and is
   * also the moment a short delivery becomes invisible — the paperwork says
   * forty arrived because somebody clicked a button, not because anybody
   * counted. Scanning packs out of the carton ticks lines off against the
   * order, so the click at the end means something.
   *
   * Held per order rather than globally: a counter with two deliveries open
   * would otherwise have one carton's scans crediting the other's order.
   */
  const [verifiedLines, setVerifiedLines] = useState<
    Record<string, Set<string>>
  >({});

  const handleQuickView = useCallback((po: PharmacyPurchaseOrder) => {
    setQuickViewPO(po);
    setIsQuickViewOpen(true);
  }, []);

  const loadPurchaseOrders = useCallback(async () => {
    try {
      setIsLoading(true);
      const response = await pharmacyService.listPurchaseOrders({
        search: searchQuery,
        status: statusFilter,
        page: 1,
        limit: 100,
      });
      setPurchaseOrders(response.data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load purchase orders");
    } finally {
      setIsLoading(false);
    }
  }, [searchQuery, statusFilter]);

  useEffect(() => {
    void loadPurchaseOrders();
  }, [loadPurchaseOrders]);

  useEffect(() => {
    let active = true;
    const loadReceivingSetup = async () => {
      try {
        const [settingsResponse, warehouseOptions] = await Promise.all([
          pharmacyService.getPosSettings(),
          pharmacyService.listWarehouseOptions(),
        ]);
        if (!active) return;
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
      } catch {
        if (!active) return;
        setPosSettings(null);
        setWarehouses([]);
      }
    };
    void loadReceivingSetup();
    return () => {
      active = false;
    };
  }, []);

  const receivePurchaseOrderFully = useCallback(
    async (po: PharmacyPurchaseOrder) => {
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
        warehouseId: posSettings?.stockSupplyMode === "godown"
          ? receiveWarehouseId
          : undefined,
      });
      toast.success(`${po.code} marked as received!`);
      await loadPurchaseOrders();
    },
    [loadPurchaseOrders, posSettings?.stockSupplyMode, receiveWarehouseId],
  );

  /**
   * §3: a scanner on the receiving bench.
   *
   * A scan is matched against every order still awaiting stock. Matching
   * across all open orders rather than asking the operator to pick one first
   * is deliberate — on a bench with three cartons on it, having to say which
   * order you are on before each scan is the step people skip.
   */
  useBarcodeScanner(
    (code) => {
      const needle = code.trim().toLowerCase();
      const hit = purchaseOrders
        .filter((po) => po.items.some((item) => item.receivedQty < item.qty))
        .flatMap((po) =>
          po.items
            .filter(
              (item) =>
                item.medicineName.toLowerCase() === needle ||
                item.medicineId.toLowerCase() === needle,
            )
            .map((item) => ({ po, item })),
        );

      if (hit.length === 0) {
        // Named rather than ignored: a pack that matches no open order is
        // usually a delivery against an order somebody has not raised, which
        // is a finding rather than a mis-scan.
        toast.error(`${code} is not on any order awaiting stock`);
        return;
      }
      if (hit.length > 1) {
        toast.error(
          `${code} appears on ${hit.length} open orders — tick it off by hand`,
        );
        return;
      }

      const { po, item } = hit[0];
      setVerifiedLines((current) => {
        const forOrder = new Set(current[po.id] ?? []);
        forOrder.add(item.id);
        return { ...current, [po.id]: forOrder };
      });
      toast.success(`${item.medicineName} sighted on ${po.code}`);
    },
    { enabled: purchaseOrders.length > 0 },
  );

  const filteredPOs = purchaseOrders;

  const formatCurrency = useCallback(
    (n: number) =>
      "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 }),
    []
  );

  const formatDate = useCallback((d: string | null) => {
    if (!d) return "—";
    return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }, []);

  const stats = useMemo(() => {
    const total = purchaseOrders.length;
    const draft = purchaseOrders.filter((p) => p.status === "Draft").length;
    const ordered = purchaseOrders.filter((p) => p.status === "Ordered").length;
    const received = purchaseOrders.filter((p) => p.status === "Received").length;
    const totalAmount = purchaseOrders
      .filter((p) => p.status !== "Cancelled")
      .reduce((s, p) => s + p.totalAmount, 0);
    return { total, draft, ordered, received, totalAmount };
  }, [purchaseOrders]);

  const columns: ColumnDef<PharmacyPurchaseOrder, any>[] = useMemo(
    () => [
      {
        accessorKey: "id",
        header: "PO Number",
        cell: ({ row }) => {
          const po = row.original;
          return (
            <div>
              <button
                onClick={(e) => { e.stopPropagation(); navigateTo(`/pharmacy/purchase-orders/${po.id}`); }}
                className="text-sm text-gray-900 dark:text-white hover:underline"
                style={{ fontWeight: 600 }}
              >
                {po.code}
              </button>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {po.items.length} item{po.items.length !== 1 ? "s" : ""}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "supplierName",
        header: "Supplier",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>
            {row.original.supplierName}
          </span>
        ),
      },
      {
        accessorKey: "orderDate",
        header: "Order Date",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">{formatDate(row.original.orderDate)}</span>
        ),
      },
      {
        accessorKey: "expectedDelivery",
        header: "Expected",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">{formatDate(row.original.expectedDelivery)}</span>
        ),
      },
      {
        accessorKey: "totalAmount",
        header: "Amount",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {formatCurrency(row.original.totalAmount)}
          </span>
        ),
      },
      {
        accessorKey: "createdBy",
        header: "Created By",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">{row.original.createdBy}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const s = row.original.status;
          const cfg = poStatusConfig[s] || poStatusConfig["Draft"];
          return (
            <Badge
              variant="outline"
              className="text-[0.6875rem] border-0 gap-1 px-2"
              style={{ backgroundColor: cfg.bg, color: cfg.color, fontWeight: 500 }}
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
          const po = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={() => handleQuickView(po)}>
                  <Eye className="w-3.5 h-3.5 mr-2" /> Quick View
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigateTo(`/pharmacy/purchase-orders/${po.id}`)}>
                  <ExternalLink className="w-3.5 h-3.5 mr-2" /> Full Details
                </DropdownMenuItem>
                {canPurchase && po.status === "Draft" && (
                  <>
                    <DropdownMenuItem onClick={() => navigateTo(`/pharmacy/purchase-orders/${po.id}/edit`)}>
                      <Edit className="w-3.5 h-3.5 mr-2" /> Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={async () => {
                        try {
                          await pharmacyService.updatePurchaseOrderStatus(po.id, "Ordered");
                          toast.success(`${po.code} sent to supplier!`);
                          await loadPurchaseOrders();
                        } catch (error) {
                          toast.error(error instanceof Error ? error.message : "Failed to update order");
                        }
                      }}
                    >
                      <Send className="w-3.5 h-3.5 mr-2" /> Place Order
                    </DropdownMenuItem>
                  </>
                )}
                {canPurchase && (po.status === "Ordered" || po.status === "Partially Received") && (
                  <DropdownMenuItem
                    onClick={async () => {
                      try {
                        await receivePurchaseOrderFully(po);
                      } catch (error) {
                        toast.error(error instanceof Error ? error.message : "Failed to receive order");
                      }
                    }}
                  >
                    <ClipboardCheck className="w-3.5 h-3.5 mr-2" />
                    {(() => {
                      // What the scanner has actually sighted, on the button
                      // that commits the receipt. "Mark Received" on its own
                      // is a click; "4 of 6 sighted" is a decision.
                      const pending = po.items.filter(
                        (item) => item.receivedQty < item.qty,
                      );
                      const sighted = verifiedLines[po.id]?.size ?? 0;
                      return sighted > 0
                        ? `Mark Received (${sighted} of ${pending.length} sighted)`
                        : "Mark Received";
                    })()}
                  </DropdownMenuItem>
                )}
                {canPurchase && po.status !== "Received" && po.status !== "Cancelled" && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={async () => {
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
                          await loadPurchaseOrders();
                        } catch (error) {
                          toast.error(error instanceof Error ? error.message : "Failed to cancel order");
                        }
                      }}
                      className="text-red-600 focus:text-red-600"
                    >
                      <Ban className="w-3.5 h-3.5 mr-2" /> Cancel
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canPurchase, formatCurrency, formatDate, handleQuickView, loadPurchaseOrders, navigateTo, receivePurchaseOrderFully, verifiedLines]
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search PO number, supplier..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
            <SelectValue placeholder="Status" />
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
        {posSettings?.stockSupplyMode === "godown" ? (
          <Select value={receiveWarehouseId} onValueChange={setReceiveWarehouseId}>
            <SelectTrigger className="w-full md:w-[240px] h-9 text-sm">
              <SelectValue placeholder="Receiving godown" />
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
        ) : null}
      </div>
    </Card>
  );

  const pageActions: Array<{
    label: string;
    icon: typeof Download;
    onClick: () => void;
    variant: "outline" | "primary";
  }> = [];

  if (canPurchase) {
    pageActions.push({
      label: "Export",
      icon: Download,
      onClick: async () => {
        try {
          await pharmacyService.exportPurchaseOrders({
            search: searchQuery,
            status: statusFilter,
          });
          toast.success("Purchase orders export downloaded");
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Failed to export purchase orders");
        }
      },
      variant: "outline",
    });
    pageActions.push({
      label: "New Purchase Order",
      icon: Plus,
      onClick: () => navigateTo("/pharmacy/purchase-orders/create"),
      variant: "primary",
    });
  }

  return (
    <>
      <PageHeader
        title="Purchase Orders"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: "Purchase Orders" },
        ]}
        actions={pageActions}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <StatCard label="Total POs" value={stats.total.toString()} />
          <StatCard label="Drafts" value={stats.draft.toString()} color={stats.draft > 0 ? "#6b7280" : undefined} />
          <StatCard label="Ordered" value={stats.ordered.toString()} color={stats.ordered > 0 ? "var(--brand-primary)" : undefined} />
          <StatCard label="Received" value={stats.received.toString()} color={stats.received > 0 ? "#10b981" : undefined} />
          <StatCard label="Total Value" value={formatCurrency(stats.totalAmount)} color="var(--brand-primary)" />
        </div>

        {/* Table */}
        <DataTable
          columns={columns}
          data={filteredPOs}
          loading={isLoading}
          onRowClick={handleQuickView}
          mobileCard={(po) => {
            const cfg = poStatusConfig[po.status] || poStatusConfig["Draft"];
            return (
              <Card
                className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                onClick={() => handleQuickView(po)}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{po.supplierName}</p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{po.code} · {po.items.length} item{po.items.length > 1 ? "s" : ""}</p>
                  </div>
                  <Badge
                    className="text-[0.625rem] border-0 px-1.5 py-0 shrink-0"
                    style={{ backgroundColor: cfg.bg, color: cfg.color, fontWeight: 500 }}
                  >
                    {po.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  <span style={{ fontWeight: 600, color: "var(--brand-primary)" }}>{formatCurrency(po.totalAmount)}</span>
                  <span>{new Date(po.orderDate + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</span>
                </div>
              </Card>
            );
          }}
          emptyState={
            <div className="text-center py-12">
              <ShoppingCart className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">No purchase orders found</p>
            </div>
          }
        />
      </div>

      {/* ═══════════ Quick View Sheet ═══════════ */}
      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full sm:max-w-md !gap-0 !p-0 overflow-hidden">
          {!quickViewPO && (
            <SheetHeader variant="brand">
              <SheetTitle>Purchase order quick view</SheetTitle>
            </SheetHeader>
          )}

          {quickViewPO && (() => {
            const cfg = poStatusConfig[quickViewPO.status] || poStatusConfig["Draft"];
            return (
              <div className="flex flex-col h-full overflow-hidden">
                {/* Header */}
                <SheetHeader variant="brand">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 text-sm font-bold ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
                        PO
                      </div>
                      <div className="min-w-0">
                        <SheetTitle className="truncate">
                          {quickViewPO.code}
                        </SheetTitle>
                        <SheetDescription>{quickViewPO.supplierName}</SheetDescription>
                      </div>
                    </div>
                    <Badge
                      variant="outline"
                      className={`text-[0.6875rem] border-0 shrink-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
                      style={{ color: cfg.color, fontWeight: 500 }}
                    >
                      {quickViewPO.status}
                    </Badge>
                  </div>
                </SheetHeader>

                {/* Scrollable Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {/* Amount Highlight */}
                  <div className="text-center p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                    <div className="text-2xl" style={{ fontWeight: 700, color: "var(--brand-primary)" }}>
                      {formatCurrency(quickViewPO.totalAmount)}
                    </div>
                    <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider mt-1" style={{ fontWeight: 500 }}>
                      Total Amount
                    </div>
                  </div>

                  {/* Stats Grid */}
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: "Subtotal", value: formatCurrency(quickViewPO.subtotal) },
                      { label: "GST", value: formatCurrency(quickViewPO.gstAmount) },
                      { label: "Items", value: `${quickViewPO.items.length}` },
                    ].map((s) => (
                      <div key={s.label} className="text-center p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                        <div className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{s.value}</div>
                        <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{s.label}</div>
                      </div>
                    ))}
                  </div>

                  {/* Order Info */}
                  <div className="space-y-2">
                    <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                      Order Information
                    </h4>
                    {[
                      { icon: Truck, label: "Supplier", value: quickViewPO.supplierName },
                      { icon: Calendar, label: "Order Date", value: formatDate(quickViewPO.orderDate) },
                      { icon: Clock, label: "Expected Delivery", value: formatDate(quickViewPO.expectedDelivery) },
                      { icon: CheckCircle, label: "Received Date", value: quickViewPO.receivedDate ? formatDate(quickViewPO.receivedDate) : "Pending" },
                      { icon: User, label: "Created By", value: quickViewPO.createdBy },
                    ].map((item) => (
                      <div key={item.label} className="flex items-start gap-2.5 p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                        <item.icon className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />
                        <div>
                          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{item.label}</p>
                          <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{item.value}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Items List */}
                  <div className="space-y-2">
                    <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                      Items ({quickViewPO.items.length})
                    </h4>
                    <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                      {quickViewPO.items.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{item.medicineName}</p>
                            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                              {item.qty} × {formatCurrency(item.unitPrice)}
                            </p>
                          </div>
                          <span className="text-xs text-gray-900 dark:text-white shrink-0 ml-3" style={{ fontWeight: 600 }}>
                            {formatCurrency(item.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Notes */}
                  {quickViewPO.notes && (
                    <div className="space-y-2">
                      <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                        Notes
                      </h4>
                      <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                        <p className="text-xs text-gray-700 dark:text-zinc-300 leading-relaxed">{quickViewPO.notes}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer Actions */}
                <div className="shrink-0 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-3">
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 gap-1.5"
                      onClick={() => {
                        setIsQuickViewOpen(false);
                        navigateTo(`/pharmacy/purchase-orders/${quickViewPO.id}`);
                      }}
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Full Details
                    </Button>
                    {canPurchase && quickViewPO.status === "Draft" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 gap-1.5"
                        onClick={() => {
                          setIsQuickViewOpen(false);
                          navigateTo(`/pharmacy/purchase-orders/${quickViewPO.id}/edit`);
                        }}
                      >
                        <Edit className="w-3.5 h-3.5" /> Edit
                      </Button>
                    )}
                    {canPurchase && quickViewPO.status === "Draft" && (
                      <Button
                        size="sm"
                        className="flex-1 gap-1.5"
                        style={{ backgroundColor: "var(--brand-primary)" }}
                        onClick={async () => {
                          try {
                            await pharmacyService.updatePurchaseOrderStatus(quickViewPO.id, "Ordered");
                            toast.success(`${quickViewPO.code} sent to supplier!`);
                            setIsQuickViewOpen(false);
                            await loadPurchaseOrders();
                          } catch (error) {
                            toast.error(error instanceof Error ? error.message : "Failed to update order");
                          }
                        }}
                      >
                        <Send className="w-3.5 h-3.5" /> Place
                      </Button>
                    )}
                    {canPurchase && (quickViewPO.status === "Ordered" || quickViewPO.status === "Partially Received") && (
                      <Button
                        size="sm"
                        className="flex-1 gap-1.5"
                        style={{ backgroundColor: "#10b981" }}
                        onClick={async () => {
                          try {
                            await receivePurchaseOrderFully(quickViewPO);
                            setIsQuickViewOpen(false);
                          } catch (error) {
                            toast.error(error instanceof Error ? error.message : "Failed to receive order");
                          }
                        }}
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" /> Receive
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
        </SheetContent>
      </Sheet>
    </>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600, color }}>{value}</div>
      <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{label}</div>
    </div>
  );
}






