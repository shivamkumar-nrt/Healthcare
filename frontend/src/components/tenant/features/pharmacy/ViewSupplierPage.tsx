"use client";

import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
/* eslint-disable react/no-unescaped-entities */
// @ts-nocheck
import { useMemo, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  Edit,
  ArrowLeft,
  Truck,
  Star,
  Hash,
  FileText,
  Clock,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import {
  pharmacyService,
  PharmacyMedicine,
  PharmacyPurchaseOrder,
  PharmacySupplier,
} from "@/services/pharmacy.service";
import { displayRef } from "@/lib/display-ref";

const poStatusConfig: Record<string, { color: string; bg: string }> = {
  Draft: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  Ordered: { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  "Partially Received": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Received: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Cancelled: { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

export function ViewSupplierPage() {
  const { id } = useParams();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canStock = can("pharmacy.inventory", "stock");

  const [supplier, setSupplier] = useState<PharmacySupplier | null>(null);
  const [purchaseOrders, setPurchaseOrders] = useState<PharmacyPurchaseOrder[]>([]);
  const [medicines, setMedicines] = useState<PharmacyMedicine[]>([]);

  useEffect(() => {
    const loadData = async () => {
      if (typeof id !== "string") {
        return;
      }

      try {
        const [supplierResponse, poResponse, medicinesResponse] = await Promise.all([
          pharmacyService.getSupplierById(id),
          pharmacyService.listPurchaseOrders({ page: 1, limit: 100 }),
          pharmacyService.listMedicines({ page: 1, limit: 100 }),
        ]);

        setSupplier(supplierResponse);
        setPurchaseOrders(poResponse.data);
        setMedicines(medicinesResponse.data);
      } catch (error) {
        setSupplier(null);
        setPurchaseOrders([]);
        setMedicines([]);
        toast.error(error instanceof Error ? error.message : "Failed to load supplier");
      }
    };

    loadData();
  }, [id]);

  const supplierPOs = useMemo(() => {
    if (!supplier) return [];
    return purchaseOrders
      .filter((po) => po.supplierId === supplier.id)
      .sort((a, b) => new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime());
  }, [supplier, purchaseOrders]);

  const supplierMedicines = useMemo(() => {
    if (!supplier) return [];
    return medicines.filter((m) => m.supplierId === supplier.id);
  }, [supplier, medicines]);

  const formatDate = (d: string) => {
    if (!d) return "—";
    return new Date(d + "T00:00:00").toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const formatCurrency = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

  /**
   * Whether the licence on record has stopped being one.
   *
   * Compared as ISO strings against today rather than parsed into dates: the
   * API sends a plain date and a timezone-shifted parse can move a licence
   * across midnight, which would mark a valid supplier lapsed for the people
   * working latest.
   */
  const licenceLapsed = Boolean(
    supplier?.drugLicenseValidUpto &&
      supplier.drugLicenseValidUpto < new Date().toISOString().slice(0, 10),
  );

  if (!supplier) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <Truck className="w-12 h-12 mx-auto text-gray-200 dark:text-zinc-700 mb-3" />
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>
            Supplier Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The supplier you're looking for doesn't exist.
          </p>
          <Button onClick={() => navigateTo("/pharmacy/suppliers")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Suppliers
          </Button>
        </div>
      </div>
    );
  }

  const isActive = supplier.status === "Active";
  const totalPOValue = supplierPOs
    .filter((po) => po.status !== "Cancelled")
    .reduce((s, po) => s + po.totalAmount, 0);
  const receivedPOs = supplierPOs.filter((po) => po.status === "Received").length;
  const pendingPOs = supplierPOs.filter((po) => po.status === "Ordered" || po.status === "Partially Received").length;

  const initials = supplier.name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  // Days since supplier onboarded
  const daysSinceCreated = Math.floor(
    (new Date("2026-03-13").getTime() - new Date(supplier.createdDate).getTime()) / (1000 * 60 * 60 * 24)
  );
  const monthsSince = Math.floor(daysSinceCreated / 30);

  const renderStars = (rating: number) => (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className="w-4 h-4"
          fill={star <= Math.floor(rating) ? "#f59e0b" : "none"}
          stroke={star <= Math.ceil(rating) ? "#f59e0b" : "#d1d5db"}
        />
      ))}
      <span className="text-sm text-gray-900 dark:text-white ml-2" style={{ fontWeight: 600 }}>
        {rating} / 5
      </span>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Supplier Details"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: "Suppliers", onClick: () => navigateTo("/pharmacy/suppliers") },
          { label: supplier.name },
        ]}
        actions={
          canStock
            ? [
                {
                  label: "Edit Supplier",
                  icon: Edit,
                  onClick: () => navigateTo(`/pharmacy/suppliers/${supplier.id}/edit`),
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
                    {supplier.name}
                  </h2>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge
                      variant="outline"
                      className="text-xs border-0 px-2.5 py-0.5"
                      style={{
                        backgroundColor: isActive ? "rgba(16,185,129,0.12)" : "rgba(107,114,128,0.12)",
                        color: isActive ? "#10b981" : "#6b7280",
                        fontWeight: 600,
                      }}
                    >
                      {supplier.status}
                    </Badge>
                    <Badge variant="outline" className="text-xs border-gray-200 dark:border-zinc-700">
                      {supplier.paymentTerms}
                    </Badge>
                  </div>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  {supplier.contactPerson} · {supplier.phone}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                  {supplier.code} · Partner for {monthsSince} months
                </p>
              </div>
              {/* Stats */}
              <div className="flex gap-3 shrink-0 flex-wrap">
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg" style={{ fontWeight: 600, color: "#f59e0b" }}>{supplier.rating}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Rating</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{supplier.totalOrders}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Orders</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg" style={{ fontWeight: 600, color: "var(--brand-primary)" }}>{formatCurrency(totalPOValue)}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Total Value</div>
                </div>
              </div>
            </div>
          </div>

          {/* ═══════════ Contact Details ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Contact Details
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Primary contact person, communication channels, and address.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="Contact Person" value={supplier.contactPerson} />
                <Field label="Phone" value={supplier.phone} />
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <Field label="Email" value={supplier.email} />
                <Field label="Address" value={supplier.address} />
              </div>
            </div>
          </div>

          {/* ═══════════ Legal & Compliance ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Legal & Compliance
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                GST registration, drug license, and regulatory details.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">GSTIN</p>
                  <div className="inline-flex items-center gap-2 p-2.5 rounded-lg bg-blue-50 dark:bg-blue-900/10 border border-blue-200 dark:border-blue-800/40">
                    <Hash className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span className="text-sm text-blue-700 dark:text-blue-300" style={{ fontWeight: 500 }}>
                      {supplier.gstin}
                    </span>
                  </div>
                </div>
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Drug License</p>
                  <div className="inline-flex items-center gap-2 p-2.5 rounded-lg bg-green-50 dark:bg-green-900/10 border border-green-200 dark:border-green-800/40">
                    <FileText className="w-4 h-4 text-green-600 dark:text-green-400" />
                    <span className="text-sm text-green-700 dark:text-green-300" style={{ fontWeight: 500 }}>
                      {supplier.drugLicense}
                    </span>
                  </div>
                </div>
                {/*
                  The date, next to the number it qualifies.
                  A licence number stays perfectly readable after the licence
                  has stopped being one, so showing the number in green with
                  no date beside it is how a lapsed dealer reads as a checked
                  one. Green only while it is actually valid.
                */}
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Licence valid up to</p>
                  {supplier.drugLicenseValidUpto ? (
                    <div
                      className={`inline-flex items-center gap-2 p-2.5 rounded-lg border ${
                        licenceLapsed
                          ? "bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-800/40"
                          : "bg-green-50 dark:bg-green-900/10 border-green-200 dark:border-green-800/40"
                      }`}
                    >
                      <FileText
                        className={`w-4 h-4 ${
                          licenceLapsed
                            ? "text-red-600 dark:text-red-400"
                            : "text-green-600 dark:text-green-400"
                        }`}
                      />
                      <span
                        className={`text-sm ${
                          licenceLapsed
                            ? "text-red-700 dark:text-red-300"
                            : "text-green-700 dark:text-green-300"
                        }`}
                        style={{ fontWeight: 500 }}
                      >
                        {supplier.drugLicenseValidUpto}
                        {licenceLapsed ? " — lapsed" : ""}
                      </span>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500 dark:text-zinc-400 p-2.5">
                      Not recorded — deliveries cannot warn about a licence
                      nobody has dated.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* ═══════════ Business Details ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Business Details
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Payment terms, rating, order history, and partnership duration.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-4">
                <Field label="Payment Terms" value={supplier.paymentTerms} />
                <Field label="Total Orders" value={supplier.totalOrders.toString()} />
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Total PO Value</p>
                  <p className="text-sm" style={{ fontWeight: 500, color: "var(--brand-primary)" }}>
                    {formatCurrency(totalPOValue)}
                  </p>
                </div>
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <Field label="Last Order Date" value={formatDate(supplier.lastOrderDate)} />
                <Field label="Supplier Since" value={formatDate(supplier.createdDate)} />
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Supplier Rating</p>
                  {renderStars(supplier.rating)}
                </div>
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <Field label="Received POs" value={receivedPOs.toString()} />
                <Field label="Pending POs" value={pendingPOs.toString()} />
                <Field label="Medicines Supplied" value={supplierMedicines.length.toString()} />
              </div>
            </div>
          </div>

          {/* ═══════════ Supplied Medicines ═══════════ */}
          {supplierMedicines.length > 0 && (
            <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
              <div className="mb-4">
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                  Supplied Medicines
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {supplierMedicines.length} medicine{supplierMedicines.length !== 1 ? "s" : ""} sourced from this supplier.
                </p>
              </div>
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                <div className="grid grid-cols-[1fr_100px_100px_80px] px-4 py-2.5 bg-gray-50 dark:bg-zinc-900/50 border-b border-gray-200 dark:border-zinc-800">
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Medicine</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Stock</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Price</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Status</span>
                </div>
                <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                  {supplierMedicines.map((med) => {
                    const statusColor =
                      med.status === "In Stock" ? "#10b981" :
                      med.status === "Low Stock" ? "#f59e0b" :
                      med.status === "Out of Stock" ? "#ef4444" :
                      med.status === "Expired" ? "#6b7280" : "#f97316";
                    return (
                      <div
                        key={med.id}
                        className="grid grid-cols-[1fr_100px_100px_80px] px-4 py-3 items-center hover:bg-gray-50 dark:hover:bg-zinc-900/30 cursor-pointer transition-colors"
                        onClick={() => navigateTo(`/pharmacy/medicines/${med.id}`)}
                      >
                        <div className="min-w-0">
                          <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{med.name}</p>
                          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{med.category} · {med.strength}</p>
                        </div>
                        <div className="text-center">
                          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{med.stockQty}</span>
                        </div>
                        <div className="text-right">
                          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{formatCurrency(med.sellingPrice)}</span>
                        </div>
                        <div className="text-center">
                          <span
                            className="text-[0.625rem] px-1.5 py-0.5 rounded"
                            style={{
                              backgroundColor: statusColor + "15",
                              color: statusColor,
                              fontWeight: 600,
                            }}
                          >
                            {med.status}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ═══════════ Purchase Order History ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6">
            <div className="mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Purchase Order History
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {supplierPOs.length} purchase order{supplierPOs.length !== 1 ? "s" : ""} recorded with this supplier.
              </p>
            </div>

            {supplierPOs.length > 0 ? (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                {/* Table Header */}
                <div className="grid grid-cols-[40px_1fr_100px_100px_120px_80px] px-4 py-2.5 bg-gray-50 dark:bg-zinc-900/50 border-b border-gray-200 dark:border-zinc-800">
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>#</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>PO Number</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Items</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Amount</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Date</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Status</span>
                </div>
                {/* Rows */}
                <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                  {supplierPOs.map((po, idx) => {
                    const cfg = poStatusConfig[po.status] || poStatusConfig["Draft"];
                    return (
                      <div
                        key={po.id}
                        className="grid grid-cols-[40px_1fr_100px_100px_120px_80px] px-4 py-3 items-center hover:bg-gray-50 dark:hover:bg-zinc-900/30 cursor-pointer transition-colors"
                        onClick={() => navigateTo(`/pharmacy/purchase-orders/${po.id}`)}
                      >
                        <span className="text-xs text-gray-400 dark:text-zinc-500">{idx + 1}</span>
                        <div className="min-w-0">
                          <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{displayRef(po.id)}</p>
                          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate">{po.notes || "No notes"}</p>
                        </div>
                        <div className="text-center">
                          <span className="text-sm text-gray-600 dark:text-zinc-300">
                            {po.items.length} item{po.items.length !== 1 ? "s" : ""}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                            {formatCurrency(po.totalAmount)}
                          </span>
                        </div>
                        <span className="text-xs text-gray-500 dark:text-zinc-400 text-right">{formatDate(po.orderDate)}</span>
                        <div className="text-center">
                          <span
                            className="text-[0.625rem] px-1.5 py-0.5 rounded"
                            style={{
                              backgroundColor: cfg.bg,
                              color: cfg.color,
                              fontWeight: 600,
                            }}
                          >
                            {po.status}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg p-8 text-center">
                <Clock className="w-8 h-8 mx-auto text-gray-300 dark:text-zinc-600 mb-2" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">No purchase orders with this supplier yet</p>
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





