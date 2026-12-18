"use client";

import { useEffect, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  IndianRupee,
  TrendingUp,
  TrendingDown,
  Receipt,
  CreditCard,
  AlertCircle,
  CheckCircle,
  Clock,
  FileText,
  ChevronRight,
  Wallet,
  Ban,
  CalendarClock,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { toast } from "sonner";
import { useChartColors } from "@/components/tenant/dashboard/hooks/useChartColors";
import {
  billingService,
  type BillingDashboard,
} from "@/services/billing.service";

type ChartTooltipPayloadItem = {
  color?: string;
  name?: string;
  value?: number | string;
};

type ChartTooltipProps = {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
  label?: string;
};

type PaymentModeChartItem = BillingDashboard["paymentModeBreakdown"][number] & {
  color: string;
};

const EMPTY_DASHBOARD: BillingDashboard = {
  kpis: {
    totalRevenue: 0,
    revenueChangePercent: 0,
    collectedAmount: 0,
    collectionRatePercent: 0,
    outstandingAmount: 0,
    pendingInvoicesCount: 0,
    overdueAmount: 0,
    overdueInvoicesCount: 0,
  },
  secondaryStats: {
    paidCount: 0,
    pendingCount: 0,
    partialCount: 0,
    totalInvoices: 0,
  },
  revenueCollections7Days: [],
  paymentModeBreakdown: [],
  revenueByDepartment: [],
  recentPayments: [],
};

const PAYMENT_MODE_COLORS: Record<string, string> = {
  UPI: "var(--brand-primary)",
  Cash: "#10b981",
  Card: "#f59e0b",
  Insurance: "#8b5cf6",
  "Net Banking": "#ef4444",
  "Bank Transfer": "#ef4444",
  Razorpay: "var(--brand-primary)",
  Waived: "#6b7280",
};

const formatINR = (value: number) => "\u20B9" + value.toLocaleString("en-IN");

const formatPercent = (value: number) =>
  Number.isInteger(value) ? `${value}%` : `${value.toFixed(1)}%`;

const formatSignedPercent = (value: number) =>
  `${value >= 0 ? "+" : "-"}${formatPercent(Math.abs(value))}`;

const getPaymentModeColor = (name: string) =>
  PAYMENT_MODE_COLORS[name] ?? "#6b7280";

const ChartTooltip = ({ active, payload, label }: ChartTooltipProps) => {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 shadow-lg">
      <p
        className="text-xs text-gray-500 dark:text-zinc-400 mb-1"
        style={{ fontWeight: 500 }}
      >
        {label}
      </p>
      {payload.map((entry, index) => (
        <p
          key={`${entry.name ?? "series"}-${index}`}
          className="text-xs"
          style={{ color: entry.color, fontWeight: 600 }}
        >
          {entry.name}:{" "}
          {typeof entry.value === "number"
            ? formatINR(entry.value)
            : entry.value}
        </p>
      ))}
    </div>
  );
};

