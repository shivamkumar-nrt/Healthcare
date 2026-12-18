"use client";

import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useEffect, useState } from "react";

import {
  Pill,
  TrendingUp,
  AlertTriangle,
  Package,
  ShoppingCart,
  Store,
  Clock,
  ChevronRight,
  XCircle,
  Truck,
  BarChart3,
  Boxes,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { useChartColors } from "@/components/tenant/dashboard/hooks/useChartColors";
import { toast } from "sonner";
import {
  pharmacyService,
  PharmacyMedicine,
  PharmacyPurchaseOrder,
  PharmacySalesReport,
  PharmacySupplier,
} from "@/services/pharmacy.service";
import { useStockSupplyMode } from "@/components/tenant/features/pharmacy/use-stock-supply-mode";

/**
 * Everything on this screen now comes from the API.
 *
 * It did not. "Today Dispensed" was the literal 63, "Today Revenue" the
 * literal ₹18.5k, the seven-day trend was a fixed array dated 12–18 March, and
 * the category pie and top-selling bars were invented lists of medicines this
 * clinic does not stock. They looked exactly like the tiles beside them that
 * were real, which is what made them dangerous: this is the first screen
 * anybody opens in the morning, and an owner reading a made-up revenue figure
 * makes a real decision on it.
 *
 * A dashboard that cannot answer honestly should say so. Where there is no
 * data the panels now render an empty state rather than a plausible shape.
 */

const CATEGORY_COLOURS = [
  "var(--brand-primary)",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ef4444",
  "#0ea5e9",
];

// ── Helpers ──
const formatINR = (val: number) => "₹" + val.toLocaleString("en-IN");

const ChartTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 shadow-lg">
      <p className="text-xs text-gray-500 dark:text-zinc-400 mb-1" style={{ fontWeight: 500 }}>{label}</p>
      {payload.map((p: any, i: number) => (
        <p key={i} className="text-xs" style={{ color: p.color, fontWeight: 600 }}>
          {p.name}: {p.value}
        </p>
      ))}
    </div>
  );
};

