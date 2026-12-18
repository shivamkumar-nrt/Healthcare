"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import {
  Edit,
  CreditCard,
  Calendar,
  DollarSign,
  Download,
  CheckCircle2,
  XCircle,
  Activity,
  Clock,
  Building2,
  Package,
  PackagePlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DataTable } from "@/components/admin/ui/DataTable";
import { ColumnDef } from "@tanstack/react-table";
import {
  subscriptionsService,
  type SubscriptionDetailEntity,
  type SubscriptionInvoiceEntity,
} from "@/services/subscriptions.service";
import {
  subscriptionAddOnsService,
  type SubscriptionTenantAddOnEntity,
} from "@/services/subscription-add-ons.service";
import { toast } from "sonner";
import { formatCurrencyAmount } from "@/lib/currency-format";
import { displayRef } from "@/lib/display-ref";

type PaymentHistory = {
  id: string;
  invoiceNumber: string;
  date: string;
  description: string;
  amount: string;
  status: "paid" | "pending" | "failed" | string;
  invoiceId: string;
};

const formatDate = (value?: string | Date | null): string => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

export function SubscriptionViewPage() {
  const router = useRouter();
  const params = useParams();
  const id = String(params?.id || "");
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canAddOnUpdate = can("add_on", "update");

  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [subscription, setSubscription] = useState<SubscriptionDetailEntity | null>(
    null,
  );
  const [invoices, setInvoices] = useState<SubscriptionInvoiceEntity[]>([]);
  const [addOns, setAddOns] = useState<SubscriptionTenantAddOnEntity[]>([]);
  const [addOnsLoading, setAddOnsLoading] = useState(false);
  const [updatingAddOnSlug, setUpdatingAddOnSlug] = useState<string | null>(null);

  const fetchData = useMemo(
    () => async () => {
      if (!id) return;
      try {
        setLoading(true);
        const [subscriptionData, invoicesData] = await Promise.all([
          subscriptionsService.getSubscriptionById(id),
          subscriptionsService.getInvoices(id),
        ]);
        setSubscription(subscriptionData);
        setInvoices(invoicesData);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load subscription",
        );
      } finally {
        setLoading(false);
      }
    },
    [id],
  );

  const fetchAddOns = useCallback(async () => {
    if (!id) return;
    try {
      setAddOnsLoading(true);
      const rows = await subscriptionAddOnsService.getSubscriptionAddOns(id);
      setAddOns(rows);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load add-ons",
      );
    } finally {
      setAddOnsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    void fetchAddOns();
  }, [fetchAddOns]);

  const handleDownloadInvoice = useCallback(
    async (invoiceId: string, invoiceNumber: string) => {
      try {
        const response = await fetch(
          subscriptionsService.getInvoicePdfUrl(id, invoiceId),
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
    [id],
  );

  const paymentHistoryData: PaymentHistory[] = useMemo(
    () =>
      invoices.map((invoice) => ({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        date: formatDate(invoice.invoiceDate),
        description: invoice.description,
        amount: formatCurrencyAmount(invoice.amount, invoice.currency),
        status: invoice.status,
        invoiceId: invoice.id,
      })),
    [invoices],
  );

  const handleToggleAddOn = useCallback(
    async (addOn: SubscriptionTenantAddOnEntity, enabled: boolean) => {
      try {
        setUpdatingAddOnSlug(addOn.slug);
        const rows = await subscriptionAddOnsService.toggleSubscriptionAddOn(
          id,
          addOn.slug,
          {
            enabled,
            usageLabel: addOn.usageLabel,
            usagePercent: addOn.usagePercent,
          },
        );
        setAddOns(rows);
        toast.success(enabled ? "Add-on enabled" : "Add-on disabled");
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to update add-on",
        );
      } finally {
        setUpdatingAddOnSlug(null);
      }
    },
    [id],
  );

  const paymentColumns: ColumnDef<PaymentHistory>[] = useMemo(
    () => [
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
    ],
    [handleDownloadInvoice],
  );

  if (!loading && !subscription) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
            Subscription Not Found
          </h2>
          <p className="text-gray-600 dark:text-zinc-400 mb-4">
            The subscription you&apos;re looking for doesn&apos;t exist.
          </p>
          <Button
            onClick={() => router.push("/subscriptions")}
            className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
          >
            Back to Subscriptions
          </Button>
        </div>
      </div>
    );
  }

  if (loading || !subscription) {
    return (
      <div className="flex items-center justify-center h-screen text-gray-600 dark:text-zinc-400">
        Loading subscription...
      </div>
    );
  }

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
      expired: {
        variant: "destructive",
        className:
          "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20",
      },
      cancelled: {
        variant: "destructive",
        className:
          "bg-gray-500/10 text-gray-600 dark:text-gray-400 hover:bg-gray-500/20",
      },
    };
    return variants[status] || variants.active;
  };

  const badgeConfig = getStatusBadge(subscription.status);

  return (
    <>
      <PageHeader
        title={displayRef(subscription.subscriptionId) ?? "Subscription"}
        breadcrumbs={[
          {
            label: "Subscriptions",
            onClick: () => console.log("Navigate to Subscriptions"),
          },
          {
            label: "All Subscriptions",
            onClick: () => router.push("/subscriptions"),
          },
          { label: subscription.subscriptionId },
        ]}
        actions={[
          {
            label: "Manage Subscription",
            icon: Edit,
            onClick: () => console.log("Manage subscription", id),
            variant: "primary",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div
                className="w-20 h-20 rounded-lg flex items-center justify-center flex-shrink-0"
                style={{ backgroundColor: `${subscription.planColor}15` }}
              >
                <CreditCard
                  className="w-10 h-10"
                  style={{ color: subscription.planColor }}
                />
              </div>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {displayRef(subscription.subscriptionId)}
                  </h2>
                  <Badge
                    variant={badgeConfig.variant}
                    className={badgeConfig.className}
                  >
                    {subscription.status.charAt(0).toUpperCase() +
                      subscription.status.slice(1)}
                  </Badge>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400 flex items-center gap-2">
                  <Building2 className="w-4 h-4" />
                  {subscription.tenantName}
                </p>
              </div>
            </div>
          </div>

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
                value="billing"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Billing History
              </TabsTrigger>
              <TabsTrigger
                value="add-ons"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Add-ons
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Package className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Plan
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                      {subscription.planName}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Amount
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                      {formatCurrencyAmount(subscription.amount, subscription.currency)}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Billing Cycle
                      </span>
                    </div>
                    <p className="text-xl font-semibold text-gray-900 dark:text-white capitalize">
                      {subscription.billingCycle}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Clock className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Next Billing
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">
                      {formatDate(subscription.nextBillingDate)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Subscription Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Key details about this subscription.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Subscription ID
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {displayRef(subscription.subscriptionId)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Tenant Name
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {subscription.tenantName}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Start Date
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {formatDate(subscription.startDate)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      End Date
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {formatDate(subscription.endDate)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Payment Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Billing and payment details.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Payment Status
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white capitalize">
                      {subscription.paymentStatus}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Auto Renew
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {subscription.autoRenew ? "Enabled" : "Disabled"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Created Date
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {formatDate(subscription.createdDate)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Next Billing Date
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {formatDate(subscription.nextBillingDate)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Subscription Status
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Current subscription status and actions.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="p-4 bg-gray-50 dark:bg-zinc-900 rounded-md border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-1">
                      {subscription.status === "active" && (
                        <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                      )}
                      {subscription.status === "trial" && (
                        <Activity className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                      )}
                      {subscription.status === "expired" && (
                        <XCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
                      )}
                      {subscription.status === "cancelled" && (
                        <XCircle className="w-5 h-5 text-gray-600 dark:text-gray-400" />
                      )}
                      <p className="text-xs font-medium text-gray-900 dark:text-white">
                        Status:{" "}
                        {subscription.status.charAt(0).toUpperCase() +
                          subscription.status.slice(1)}
                      </p>
                    </div>
                    <p className="text-xs text-gray-600 dark:text-zinc-400">
                      {subscription.status === "active" &&
                        "Subscription is currently active and in good standing"}
                      {subscription.status === "trial" &&
                        "Subscription is in trial period"}
                      {subscription.status === "expired" &&
                        "Subscription has expired and needs renewal"}
                      {subscription.status === "cancelled" &&
                        "Subscription has been cancelled"}
                    </p>
                  </div>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="billing" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Next Payment
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {formatDate(subscription.nextBillingDate)}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      {formatCurrencyAmount(subscription.amount, subscription.currency)}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <DollarSign className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Total Paid
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {formatCurrencyAmount(
                        subscription.billingSummary.totalPaid,
                        subscription.currency,
                      )}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      {subscription.billingSummary.invoiceCount} invoices
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <CreditCard className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Current Plan
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white mb-1">
                      {subscription.planName}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400 capitalize">
                      {subscription.billingCycle} billing
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-2 md:px-2 py-4">
                <DataTable columns={paymentColumns} data={paymentHistoryData} />
              </div>
            </TabsContent>

            <TabsContent value="add-ons" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <PackagePlus className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Active Add-ons
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                      {addOns.filter((item) => item.enabled).length}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Package className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Catalog Items
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                      {addOns.length}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <DollarSign className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Monthly Add-ons
                      </span>
                    </div>
                    <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                      {formatCurrencyAmount(
                        addOns
                          .filter((item) => item.enabled)
                          .reduce(
                            (total, item) =>
                              total + Number(item.pricePerMonth || 0),
                            0,
                          ),
                        "INR",
                      )}
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-4 md:px-6 py-4 md:py-6">
                <div className="space-y-3">
                  {addOnsLoading && (
                    <div className="p-6 text-center text-sm text-gray-600 dark:text-zinc-400">
                      Loading add-ons...
                    </div>
                  )}
                  {!addOnsLoading && addOns.length === 0 && (
                    <div className="p-6 text-center text-sm text-gray-600 dark:text-zinc-400">
                      No add-ons configured.
                    </div>
                  )}
                  {!addOnsLoading &&
                    addOns.map((addOn) => (
                      <div
                        key={addOn.id}
                        className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center text-[var(--brand-primary)] flex-shrink-0">
                            <PackagePlus className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-semibold text-gray-900 dark:text-white">
                                {addOn.name}
                              </p>
                              <Badge
                                variant="secondary"
                                className={
                                  addOn.isActive
                                    ? "bg-green-500/10 text-green-600 dark:text-green-400"
                                    : "bg-gray-500/10 text-gray-600 dark:text-gray-400"
                                }
                              >
                                {addOn.isActive ? "Catalog Active" : "Catalog Inactive"}
                              </Badge>
                            </div>
                            <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1">
                              {addOn.description}
                            </p>
                            <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-gray-500 dark:text-zinc-500">
                              <span>{addOn.category}</span>
                              <span>
                                {formatCurrencyAmount(
                                  addOn.pricePerMonth,
                                  "INR",
                                )}{" "}
                                / {addOn.billingCycle}
                              </span>
                              {addOn.usageLabel && <span>{addOn.usageLabel}</span>}
                              {addOn.usagePercent > 0 && (
                                <span>{addOn.usagePercent}% used</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-sm text-gray-600 dark:text-zinc-400">
                            {addOn.enabled ? "Enabled" : "Disabled"}
                          </span>
                          {canAddOnUpdate && (
                            <Switch
                              checked={addOn.enabled}
                              disabled={updatingAddOnSlug === addOn.slug}
                              onCheckedChange={(checked) =>
                                void handleToggleAddOn(addOn, checked)
                              }
                            />
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}
