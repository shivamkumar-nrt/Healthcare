"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  MoreVertical,
  Eye,
  Settings2,
  CheckCircle,
  XCircle,
  Clock,
  CreditCard,
  Maximize2,
  Ban,
  RefreshCw,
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
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { ColumnDef, SortingState, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/admin/ui/DataTable";
import { QuickViewSubscription } from "@/components/admin/pages/subscriptions/QuickViewSubscription";
import {
  subscriptionsService,
  type SubscriptionEntity,
} from "@/services/subscriptions.service";
import { toast } from "sonner";
import { formatCurrencyAmount } from "@/lib/currency-format";
import { displayRef } from "@/lib/display-ref";
import { confirmAction } from "@/components/ui/confirm-dialog";

const formatDate = (value?: string | null): string => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

export function SubscriptionsListPage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canSubscriptionCancel = can("tenant", "update");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [planFilter, setPlanFilter] = useState("all");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [table, setTable] = useState<Table<SubscriptionEntity> | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [quickViewSubscription, setQuickViewSubscription] =
    useState<SubscriptionEntity | null>(null);
  const [subscriptions, setSubscriptions] = useState<SubscriptionEntity[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [pageCount, setPageCount] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [loading, setLoading] = useState(false);

  const resolveSort = useCallback(
    (value: SortingState) => {
      const activeSort = value[0];
      if (!activeSort) return undefined;
      const direction = activeSort.desc ? "DESC" : "ASC";

      const fieldMap: Record<string, string> = {
        subscriptionId: "subscriptionId",
        tenantName: "tenant.name",
        planName: "plan.name",
        amount: "totalAmount",
        billingCycle: "billingCycle",
        status: "status",
        paymentStatus: "paymentStatus",
        nextBillingDate: "nextBillingDate",
      };

      const field = fieldMap[activeSort.id] ?? "createdAt";
      return {
        field:
          field as
            | "subscriptionId"
            | "tenant.name"
            | "plan.name"
            | "totalAmount"
            | "billingCycle"
            | "status"
            | "paymentStatus"
            | "nextBillingDate"
            | "createdAt",
        direction: direction as "ASC" | "DESC",
      };
    },
    [],
  );

  useEffect(() => {
    setPageIndex(0);
  }, [searchQuery, statusFilter, planFilter, paymentFilter, sorting]);

  const fetchSubscriptions = useCallback(async () => {
    try {
      setLoading(true);
      const response = await subscriptionsService.getSubscriptions(
        {
          search: searchQuery,
          status: statusFilter,
          planName: planFilter,
          paymentStatus: paymentFilter,
        },
        { page: pageIndex + 1, pageSize },
        resolveSort(sorting),
      );
      setSubscriptions(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setPageCount(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load subscriptions",
      );
    } finally {
      setLoading(false);
    }
  }, [
    pageIndex,
    pageSize,
    paymentFilter,
    planFilter,
    resolveSort,
    searchQuery,
    sorting,
    statusFilter,
  ]);

  useEffect(() => {
    void fetchSubscriptions();
  }, [fetchSubscriptions]);

  const handleQuickView = (subscription: SubscriptionEntity) => {
    setQuickViewSubscription(subscription);
    setIsQuickViewOpen(true);
  };

  const handleViewFull = (subscriptionId: string) => {
    setIsQuickViewOpen(false);
    router.push(`/subscriptions/${subscriptionId}`);
  };

  const handleCancelSubscription = async (subscription: SubscriptionEntity) => {
    const confirmed = await confirmAction({
      title: `Cancel subscription${displayRef(subscription.subscriptionId) ? ` "${displayRef(subscription.subscriptionId)}"` : ""}?`,
      description: "The clinic loses access to this plan. This cannot be undone.",
      confirmLabel: "Cancel subscription",
      cancelLabel: "Keep",
    });
    if (!confirmed) return;

    try {
      await subscriptionsService.cancelSubscription(subscription.id);
      toast.success("Subscription cancelled successfully");
      await fetchSubscriptions();
      if (quickViewSubscription?.id === subscription.id) {
        setQuickViewSubscription({
          ...quickViewSubscription,
          status: "cancelled",
          autoRenew: false,
        });
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to cancel subscription",
      );
    }
  };

  const footerLabel = useMemo(
    () => `Showing ${subscriptions.length} of ${totalRows} subscriptions`,
    [subscriptions.length, totalRows],
  );

  const columns: ColumnDef<SubscriptionEntity>[] = [
    {
      accessorKey: "subscriptionId",
      header: () => <div className="whitespace-nowrap">Subscription ID</div>,
      cell: ({ row }) => (
        <div className="font-medium text-gray-900 dark:text-white whitespace-nowrap">
          {displayRef(row.original.subscriptionId)}
        </div>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "tenantName",
      header: () => <div className="whitespace-nowrap">Tenant</div>,
      cell: ({ row }) => (
        <div className="whitespace-nowrap">
          <div className="font-medium text-gray-900 dark:text-white">
            {row.original.tenantName}
          </div>
        </div>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "planName",
      header: () => <div className="whitespace-nowrap">Plan</div>,
      cell: ({ row }) => (
        <div className="flex items-center gap-2 whitespace-nowrap">
          <div
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: row.original.planColor }}
          />
          <span className="text-gray-900 dark:text-white">
            {row.original.planName}
          </span>
        </div>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "amount",
      header: () => <div className="whitespace-nowrap">Amount</div>,
      cell: ({ row }) => (
        <div className="text-gray-900 dark:text-white whitespace-nowrap">
          {formatCurrencyAmount(row.original.amount, row.original.currency)}
        </div>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "billingCycle",
      header: () => <div className="whitespace-nowrap">Billing Cycle</div>,
      cell: ({ row }) => (
        <div className="text-gray-600 dark:text-zinc-400 capitalize whitespace-nowrap">
          {row.original.billingCycle}
        </div>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "status",
      header: () => <div className="whitespace-nowrap">Status</div>,
      cell: ({ row }) => {
        const status = row.original.status;
        const variants: Record<string, { className: string; icon: ReactNode }> =
          {
            active: {
              className: "bg-green-500/10 text-green-600 dark:text-green-400",
              icon: <CheckCircle className="w-3 h-3 mr-1" />,
            },
            trial: {
              className:
                "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400",
              icon: <Clock className="w-3 h-3 mr-1" />,
            },
            expired: {
              className: "bg-red-500/10 text-red-600 dark:text-red-400",
              icon: <XCircle className="w-3 h-3 mr-1" />,
            },
            cancelled: {
              className: "bg-gray-500/10 text-gray-600 dark:text-gray-400",
              icon: <Ban className="w-3 h-3 mr-1" />,
            },
          };
        const config = variants[status] || variants.active;
        return (
          <Badge
            variant="secondary"
            className={`${config.className} whitespace-nowrap`}
          >
            {config.icon}
            {status.charAt(0).toUpperCase() + status.slice(1)}
          </Badge>
        );
      },
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "paymentStatus",
      header: () => <div className="whitespace-nowrap">Payment</div>,
      cell: ({ row }) => {
        const status = row.original.paymentStatus;
        const variants: Record<string, { className: string }> = {
          paid: {
            className: "bg-green-500/10 text-green-600 dark:text-green-400",
          },
          pending: {
            className: "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400",
          },
          failed: { className: "bg-red-500/10 text-red-600 dark:text-red-400" },
        };
        const config = variants[status] || variants.pending;
        return (
          <Badge
            variant="secondary"
            className={`${config.className} whitespace-nowrap`}
          >
            <CreditCard className="w-3 h-3 mr-1" />
            {status.charAt(0).toUpperCase() + status.slice(1)}
          </Badge>
        );
      },
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "nextBillingDate",
      header: () => <div className="whitespace-nowrap">Next Billing</div>,
      cell: ({ row }) => (
        <div className="text-gray-600 dark:text-zinc-400 whitespace-nowrap">
          {formatDate(row.original.nextBillingDate)}
        </div>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      id: "actions",
      header: () => <div className="whitespace-nowrap">Actions</div>,
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              onClick={(event) => event.stopPropagation()}
            >
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onClick={(event) => event.stopPropagation()}
          >
            <DropdownMenuItem
              onClick={(event) => {
                event.stopPropagation();
                handleQuickView(row.original);
              }}
            >
              <Eye className="w-4 h-4 mr-2" />
              Quick View
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={(event) => {
                event.stopPropagation();
                handleViewFull(row.original.id);
              }}
            >
              <Maximize2 className="w-4 h-4 mr-2" />
              View Details
            </DropdownMenuItem>
            {canSubscriptionCancel && (
              <DropdownMenuItem
                className="text-red-600 dark:text-red-400"
                onClick={(event) => {
                  event.stopPropagation();
                  void handleCancelSubscription(row.original);
                }}
              >
                <Ban className="w-4 h-4 mr-2" />
                Cancel Subscription
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  return (
    <>
      <PageHeader
        title="Subscriptions"
        breadcrumbs={[
          {
            label: "Subscriptions",
            onClick: () => console.log("Navigate to Subscriptions"),
          },
          { label: "All Subscriptions" },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void fetchSubscriptions(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh",
            disabled: loading,
          },
        ]}
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search subscriptions..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  className="pl-10"
                />
              </div>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="trial">Trial</SelectItem>
                  <SelectItem value="expired">Expired</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>

              <Select value={planFilter} onValueChange={setPlanFilter}>
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Plans" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Plans</SelectItem>
                  <SelectItem value="Basic">Basic</SelectItem>
                  <SelectItem value="Pro">Pro</SelectItem>
                  <SelectItem value="Enterprise">Enterprise</SelectItem>
                </SelectContent>
              </Select>

              <Select value={paymentFilter} onValueChange={setPaymentFilter}>
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Payments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Payments</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                </SelectContent>
              </Select>

              {table && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full md:w-auto"
                    >
                      <Settings2 className="w-4 h-4 mr-2" />
                      View
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-[200px]">
                    {table
                      .getAllColumns()
                      .filter((column) => column.getCanHide())
                      .map((column) => (
                        <DropdownMenuCheckboxItem
                          key={column.id}
                          className="capitalize"
                          checked={column.getIsVisible()}
                          onCheckedChange={(value) =>
                            column.toggleVisibility(!!value)
                          }
                        >
                          {column.id}
                        </DropdownMenuCheckboxItem>
                      ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </Card>
        }
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={subscriptions}
          onRowClick={handleQuickView}
          onTableReady={(t) => setTable(t)}
          manualPagination
          manualSorting
          pageIndex={pageIndex}
          pageSize={pageSize}
          pageCount={pageCount}
          totalRows={totalRows}
          onPageChange={(nextPage) => setPageIndex(nextPage)}
          onPageSizeChange={(nextSize) => setPageSize(nextSize)}
          onSortingChange={setSorting}
          loading={loading}
          loadingText="Loading subscriptions..."
          mobileCard={(subscription) => (
            <Card className="p-3 cursor-pointer" onClick={() => handleQuickView(subscription)}>
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div
                    className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ backgroundColor: subscription.planColor }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">
                      {subscription.tenantName}
                    </div>
                    <div className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {displayRef(subscription.subscriptionId)}
                    </div>
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 flex-shrink-0 text-gray-600 dark:text-zinc-400"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <MoreVertical className="w-4 h-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <DropdownMenuItem
                      onClick={(event) => {
                        event.stopPropagation();
                        handleQuickView(subscription);
                      }}
                    >
                      <Eye className="w-4 h-4 mr-2" />
                      Quick View
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={(event) => {
                        event.stopPropagation();
                        handleViewFull(subscription.id);
                      }}
                    >
                      <Maximize2 className="w-4 h-4 mr-2" />
                      View Details
                    </DropdownMenuItem>
                    {canSubscriptionCancel && (
                      <DropdownMenuItem
                        className="text-red-600 dark:text-red-400"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleCancelSubscription(subscription);
                        }}
                      >
                        <Ban className="w-4 h-4 mr-2" />
                        Cancel
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  {(() => {
                    const status = subscription.status;
                    const variants: Record<
                      string,
                      { className: string; icon: ReactNode }
                    > = {
                      active: {
                        className:
                          "bg-green-500/10 text-green-600 dark:text-green-400",
                        icon: <CheckCircle className="w-3 h-3 mr-1" />,
                      },
                      trial: {
                        className:
                          "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400",
                        icon: <Clock className="w-3 h-3 mr-1" />,
                      },
                      expired: {
                        className:
                          "bg-red-500/10 text-red-600 dark:text-red-400",
                        icon: <XCircle className="w-3 h-3 mr-1" />,
                      },
                      cancelled: {
                        className:
                          "bg-gray-500/10 text-gray-600 dark:text-gray-400",
                        icon: <Ban className="w-3 h-3 mr-1" />,
                      },
                    };
                    const config = variants[status] || variants.active;
                    return (
                      <Badge
                        variant="secondary"
                        className={`${config.className} text-xs`}
                      >
                        {config.icon}
                        {status.charAt(0).toUpperCase() + status.slice(1)}
                      </Badge>
                    );
                  })()}
                  <span className="text-gray-400">•</span>
                  <span className="text-gray-600 dark:text-zinc-400">
                    {subscription.planName}
                  </span>
                  <span className="text-gray-400">•</span>
                  <span className="text-gray-600 dark:text-zinc-400">
                    {formatCurrencyAmount(subscription.amount, subscription.currency)} / {subscription.billingCycle}
                  </span>
                </div>
              </div>
            </Card>
          )}
          emptyState={
            <div className="p-12 text-center">
              <CreditCard className="w-12 h-12 mx-auto mb-3 text-gray-400" />
              <p className="text-gray-600 dark:text-zinc-400">
                No subscriptions found
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              {footerLabel}
            </div>
          }
        />
      </div>

      {isQuickViewOpen && quickViewSubscription && (
        <QuickViewSubscription
          subscription={quickViewSubscription}
          open={isQuickViewOpen}
          onClose={() => setIsQuickViewOpen(false)}
          onViewFull={() => handleViewFull(quickViewSubscription.id)}
        />
      )}
    </>
  );
}
