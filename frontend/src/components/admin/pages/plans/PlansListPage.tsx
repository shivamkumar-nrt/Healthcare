"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useEffect, useState } from "react";
import {
  Search,
  Plus,
  MoreVertical,
  Edit,
  Trash2,
  Eye,
  Settings2,
  CheckCircle,
  Package,
  Maximize2,
  RotateCcw,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { QuickViewPlan } from "@/components/admin/pages/plans/QuickViewPlan";
import { plansService, type PlanEntity, type PlanSort } from "@/services/plans.service";
import { useTheme } from "@/contexts/ThemeContext";
import { confirmAction } from "@/components/ui/confirm-dialog";

type Plan = PlanEntity;

const formatStorage = (storageLimitGb: number | null) =>
  storageLimitGb === null || storageLimitGb === -1
    ? "Unlimited"
    : `${storageLimitGb} GB`;

const formatDate = (value?: string | null) =>
  value ? new Date(value).toISOString().slice(0, 10) : "N/A";

export function PlansListPage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canPlanCreate = can("plan", "create");
  const canPlanUpdate = can("plan", "update");
  const canPlanDelete = can("plan", "delete");
  const { currencySymbol } = useTheme();

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [table, setTable] = useState<Table<Plan> | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quickViewPlan, setQuickViewPlan] = useState<Plan | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);

  const resolveSort = useCallback((state: SortingState): PlanSort | undefined => {
    const activeSort = state[0];
    if (!activeSort) return undefined;
    const direction = activeSort.desc ? "DESC" : "ASC";

    switch (activeSort.id) {
      case "name":
        return { field: "name", direction };
      case "basePrice":
        return { field: "basePrice", direction };
      case "isActive":
        return { field: "isActive", direction };
      default:
        return undefined;
    }
  }, []);

  const fetchPlans = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const response = await plansService.getPlans(
        {
          search: debouncedSearchQuery,
          status: statusFilter as "all" | "active" | "inactive",
        },
        { page: currentPage, pageSize },
        resolveSort(sorting),
      );

      setPlans(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load plans");
    } finally {
      setIsLoading(false);
    }
  }, [currentPage, debouncedSearchQuery, pageSize, resolveSort, sorting, statusFilter]);

  useEffect(() => {
    void fetchPlans();
  }, [fetchPlans]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 400);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchQuery, sorting, statusFilter]);

  const resetFilters = () => {
    setSearchQuery("");
    setDebouncedSearchQuery("");
    setStatusFilter("all");
    setSorting([]);
    setCurrentPage(1);
    setPageSize(10);
  };

  const handleQuickView = (plan: Plan) => {
    setQuickViewPlan(plan);
    setIsQuickViewOpen(true);
  };

  const handleViewFull = (planId: string) => {
    setIsQuickViewOpen(false);
    router.push(`/plans/${planId}`);
  };

  const handleDeletePlan = async (plan: Plan) => {
    if (
      !(await confirmAction({
        title: `Delete plan "${plan.name}"?`,
        description: "The plan is removed from the catalogue. This cannot be undone.",
        confirmLabel: "Delete",
      }))
    )
      return;

    try {
      await plansService.deletePlan(plan.id);
      await fetchPlans();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete plan");
    }
  };

  const columns: ColumnDef<Plan>[] = [
    {
      accessorKey: "name",
      header: "Plan Name",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold text-sm flex-shrink-0"
            style={{ backgroundColor: row.original.color }}
          >
            {row.original.name.charAt(0)}
          </div>
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.name}
            </p>
          <p className="text-xs text-gray-600 dark:text-zinc-400 line-clamp-1">
              {row.original.description || "N/A"}
            </p>
          </div>
        </div>
      ),
      enableSorting: false,
      enableHiding: true,
    },
    {
      accessorKey: "basePrice",
      header: "Price",
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium text-gray-900 dark:text-white">
            {currencySymbol}
            {Number(row.original.basePrice || 0)}
          </p>
          <p className="text-xs text-gray-600 dark:text-zinc-400">
            {row.original.billingCycle || "N/A"}
          </p>
        </div>
      ),
      enableSorting: false,
      enableHiding: true,
    },
    {
      accessorKey: "usersLimit",
      header: "Users",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {Number(row.original.usersLimit ?? 0)}
        </span>
      ),
      enableSorting: false,
      enableHiding: true,
    },
    {
      accessorKey: "storageLimitGb",
      header: "Storage",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {formatStorage(row.original.storageLimitGb)}
        </span>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "totalSubscriptions",
      header: "Subscriptions",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {Number(row.original.totalSubscriptions ?? 0).toLocaleString()}
        </span>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "totalRevenue",
      header: "Revenue",
      cell: ({ row }) => (
        <span className="text-sm font-medium text-gray-900 dark:text-white">
          {currencySymbol}
          {Number(row.original.totalRevenue || 0).toLocaleString()}
        </span>
      ),
      enableSorting: false,
      enableHiding: true,
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }) => {
        const isActive = row.original.isActive;
        return (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
              isActive
                ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400"
                : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400"
            }`}
          >
            {isActive ? <CheckCircle className="w-3 h-3" /> : <Package className="w-3 h-3" />}
            {isActive ? "Active" : "Inactive"}
          </span>
        );
      },
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <div onClick={(event) => event.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-gray-600 dark:text-zinc-400"
              >
                <MoreVertical className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleQuickView(row.original)}>
                <Eye className="w-4 h-4 mr-2" />
                Quick View
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => router.push(`/plans/${row.original.id}`)}
              >
                <Maximize2 className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {canPlanUpdate && (
                <DropdownMenuItem onClick={() => router.push(`/plans/${row.original.id}/edit`)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit Plan
                </DropdownMenuItem>
              )}
              {canPlanDelete && (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => void handleDeletePlan(row.original)}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete Plan
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  return (
    <>
      <PageHeader
        title="Plans"
        breadcrumbs={[
          { label: "Plans", onClick: () => console.log("Navigate to Plans") },
          { label: "Plans" },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void fetchPlans(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh plans",
            disabled: isLoading,
          },
          ...(canPlanCreate
            ? [
                {
                  label: "Add Plan",
                  icon: Plus,
                  onClick: () => router.push("/plans/create"),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        filterTooltip="Filter plans"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search plans..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-[180px] h-9">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>

              <Button variant="outline" className="w-full md:w-auto h-9" onClick={resetFilters}>
                <RotateCcw className="w-4 h-4 mr-2" />
                Reset
              </Button>

              {table && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full md:w-auto h-9"
                      title="View columns"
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

      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={plans}
          onRowClick={handleQuickView}
          loading={isLoading}
          loadingText="Refreshing plans..."
          onTableReady={(t) => setTable(t)}
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          mobileCard={(plan) => (
            <Card className="p-3 cursor-pointer" onClick={() => handleQuickView(plan)}>
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center text-white font-bold text-sm flex-shrink-0"
                    style={{ backgroundColor: plan.color }}
                  >
                    {plan.name.charAt(0)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-900 dark:text-white truncate">
                      {plan.name}
                    </div>
                    <div className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {currencySymbol}
                      {Number(plan.basePrice || 0)}/{plan.billingCycle || "N/A"}
                    </div>
                  </div>
                </div>
                <div onClick={(event) => event.stopPropagation()}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 flex-shrink-0 text-gray-600 dark:text-zinc-400"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => handleQuickView(plan)}>
                      <Eye className="w-4 h-4 mr-2" />
                      Quick View
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => router.push(`/plans/${plan.id}`)}>
                      <Maximize2 className="w-4 h-4 mr-2" />
                      View Details
                    </DropdownMenuItem>
                    {canPlanUpdate && (
                      <DropdownMenuItem onClick={() => router.push(`/plans/${plan.id}/edit`)}>
                        <Edit className="w-4 h-4 mr-2" />
                        Edit Plan
                      </DropdownMenuItem>
                    )}
                    {canPlanDelete && (
                      <DropdownMenuItem
                        className="text-red-600 dark:text-red-400"
                        onClick={() => void handleDeletePlan(plan)}
                      >
                        <Trash2 className="w-4 h-4 mr-2" />
                        Delete Plan
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-3">
                  <span className="text-gray-600 dark:text-zinc-400">
                    {`${Number(plan.usersLimit ?? 0)} users`}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium ${
                      plan.isActive
                        ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400"
                        : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400"
                    }`}
                  >
                    {plan.isActive ? <CheckCircle className="w-3 h-3" /> : <Package className="w-3 h-3" />}
                    {plan.isActive ? "Active" : "Inactive"}
                  </span>
                </div>
                <span className="text-gray-600 dark:text-zinc-400">
                  {formatDate(plan.createdAt)}
                </span>
              </div>
            </Card>
          )}
          emptyState={
            <div className="p-12 text-center">
              <p className="text-gray-600 dark:text-zinc-400">
                {isLoading ? "Loading plans..." : error ? `Failed to load plans: ${error}` : "No plans found"}
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {plans.length} of {totalRows} plans
            </div>
          }
        />
      </div>

      {isQuickViewOpen && quickViewPlan && (
        <QuickViewPlan
          plan={quickViewPlan}
          open={isQuickViewOpen}
          onClose={() => setIsQuickViewOpen(false)}
          onViewFull={() => handleViewFull(quickViewPlan.id)}
        />
      )}
    </>
  );
}
