"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ColumnDef, SortingState, Table } from "@tanstack/react-table";
import {
  Ban,
  Building2,
  Edit,
  Eye,
  MoreVertical,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  Users,
} from "lucide-react";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable } from "@/components/admin/ui/DataTable";
import { tenantsService, type TenantEntity } from "@/services/tenants.service";
import { plansService } from "@/services/plans.service";
import { QuickViewTenant } from "@/components/admin/pages/tenants/QuickViewTenant";
import {
  TENANT_STATUS_FILTER_OPTIONS,
  tenantStatusLabel,
} from "@/lib/tenant-status";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";

type TenantRow = TenantEntity;
interface QuickViewTenantModel {
  id: string;
  name: string;
  domain: string;
  status: string;
  plan: string;
  users: number;
  storage: string;
  createdDate: string;
  lastActive: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  industry: string;
  country: string;
  billingEmail: string;
}

const ROOT_DOMAIN = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim() ?? "";

const formatDate = (value?: string | null) =>
  value ? new Date(value).toISOString().slice(0, 10) : "0";

const getTenantDomain = (slug: string) =>
  ROOT_DOMAIN ? `${slug}.${ROOT_DOMAIN}` : slug;

const formatLastActive = (value?: string | null) =>
  value ? formatDate(value) : "Never";

const formatPlanStorage = (storageLimitGb?: number | null): string => {
  if (storageLimitGb === null || storageLimitGb === undefined) return "-";
  return storageLimitGb < 0 ? "Unlimited" : `${storageLimitGb} GB`;
};

