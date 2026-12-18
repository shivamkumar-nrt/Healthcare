"use client";

import { useEffect, useState } from "react";
import { useDashboard } from "@/contexts/DashboardContext";
import { useTheme } from "@/contexts/ThemeContext";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Users,
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
  RefreshCw,
  Building2,
  CreditCard,
  DollarSign,
  UserPlus,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import {
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  dashboardService,
  type DashboardMetric,
  type DashboardOverviewData,
} from "@/services/dashboard.service";

const EMPTY_OVERVIEW: DashboardOverviewData = {
  generatedAt: "",
  stats: {
    totalTenants: { value: 0 },
    activeSubscriptions: { value: 0 },
    monthlyRevenue: { value: 0 },
    totalUsers: { value: 0 },
  },
  comparisons: {
    totalTenants: { change: 0, changePercent: 0 },
    activeSubscriptions: { change: 0, changePercent: 0 },
    monthlyRevenue: { change: 0, changePercent: 0 },
    totalUsers: { change: 0, changePercent: 0 },
  },
  revenueTrend: [],
  planDistribution: [],
  recentActivity: [],
  topTenants: [],
};

export function DashboardHome() {
  const { activeModule, activeTab } = useDashboard();
  const { currencySymbol } = useTheme();

  const [overview, setOverview] = useState<DashboardOverviewData>(EMPTY_OVERVIEW);
  const [isLoading, setIsLoading] = useState(true);

  const loadOverview = async () => {
    setIsLoading(true);
    try {
      const response = await dashboardService.getOverview();
      setOverview(response);
    } catch {
      setOverview(EMPTY_OVERVIEW);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const stats = [
    {
      title: "Total Tenants",
      metric: overview.stats.totalTenants,
      comparison: overview.comparisons.totalTenants,
      icon: Building2,
      description: "this month",
      format: "number" as const,
    },
    {
      title: "Active Subscriptions",
      metric: overview.stats.activeSubscriptions,
      comparison: overview.comparisons.activeSubscriptions,
      icon: CreditCard,
      description: "this month",
      format: "number" as const,
    },
    {
      title: "Monthly Revenue (MRR)",
      metric: overview.stats.monthlyRevenue,
      comparison: overview.comparisons.monthlyRevenue,
      icon: DollarSign,
      description: "this month",
      format: "currency" as const,
    },
    {
      title: "Total Users",
      metric: overview.stats.totalUsers,
      comparison: overview.comparisons.totalUsers,
      icon: Users,
      description: "this month",
      format: "number" as const,
    },
  ];

  const formatMetricValue = (metric: DashboardMetric, format: "number" | "currency") => {
    if (format === "currency") {
      return formatCurrency(metric.value);
    }
    return Number(metric.value || 0).toLocaleString();
  };

  const formatCurrency = (value: number) => {
    return `${currencySymbol}${Number(value || 0).toLocaleString(undefined, {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })}`;
  };

  const formatChangePercent = (value: number) => {
    const prefix = value > 0 ? "+" : "";
    return `${prefix}${value.toFixed(2)}%`;
  };

  const activityIconMap = {
    upgrade: TrendingUp,
    new: UserPlus,
    payment: CheckCircle2,
    renewal: RefreshCw,
    warning: AlertCircle,
  } as const;

  return (
    <>
      <PageHeader
        title={activeTab.label}
        breadcrumbs={[
          { label: "Home", onClick: () => console.log("Navigate to Home") },
          {
            label: activeModule.label,
            onClick: () => console.log("Navigate to Module"),
          },
          { label: activeTab.label },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void loadOverview(),
            variant: "outline",
          },
        ]}
        layout="breadcrumb-left"
      />

      <div className="px-4 pb-4 space-y-4 pt-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {stats.map((stat) => {
            const Icon = stat.icon;
            const trendUp = stat.comparison.change >= 0;
            return (
              <Card
                key={stat.title}
                className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
              >
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-gray-600 dark:text-zinc-400">
                    {stat.title}
                  </CardTitle>
                  <Icon className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </CardHeader>
                <CardContent>
                  <div className="text-2xl font-bold text-gray-900 dark:text-white">
                    {formatMetricValue(stat.metric, stat.format)}
                  </div>
                  <div className="flex items-center gap-4 mt-4">
                    {trendUp ? (
                      <ArrowUpRight className="w-4 h-4 text-green-500" />
                    ) : (
                      <ArrowDownRight className="w-4 h-4 text-red-500" />
                    )}
                    <span
                      className={`text-sm ${
                        trendUp ? "text-green-500" : "text-red-500"
                      }`}
                    >
                      {formatChangePercent(stat.comparison.changePercent)}
                    </span>
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      {stat.description}
                    </span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
            <CardHeader>
              <CardTitle className="text-gray-900 dark:text-white">
                Revenue Trend
              </CardTitle>
              <CardDescription className="text-gray-600 dark:text-zinc-400">
                Monthly revenue growth over last 6 months
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ResponsiveContainer width="100%" height={280}>
                <AreaChart
                  data={overview.revenueTrend}
                  margin={{
                    top: 10,
                    right: 10,
                    left: 0,
                    bottom: 0,
                  }}
                >
                  <defs>
                    <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="5%"
                        stopColor="var(--brand-primary)"
                        stopOpacity={0.8}
                      />
                      <stop
                        offset="95%"
                        stopColor="var(--brand-primary)"
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#e5e7eb"
                    className="dark:stroke-zinc-700"
                  />
                  <XAxis
                    dataKey="month"
                    stroke="#9ca3af"
                    className="dark:stroke-zinc-500"
                  />
                  <YAxis stroke="#9ca3af" className="dark:stroke-zinc-500" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#1f2937",
                      border: "1px solid #374151",
                      borderRadius: "6px",
                      color: "#fff",
                    }}
                    formatter={(value) => formatCurrency(Number(value || 0))}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="var(--brand-primary)"
                    fillOpacity={1}
                    fill="url(#colorRevenue)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
            <CardHeader>
              <CardTitle className="text-gray-900 dark:text-white">
                Plan Distribution
              </CardTitle>
              <CardDescription className="text-gray-600 dark:text-zinc-400">
                Current subscription plans breakdown
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center justify-center">
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart>
                    <Pie
                      data={overview.planDistribution}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={90}
                      fill="#8884d8"
                      paddingAngle={5}
                      dataKey="value"
                    >
                      {overview.planDistribution.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#1f2937",
                        border: "1px solid #374151",
                        borderRadius: "6px",
                        color: "#fff",
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-3 mt-4">
                {overview.planDistribution.map((plan) => (
                  <div key={plan.name} className="flex items-center gap-2">
                    <div
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: plan.color }}
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-gray-900 dark:text-white truncate">
                        {plan.name}
                      </p>
                      <p className="text-xs text-gray-600 dark:text-zinc-400">
                        {plan.value} subs
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
            <CardHeader>
              <CardTitle className="text-gray-900 dark:text-white">
                Recent Activity
              </CardTitle>
              <CardDescription className="text-gray-600 dark:text-zinc-400 mb-2">
                Latest subscription and payment events
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {overview.recentActivity.map((activity, index) => {
                  const Icon = activityIconMap[activity.type];
                  return (
                    <div
                      key={index}
                      className="flex items-start gap-3 p-3 rounded-lg border border-gray-200 dark:border-zinc-800 hover:border-primary dark:hover:border-primary transition-colors"
                    >
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                          activity.type === "upgrade"
                            ? "bg-purple-100 dark:bg-purple-950/30"
                            : activity.type === "new"
                              ? "bg-blue-100 dark:bg-blue-950/30"
                              : activity.type === "payment"
                                ? "bg-green-100 dark:bg-green-950/30"
                                : activity.type === "renewal"
                                  ? "bg-cyan-100 dark:bg-cyan-950/30"
                                  : "bg-red-100 dark:bg-red-950/30"
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 ${
                            activity.type === "upgrade"
                              ? "text-purple-600 dark:text-purple-400"
                              : activity.type === "new"
                                ? "text-blue-600 dark:text-blue-400"
                                : activity.type === "payment"
                                  ? "text-green-600 dark:text-green-400"
                                  : activity.type === "renewal"
                                    ? "text-cyan-600 dark:text-cyan-400"
                                    : "text-red-600 dark:text-red-400"
                          }`}
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-900 dark:text-white">
                          <span className="font-semibold">{activity.tenant}</span>
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                          {activity.action}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                          {activity.time}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
            <CardHeader>
              <CardTitle className="text-gray-900 dark:text-white">
                Top Tenants
              </CardTitle>
              <CardDescription className="text-gray-600 dark:text-zinc-400 mb-2">
                Highest revenue generating customers
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {overview.topTenants.map((tenant, index) => (
                  <div
                    key={index}
                    className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-zinc-800 hover:border-primary dark:hover:border-primary transition-colors"
                  >
                    <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <Building2 className="w-4 h-4 text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">
                        {tenant.name}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-gray-600 dark:text-zinc-400">
                          {tenant.plan}
                        </span>
                        <span className="text-xs text-gray-500 dark:text-zinc-500">|</span>
                        <span className="text-xs text-gray-600 dark:text-zinc-400">
                          {tenant.users} users
                        </span>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-sm font-bold text-gray-900 dark:text-white">
                        {formatCurrency(tenant.mrr)}
                      </p>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                          tenant.status === "active"
                            ? "bg-green-100 text-green-800 dark:bg-green-950/30 dark:text-green-400"
                            : "bg-yellow-100 text-yellow-800 dark:bg-yellow-950/30 dark:text-yellow-400"
                        }`}
                      >
                        {tenant.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {isLoading && (
        <div className="fixed bottom-4 right-4 z-50 inline-flex items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700 shadow-sm dark:border-zinc-800 dark:bg-black dark:text-zinc-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading overview
        </div>
      )}
    </>
  );
}
