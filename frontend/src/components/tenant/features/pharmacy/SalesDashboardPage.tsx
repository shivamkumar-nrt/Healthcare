"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BadgePercent,
  CreditCard,
  IndianRupee,
  Pill,
  Receipt,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import {
  pharmacyService,
  type PharmacyMedicine,
  type PharmacyPosSale,
  type PharmacyPosSalesDashboard,
} from "@/services/pharmacy.service";

const formatINR = (value: number) =>
  `₹${Number(value ?? 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const chartColors = ["var(--brand-primary)", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6"];

const toDateFilterValue = (date: Date) => {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

const getDashboardDateRange = () => {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  return {
    dateFrom: toDateFilterValue(from),
    dateTo: toDateFilterValue(now),
  };
};

const getLooseUnitCost = (medicine: PharmacyMedicine | undefined) => {
  if (!medicine) return 0;
  const unitsPerPurchaseUnit = Math.max(
    1,
    Number(medicine.unitsPerPurchaseUnit ?? 1),
  );
  return Number(medicine.purchasePrice ?? 0) / unitsPerPurchaseUnit;
};

const buildDetailedDashboard = (
  base: PharmacyPosSalesDashboard,
  sales: PharmacyPosSale[],
  medicines: PharmacyMedicine[],
  dateFrom: string,
  dateTo: string,
): PharmacyPosSalesDashboard => {
  const medicineById = new Map(medicines.map((item) => [item.id, item]));
  const saleRows = sales.filter((sale) => sale.kind === "Sale");
  const adjustmentRows = sales.filter((sale) => sale.kind === "Adjustment");
  const trendMap = new Map<
    string,
    PharmacyPosSalesDashboard["trend"][number]
  >();
  const paymentMap = new Map<string, { count: number; amount: number }>();
  const customerMap = new Map<string, { count: number; amount: number }>();
  const medicineMap = new Map<
    string,
    PharmacyPosSalesDashboard["topMedicines"][number]
  >();

  for (
    let cursor = new Date(`${dateFrom}T00:00:00`);
    cursor <= new Date(`${dateTo}T00:00:00`);
    cursor.setDate(cursor.getDate() + 1)
  ) {
    trendMap.set(toDateFilterValue(cursor), {
      date: toDateFilterValue(cursor),
      grossSales: 0,
      totalDiscountGiven: 0,
      totalTaxPaid: 0,
      costOfGoodsSold: 0,
      profitAmount: 0,
      lossAmount: 0,
      adjustmentTotal: 0,
      netSales: 0,
      billCount: 0,
    });
  }

  for (const sale of sales) {
    const amount = Number(sale.totalAmount ?? 0);
    const trendKey = toDateFilterValue(new Date(sale.createdAt));
    const trend = trendMap.get(trendKey) ?? {
      date: trendKey,
      grossSales: 0,
      totalDiscountGiven: 0,
      totalTaxPaid: 0,
      costOfGoodsSold: 0,
      profitAmount: 0,
      lossAmount: 0,
      adjustmentTotal: 0,
      netSales: 0,
      billCount: 0,
    };

    if (sale.kind === "Adjustment") {
      trend.adjustmentTotal += amount;
      trend.netSales = trend.grossSales - trend.adjustmentTotal;
      trendMap.set(trendKey, trend);
      continue;
    }

    const paymentState = paymentMap.get(sale.paymentMethod) ?? {
      count: 0,
      amount: 0,
    };
    paymentState.count += 1;
    paymentState.amount += amount;
    paymentMap.set(sale.paymentMethod, paymentState);

    const customerState = customerMap.get(sale.customerType) ?? {
      count: 0,
      amount: 0,
    };
    customerState.count += 1;
    customerState.amount += amount;
    customerMap.set(sale.customerType, customerState);

    const saleCost = sale.items.reduce((sum, item) => {
      const medicine = medicineById.get(item.medicineId);
      return sum + Number(item.qty ?? 0) * getLooseUnitCost(medicine);
    }, 0);
    const saleProfitOrLoss =
      Number(sale.subtotal ?? 0) - Number(sale.discountAmount ?? 0) - saleCost;

    trend.grossSales += amount;
    trend.totalDiscountGiven += Number(sale.discountAmount ?? 0);
    trend.totalTaxPaid += Number(sale.gstAmount ?? 0);
    trend.costOfGoodsSold += saleCost;
    trend.profitAmount += Math.max(saleProfitOrLoss, 0);
    trend.lossAmount += Math.max(-saleProfitOrLoss, 0);
    trend.billCount += 1;
    trend.netSales = trend.grossSales - trend.adjustmentTotal;
    trendMap.set(trendKey, trend);

    for (const item of sale.items) {
      const medicine = medicineById.get(item.medicineId);
      const itemAmount = Number(item.totalAmount ?? 0);
      const itemCost = Number(item.qty ?? 0) * getLooseUnitCost(medicine);
      const itemProfitOrLoss =
        Number(item.subtotal ?? 0) + Number(item.gstAmount ?? 0) - itemCost;
      const current = medicineMap.get(item.medicineId) ?? {
        medicineId: item.medicineId,
        medicineName: item.medicineName,
        qty: 0,
        amount: 0,
        costAmount: 0,
        profitAmount: 0,
        lossAmount: 0,
      };
      current.qty += Number(item.qty ?? 0);
      current.amount += itemAmount;
      current.costAmount += itemCost;
      current.profitAmount += Math.max(itemProfitOrLoss, 0);
      current.lossAmount += Math.max(-itemProfitOrLoss, 0);
      medicineMap.set(item.medicineId, current);
    }
  }

  const grossSales = saleRows.reduce(
    (sum, sale) => sum + Number(sale.totalAmount ?? 0),
    0,
  );
  const collectedAmount = saleRows.reduce(
    (sum, sale) => sum + Number(sale.paidAmount ?? 0),
    0,
  );
  const dueAmount = saleRows.reduce(
    (sum, sale) => sum + Number(sale.dueAmount ?? 0),
    0,
  );
  const totalDiscountGiven = saleRows.reduce(
    (sum, sale) => sum + Number(sale.discountAmount ?? 0),
    0,
  );
  const totalTaxPaid = saleRows.reduce(
    (sum, sale) => sum + Number(sale.gstAmount ?? 0),
    0,
  );
  const costOfGoodsSold = saleRows.reduce(
    (sum, sale) =>
      sum +
      sale.items.reduce((itemSum, item) => {
        const medicine = medicineById.get(item.medicineId);
        return itemSum + Number(item.qty ?? 0) * getLooseUnitCost(medicine);
      }, 0),
    0,
  );
  const taxableSalesAfterDiscount = saleRows.reduce(
    (sum, sale) =>
      sum + Number(sale.subtotal ?? 0) - Number(sale.discountAmount ?? 0),
    0,
  );
  const profitOrLoss = taxableSalesAfterDiscount - costOfGoodsSold;
  const adjustmentTotal = adjustmentRows.reduce(
    (sum, sale) => sum + Number(sale.totalAmount ?? 0),
    0,
  );
  const netSales = grossSales - adjustmentTotal;
  const billCount = saleRows.length;

  return {
    ...base,
    kpis: {
      ...base.kpis,
      grossSales,
      totalSaleAmount: netSales,
      collectedAmount,
      dueAmount,
      totalDiscountGiven,
      totalTaxPaid,
      costOfGoodsSold,
      profitAmount: Math.max(profitOrLoss, 0),
      lossAmount: Math.max(-profitOrLoss, 0),
      adjustmentTotal,
      netSales,
      billCount,
      averageBillValue: billCount > 0 ? netSales / billCount : 0,
    },
    paymentMethodBreakdown: [...paymentMap.entries()].map(([label, value]) => ({
      label,
      count: value.count,
      amount: value.amount,
    })),
    customerTypeBreakdown: [...customerMap.entries()].map(([label, value]) => ({
      label,
      count: value.count,
      amount: value.amount,
    })),
    trend: [...trendMap.values()].sort((left, right) =>
      left.date.localeCompare(right.date),
    ),
    topMedicines: [...medicineMap.values()]
      .sort((left, right) => right.qty - left.qty)
      .slice(0, 5),
  };
};

const loadDashboardMedicines = async () => {
  const firstPage = await pharmacyService.listMedicines({
    page: 1,
    limit: 500,
  });
  const totalPages = Math.min(firstPage.meta.totalPages ?? 1, 20);
  const remainingPages = await Promise.all(
    Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) =>
      pharmacyService.listMedicines({
        page: index + 2,
        limit: 500,
      }),
    ),
  );

  return [...firstPage.data, ...remainingPages.flatMap((page) => page.data)];
};

type ChartTooltipItem = {
  name: string;
  value: number | string;
  color: string;
};

type ChartTooltipProps = {
  active?: boolean;
  payload?: ChartTooltipItem[];
  label?: string;
};

const ChartTooltip = ({ active, payload, label }: ChartTooltipProps) => {
  if (!active || !payload?.length) return null;

  const formatTooltipValue = (item: ChartTooltipItem) =>
    item.name.toLowerCase().includes("count")
      ? Number(item.value ?? 0).toLocaleString("en-IN")
      : typeof item.value === "number"
        ? formatINR(item.value)
        : item.value;

  return (
    <div className="rounded-lg border border-gray-200 bg-white px-3 py-2 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
      {label ? (
        <p className="mb-1 text-xs font-medium text-gray-500 dark:text-zinc-400">
          {label}
        </p>
      ) : null}
      {payload.map((item) => (
        <p
          key={`${item.name}-${item.value}`}
          className="text-xs font-semibold"
          style={{ color: item.color }}
        >
          {item.name}: {formatTooltipValue(item)}
        </p>
      ))}
    </div>
  );
};

export function SalesDashboardPage() {
  const { activeBranch, isHeaderPinned, navigateTo, setIsHeaderPinned } =
    useTenantDashboardContext();
  const { can } = useAuth();
  // The counter sells through POST /pharmacy/pos/checkouts (dispensing:issue).
  const canDispense = can("pharmacy.dispensing", "issue");
  const [dashboard, setDashboard] = useState<PharmacyPosSalesDashboard | null>(
    null,
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { dateFrom, dateTo } = getDashboardDateRange();

    const load = async () => {
      try {
        setLoading(true);
        const [data, sales, medicines] = await Promise.all([
          pharmacyService.getPosSalesDashboard({
            branchId: activeBranch?.id,
            dateFrom,
            dateTo,
          }),
          pharmacyService.listPosSales({
            branchId: activeBranch?.id,
            dateFrom,
            dateTo,
            limit: 500,
          }),
          loadDashboardMedicines(),
        ]);
        setDashboard(
          buildDetailedDashboard(data, sales, medicines, dateFrom, dateTo),
        );
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load sales dashboard",
        );
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [activeBranch?.id]);

  const paymentPie = useMemo(
    () =>
      (dashboard?.paymentMethodBreakdown ?? []).map((item, index) => ({
        ...item,
        fill: chartColors[index % chartColors.length],
      })),
    [dashboard?.paymentMethodBreakdown],
  );
  const kpis = useMemo(() => {
    const raw = dashboard?.kpis;
    const netSales = Number(raw?.netSales ?? raw?.grossSales ?? 0);
    return {
      grossSales: Number(raw?.grossSales ?? 0),
      totalSaleAmount: Number(raw?.totalSaleAmount ?? netSales),
      collectedAmount: Number(raw?.collectedAmount ?? 0),
      dueAmount: Number(raw?.dueAmount ?? 0),
      totalDiscountGiven: Number(raw?.totalDiscountGiven ?? 0),
      totalTaxPaid: Number(raw?.totalTaxPaid ?? 0),
      costOfGoodsSold: Number(raw?.costOfGoodsSold ?? 0),
      profitAmount: Number(raw?.profitAmount ?? 0),
      lossAmount: Number(raw?.lossAmount ?? 0),
      adjustmentTotal: Number(raw?.adjustmentTotal ?? 0),
      netSales,
      billCount: Number(raw?.billCount ?? 0),
      averageBillValue: Number(raw?.averageBillValue ?? 0),
      heldBillCount: Number(raw?.heldBillCount ?? 0),
    };
  }, [dashboard?.kpis]);

  return (
    <>
      <PageHeader
        title="Sales Dashboard"
        breadcrumbs={[{ label: "Pharmacy" }, { label: "Sales Dashboard" }]}
        actions={[
          ...(canDispense
            ? [
                {
                  label: "Open POS",
                  icon: Receipt,
                  onClick: () => navigateTo("/pharmacy/pos"),
                  variant: "outline" as const,
                },
              ]
            : []),
          {
            label: "Sales Records",
            icon: TrendingUp,
            onClick: () => navigateTo("/pharmacy/sales-records"),
            variant: "primary" as const,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`space-y-4 px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 xl:grid-cols-10">
          {[
            {
              label: "Total Sale",
              value: kpis.totalSaleAmount,
              icon: IndianRupee,
              accent: "text-[var(--brand-primary)]",
            },
            {
              label: "Profit",
              value: kpis.profitAmount,
              icon: TrendingUp,
              accent: "text-green-500",
            },
            {
              label: "Loss",
              value: kpis.lossAmount,
              icon: TrendingDown,
              accent: "text-red-500",
            },
            {
              label: "Discount",
              value: kpis.totalDiscountGiven,
              icon: BadgePercent,
              accent: "text-amber-500",
            },
            {
              label: "Tax Paid",
              value: kpis.totalTaxPaid,
              icon: Receipt,
              accent: "text-purple-500",
            },
            {
              label: "Cost",
              value: kpis.costOfGoodsSold,
              icon: Wallet,
              accent: "text-slate-500",
            },
            {
              label: "Collected",
              value: kpis.collectedAmount,
              icon: CreditCard,
              accent: "text-sky-500",
            },
            {
              label: "Due",
              value: kpis.dueAmount,
              icon: Wallet,
              accent: "text-orange-500",
            },
            {
              label: "Bills",
              value: kpis.billCount,
              icon: Receipt,
              accent: "text-purple-500",
              numericOnly: true,
            },
            {
              label: "Avg Bill",
              value: kpis.averageBillValue,
              icon: CreditCard,
              accent: "text-sky-500",
            },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-lg border border-gray-200 bg-white px-4 py-3.5 dark:border-zinc-800 dark:bg-black"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-gray-500 dark:text-zinc-400">
                  {card.label}
                </span>
                <card.icon className={`h-4 w-4 ${card.accent}`} />
              </div>
              <div className="text-xl font-bold text-gray-900 dark:text-white">
                {card.numericOnly ? card.value : formatINR(Number(card.value))}
              </div>
            </div>
          ))}
        </div>

        <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
          <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                  Sales Trend
                </h3>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Last seven days of pharmacy POS activity
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => navigateTo("/pharmacy/sales-records")}
              >
                View Records
              </Button>
            </div>
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dashboard?.trend ?? []}>
                  <defs>
                    <linearGradient
                      id="netSalesFill"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop offset="5%" stopColor="var(--brand-primary)" stopOpacity={0.3} />
                      <stop
                        offset="95%"
                        stopColor="var(--brand-primary)"
                        stopOpacity={0.03}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#d4d4d8" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip content={<ChartTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="netSales"
                    stroke="var(--brand-primary)"
                    fill="url(#netSalesFill)"
                    strokeWidth={2}
                    name="Net Sales"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid gap-4">
            <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
              <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">
                Payment Method Breakdown
              </h3>
              <div className="h-[220px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={paymentPie}
                      dataKey="amount"
                      nameKey="label"
                      innerRadius={50}
                      outerRadius={80}
                    >
                      {paymentPie.map((item) => (
                        <Cell key={item.label} fill={item.fill} />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
              <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">
                Customer Mix
              </h3>
              <div className="space-y-3">
                {(dashboard?.customerTypeBreakdown ?? []).map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 dark:bg-zinc-900"
                  >
                    <div>
                      <p className="text-sm font-medium capitalize text-gray-900 dark:text-white">
                        {item.label}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-zinc-400">
                        {item.count} bills
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-[var(--brand-primary)]">
                      {formatINR(item.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr]">
          <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
            <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">
              Top Selling Medicines
            </h3>
            <div className="space-y-3">
              {(dashboard?.topMedicines ?? []).map((item, index) => (
                <div
                  key={item.medicineId}
                  className="rounded-lg bg-gray-50 px-3 py-2 dark:bg-zinc-900"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--brand-primary)]/10 text-xs font-semibold text-[var(--brand-primary)]">
                        {index + 1}
                      </div>
                      <div>
                        <p className="text-sm font-medium text-gray-900 dark:text-white">
                          {item.medicineName}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-zinc-400">
                          {item.qty} units
                        </p>
                      </div>
                    </div>
                    <span className="text-sm font-semibold text-green-600 dark:text-green-400">
                      {formatINR(item.amount)}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    <span>Revenue {formatINR(item.amount)}</span>
                    <span>Cost {formatINR(item.costAmount ?? 0)}</span>
                    <span>
                      Profit{" "}
                      {formatINR(
                        (item.profitAmount ?? 0) - (item.lossAmount ?? 0),
                      )}
                    </span>
                  </div>
                </div>
              ))}
              {!loading && (dashboard?.topMedicines?.length ?? 0) === 0 ? (
                <div className="rounded-lg border border-dashed border-gray-200 px-3 py-6 text-center text-sm text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
                  No sales data available yet.
                </div>
              ) : null}
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
            <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">
              Daily Bill Volume
            </h3>
            <div className="h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dashboard?.trend ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#d4d4d8" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar
                    dataKey="billCount"
                    fill="#10b981"
                    radius={[6, 6, 0, 0]}
                    name="Bill Count"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
            <div className="mb-2 flex items-center gap-2">
              <Pill className="h-4 w-4 text-[var(--brand-primary)]" />
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                Collection Summary
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <span className="text-gray-500 dark:text-zinc-400">
                Collected
              </span>
              <span className="text-right font-semibold text-gray-900 dark:text-white">
                {formatINR(kpis.collectedAmount)}
              </span>
              <span className="text-gray-500 dark:text-zinc-400">Due</span>
              <span className="text-right font-semibold text-gray-900 dark:text-white">
                {formatINR(kpis.dueAmount)}
              </span>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
            <div className="mb-2 flex items-center gap-2">
              <Receipt className="h-4 w-4 text-amber-500" />
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                Tax & Discount
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <span className="text-gray-500 dark:text-zinc-400">Tax Paid</span>
              <span className="text-right font-semibold text-gray-900 dark:text-white">
                {formatINR(kpis.totalTaxPaid)}
              </span>
              <span className="text-gray-500 dark:text-zinc-400">Discount</span>
              <span className="text-right font-semibold text-gray-900 dark:text-white">
                {formatINR(kpis.totalDiscountGiven)}
              </span>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
            <div className="mb-2 flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-green-500" />
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                Profitability
              </h3>
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <span className="text-gray-500 dark:text-zinc-400">Cost</span>
              <span className="text-right font-semibold text-gray-900 dark:text-white">
                {formatINR(kpis.costOfGoodsSold)}
              </span>
              <span className="text-gray-500 dark:text-zinc-400">
                Net Profit/Loss
              </span>
              <span className="text-right font-semibold text-gray-900 dark:text-white">
                {formatINR(kpis.profitAmount - kpis.lossAmount)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