export function TenantsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const refreshToken = searchParams.get("refresh") ?? "";
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canTenantCreate = can("tenant", "create");
  const canTenantUpdate = can("tenant", ["update", "edit"]);
  const canTenantDelete = can("tenant", "delete");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [planId, setPlanId] = useState("all");
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [table, setTable] = useState<Table<TenantRow> | null>(null);
  const [loading, setLoading] = useState(false);
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [pageCount, setPageCount] = useState(0);
  const [plans, setPlans] = useState<Array<{ id: string; name: string }>>([]);
  const [, setSorting] = useState<SortingState>([]);
  const [quickViewTenant, setQuickViewTenant] =
    useState<QuickViewTenantModel | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);

  const filters = useMemo(
    () => ({
      search,
      status,
      planId,
    }),
    [search, status, planId],
  );

  const fetchTenants = useCallback(async () => {
    try {
      setLoading(true);
      const response = await tenantsService.getTenants(
        {
          search: filters.search,
          status: filters.status,
          planId: filters.planId,
        },
        { page: pageIndex + 1, pageSize },
        { field: "createdAt", direction: "DESC" },
      );

      setTenants(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setPageCount(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load tenants",
      );
    } finally {
      setLoading(false);
    }
  }, [filters.planId, filters.search, filters.status, pageIndex, pageSize]);

  useEffect(() => {
    const loadPlans = async () => {
      try {
        const response = await plansService.getPlans(
          { status: "active" },
          { page: 1, pageSize: 200 },
        );
        setPlans(
          response.data.map((plan) => ({ id: plan.id, name: plan.name })),
        );
      } catch {
        // no-op for filter dropdown
      }
    };
    void loadPlans();
  }, []);

  useEffect(() => {
    void fetchTenants();
  }, [fetchTenants, refreshToken]);

  const handleDelete = async (tenant: TenantRow) => {
    const confirmed = await confirmAction({
      title: `Delete tenant "${tenant.name}"?`,
      description: "The clinic is deactivated and hidden. This cannot be undone.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;

    try {
      await tenantsService.deleteTenant(tenant.id);
      toast.success("Tenant deleted successfully");
      await fetchTenants();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete tenant",
      );
    }
  };

  const handleTenantStatusChange = async (
    tenant: TenantRow,
    nextStatus: "active" | "suspended",
  ) => {
    const action = nextStatus === "suspended" ? "suspend" : "reactivate";
    const confirmed = await confirmAction({
      title: `${action.charAt(0).toUpperCase() + action.slice(1)} tenant "${tenant.name}"?`,
      description:
        nextStatus === "suspended"
          ? "Everyone at this clinic loses access until it is reactivated."
          : "The clinic gets access again.",
      confirmLabel: action.charAt(0).toUpperCase() + action.slice(1),
      destructive: nextStatus === "suspended",
    });
    if (!confirmed) return;

    try {
      await tenantsService.updateTenant(tenant.id, { status: nextStatus });
      toast.success(
        nextStatus === "suspended"
          ? "Tenant suspended successfully"
          : "Tenant reactivated successfully",
      );
      await fetchTenants();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : `Failed to ${action} tenant`,
      );
    }
  };

  const handleResetFilters = () => {
    setSearch("");
    setStatus("all");
    setPlanId("all");
    setPageIndex(0);
  };

  const handleQuickView = (tenant: TenantRow) => {
    setQuickViewTenant({
      id: tenant.id,
      name: tenant.name,
      domain: getTenantDomain(tenant.slug),
      status: tenant.status,
      plan: tenant.plan?.name ?? "0",
      users: tenant.userCount,
      storage: formatPlanStorage(tenant.plan?.storageLimitGb),
      createdDate: formatDate(tenant.createdAt),
      lastActive: formatLastActive(tenant.lastActiveAt),
      contactName: tenant.admin?.fullName ?? "-",
      contactEmail: tenant.admin?.email ?? "-",
      contactPhone: tenant.admin?.phoneNumber ?? "-",
      industry: tenant.profile?.industry ?? "-",
      country: tenant.profile?.country ?? "-",
      billingEmail: tenant.profile?.billingEmail ?? "-",
    });
    setIsQuickViewOpen(true);
  };

  const getStatusBadge = (value: string) => {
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
      pending_payment: {
        variant: "secondary",
        className:
          "bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20",
      },
      payment_review: {
        variant: "secondary",
        className:
          "bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20",
      },
      pending_plan_selection: {
        variant: "secondary",
        className:
          "bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20",
      },
      suspended: {
        variant: "destructive",
        className:
          "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20",
      },
      inactive: {
        variant: "outline",
        className:
          "bg-gray-500/10 text-gray-600 dark:text-zinc-300 hover:bg-gray-500/20",
      },
      deleted: {
        variant: "destructive",
        className:
          "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20",
      },
    };

    return variants[value] ?? variants.inactive;
  };

  const toDisplayStatus = (value: string) => tenantStatusLabel(value);

  const columns: ColumnDef<TenantRow>[] = [
    {
      accessorKey: "name",
      header: "Tenant",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
            <Building2 className="w-5 h-5 text-[var(--brand-primary)]" />
          </div>
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.name}
            </p>
            <span className="text-xs text-gray-600 dark:text-zinc-400 no-underline">
              {getTenantDomain(row.original.slug)}
            </span>
          </div>
        </div>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const badgeConfig = getStatusBadge(row.original.status);
        return (
          <Badge
            variant={badgeConfig.variant}
            className={badgeConfig.className}
          >
            {toDisplayStatus(row.original.status)}
          </Badge>
        );
      },
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorFn: (row) => row.plan?.name ?? "0",
      id: "plan",
      header: "Plan",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {row.original.plan?.name ?? "0"}
        </span>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorFn: (row) => row.userCount,
      id: "users",
      header: "Users",
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <Users className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.userCount}
          </span>
        </div>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorFn: (row) => row.plan?.storageLimitGb ?? null,
      id: "storage",
      header: "Storage",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">
          {formatPlanStorage(row.original.plan?.storageLimitGb)}
        </span>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorFn: (row) => row.lastActiveAt ?? "",
      id: "lastActive",
      header: "Last Active",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">
          {formatLastActive(row.original.lastActiveAt)}
        </span>
      ),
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
                onClick={() => router.push(`/tenants/${row.original.id}`)}
              >
                <Building2 className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {canTenantUpdate && row.original.status !== "deleted" && (
                <>
                  <DropdownMenuItem
                    onClick={() =>
                      router.push(`/tenants/${row.original.id}/edit`)
                    }
                  >
                    <Edit className="w-4 h-4 mr-2" />
                    Edit Tenant
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      void handleTenantStatusChange(
                        row.original,
                        row.original.status === "suspended"
                          ? "active"
                          : "suspended",
                      )
                    }
                  >
                    <Ban className="w-4 h-4 mr-2" />
                    {row.original.status === "suspended"
                      ? "Reactivate Tenant"
                      : "Suspend Tenant"}
                  </DropdownMenuItem>
                </>
              )}
              {canTenantDelete && row.original.status !== "deleted" && (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => void handleDelete(row.original)}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete Tenant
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
        title="Tenants"
        breadcrumbs={[{ label: "Tenants" }, { label: "All Tenants" }]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void fetchTenants(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh",
            disabled: loading,
          },
          ...(canTenantCreate
            ? [
                {
                  label: "Create Tenant",
                  icon: Plus,
                  onClick: () => router.push("/tenants/create"),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search tenants..."
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPageIndex(0);
                  }}
                  className="pl-10"
                />
              </div>

              <Select
                value={status}
                onValueChange={(value) => {
                  setStatus(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  {TENANT_STATUS_FILTER_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={planId}
                onValueChange={(value) => {
                  setPlanId(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[220px]">
                  <SelectValue placeholder="All Plans" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Plans</SelectItem>
                  {plans.map((plan) => (
                    <SelectItem key={plan.id} value={plan.id}>
                      {plan.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full md:w-auto"
                onClick={handleResetFilters}
              >
                <RotateCcw className="w-4 h-4 mr-2" />
                Reset
              </Button>

              {table ? (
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
              ) : null}
            </div>
          </Card>
        }
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={tenants}
          onRowClick={handleQuickView}
          onTableReady={(tableInstance) => setTable(tableInstance)}
          manualPagination
          pageIndex={pageIndex}
          pageSize={pageSize}
          pageCount={pageCount}
          totalRows={totalRows}
          onPageChange={(nextPage) => setPageIndex(nextPage)}
          onPageSizeChange={(nextSize) => setPageSize(nextSize)}
          loading={loading}
          loadingText="Loading tenants..."
          onSortingChange={setSorting}
          manualSorting={false}
          mobileCard={(tenant) => (
            <Card
              className="p-3 cursor-pointer"
              onClick={() => handleQuickView(tenant)}
            >
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
                    <Building2 className="w-4 h-4 text-[var(--brand-primary)]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">
                      {tenant.name}
                    </div>
                    <span className="text-xs text-gray-600 dark:text-zinc-400 truncate block">
                      {getTenantDomain(tenant.slug)}
                    </span>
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
                      <DropdownMenuItem onClick={() => handleQuickView(tenant)}>
                        <Eye className="w-4 h-4 mr-2" />
                        Quick View
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => router.push(`/tenants/${tenant.id}`)}
                      >
                        <Building2 className="w-4 h-4 mr-2" />
                        View Details
                      </DropdownMenuItem>
                      {canTenantUpdate && tenant.status !== "deleted" && (
                        <>
                          <DropdownMenuItem
                            onClick={() =>
                              router.push(`/tenants/${tenant.id}/edit`)
                            }
                          >
                            <Edit className="w-4 h-4 mr-2" />
                            Edit Tenant
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              void handleTenantStatusChange(
                                tenant,
                                tenant.status === "suspended"
                                  ? "active"
                                  : "suspended",
                              )
                            }
                          >
                            <Ban className="w-4 h-4 mr-2" />
                            {tenant.status === "suspended"
                              ? "Reactivate Tenant"
                              : "Suspend Tenant"}
                          </DropdownMenuItem>
                        </>
                      )}
                      {canTenantDelete && tenant.status !== "deleted" && (
                        <DropdownMenuItem
                          className="text-red-600 dark:text-red-400"
                          onClick={() => void handleDelete(tenant)}
                        >
                          <Trash2 className="w-4 h-4 mr-2" />
                          Delete Tenant
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  {(() => {
                    const badgeConfig = getStatusBadge(tenant.status);
                    return (
                      <Badge
                        variant={badgeConfig.variant}
                        className={`${badgeConfig.className} text-xs`}
                      >
                        {toDisplayStatus(tenant.status)}
                      </Badge>
                    );
                  })()}
                  <span className="text-gray-400">•</span>
                  <span className="text-gray-600 dark:text-zinc-400">
                    {tenant.plan?.name ?? "0"}
                  </span>
                  <span className="text-gray-400">•</span>
                  <div className="flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    <span className="text-gray-600 dark:text-zinc-400">
                      {tenant.userCount}
                    </span>
                  </div>
                </div>
                <span className="text-gray-600 dark:text-zinc-400">
                  {formatLastActive(tenant.lastActiveAt)}
                </span>
              </div>
            </Card>
          )}
          emptyState={
            <div className="p-12 text-center">
              <Building2 className="w-12 h-12 mx-auto mb-3 text-gray-400" />
              <p className="text-gray-600 dark:text-zinc-400">
                No tenants found
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              {tenants.length} of {totalRows} row(s)
            </div>
          }
        />
      </div>

      <QuickViewTenant
        tenant={quickViewTenant}
        open={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onViewFull={(tenantId) => router.push(`/tenants/${tenantId}`)}
      />
    </>
  );
}
