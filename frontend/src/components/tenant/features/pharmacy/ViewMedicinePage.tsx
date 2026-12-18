"use client";

import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
/* eslint-disable react/no-unescaped-entities */
// @ts-nocheck
import { useMemo, useState, useEffect } from "react";
import { useParams } from "next/navigation";
import {
  Edit,
  ArrowLeft,
  Pill,
  Factory,
  Package,
  MapPin,
  IndianRupee,
  Hash,
  Calendar,
  Shield,
  Thermometer,
  AlertTriangle,
  Ban,
  Barcode,
  Truck,
  Clock,
  ArrowUpRight,
  ArrowDownRight,
  RotateCcw,
  Trash2,
  Minus,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import {
  pharmacyService,
  PharmacyMedicine,
  PharmacyStockTransaction,
} from "@/services/pharmacy.service";
import { useStockSupplyMode } from "@/components/tenant/features/pharmacy/use-stock-supply-mode";

const statusConfig: Record<string, { color: string; bg: string }> = {
  "In Stock": { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  "Low Stock": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  "Out of Stock": { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
  "Expired": { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  "Near Expiry": { color: "#f97316", bg: "rgba(249,115,22,0.12)" },
};

const txTypeConfig: Record<string, { color: string; icon: typeof TrendingUp }> = {
  "Stock In": { color: "#10b981", icon: ArrowUpRight },
  "Stock Out": { color: "#ef4444", icon: ArrowDownRight },
  "Dispensed": { color: "#f59e0b", icon: Minus },
  "Returned": { color: "var(--brand-primary)", icon: RotateCcw },
  "Expired Removal": { color: "#6b7280", icon: Trash2 },
  "Adjustment": { color: "#8b5cf6", icon: TrendingUp },
};

export function ViewMedicinePage() {
  // Godown figures and actions show only in godown mode.
  const { mode: supplyMode } = useStockSupplyMode();
  const { id } = useParams();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canStock = can("pharmacy.inventory", "stock");

  const [medicine, setMedicine] = useState<PharmacyMedicine | null>(null);
  const [stockTransactions, setStockTransactions] = useState<PharmacyStockTransaction[]>([]);

  useEffect(() => {
    const loadData = async () => {
      if (typeof id !== "string") {
        return;
      }

      try {
        const [medicineResponse, txResponse] = await Promise.all([
          pharmacyService.getMedicineById(id),
          pharmacyService.listMedicineStockTransactions(id, 1, 200),
        ]);
        setMedicine(medicineResponse);
        setStockTransactions(txResponse.data);
      } catch (error) {
        setMedicine(null);
        setStockTransactions([]);
        toast.error(error instanceof Error ? error.message : "Failed to load medicine");
      }
    };

    loadData();
  }, [id]);

  const stockHistory = useMemo(() => {
    if (!medicine) return [];
    return stockTransactions
      .filter((tx) => tx.medicineId === medicine.id)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [medicine, stockTransactions]);

  if (!medicine) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <Pill className="w-12 h-12 mx-auto text-gray-200 dark:text-zinc-700 mb-3" />
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>
            Medicine Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The medicine you're looking for doesn't exist.
          </p>
          <Button onClick={() => navigateTo("/pharmacy/medicines")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Medicines
          </Button>
        </div>
      </div>
    );
  }

  const cfg = statusConfig[medicine.status] || statusConfig["In Stock"];
  const formatCurrency = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const formatDate = (d: string) => {
    if (!d) return "—";
    return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  };

  const totalStockQty = medicine.totalStockQty ?? medicine.stockQty;
  const warehouseStockQty = medicine.warehouseStockQty ?? 0;
  const pharmacyStockQty = medicine.pharmacyStockQty ?? 0;
  const stockPercent = medicine.maxStockLevel > 0
    ? Math.min(100, (totalStockQty / medicine.maxStockLevel) * 100)
    : 0;
  const stockBarColor = totalStockQty === 0 ? "#ef4444" : totalStockQty <= medicine.minStockLevel ? "#f59e0b" : "#10b981";

  const expiry = new Date(medicine.expiryDate);
  const today = new Date("2026-03-13");
  const daysToExpiry = Math.floor((expiry.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  const margin = medicine.purchasePrice > 0 ? Math.round(((medicine.sellingPrice - medicine.purchasePrice) / medicine.purchasePrice) * 100) : 0;

  const initials = medicine.name.slice(0, 2).toUpperCase();

  return (
    <>
      <PageHeader
        title="Medicine Details"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: "Items", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: medicine.name },
        ]}
        actions={
          canStock
            ? [
                {
                  label: "Edit Medicine",
                  icon: Edit,
                  onClick: () => navigateTo(`/pharmacy/medicines/${medicine.id}/edit`),
                  variant: "primary" as const,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* ═══════════ Profile Header ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback
                  className="text-white text-2xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {medicine.name}
                  </h2>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge
                      variant="outline"
                      className="text-xs border-0 px-2.5 py-0.5"
                      style={{ backgroundColor: cfg.bg, color: cfg.color, fontWeight: 600 }}
                    >
                      {medicine.status}
                    </Badge>
                    <Badge variant="outline" className="text-xs border-gray-200 dark:border-zinc-700">
                      Schedule {medicine.schedule}
                    </Badge>
                    {medicine.prescriptionRequired && (
                      <Badge
                        variant="outline"
                        className="text-xs border-0"
                        style={{ backgroundColor: "rgba(239,68,68,0.08)", color: "#ef4444", fontWeight: 500 }}
                      >
                        <Shield className="w-3 h-3 mr-1" /> Rx Required
                      </Badge>
                    )}
                  </div>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  {medicine.genericName} · {medicine.category}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                  {medicine.code} · {medicine.manufacturer} · Batch {medicine.batchNo}
                </p>
              </div>
              {/* Stats */}
              <div className="flex gap-3 shrink-0 flex-wrap">
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg" style={{ fontWeight: 600, color: stockBarColor }}>{totalStockQty}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Total Stock</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg" style={{ fontWeight: 600, color: "var(--brand-primary)" }}>{formatCurrency(medicine.sellingPrice)}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Price</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{formatDate(medicine.expiryDate).replace(/ \d{4}$/, "")}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Expiry</div>
                </div>
              </div>
            </div>
          </div>

          {/* ═══════════ Stock Level Section ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Stock Level
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {supplyMode === "godown"
                  ? "Godown, pharmacy, and total inventory status."
                  : "Pharmacy and total inventory status."}
              </p>
            </div>
            <div className="flex items-center justify-between text-xs text-gray-500 dark:text-zinc-400 mb-1.5">
              <span>
                <span style={{ fontWeight: 600, color: stockBarColor }}>{totalStockQty}</span> of {medicine.maxStockLevel} units
              </span>
              <span>{Math.round(stockPercent)}%</span>
            </div>
            <div className="w-full h-2.5 bg-gray-200 dark:bg-zinc-700 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${stockPercent}%`, backgroundColor: stockBarColor }}
              />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mt-4">
              {supplyMode === "godown" ? (
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Godown Stock</p>
                  <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{warehouseStockQty}</p>
                </div>
              ) : null}
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Pharmacy Stock</p>
                <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{pharmacyStockQty}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Minimum Level</p>
                <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{medicine.minStockLevel}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Reorder Level</p>
                <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{medicine.reorderLevel}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Maximum Level</p>
                <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{medicine.maxStockLevel}</p>
              </div>
            </div>
            {/* Expiry Alert */}
            {daysToExpiry <= 90 && (
              <div
                className="flex items-start gap-3 mt-4 p-3 rounded-lg"
                style={{
                  backgroundColor: daysToExpiry <= 0 ? "rgba(239,68,68,0.06)" : "rgba(249,115,22,0.06)",
                  border: `1px solid ${daysToExpiry <= 0 ? "rgba(239,68,68,0.15)" : "rgba(249,115,22,0.15)"}`,
                }}
              >
                <AlertTriangle
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{ color: daysToExpiry <= 0 ? "#ef4444" : "#f97316" }}
                />
                <div>
                  <p className="text-sm" style={{ fontWeight: 600, color: daysToExpiry <= 0 ? "#ef4444" : "#f97316" }}>
                    {daysToExpiry <= 0 ? "EXPIRED" : "Expiring Soon"}
                  </p>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                    {daysToExpiry <= 0
                      ? `This batch expired ${Math.abs(daysToExpiry)} days ago. Remove from dispensing immediately.`
                      : `This batch expires in ${daysToExpiry} days. Plan replacement stock.`}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* ═══════════ Medicine Details Section ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Medicine Details
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Product information, identification, and supply chain.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="Generic Name" value={medicine.genericName} />
                <Field label="Category" value={medicine.category} />
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="Manufacturer" value={medicine.manufacturer} />
                <Field label="Supplier" value={medicine.supplierName} />
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="Pack Size" value={medicine.packSize} />
                <Field label="Strength" value={medicine.strength} />
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="HSN Code" value={medicine.hsnCode} />
                <Field label="Barcode" value={medicine.barcode || "—"} />
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="Batch Number" value={medicine.batchNo} />
                <Field label="Rack Location" value={medicine.rackLocation} />
              </div>
            </div>
          </div>

          {/* ═══════════ Pricing Section ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Pricing & Financials
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Purchase cost, selling price, margins, and tax details.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-4">
                <Field label="Purchase Price" value={formatCurrency(medicine.purchasePrice)} />
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Selling Price</p>
                  <p className="text-sm" style={{ fontWeight: 500, color: "var(--brand-primary)" }}>{formatCurrency(medicine.sellingPrice)}</p>
                </div>
                <Field label="MRP" value={formatCurrency(medicine.mrp)} />
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <Field label="GST" value={`${medicine.gstPercent}%`} />
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Margin</p>
                  <p className="text-sm" style={{ fontWeight: 500, color: "#10b981" }}>
                    {formatCurrency(medicine.sellingPrice - medicine.purchasePrice)} ({margin}%)
                  </p>
                </div>
                <Field label="Total Stock Value" value={formatCurrency(totalStockQty * medicine.purchasePrice)} />
              </div>
            </div>
          </div>

          {/* ═══════════ Composition Section ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Composition
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Active ingredients and formulation details.
              </p>
            </div>
            <div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900/50 border border-gray-200 dark:border-zinc-800">
                <p className="text-sm text-gray-700 dark:text-zinc-300 leading-relaxed">{medicine.composition}</p>
              </div>
            </div>
          </div>

          {/* ═══════════ Storage & Safety Section ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Storage & Safety
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Storage conditions, side effects, and contraindications.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Storage Condition</p>
                <div className="inline-flex items-center gap-2 p-2.5 rounded-lg bg-blue-50 dark:bg-blue-900/10 border border-blue-200 dark:border-blue-800/40">
                  <Thermometer className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span className="text-sm text-blue-700 dark:text-blue-300" style={{ fontWeight: 500 }}>
                    {medicine.storageCondition}
                  </span>
                </div>
              </div>
              {medicine.sideEffects && (
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Side Effects</p>
                  <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-50/60 dark:bg-amber-900/5 border border-amber-200/60 dark:border-amber-800/30">
                    <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                    <p className="text-sm text-gray-900 dark:text-white">{medicine.sideEffects}</p>
                  </div>
                </div>
              )}
              {medicine.contraindications && (
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Contraindications</p>
                  <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50/60 dark:bg-red-900/5 border border-red-200/60 dark:border-red-800/30">
                    <Ban className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                    <p className="text-sm text-gray-900 dark:text-white">{medicine.contraindications}</p>
                  </div>
                </div>
              )}
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Prescription Status</p>
                  <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>
                    {medicine.prescriptionRequired ? "Prescription Required" : "Over the Counter (OTC)"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Drug Schedule</p>
                  <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>
                    {medicine.schedule === "OTC" ? "OTC" : `Schedule ${medicine.schedule}`}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* ═══════════ Important Dates Section ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Important Dates
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Manufacturing, expiry, and system dates.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="Manufacturing Date" value={formatDate(medicine.mfgDate)} />
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Expiry Date</p>
                  <p
                    className="text-sm"
                    style={{
                      fontWeight: 500,
                      color: daysToExpiry <= 0 ? "#ef4444" : daysToExpiry <= 90 ? "#f97316" : undefined,
                    }}
                  >
                    {formatDate(medicine.expiryDate)}
                    {daysToExpiry > 0 && daysToExpiry <= 90 && (
                      <span className="ml-1 text-xs">({daysToExpiry} days left)</span>
                    )}
                    {daysToExpiry <= 0 && (
                      <span className="ml-1 text-xs">(Expired)</span>
                    )}
                  </p>
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="Last Restocked" value={formatDate(medicine.lastRestocked)} />
                <Field label="Added to System" value={formatDate(medicine.createdDate)} />
              </div>
            </div>
          </div>

          {/* ═══════════ Stock History Section — Full Width ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6">
            <div className="mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Stock History
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {stockHistory.length} transaction{stockHistory.length !== 1 ? "s" : ""} recorded for this medicine.
              </p>
            </div>

            {stockHistory.length > 0 ? (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                {/* Table Header */}
                <div className="grid grid-cols-[40px_1fr_80px_80px_100px] md:grid-cols-[40px_1fr_100px_100px_120px] px-4 py-2.5 bg-gray-50 dark:bg-zinc-900/50 border-b border-gray-200 dark:border-zinc-800">
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>#</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Type</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Qty</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Balance</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Date</span>
                </div>
                {/* Rows */}
                <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                  {stockHistory.map((tx, idx) => {
                    const txCfg = txTypeConfig[tx.type] || txTypeConfig["Adjustment"];
                    const Icon = txCfg.icon;
                    const isIn = tx.type === "Stock In" || tx.type === "Returned";
                    return (
                      <div key={tx.id} className="grid grid-cols-[40px_1fr_80px_80px_100px] md:grid-cols-[40px_1fr_100px_100px_120px] px-4 py-3 items-center">
                        <span className="text-xs text-gray-400 dark:text-zinc-500">{idx + 1}</span>
                        <div className="flex items-center gap-2 min-w-0">
                          <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: txCfg.color }} />
                          <div className="min-w-0">
                            <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{tx.type}</p>
                            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate">{tx.notes}</p>
                          </div>
                        </div>
                        <div className="text-center">
                          <span
                            className="text-xs px-1.5 py-0.5 rounded"
                            style={{
                              backgroundColor: `color-mix(in srgb, ${txCfg.color} 7%, transparent)`,
                              color: txCfg.color,
                              fontWeight: 600,
                            }}
                          >
                            {isIn ? "+" : "−"}{tx.qty}
                          </span>
                        </div>
                        <div className="text-center">
                          <span className="text-xs text-gray-600 dark:text-zinc-400">
                            {tx.previousQty} → {tx.newQty}
                          </span>
                        </div>
                        <span className="text-xs text-gray-500 dark:text-zinc-400 text-right">{formatDate(tx.date)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg p-8 text-center">
                <Clock className="w-8 h-8 mx-auto text-gray-300 dark:text-zinc-600 mb-2" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">No stock transactions recorded yet</p>
              </div>
            )}
          </div>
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





