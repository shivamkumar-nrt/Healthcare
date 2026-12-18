"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnDef, SortingState, Table } from "@tanstack/react-table";
import { toast } from "sonner";
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Clock,
  Edit,
  Eye,
  FileText,
  Hash,
  Mail,
  MapPin,
  MoreHorizontal,
  Phone,
  Plus,
  Search,
  Settings2,
  Star,
  Trash2,
  Upload,
  UserRound,
  XCircle,
} from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useBranchRouteModals } from "./BranchRouteModalHost";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { SimpleImportDialog } from "@/components/tenant/features/imports/SimpleImportDialog";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  branchesService,
  type BranchUpdatePayload,
  type ListBranchesSort,
  type BranchUsage,
} from "@/services/branches.service";
import { isTenantAdminRoleName } from "@/lib/tenant-admin-role";
import { hasPermissionSlug } from "@/lib/tenant-permissions";
import {
  formatCityState,
  managerContactLine,
  mapBranchToAddress,
  type Address,
} from "./addressData";

export function TenantAddressesSettings({
  /**
   * A screen to open immediately, when the browser is sitting on that screen's
   * own URL. Absent for the list's own URL, which is the common case.
   */
  initialModalRoute,
}: {
  initialModalRoute?: string;
} = {}) {
  const { user, permissionSlugs, permissionsLoading } = useAuth();
  const { activeTab, isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [viewingAddress, setViewingAddress] = useState<Address | null>(null);
  const [deletingAddress, setDeletingAddress] = useState<Address | null>(null);
  // Activate / deactivate is confirmed first; it used to happen on a single
  // menu click.
  const [statusChangeAddress, setStatusChangeAddress] =
    useState<Address | null>(null);
  const [statusChanging, setStatusChanging] = useState(false);
  // "Set as Primary" is confirmed first too (QA A226).
  const [primaryChangeAddress, setPrimaryChangeAddress] =
    useState<Address | null>(null);
  const [primaryChanging, setPrimaryChanging] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [table, setTable] = useState<Table<Address> | null>(null);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [branchUsage, setBranchUsage] = useState<BranchUsage | null>(
    null,
  );
  const isTenantAdmin =
    user?.userType === "TENANT" && isTenantAdminRoleName(user.role?.name);
  const canCreateBranches =
    !permissionsLoading &&
    isTenantAdmin &&
    hasPermissionSlug(permissionSlugs, "tenant:branches:create");
  const canImportBranches =
    !permissionsLoading &&
    isTenantAdmin &&
    hasPermissionSlug(permissionSlugs, "tenant:branches:import") &&
    false;
  const canUpdateBranches =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:branches:update");
  const canDeleteBranches =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:branches:delete");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchQuery, statusFilter, sorting]);

  const resolveSort = useCallback(
    (currentSorting: SortingState): ListBranchesSort | undefined => {
      const activeSort = currentSorting[0];
      if (!activeSort) {
        return { field: "name", direction: "ASC" };
      }

      const fieldMap: Record<string, ListBranchesSort["field"]> = {
        label: "name",
        city: "city",
        isActive: "isActive",
      };

      const field = fieldMap[activeSort.id];
      if (!field) {
        return { field: "name", direction: "ASC" };
      }

      return {
        field,
        direction: activeSort.desc ? "DESC" : "ASC",
      };
    },
    [],
  );

  const loadBranches = useCallback(async () => {
    try {
      setLoading(true);
      const [response, usage] = await Promise.all([
        branchesService.listBranches(
          {
            search: debouncedSearchQuery,
            status: statusFilter as "all" | "active" | "inactive",
          },
          { page: currentPage, pageSize },
          resolveSort(sorting),
        ),
        branchesService.getBranchUsage(),
      ]);
      setAddresses(response.data.map(mapBranchToAddress));
      setBranchUsage(usage);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
      if (response.meta.currentPage && response.meta.currentPage !== currentPage) {
        setCurrentPage(response.meta.currentPage);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load branches",
      );
    } finally {
      setLoading(false);
    }
  }, [
    currentPage,
    debouncedSearchQuery,
    pageSize,
    resolveSort,
    sorting,
    statusFilter,
  ]);

  useEffect(() => {
    void loadBranches();
  }, [loadBranches]);

  // Add / view / edit open over this list instead of replacing it, so its
  // search, page and scroll survive a trip through a form.
  const { openRoute, routeModals } = useBranchRouteModals({
    initialRoute: initialModalRoute,
    listPath: "/branches/branches",
    onChanged: () => void loadBranches(),
  });

  const openQuickView = (address: Address) => {
    setViewingAddress(address);
    setIsQuickViewOpen(true);
  };

  const openDeleteDialog = (address: Address) => {
    setDeletingAddress(address);
    setIsDeleteDialogOpen(true);
  };

  const handleDelete = async () => {
    if (!deletingAddress) {
      return;
    }

    try {
      await branchesService.deleteBranch(deletingAddress.id);
      toast.success(`Location "${deletingAddress.label}" deleted`);
      setIsDeleteDialogOpen(false);
      setDeletingAddress(null);
      setViewingAddress((current) =>
        current?.id === deletingAddress.id ? null : current,
      );
      await loadBranches();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete branch",
      );
    }
  };

  // Sends only the flag being switched (QA A223): sending the whole record
  // back failed for a branch saved without an address.
  const handleBranchUpdate = useCallback(async (
    address: Address,
    changes: BranchUpdatePayload,
    successMessage: string,
  ) => {
    try {
      await branchesService.updateBranch(address.id, changes);
      toast.success(successMessage);
      await loadBranches();
      if (viewingAddress?.id === address.id) {
        const updatedBranch = await branchesService.getBranchById(address.id);
        setViewingAddress(mapBranchToAddress(updatedBranch));
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update branch",
      );
    }
  }, [loadBranches, viewingAddress?.id]);

  const columns: ColumnDef<Address>[] = useMemo(
    () => [
      {
        accessorKey: "label",
        header: "Location",
        enableSorting: true,
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0">
              <MapPin className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-900 dark:text-white">
                  {row.original.label}
                </span>
                {row.original.isPrimary && (
                  <Star className="w-3.5 h-3.5 text-yellow-500 fill-yellow-500" />
                )}
              </div>
              <span className="text-xs text-gray-500 dark:text-zinc-500 line-clamp-1">
                {row.original.street}
              </span>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "city",
        header: "City",
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {formatCityState(row.original.city, row.original.state)}
          </span>
        ),
      },
      {
        accessorKey: "phone",
        header: "Phone",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.phone || "—"}
          </span>
        ),
      },
      {
        accessorKey: "isActive",
        header: "Status",
        enableSorting: true,
        cell: ({ row }) => (
          <Badge
            className={
              row.original.isActive
                ? "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20"
                : "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20"
            }
          >
            {row.original.isActive ? (
              <>
                <CheckCircle2 className="w-3 h-3 mr-1" />
                Active
              </>
            ) : (
              <>
                <XCircle className="w-3 h-3 mr-1" />
                Inactive
              </>
            )}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-900"
                onClick={(event) => event.stopPropagation()}
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-48 bg-white dark:bg-black border-gray-200 dark:border-zinc-800"
            >
              <DropdownMenuItem
                onClick={(event) => {
                  event.stopPropagation();
                  openQuickView(row.original);
                }}
                className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
              >
                <Eye className="w-4 h-4 mr-2" />
                Quick View
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={(event) => {
                  event.stopPropagation();
                  openRoute(`/branches/branches/${row.original.id}`);
                }}
                className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
              >
                <Building2 className="w-4 h-4 mr-2" />
                View Full Details
              </DropdownMenuItem>
              {canUpdateBranches && (
                <DropdownMenuItem
                  onClick={(event) => {
                    event.stopPropagation();
                    openRoute(`/branches/branches/${row.original.id}/edit`);
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {canUpdateBranches && !row.original.isPrimary && (
                <DropdownMenuItem
                  onClick={(event) => {
                    event.stopPropagation();
                    setPrimaryChangeAddress(row.original);
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <Star className="w-4 h-4 mr-2" />
                  Set as Primary
                </DropdownMenuItem>
              )}
              {canUpdateBranches && (
                <DropdownMenuItem
                  onClick={(event) => {
                    event.stopPropagation();
                    setStatusChangeAddress(row.original);
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  {row.original.isActive ? (
                    <>
                      <XCircle className="w-4 h-4 mr-2" />
                      Deactivate
                    </>
                  ) : (
                    <>
                      <BadgeCheck className="w-4 h-4 mr-2" />
                      Activate
                    </>
                  )}
                </DropdownMenuItem>
              )}
              {canDeleteBranches && !row.original.isPrimary && (
                <DropdownMenuItem
                  onClick={(event) => {
                    event.stopPropagation();
                    openDeleteDialog(row.original);
                  }}
                  className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [
      canDeleteBranches,
      canUpdateBranches,
      openRoute,
    ],
  );

  const pageActions = useMemo(
    () =>
      [
        canImportBranches
          ? {
              label: "Import",
              icon: Upload,
              onClick: () => setIsImportDialogOpen(true),
              variant: "outline" as const,
            }
          : null,
        canCreateBranches
          ? {
              label: "Add Address",
              icon: Plus,
              onClick: () => openRoute("/branches/branches/new"),
              variant: "primary" as const,
            }
          : null,
      ].filter(
        (
          action,
        ): action is {
          label: string;
          icon: typeof Upload | typeof Plus;
          onClick: () => void;
          variant: "outline" | "primary";
        } => Boolean(action),
      ),
    [canCreateBranches, canImportBranches, openRoute],
  );

  return (
    <>
      {routeModals}
      <PageHeader
        title={activeTab?.label || "Branches"}
        breadcrumbs={[
          { label: "Branches", onClick: () => navigateTo("/branches/branches") },
          { label: activeTab?.label || "Branches" },
        ]}
        actions={pageActions}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row md:items-center gap-3">
              {branchUsage ? (
                <div className="text-xs text-gray-600 dark:text-zinc-400 md:w-[180px]">
                  Branches:{" "}
                  <span className="font-medium text-gray-900 dark:text-white">
                    {branchUsage.usedBranches}
                    {branchUsage.branchesLimit === null
                      ? ""
                      : ` / ${branchUsage.branchesLimit}`}
                  </span>
                </div>
              ) : null}
              <div className="flex-1 relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search addresses..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
              {table && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="w-full md:w-auto">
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
                          onCheckedChange={(value) => column.toggleVisibility(Boolean(value))}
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

      <div className="p-4 space-y-4">
        <DataTable
          columns={columns}
          data={addresses}
          onTableReady={setTable}
          onRowClick={(row) => openQuickView(row)}
          loading={loading}
          loadingText="Refreshing locations..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          mobileCard={(address) => (
            <Card
              className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
              onClick={() => openQuickView(address)}
            >
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                    <MapPin className="w-4 h-4 text-gray-500 dark:text-zinc-400" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p
                        className="text-sm text-gray-900 dark:text-white truncate"
                        style={{ fontWeight: 500 }}
                      >
                        {address.label}
                      </p>
                      {address.isPrimary && (
                        <Badge
                          className="text-[0.5rem] border-0 px-1 py-0"
                          style={{
                            backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, transparent)",
                            color: "var(--brand-primary)",
                            fontWeight: 600,
                          }}
                        >
                          Primary
                        </Badge>
                      )}
                    </div>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">
                      {formatCityState(address.city, address.state)}
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400 ml-[42px]">
                <span>{address.phone || "—"}</span>
                <Badge
                  className="text-[0.5625rem] border-0 px-1 py-0"
                  style={{
                    backgroundColor: address.isActive
                      ? "rgba(16,185,129,0.12)"
                      : "rgba(107,114,128,0.12)",
                    color: address.isActive ? "#10b981" : "#6b7280",
                    fontWeight: 500,
                  }}
                >
                  {address.isActive ? "Active" : "Inactive"}
                </Badge>
              </div>
            </Card>
          )}
          emptyState={
            <div className="flex flex-col items-center py-16">
              <MapPin className="h-10 w-10 text-gray-300 dark:text-zinc-700 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-500">
                No addresses found
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {addresses.length} of {totalRows} locations
            </div>
          }
        />
      </div>

      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
          <SheetHeader variant="brand">
            <div className="flex items-start justify-between">
              <SheetTitle>
                {viewingAddress?.label}
              </SheetTitle>
            </div>
            <SheetDescription className="sr-only">
              Quick view of address details
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto">
            {viewingAddress && (
              <div className="p-6 space-y-6">
                <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
                  <div className="w-20 h-20 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center mb-3">
                    <MapPin className="w-10 h-10 text-[var(--brand-primary)]" />
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                    {viewingAddress.label}
                  </h3>
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                    {viewingAddress.street}
                  </p>
                  <div className="flex items-center gap-2 flex-wrap justify-center">
                    {viewingAddress.isPrimary && (
                      <Badge className="bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/20">
                        <Star className="w-3 h-3 mr-1 fill-current" />
                        Primary
                      </Badge>
                    )}
                    <Badge
                      className={
                        viewingAddress.isActive
                          ? "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20"
                          : "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20"
                      }
                    >
                      {viewingAddress.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                </div>

                <div className="space-y-4">
                  {viewingAddress.code && (
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                        <Hash className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                          Branch Code
                        </p>
                        <p className="text-sm font-medium text-black dark:text-white">
                          {viewingAddress.code}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Building2 className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        City & State
                      </p>
                      <p className="text-sm font-medium text-black dark:text-white">
                        {[
                          [viewingAddress.city, viewingAddress.state]
                            .filter(Boolean)
                            .join(", "),
                          viewingAddress.zip,
                        ]
                          .filter(Boolean)
                          .join(" ") || "—"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <MapPin className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Country
                      </p>
                      <p className="text-sm font-medium text-black dark:text-white">
                        {viewingAddress.country}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Phone className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Phone Number
                      </p>
                      <p className="text-sm font-medium text-black dark:text-white">
                        {viewingAddress.phone || "—"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Mail className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Email
                      </p>
                      <p className="text-sm font-medium text-black dark:text-white break-all">
                        {viewingAddress.email || "—"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Clock className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Operating Hours
                      </p>
                      <p className="text-sm font-medium text-black dark:text-white">
                        {viewingAddress.operatingHours || "—"}
                      </p>
                    </div>
                  </div>

                  {viewingAddress.manager && (
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                        <UserRound className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                          Branch Manager
                        </p>
                        <p className="text-sm font-medium text-black dark:text-white">
                          {viewingAddress.manager}
                        </p>
                        {managerContactLine(viewingAddress) && (
                          <p className="text-xs text-gray-500 dark:text-zinc-400 break-all mt-0.5">
                            {managerContactLine(viewingAddress)}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {viewingAddress.description && (
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                        <FileText className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                          Description
                        </p>
                        <p className="text-sm text-black dark:text-white whitespace-pre-line break-words">
                          {viewingAddress.description}
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <CheckCircle2 className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Added On
                      </p>
                      <p className="text-sm font-medium text-black dark:text-white">
                        {viewingAddress.createdAt}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {viewingAddress && (
            <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
              <Button
                className="w-full"
                variant="outline"
                onClick={() => {
                  setIsQuickViewOpen(false);
                  openRoute(`/branches/branches/${viewingAddress.id}`);
                }}
              >
                View Full Details
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={statusChangeAddress !== null}
        onOpenChange={(open) => {
          if (!open && !statusChanging) {
            setStatusChangeAddress(null);
          }
        }}
      >
        <AlertDialogContent className="dark:bg-zinc-950 dark:border-zinc-800">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {statusChangeAddress?.isActive
                ? "Deactivate Location"
                : "Activate Location"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {statusChangeAddress?.isActive
                ? `Are you sure you want to deactivate "${statusChangeAddress.label}"? It will be marked inactive; you can activate it again at any time.`
                : `Are you sure you want to activate "${statusChangeAddress?.label ?? ""}"? It will be marked active again.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={statusChanging}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={statusChanging}
              className={
                statusChangeAddress?.isActive
                  ? "bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600"
                  : undefined
              }
              onClick={(event) => {
                event.preventDefault();
                const target = statusChangeAddress;
                if (!target) return;
                setStatusChanging(true);
                void handleBranchUpdate(
                  target,
                  { isActive: !target.isActive },
                  target.isActive
                    ? `Location "${target.label}" deactivated`
                    : `Location "${target.label}" activated`,
                ).finally(() => {
                  setStatusChanging(false);
                  setStatusChangeAddress(null);
                });
              }}
            >
              {statusChangeAddress?.isActive ? "Deactivate" : "Activate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={primaryChangeAddress !== null}
        onOpenChange={(open) => {
          if (!open && !primaryChanging) {
            setPrimaryChangeAddress(null);
          }
        }}
      >
        <AlertDialogContent className="dark:bg-zinc-950 dark:border-zinc-800">
          <AlertDialogHeader>
            <AlertDialogTitle>Set as Primary Location</AlertDialogTitle>
            <AlertDialogDescription>
              {`Are you sure you want to make "${primaryChangeAddress?.label ?? ""}" the primary location? The current primary location will no longer be primary.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={primaryChanging}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={primaryChanging}
              onClick={(event) => {
                event.preventDefault();
                const target = primaryChangeAddress;
                if (!target) return;
                setPrimaryChanging(true);
                void handleBranchUpdate(
                  target,
                  { isPrimary: true },
                  `Location "${target.label}" is now primary`,
                ).finally(() => {
                  setPrimaryChanging(false);
                  setPrimaryChangeAddress(null);
                });
              }}
            >
              Set as Primary
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-full border border-white/40 bg-white/15 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-white" />
              </div>
              <DialogTitle>Delete Address</DialogTitle>
            </div>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <strong className="text-white">
                {deletingAddress?.label}
              </strong>
              ? This action cannot be undone. All data associated with this address will be
              permanently removed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsDeleteDialogOpen(false)}
              className="border-gray-200 dark:border-zinc-800"
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleDelete()}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {canImportBranches && (
        <SimpleImportDialog
          open={isImportDialogOpen}
          onOpenChange={setIsImportDialogOpen}
          title="Import Branches"
          description="Upload branch or location master data from a CSV or XLSX file."
          importLabel="Import branches"
          onDownloadTemplate={(format) =>
            branchesService.downloadImportTemplate(format)
          }
          onImport={(file) => branchesService.importBranches(file)}
          onImported={() => void loadBranches()}
        />
      )}
    </>
  );
}