export function BillingDashboardPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();
  // Refetched on a branch switch: the request carries the selected branch and
  // the server scopes every figure to it.
  const activeBranchId = activeBranch?.id ?? null;
  const cc = useChartColors();
  const [dashboard, setDashboard] = useState<BillingDashboard>(EMPTY_DASHBOARD);

  // Re-read while on screen, so a payment taken elsewhere moves the totals.
  useEffect(() => {
    let cancelled = false;
    const loadDashboard = async (quietly = false) => {
      try {
        const data = await billingService.getDashboard();
        if (!cancelled) setDashboard(data);
      } catch (error) {
        if (cancelled || quietly) return;
        const message =
          error instanceof Error
            ? error.message
            : "Failed to load billing dashboard";
        toast.error(message);
      }
    };

    void loadDashboard();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadDashboard(true);
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadDashboard(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [activeBranchId]);

  const revenueChangeIsPositive = dashboard.kpis.revenueChangePercent >= 0;
  const revenueChangeClass = revenueChangeIsPositive
    ? "text-green-600 dark:text-green-400"
    : "text-red-600 dark:text-red-400";

  const paymentModeBreakdown: PaymentModeChartItem[] =
    dashboard.paymentModeBreakdown.map((item) => ({
      ...item,
      color: getPaymentModeColor(item.name),
    }));

  return (
    <>
      <PageHeader
        title="Billing Dashboard"
        breadcrumbs={[{ label: "Billing & Finance" }, { label: "Dashboard" }]}
        actions={[
          {
            label: "Create Invoice",
            icon: Receipt,
            onClick: () => navigateTo("/billing/invoices/create"),
            variant: "primary",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span
                className="text-xs text-gray-500 dark:text-zinc-400"
                style={{ fontWeight: 500 }}
              >
                Total Revenue
              </span>
              <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center">
                <IndianRupee className="w-4 h-4 text-green-500" />
              </div>
            </div>
            <div
              className="text-2xl text-gray-900 dark:text-white"
              style={{ fontWeight: 700 }}
            >
              {formatINR(dashboard.kpis.totalRevenue)}
            </div>
            <div className="flex items-center gap-1 mt-0.5">
              <span
                className={`text-xs flex items-center gap-0.5 ${revenueChangeClass}`}
                style={{ fontWeight: 500 }}
              >
                {revenueChangeIsPositive ? (
                  <TrendingUp className="w-3 h-3" />
                ) : (
                  <TrendingDown className="w-3 h-3" />
                )}
                {formatSignedPercent(dashboard.kpis.revenueChangePercent)}
              </span>
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                vs last month
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span
                className="text-xs text-gray-500 dark:text-zinc-400"
                style={{ fontWeight: 500 }}
              >
                Collected
              </span>
              <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                <Wallet className="w-4 h-4 text-[var(--brand-primary)]" />
              </div>
            </div>
            <div
              className="text-2xl text-gray-900 dark:text-white"
              style={{ fontWeight: 700 }}
            >
              {formatINR(dashboard.kpis.collectedAmount)}
            </div>
            <div className="flex items-center gap-1 mt-0.5">
              <span
                className="text-xs text-green-600 dark:text-green-400 flex items-center gap-0.5"
                style={{ fontWeight: 500 }}
              >
                <TrendingUp className="w-3 h-3" />
                {formatPercent(dashboard.kpis.collectionRatePercent)}
              </span>
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                collection rate
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span
                className="text-xs text-gray-500 dark:text-zinc-400"
                style={{ fontWeight: 500 }}
              >
                Outstanding
              </span>
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                <AlertCircle className="w-4 h-4 text-amber-500" />
              </div>
            </div>
            <div
              className="text-2xl text-gray-900 dark:text-white"
              style={{ fontWeight: 700 }}
            >
              {formatINR(dashboard.kpis.outstandingAmount)}
            </div>
            <span
              className="text-xs text-amber-600 dark:text-amber-400"
              style={{ fontWeight: 500 }}
            >
              {dashboard.kpis.pendingInvoicesCount} invoices pending
            </span>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span
                className="text-xs text-gray-500 dark:text-zinc-400"
                style={{ fontWeight: 500 }}
              >
                Overdue
              </span>
              <div className="w-8 h-8 rounded-lg bg-red-500/10 flex items-center justify-center">
                <Ban className="w-4 h-4 text-red-500" />
              </div>
            </div>
            <div
              className="text-2xl text-gray-900 dark:text-white"
              style={{ fontWeight: 700 }}
            >
              {formatINR(dashboard.kpis.overdueAmount)}
            </div>
            <div className="flex items-center gap-1 mt-0.5">
              <span
                className="text-xs text-red-600 dark:text-red-400 flex items-center gap-0.5"
                style={{ fontWeight: 500 }}
              >
                <TrendingDown className="w-3 h-3" />
                {dashboard.kpis.overdueInvoicesCount} overdue
              </span>
              <span className="text-xs text-gray-400 dark:text-zinc-500">
                needs attention
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-green-500 shrink-0" />
              <div>
                <div
                  className="text-lg text-gray-900 dark:text-white"
                  style={{ fontWeight: 700 }}
                >
                  {dashboard.secondaryStats.paidCount}
                </div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                  Paid
                </span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-500 shrink-0" />
              <div>
                <div
                  className="text-lg text-gray-900 dark:text-white"
                  style={{ fontWeight: 700 }}
                >
                  {dashboard.secondaryStats.pendingCount}
                </div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                  Pending
                </span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
              <div>
                <div
                  className="text-lg text-gray-900 dark:text-white"
                  style={{ fontWeight: 700 }}
                >
                  {dashboard.secondaryStats.partialCount}
                </div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                  Partial
                </span>
              </div>
            </div>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-purple-500 shrink-0" />
              <div>
                <div
                  className="text-lg text-gray-900 dark:text-white"
                  style={{ fontWeight: 700 }}
                >
                  {dashboard.secondaryStats.totalInvoices}
                </div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                  Total Invoices
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            {
              label: "All Invoices",
              icon: Receipt,
              path: "/billing/invoices",
              color: "text-[var(--brand-primary)]",
              bg: "bg-[var(--brand-primary)]/10",
            },
            {
              label: "Create Invoice",
              icon: FileText,
              path: "/billing/invoices/create",
              color: "text-green-500",
              bg: "bg-green-500/10",
            },
            {
              label: "Overdue",
              icon: AlertCircle,
              path: "/billing/invoices",
              color: "text-red-500",
              bg: "bg-red-500/10",
            },
            {
              label: "Manage Plan",
              icon: CalendarClock,
              path: "/billing/subscription",
              color: "text-violet-500",
              bg: "bg-violet-500/10",
            },
          ].map((item) => (
            <Button
              key={item.label}
              variant="outline"
              className="h-auto py-3 px-4 justify-start gap-3 border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700"
              onClick={() => navigateTo(item.path)}
            >
              <div
                className={`w-9 h-9 rounded-lg ${item.bg} flex items-center justify-center shrink-0`}
              >
                <item.icon className={`w-4.5 h-4.5 ${item.color}`} />
              </div>
              <div className="text-left">
                <span
                  className="text-sm text-gray-900 dark:text-white block"
                  style={{ fontWeight: 500 }}
                >
                  {item.label}
                </span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                  View &rarr;
                </span>
              </div>
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-center justify-between mb-4">
              <h3
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Revenue vs Collections - Last 7 Days
              </h3>
              <Badge
                variant="outline"
                className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700"
              >
                Weekly
              </Badge>
            </div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dashboard.revenueCollections7Days}>
                  <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: cc.tickFill }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: cc.tickFill }}
                    tickLine={false}
                    axisLine={false}
                    width={50}
                    tickFormatter={(value: number) =>
                      `\u20B9${(value / 1000).toFixed(0)}k`
                    }
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    name="Revenue"
                    stroke="var(--brand-primary)"
                    fill="var(--brand-primary)"
                    fillOpacity={0.15}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="collections"
                    name="Collections"
                    stroke="#10b981"
                    fill="#10b981"
                    fillOpacity={0.15}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <h3
              className="text-sm text-gray-900 dark:text-white mb-4"
              style={{ fontWeight: 600 }}
            >
              Payment Mode Breakdown
            </h3>
            <div className="h-[160px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={paymentModeBreakdown}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={65}
                    paddingAngle={3}
                    dataKey="amount"
                  >
                    {paymentModeBreakdown.map((entry, index) => (
                      <Cell key={`${entry.name}-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip content={<ChartTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-2">
              {paymentModeBreakdown.map((item) => (
                <div key={item.name} className="flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 truncate">
                    {item.name}
                  </span>
                  <span
                    className="text-[0.625rem] text-gray-900 dark:text-white ml-auto"
                    style={{ fontWeight: 600 }}
                  >
                    {item.percentage}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <h3
              className="text-sm text-gray-900 dark:text-white mb-4"
              style={{ fontWeight: 600 }}
            >
              Revenue by Department
            </h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={dashboard.revenueByDepartment}
                  layout="vertical"
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={cc.grid}
                    horizontal={false}
                  />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11, fill: cc.tickFill }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(value: number) =>
                      `\u20B9${(value / 1000).toFixed(0)}k`
                    }
                  />
                  <YAxis
                    dataKey="dept"
                    type="category"
                    tick={{ fontSize: 10, fill: cc.tickFill }}
                    tickLine={false}
                    axisLine={false}
                    width={80}
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar
                    dataKey="revenue"
                    name="Revenue"
                    fill="var(--brand-primary)"
                    radius={[0, 4, 4, 0]}
                    barSize={16}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <div className="flex items-center justify-between px-4 pt-4 pb-3">
              <h3
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Recent Payments
              </h3>
              <Button
                variant="ghost"
                size="sm"
                className="text-xs text-[var(--brand-primary)] h-7 px-2 hover:text-[var(--brand-primary)]"
                onClick={() => navigateTo("/billing/invoices")}
              >
                View All
                <ChevronRight className="w-3 h-3 ml-0.5" />
              </Button>
            </div>
            <div className="divide-y divide-gray-200 dark:divide-zinc-800">
              {dashboard.recentPayments.map((item) => {
                const initials = item.patient
                  .split(" ")
                  .map((part) => part[0])
                  .join("")
                  .slice(0, 2);

                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 px-4 py-3"
                  >
                    <Avatar className="h-8 w-8 shrink-0">
                      <AvatarFallback
                        className="text-white text-[0.625rem]"
                        style={{
                          backgroundColor: "var(--brand-primary)",
                          fontWeight: 600,
                        }}
                      >
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <span
                        className="text-sm text-gray-900 dark:text-white block"
                        style={{ fontWeight: 500 }}
                      >
                        {item.patient}
                      </span>
                      <span className="text-xs text-gray-500 dark:text-zinc-400">
                        {item.method} &middot; {item.time}
                      </span>
                    </div>
                    <div className="text-right">
                      <span
                        className="text-sm text-gray-900 dark:text-white block"
                        style={{ fontWeight: 600 }}
                      >
                        {formatINR(item.amount)}
                      </span>
                      <Badge
                        variant="outline"
                        className={`text-[0.625rem] px-1.5 py-0 ${
                          item.status === "Paid"
                            ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                            : item.status === "Overdue"
                              ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800"
                              : item.status === "Partial"
                                ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-800"
                                : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                        }`}
                      >
                        {item.status}
                      </Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
