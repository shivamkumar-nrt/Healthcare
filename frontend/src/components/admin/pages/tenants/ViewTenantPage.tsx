"use client";

import {
  ArrowLeft,
  Building2,
  Users,
  HardDrive,
  Globe,
  CreditCard,
  Calendar,
  Clock,
  Shield,
  Key,
  Activity,
  Globe2,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Lock,
  DollarSign,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DataTable } from "@/components/admin/ui/DataTable";
import { useDashboard } from "@/contexts/DashboardContext";
import { tenantsService, type TenantEntity } from "@/services/tenants.service";
import {
  subscriptionsService,
  type SubscriptionDetailEntity,
  type SubscriptionEntity,
  type SubscriptionInvoiceEntity,
} from "@/services/subscriptions.service";
import { toast } from "sonner";
import { ColumnDef } from "@tanstack/react-table";
import { useTheme } from "@/contexts/ThemeContext";

const ROOT_DOMAIN = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim() ?? "";
const formatDate = (value?: string | null) =>
  value ? new Date(value).toISOString().slice(0, 10) : "0";
const formatDisplayDate = (value?: string | Date | null): string => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};
const getTenantDomain = (slug: string) =>
  ROOT_DOMAIN ? `${slug}.${ROOT_DOMAIN}` : slug;

const formatPlanStorage = (storageLimitGb?: number | null): string => {
  if (storageLimitGb === null || storageLimitGb === undefined) return "-";
  return storageLimitGb < 0 ? "Unlimited" : `${storageLimitGb} GB`;
};