export function PharmacyDashboardPage() {
  // Godown figures and actions show only in godown mode.
  const { mode: supplyMode } = useStockSupplyMode();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canSell = can("pharmacy.dispensing", "issue");
  const canStock = can("pharmacy.inventory", "stock");
  const cc = useChartColors();
  const [medicines, setMedicines] = useState<PharmacyMedicine[]>([]);
  const [suppliers, setSuppliers] = useState<PharmacySupplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PharmacyPurchaseOrder[]>([]);
  const [today, setToday] = useState<PharmacySalesReport | null>(null);
  const [week, setWeek] = useState<PharmacySalesReport | null>(null);
  const [month, setMonth] = useState<PharmacySalesReport | null>(null);
  const [lastMonth, setLastMonth] = useState<PharmacySalesReport | null>(null);

  useEffect(() => {
    const loadData = async () => {
      const iso = (date: Date) =>
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      const now = new Date();
      const todayIso = iso(now);
      const weekStart = new Date(now);
      weekStart.setDate(weekStart.getDate() - 6);
      const monthStart = iso(new Date(now.getFullYear(), now.getMonth(), 1));
      const prevMonthStart = iso(
        new Date(now.getFullYear(), now.getMonth() - 1, 1),
      );
      const prevMonthEnd = iso(new Date(now.getFullYear(), now.getMonth(), 0));

      try {
        const [
          medicinesResponse,
          suppliersResponse,
          poResponse,
          todayReport,
          weekReport,
          monthReport,
          lastMonthReport,
        ] = await Promise.all([
          pharmacyService.listMedicines({ page: 1, limit: 100 }),
          pharmacyService.listSuppliers({ page: 1, limit: 100 }),
          pharmacyService.listPurchaseOrders({ page: 1, limit: 100 }),
          pharmacyService.buildSalesReport({
            dateFrom: todayIso,
            dateTo: todayIso,
            groupBy: "item",
          }),
          pharmacyService.buildSalesReport({
            dateFrom: iso(weekStart),
            dateTo: todayIso,
            groupBy: "day",
          }),
          pharmacyService.buildSalesReport({
            dateFrom: monthStart,
            dateTo: todayIso,
            groupBy: "item",
          }),
          pharmacyService.buildSalesReport({
            dateFrom: prevMonthStart,
            dateTo: prevMonthEnd,
            groupBy: "item",
          }),
        ]);
        setMedicines(medicinesResponse.data);
        setSuppliers(suppliersResponse.data);
        setPurchaseOrders(poResponse.data);
        setToday(todayReport);
        setWeek(weekReport);
        setMonth(monthReport);
        setLastMonth(lastMonthReport);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load dashboard data");
      }
    };

    loadData();
  }, []);

  // Derived stats
  const totalMedicines = medicines.length;
  const inStock = medicines.filter((m) => m.status === "In Stock").length;
  const lowStock = medicines.filter((m) => m.status === "Low Stock").length;
  const outOfStock = medicines.filter((m) => m.status === "Out of Stock").length;
  const nearExpiry = medicines.filter((m) => m.status === "Near Expiry").length;
  const expired = medicines.filter((m) => m.status === "Expired").length;
  const pendingPOs = purchaseOrders.filter((po: any) => po.status === "Pending" || po.status === "Ordered").length;
  const totalStockQty = medicines.reduce((acc, m) => acc + (m.totalStockQty ?? m.stockQty), 0);
  const warehouseStockQty = medicines.reduce((acc, m) => acc + (m.warehouseStockQty ?? 0), 0);
  const pharmacyStockQty = medicines.reduce((acc, m) => acc + (m.pharmacyStockQty ?? 0), 0);
  const totalStockValue = medicines.reduce((acc, m) => acc + m.sellingPrice * (m.totalStockQty ?? m.stockQty), 0);

  const todayDispensed = today?.totals.qty ?? 0;
  const todayRevenue = today?.totals.netAmount ?? 0;

  /**
   * The seven-day trend, one point per day including days with no sales.
   *
   * The API returns only days that traded, so a quiet Sunday would otherwise
   * close the gap and make the week look busier than it was.
   */
  const dispensingTrend = (() => {
    const byDay = new Map(
      (week?.rows ?? []).map((row) => [row.label, row]),
    );
    const points: Array<{ date: string; bills: number; units: number }> = [];
    const cursor = new Date();
    cursor.setDate(cursor.getDate() - 6);
    for (let i = 0; i < 7; i += 1) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
      const row = byDay.get(key);
      points.push({
        date: cursor.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
        }),
        bills: row?.billCount ?? 0,
        units: row?.qty ?? 0,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    return points;
  })();

  /**
   * Stock split by category, from the medicines already loaded.
   *
   * Share of units rather than of item count: fifty tablets and fifty vials are
   * not the same amount of pharmacy, and counting rows would say they were.
   */
  const categoryStock = (() => {
    const totals = new Map<string, number>();
    for (const medicine of medicines) {
      const qty = medicine.totalStockQty ?? medicine.stockQty ?? 0;
      if (qty <= 0) continue;
      const key = medicine.category?.trim() || "Uncategorised";
      totals.set(key, (totals.get(key) ?? 0) + qty);
    }
    const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, CATEGORY_COLOURS.length - 1);
    const restTotal = sorted
      .slice(CATEGORY_COLOURS.length - 1)
      .reduce((sum, [, qty]) => sum + qty, 0);
    const rows = top.map(([name, qty], index) => ({
      name,
      value: qty,
      color: CATEGORY_COLOURS[index],
    }));
    if (restTotal > 0) {
      rows.push({
        name: "Others",
        value: restTotal,
        color: CATEGORY_COLOURS[CATEGORY_COLOURS.length - 1],
      });
    }
    return rows;
  })();

  const topSellingMeds = (month?.rows ?? [])
    .slice()
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 6)
    .map((row) => ({ name: row.label, qty: row.qty }));

  /**
   * Month-on-month movement, or `null` when last month sold nothing.
   *
   * A percentage against a zero base is not a number, and the tile used to
   * print a fixed "+5%" whatever had happened.
   */
  const revenueTrendPercent = (() => {
    const previous = lastMonth?.totals.netAmount ?? 0;
    const current = month?.totals.netAmount ?? 0;
    if (previous <= 0) return null;
    return Math.round(((current - previous) / previous) * 1000) / 10;
  })();

  const expiringMeds = medicines
    .filter((m) => m.status === "Near Expiry" || m.status === "Expired")
    .slice(0, 5);

  const lowStockMeds = medicines
    .filter((m) => m.status === "Low Stock" || m.status === "Out of Stock")
    .slice(0, 5);
  const quickActions = [
    { label: "Items", icon: Pill, path: "/pharmacy/medicines", color: "text-[var(--brand-primary)]", bg: "bg-[var(--brand-primary)]/10" },
    { label: "Stock Management", icon: Package, path: "/pharmacy/stock", color: "text-green-500", bg: "bg-green-500/10" },
    { label: "Suppliers", icon: Truck, path: "/pharmacy/suppliers", color: "text-amber-500", bg: "bg-amber-500/10" },
    { label: "Purchase Orders", icon: ShoppingCart, path: "/pharmacy/purchase-orders", color: "text-violet-500", bg: "bg-violet-500/10" },
  ];

  return (
    <>
      <PageHeader
        title="Pharmacy Dashboard"
        breadcrumbs={[{ label: "Pharmacy" }, { label: "Dashboard" }]}
        actions={[
          ...(canSell
            ? [
          {
            /*
             * The counter, one click from the first screen of the morning.
             *
             * The POS group now opens on its settings, so this is the route a
             * person about to serve a customer takes — and it is the busiest
             * action in the module, which is why it sits in the header rather
             * than among the quick-action tiles below.
             */
            label: "POS",
            // A till of its own, not the cart already used for purchase orders.
            icon: Store,
            onClick: () => navigateTo("/pharmacy/pos"),
            variant: "outline" as const,
          },
              ]
            : []),
          ...(canStock
            ? [
                {
                  label: "Add Items",
                  icon: Pill,
                  onClick: () => navigateTo("/pharmacy/medicines/create"),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* ── KPI Cards ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Total Medicines</span>
              <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                <Pill className="w-4 h-4 text-[var(--brand-primary)]" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{totalMedicines}</div>
            <span className="text-xs text-green-600 dark:text-green-400" style={{ fontWeight: 500 }}>{inStock} in stock</span>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Total Stock Value</span>
              <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center">
                <Package className="w-4 h-4 text-green-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{formatINR(totalStockValue)}</div>
            <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>
              {supplyMode === "godown"
                ? `WH ${warehouseStockQty.toLocaleString()} · PH ${pharmacyStockQty.toLocaleString()} · Total ${totalStockQty.toLocaleString()}`
                : `PH ${pharmacyStockQty.toLocaleString()} · Total ${totalStockQty.toLocaleString()}`}
            </span>
            {revenueTrendPercent !== null ? (
              <div className="flex items-center gap-1 mt-0.5">
                <span
                  className={`text-xs flex items-center gap-0.5 ${
                    revenueTrendPercent >= 0
                      ? "text-green-600 dark:text-green-400"
                      : "text-red-600 dark:text-red-400"
                  }`}
                  style={{ fontWeight: 500 }}
                >
                  <TrendingUp className="w-3 h-3" />
                  {revenueTrendPercent >= 0 ? "+" : ""}
                  {revenueTrendPercent}%
                </span>
                <span className="text-xs text-gray-400 dark:text-zinc-500">
                  sales vs last month
                </span>
              </div>
            ) : null}
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Low Stock Alerts</span>
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{lowStock + outOfStock}</div>
            <span className="text-xs text-red-600 dark:text-red-400" style={{ fontWeight: 500 }}>{outOfStock} out of stock</span>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Near Expiry</span>
              <div className="w-8 h-8 rounded-lg bg-red-500/10 flex items-center justify-center">
                <Clock className="w-4 h-4 text-red-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{nearExpiry + expired}</div>
            <span className="text-xs text-red-600 dark:text-red-400" style={{ fontWeight: 500 }}>{expired} expired</span>
          </div>
        </div>

        {/* ── Secondary Stats ── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{todayDispensed.toLocaleString("en-IN")}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Today Dispensed</span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-purple-500 shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{pendingPOs}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Pending POs</span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <Boxes className="w-4 h-4 text-amber-500 shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{suppliers.filter((s) => s.status === "Active").length}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Active Suppliers</span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-green-500 shrink-0" />
              <div>
                <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{formatINR(Math.round(todayRevenue))}</div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Today Revenue</span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Quick Navigation ── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {quickActions.map((item) => (
            <Button
              key={item.label}
              variant="outline"
              className="h-auto py-3 px-4 justify-start gap-3 border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700"
              onClick={() => navigateTo(item.path)}
            >
              <div className={`w-9 h-9 rounded-lg ${item.bg} flex items-center justify-center shrink-0`}>
                <item.icon className={`w-4.5 h-4.5 ${item.color}`} />
              </div>
              <div className="text-left">
                <span className="text-sm text-gray-900 dark:text-white block" style={{ fontWeight: 500 }}>{item.label}</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">View &rarr;</span>
              </div>
            </Button>
          ))}
        </div>

        {/* ── Charts Row ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Dispensing Trend — Last 7 Days</h3>
              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700">Weekly</Badge>
            </div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dispensingTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: cc.tickFill }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: cc.tickFill }} tickLine={false} axisLine={false} width={30} />
                  <Tooltip content={<ChartTooltip />} />
                  {/* Bills and units, because those are the two the sales
                      report can actually source. The old chart plotted an
                      Rx-versus-OTC split that nothing in the module records. */}
                  <Area type="monotone" dataKey="units" name="Units dispensed" stroke="var(--brand-primary)" fill="var(--brand-primary)" fillOpacity={0.15} strokeWidth={2} />
                  <Area type="monotone" dataKey="bills" name="Bills" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.15} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <h3 className="text-sm text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>Stock by Category</h3>
            <div className="h-[160px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={categoryStock} cx="50%" cy="50%" innerRadius={40} outerRadius={65} paddingAngle={3} dataKey="value">
                    {categoryStock.map((entry, i) => (
                      <Cell key={i} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-2">
              {categoryStock.map((d) => (
                <div key={d.name} className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 truncate">{d.name}</span>
                  {/* Units, not a percentage. The old legend suffixed a
                      hard-coded share with "%" — the numbers here are real
                      quantities and printing them as percentages would be the
                      same lie in a different place. */}
                  <span className="text-[0.625rem] text-gray-900 dark:text-white ml-auto" style={{ fontWeight: 600 }}>{d.value.toLocaleString("en-IN")}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Alerts + Top Selling ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Low Stock Alerts */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <div className="flex items-center justify-between px-4 pt-4 pb-3">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Low Stock Alerts</h3>
              <Button variant="ghost" size="sm" className="text-xs text-[var(--brand-primary)] h-7 px-2 hover:text-[var(--brand-primary)]" onClick={() => navigateTo("/pharmacy/stock")}>
                View All<ChevronRight className="w-3 h-3 ml-0.5" />
              </Button>
            </div>
            <div className="divide-y divide-gray-200 dark:divide-zinc-800">
              {lowStockMeds.map((med) => (
                <div key={med.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${med.status === "Out of Stock" ? "bg-red-500/10" : "bg-amber-500/10"}`}>
                    {med.status === "Out of Stock" ? <XCircle className="w-4 h-4 text-red-500" /> : <AlertTriangle className="w-4 h-4 text-amber-500" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="text-sm text-gray-900 dark:text-white block truncate" style={{ fontWeight: 500 }}>{med.name}</span>
                    <span className="text-xs text-gray-500 dark:text-zinc-400">Total: {med.totalStockQty ?? med.stockQty}{supplyMode === "godown" ? ` · WH: ${med.warehouseStockQty ?? 0}` : ""} · PH: {med.pharmacyStockQty ?? 0}</span>
                  </div>
                  <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${
                    med.status === "Out of Stock" ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800" :
                    "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                  }`}>
                    {med.status}
                  </Badge>
                </div>
              ))}
            </div>
          </div>

          {/* Expiring Soon */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <div className="flex items-center justify-between px-4 pt-4 pb-3">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Expiring Soon</h3>
              <Button variant="ghost" size="sm" className="text-xs text-[var(--brand-primary)] h-7 px-2 hover:text-[var(--brand-primary)]" onClick={() => navigateTo("/pharmacy/medicines")}>
                View All<ChevronRight className="w-3 h-3 ml-0.5" />
              </Button>
            </div>
            <div className="divide-y divide-gray-200 dark:divide-zinc-800">
              {expiringMeds.map((med) => (
                <div key={med.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${med.status === "Expired" ? "bg-red-500/10" : "bg-amber-500/10"}`}>
                    <Clock className={`w-4 h-4 ${med.status === "Expired" ? "text-red-500" : "text-amber-500"}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <span className="text-sm text-gray-900 dark:text-white block truncate" style={{ fontWeight: 500 }}>{med.name}</span>
                    <span className="text-xs text-gray-500 dark:text-zinc-400">Exp: {med.expiryDate} &middot; Batch: {med.batchNo}</span>
                  </div>
                  <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${
                    med.status === "Expired" ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800" :
                    "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                  }`}>
                    {med.status}
                  </Badge>
                </div>
              ))}
            </div>
          </div>

          {/* Top Selling */}
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <h3 className="text-sm text-gray-900 dark:text-white mb-4" style={{ fontWeight: 600 }}>Top Selling (This Month)</h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topSellingMeds} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: cc.tickFill }} tickLine={false} axisLine={false} />
                  <YAxis dataKey="name" type="category" tick={{ fontSize: 9, fill: cc.tickFill }} tickLine={false} axisLine={false} width={85} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="qty" name="Qty Sold" fill="#10b981" radius={[0, 4, 4, 0]} barSize={14} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}