export function ViewTenantPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { currencySymbol } = useTheme();

  const [activeTab, setActiveTab] = useState("overview");
  const [tenantData, setTenantData] = useState<TenantEntity | null>(null);
  const [loading, setLoading] = useState(true);
  const [subscriptionDetail, setSubscriptionDetail] =
    useState<SubscriptionDetailEntity | null>(null);
  const [subscriptionInvoices, setSubscriptionInvoices] = useState<
    SubscriptionInvoiceEntity[]
  >([]);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);

  useEffect(() => {
    const loadTenant = async () => {
      if (!id) {
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        const response = await tenantsService.getTenantById(id);
        setTenantData(response);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load tenant",
        );
      } finally {
        setLoading(false);
      }
    };
    void loadTenant();
  }, [id]);

  useEffect(() => {
    const loadSubscriptionData = async () => {
      if (!tenantData?.id) {
        setSubscriptionDetail(null);
        setSubscriptionInvoices([]);
        return;
      }

      try {
        setSubscriptionLoading(true);
        const listResponse = await subscriptionsService.getSubscriptions(
          { tenantId: tenantData.id },
          { page: 1, pageSize: 50 },
          { field: "createdAt", direction: "DESC" },
        );

        const subscriptions = listResponse.data;
        const selectedSubscription: SubscriptionEntity | undefined =
          subscriptions.find((item) => item.status === "active") ??
          subscriptions.find((item) => item.status === "trial") ??
          subscriptions[0];

        if (!selectedSubscription) {
          setSubscriptionDetail(null);
          setSubscriptionInvoices([]);
          return;
        }

        const [detail, invoices] = await Promise.all([
          subscriptionsService.getSubscriptionById(selectedSubscription.id),
          subscriptionsService.getInvoices(selectedSubscription.id),
        ]);
        setSubscriptionDetail(detail);
        setSubscriptionInvoices(invoices);
      } catch (error) {
        setSubscriptionDetail(null);
        setSubscriptionInvoices([]);
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load subscription details",
        );
      } finally {
        setSubscriptionLoading(false);
      }
    };

    void loadSubscriptionData();
  }, [tenantData?.id]);

  const tenant = useMemo(() => {
    if (!tenantData) return null;
    return {
      id: tenantData.id,
      name: tenantData.name,
      domain: getTenantDomain(tenantData.slug),
      status: tenantData.status,
      plan: tenantData.plan?.name ?? "Starter",
      users: tenantData.userCount,
      storage: formatPlanStorage(tenantData.plan?.storageLimitGb),
      createdDate: formatDate(tenantData.createdAt),
      lastActive: tenantData.lastActiveAt
        ? formatDate(tenantData.lastActiveAt)
        : "Never",
      contactName: tenantData.admin?.fullName ?? "-",
      contactEmail: tenantData.admin?.email ?? "-",
      contactPhone: tenantData.admin?.phoneNumber ?? "-",
      billingEmail: tenantData.profile?.billingEmail ?? "-",
      industry: tenantData.profile?.industry ?? "-",
      country: tenantData.profile?.country ?? "-",
    };
  }, [tenantData]);

  const getStatusBadge = (status: string) => {
    const variants: Record<
      string,
      {
        variant: "default" | "secondary" | "destructive" | "outline";
        className: string;
      }
    > = {
      active: {
        variant: "default",
        className:
          "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20",
      },
      trial: {
        variant: "secondary",
        className:
          "bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20",
      },
      suspended: {
        variant: "destructive",
        className:
          "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20",
      },
      deleted: {
        variant: "destructive",
        className:
          "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20",
      },
    };
    return variants[status] || variants.active;
  };

  const badgeConfig = getStatusBadge(tenant?.status ?? "active");

  // Billing History Data
  type BillingHistory = {
    id: string;
    invoiceNumber: string;
    date: string;
    description: string;
    amount: string;
    status: "paid" | "pending" | "failed" | string;
    invoiceId: string;
  };

  const billingHistoryData: BillingHistory[] = useMemo(
    () =>
      subscriptionInvoices.map((invoice) => ({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        date: formatDisplayDate(invoice.invoiceDate),
        description: invoice.description,
        amount: `${currencySymbol}${Number(invoice.amount || 0).toFixed(2)}`,
        status: invoice.status,
        invoiceId: invoice.id,
      })),
    [currencySymbol, subscriptionInvoices],
  );

  const handleDownloadInvoice = useCallback(
    async (invoiceId: string, invoiceNumber: string) => {
      if (!subscriptionDetail?.id) {
        toast.error("No subscription selected");
        return;
      }

      try {
        const response = await fetch(
          subscriptionsService.getInvoicePdfUrl(
            subscriptionDetail.id,
            invoiceId,
          ),
          { cache: "no-store" },
        );
        if (!response.ok) {
          throw new Error("Failed to download invoice");
        }
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `${invoiceNumber}.pdf`;
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
        URL.revokeObjectURL(url);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to download invoice",
        );
      }
    },
    [subscriptionDetail?.id],
  );

  // Activity Log Data
  type ActivityLog = {
    id: number;
    timestamp: string;
    user: string;
    action: string;
    status: "success" | "failed" | "warning";
    details: string;
  };

  const activityLogData: ActivityLog[] = [];
  const totalActivities = activityLogData.length;
  const successfulActivities = activityLogData.filter(
    (item) => item.status === "success",
  ).length;
  const failedActivities = activityLogData.filter(
    (item) => item.status === "failed",
  ).length;
  const successRate =
    totalActivities > 0
      ? `${((successfulActivities / totalActivities) * 100).toFixed(1)}% success rate`
      : "-";
  const lastActivity = activityLogData[0];
  const customDomains: Array<{
    domain: string;
    verified: boolean;
    addedOn: string;
  }> = [];

  // Billing History Columns
  const billingColumns: ColumnDef<BillingHistory>[] = [
    {
      accessorKey: "invoiceNumber",
      header: "Invoice Number",
      cell: ({ row }) => (
        <span className="text-sm font-medium text-gray-900 dark:text-white">
          {row.original.invoiceNumber}
        </span>
      ),
    },
    {
      accessorKey: "date",
      header: "Date",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">
          {row.original.date}
        </span>
      ),
    },
    {
      accessorKey: "description",
      header: "Description",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {row.original.description}
        </span>
      ),
    },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: ({ row }) => (
        <span className="text-sm font-medium text-gray-900 dark:text-white">
          {row.original.amount}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const status = row.original.status;
        return (
          <Badge
            className={
              status === "paid"
                ? "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20"
                : status === "pending"
                  ? "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/20"
                  : "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20"
            }
          >
            {status.charAt(0).toUpperCase() + status.slice(1)}
          </Badge>
        );
      },
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            void handleDownloadInvoice(
              row.original.invoiceId,
              row.original.invoiceNumber,
            )
          }
        >
          <Download className="w-4 h-4 mr-1" />
          Download
        </Button>
      ),
    },
  ];

  // Activity Log Columns
  const activityColumns: ColumnDef<ActivityLog>[] = [
    {
      accessorKey: "timestamp",
      header: "Timestamp",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {row.original.timestamp}
        </span>
      ),
    },
    {
      accessorKey: "user",
      header: "User",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {row.original.user}
        </span>
      ),
    },
    {
      accessorKey: "action",
      header: "Action",
      cell: ({ row }) => (
        <span className="text-sm font-medium text-gray-900 dark:text-white">
          {row.original.action}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const status = row.original.status;
        return (
          <Badge
            className={
              status === "success"
                ? "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20"
                : status === "failed"
                  ? "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20"
                  : "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/20"
            }
          >
            {status.charAt(0).toUpperCase() + status.slice(1)}
          </Badge>
        );
      },
    },
    {
      accessorKey: "details",
      header: "Details",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">
          {row.original.details}
        </span>
      ),
    },
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-sm text-gray-600 dark:text-zinc-400">
          Loading tenant...
        </div>
      </div>
    );
  }

  if (!tenant) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
            Tenant Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The tenant you&apos;re looking for doesn&apos;t exist.
          </p>
          <Button onClick={() => router.push("/tenants")}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Tenants
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Header */}
      <PageHeader
        title={tenant.name}
        breadcrumbs={[
          {
            label: "Tenants",
            onClick: () => router.push("/tenants"),
          },
          {
            label: "All Tenants",
            onClick: () => router.push("/tenants"),
          },
          { label: tenant.name },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {/* Content */}
      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* Main Container with Border */}
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          {/* Tenant Profile Header */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div className="w-20 h-20 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
                <Building2 className="w-10 h-10 text-[var(--brand-primary)]" />
              </div>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {tenant.name}
                  </h2>
                  <Badge
                    variant={badgeConfig.variant}
                    className={badgeConfig.className}
                  >
                    {tenant.status.charAt(0).toUpperCase() +
                      tenant.status.slice(1)}
                  </Badge>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400 flex items-center gap-2">
                  <Globe className="w-4 h-4" />
                  {tenant.domain}
                </p>
              </div>
            </div>
          </div>

          {/* Tabs Section */}
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="w-full"
          >
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <TabsTrigger
                value="overview"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
              >
                Overview
              </TabsTrigger>
              <TabsTrigger
                value="subscription"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Subscription
              </TabsTrigger>
              <TabsTrigger
                value="security"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Security
              </TabsTrigger>
              <TabsTrigger
                value="domains"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Domains
              </TabsTrigger>
              <TabsTrigger
                value="activity"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:last:border-r-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Activity
              </TabsTrigger>
            </TabsList>

            {/* Overview Tab */}
            <TabsContent value="overview" className="mt-0 p-0">
              {/* Stats Section */}
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Users className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Users
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                      {tenant.users}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <HardDrive className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Storage
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                      {tenant.storage}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <CreditCard className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Plan
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                      {tenant.plan}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Clock className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Last Active
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                      {tenant.lastActive}
                    </p>
                  </div>
                </div>
              </div>

              {/* Contact Information Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Contact Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Primary contact details for this tenant.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Contact Name
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.contactName}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Contact Email
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.contactEmail}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Phone Number
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.contactPhone}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Billing Email
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.billingEmail}
                    </p>
                  </div>
                </div>
              </div>

              {/* Organization Information Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Organization Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Business details and location information.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Industry
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.industry}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Country
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.country}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Domain
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.domain}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Created Date
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.createdDate}
                    </p>
                  </div>
                </div>
              </div>

              {/* Account Status Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-0 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Account Status
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Current account and subscription status.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="p-4 bg-gray-50 dark:bg-zinc-900 rounded-md border border-gray-200 dark:border-zinc-800">
                    <p className="text-xs font-medium text-gray-900 dark:text-white mb-1">
                      Current Plan: {tenant.plan}
                    </p>
                    <p className="text-xs text-gray-600 dark:text-zinc-400">
                      {tenant.plan === "Starter" &&
                        "Basic plan for small teams with limited features"}
                      {tenant.plan === "Professional" &&
                        "Advanced plan for growing businesses with enhanced features"}
                      {tenant.plan === "Enterprise" &&
                        "Premium plan with full access and priority support"}
                    </p>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* Subscription Tab */}
            <TabsContent value="subscription" className="mt-0 p-0">
              {/* Summary Cards */}
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Upcoming Payment */}
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Next Payment
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {formatDisplayDate(subscriptionDetail?.nextBillingDate)}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      {currencySymbol}
                      {Number(subscriptionDetail?.amount || 0).toFixed(2)}
                    </p>
                  </div>

                  {/* Total Paid */}
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <DollarSign className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Total Paid
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {currencySymbol}
                      {Number(
                        subscriptionDetail?.billingSummary.totalPaid || 0,
                      ).toFixed(2)}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      {subscriptionDetail?.billingSummary.invoiceCount ?? 0}{" "}
                      invoices
                    </p>
                  </div>

                  {/* Current Plan */}
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <CreditCard className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Current Plan
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {subscriptionDetail?.planName ?? "-"}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      {subscriptionDetail?.billingCycle
                        ? `${subscriptionDetail.billingCycle} billing`
                        : "-"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Billing History Table */}
              <div className="px-2 md:px-2 py-4">
                <DataTable
                  columns={billingColumns}
                  data={billingHistoryData}
                  loading={subscriptionLoading}
                  loadingText="Loading invoices..."
                />
              </div>
            </TabsContent>

            {/* Security Tab */}
            <TabsContent value="security" className="mt-0 p-0">
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Security Features
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Enabled security features and settings.
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <Shield className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Two-Factor Authentication
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Additional security layer
                        </p>
                      </div>
                    </div>
                    {tenant.plan === "Enterprise" ||
                    tenant.plan === "Professional" ? (
                      <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                    ) : (
                      <XCircle className="w-5 h-5 text-gray-400 dark:text-zinc-600" />
                    )}
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <Key className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Single Sign-On (SSO)
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Enterprise authentication
                        </p>
                      </div>
                    </div>
                    {tenant.plan === "Enterprise" ? (
                      <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                    ) : (
                      <XCircle className="w-5 h-5 text-gray-400 dark:text-zinc-600" />
                    )}
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <Globe2 className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          IP Whitelisting
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Restrict access by IP
                        </p>
                      </div>
                    </div>
                    {tenant.plan === "Enterprise" ? (
                      <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                    ) : (
                      <XCircle className="w-5 h-5 text-gray-400 dark:text-zinc-600" />
                    )}
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Security Settings
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Additional security configurations.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Session Timeout
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      -
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Password Policy
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      -
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Last Security Audit
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      -
                    </p>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* Domains Tab */}
            <TabsContent value="domains" className="mt-0 p-0">
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Primary Domain
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Main domain for this tenant.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="p-4 bg-gray-50 dark:bg-zinc-900 rounded-md border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Globe className="w-5 h-5 text-[var(--brand-primary)]" />
                      <p className="text-sm font-medium text-black dark:text-white">
                        {tenant.domain}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge className="bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20">
                        <CheckCircle2 className="w-3 h-3 mr-1" />
                        Verified
                      </Badge>
                      <Badge className="bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20">
                        SSL -
                      </Badge>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Custom Domains
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Additional domains configured for this tenant.
                  </p>
                </div>
                <div className="space-y-3">
                  {customDomains.length > 0 ? (
                    customDomains.map((domain, index) => (
                      <div
                        key={index}
                        className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800 flex items-center justify-between"
                      >
                        <div className="flex items-center gap-3">
                          <Globe2 className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                          <div>
                            <p className="text-sm font-medium text-black dark:text-white">
                              {domain.domain}
                            </p>
                            <p className="text-xs text-gray-600 dark:text-zinc-400">
                              Added on {domain.addedOn}
                            </p>
                          </div>
                        </div>
                        {domain.verified ? (
                          <Badge className="bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20">
                            <CheckCircle2 className="w-3 h-3 mr-1" />
                            Verified
                          </Badge>
                        ) : (
                          <Badge className="bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/20">
                            <AlertCircle className="w-3 h-3 mr-1" />
                            Pending
                          </Badge>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                      <p className="text-sm text-gray-600 dark:text-zinc-400">
                        No custom domains configured.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    DNS & SSL Status
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Configuration status for domains.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      DNS Status
                    </p>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400" />
                      <p className="text-sm font-medium text-black dark:text-white">
                        -
                      </p>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      SSL Certificate
                    </p>
                    <div className="flex items-center gap-2">
                      <Lock className="w-4 h-4 text-green-600 dark:text-green-400" />
                      <p className="text-sm font-medium text-black dark:text-white">
                        -
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* Activity Tab */}
            <TabsContent value="activity" className="mt-0 p-0">
              {/* Summary Cards */}
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  {/* Total Activities */}
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Activity className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Total Activities
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {totalActivities}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Last 30 days
                    </p>
                  </div>

                  {/* Successful Actions */}
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Successful
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {successfulActivities}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      {successRate}
                    </p>
                  </div>

                  {/* Failed Actions */}
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Failed
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {failedActivities}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      Failed attempts
                    </p>
                  </div>

                  {/* Last Activity */}
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Clock className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Last Activity
                      </span>
                    </div>
                    <p className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                      {lastActivity?.timestamp ?? "-"}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      {lastActivity?.action ?? "-"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Activity Log Table */}
              <div className="px-2 md:px-2 py-4">
                <DataTable columns={activityColumns} data={activityLogData} />
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}
