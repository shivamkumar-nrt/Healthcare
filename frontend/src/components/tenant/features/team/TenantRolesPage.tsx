"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  Shield,
  MoreHorizontal,
  Edit,
  Trash2,
  Users,
  Plus,
  Settings2,
  Eye,
  AlertTriangle,
} from "lucide-react";
import { ColumnDef, SortingState, Table } from "@tanstack/react-table";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { ListRolesSort, RoleItem, rolesService } from "@/services/roles.service";

interface PermissionDisplay {
  key: string;
  label: string;
  description: string;
}

interface RoleRow {
  id: string;
  name: string;
  description: string;
  isPrimary: number;
  permissions: PermissionDisplay[];
  permissionCount: number;
  userCount: number;
  color: string;
  createdDate: string;
  createdAt: string;
}

const ROLE_COLORS = [
  "var(--brand-primary)",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#ef4444",
  "#6366f1",
  "#14b8a6",
  "#eab308",
];
const LOCKED_TENANT_ROLE_NAME = "Tenant Admin";

const hashRoleColor = (key: string) => {
  const hash = key
    .split("")
    .reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) >>> 0, 0);
  return ROLE_COLORS[hash % ROLE_COLORS.length];
};

const formatDate = (value: string) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }

  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
};

const titleCase = (value: string) =>
  value
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

const toText = (value: unknown, fallback = "") =>
  typeof value === "string" ? value : fallback;

const mapRole = (role: RoleItem): RoleRow => {
  const permissions = role.permissions.map((permission) => {
    const label = `${titleCase(permission.feature)} ${titleCase(permission.permission)}`;
    return {
      key: permission.slug,
      label,
      description: toText(permission.description, label),
    };
  });

  return {
    id: role.id,
    name: role.name,
    description: toText(role.description, "No description"),
    isPrimary: role.isPrimary,
    permissions,
    permissionCount: permissions.length,
    userCount: role.userCount ?? 0,
    color: hashRoleColor(role.name),
    createdDate: formatDate(role.createdAt),
    createdAt: role.createdAt,
  };
};

const isTenantRoleEditLocked = (role: Pick<RoleRow, "isPrimary" | "name">) =>
  role.isPrimary === 1 && role.name === LOCKED_TENANT_ROLE_NAME;

const isTenantRoleDeleteLocked = (role: Pick<RoleRow, "isPrimary">) =>
  role.isPrimary === 1;

export function TenantRolesPage() {
  const { can } = useAuth();
  const {
    activeTab,
    isHeaderPinned,
    setIsHeaderPinned,
    navigateTo,
  } = useTenantDashboardContext();
  const canRoleCreate = can("role", "create");
  const canRoleUpdate = can("role", ["update", "edit"]);
  const canRoleDelete = can("role", "delete");

  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [userCountFilter, setUserCountFilter] = useState("all");
  const [sortBy, setSortBy] = useState("name");
  const [table, setTable] = useState<Table<RoleRow> | null>(null);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [quickViewRole, setQuickViewRole] = useState<RoleRow | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deletingRole, setDeletingRole] = useState<RoleRow | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchQuery, userCountFilter, sortBy, sorting]);

  const resolveSort = useCallback(
    (currentSorting: SortingState, fallbackSort: string): ListRolesSort | undefined => {
      const activeSort = currentSorting[0];
      if (activeSort?.id === "name") {
        return { field: "name", direction: activeSort.desc ? "DESC" : "ASC" };
      }
      if (activeSort?.id === "createdDate") {
        return { field: "createdAt", direction: activeSort.desc ? "DESC" : "ASC" };
      }

      if (fallbackSort === "date") {
        return { field: "createdAt", direction: "DESC" };
      }
      if (fallbackSort === "name") {
        return { field: "name", direction: "ASC" };
      }

      return undefined;
    },
    [],
  );

  const fetchRoles = useCallback(async () => {
    try {
      setLoading(true);
      const response = await rolesService.getRoles(
        { search: debouncedSearchQuery },
        { page: currentPage, pageSize },
        resolveSort(sorting, sortBy),
      );

      setRoles(response.data.map(mapRole));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
      if (response.meta.currentPage && response.meta.currentPage !== currentPage) {
        setCurrentPage(response.meta.currentPage);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load roles");
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearchQuery, pageSize, resolveSort, sortBy, sorting]);

  useEffect(() => {
    void fetchRoles();
  }, [fetchRoles]);

  const filteredRoles = useMemo(() => {
    let nextRoles = [...roles];

    if (userCountFilter === "0-5") {
      nextRoles = nextRoles.filter((role) => role.userCount <= 5);
    } else if (userCountFilter === "6-15") {
      nextRoles = nextRoles.filter(
        (role) => role.userCount > 5 && role.userCount <= 15,
      );
    } else if (userCountFilter === "16+") {
      nextRoles = nextRoles.filter((role) => role.userCount > 15);
    }

    if (sortBy === "users") {
      nextRoles.sort((a, b) => b.userCount - a.userCount);
    } else if (sortBy === "permissions") {
      nextRoles.sort((a, b) => b.permissionCount - a.permissionCount);
    } else if (sortBy === "date") {
      nextRoles.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    } else {
      nextRoles.sort((a, b) => a.name.localeCompare(b.name));
    }

    return nextRoles;
  }, [roles, sortBy, userCountFilter]);

  const handleQuickView = (role: RoleRow) => {
    setQuickViewRole(role);
    setIsQuickViewOpen(true);
  };

  const handleViewUsers = (roleName: string) => {
    setIsQuickViewOpen(false);
    navigateTo(`/team/staff?role=${encodeURIComponent(roleName)}`);
  };

  const handleEditRole = (role: RoleRow) => {
    if (isTenantRoleEditLocked(role)) {
      toast.error("Tenant Admin role cannot be edited");
      return;
    }

    navigateTo(`/team/roles/${role.id}/edit`);
  };

  const openDeleteDialog = (role: RoleRow) => {
    if (isTenantRoleDeleteLocked(role)) {
      toast.error("Predefined roles cannot be deleted");
      return;
    }
    setDeletingRole(role);
    setIsDeleteDialogOpen(true);
  };

  const handleDelete = async () => {
    if (!deletingRole) {
      return;
    }

    try {
      await rolesService.deleteRole(deletingRole.id);
      toast.success("Role deleted successfully");
      setIsDeleteDialogOpen(false);
      setDeletingRole(null);
      if (quickViewRole?.id === deletingRole.id) {
        setQuickViewRole(null);
        setIsQuickViewOpen(false);
      }
      await fetchRoles();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete role");
    }
  };

  const columns: ColumnDef<RoleRow>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Role",
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
              style={{ backgroundColor: `color-mix(in srgb, ${row.original.color} 13%, transparent)` }}
            >
              <Shield className="w-5 h-5" style={{ color: row.original.color }} />
            </div>
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {row.original.name}
              </p>
            </div>
          </div>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "description",
        header: "Description",
        cell: ({ row }) => (
          <p className="text-sm text-gray-600 dark:text-zinc-400 truncate">
            {row.original.description}
          </p>
        ),
        enableSorting: false,
        enableHiding: true,
      },
      {
        accessorKey: "userCount",
        header: "Members",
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
        accessorKey: "permissions",
        header: "Permissions",
        cell: ({ row }) => (
          <div className="flex gap-1.5">
            {row.original.permissions.slice(0, 2).map((permission) => (
              <span
                key={permission.key}
                className="inline-flex items-center px-2 py-0.5 rounded text-xs bg-gray-100 dark:bg-zinc-900 text-gray-700 dark:text-zinc-300"
              >
                {permission.label}
              </span>
            ))}
            {row.original.permissions.length > 2 && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs text-gray-600 dark:text-zinc-400">
                +{row.original.permissions.length - 2}
              </span>
            )}
          </div>
        ),
        enableSorting: false,
        enableHiding: true,
      },
      {
        accessorKey: "createdDate",
        header: "Created",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.createdDate}
          </span>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        enableHiding: false,
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-900"
                onClick={(e) => e.stopPropagation()}
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-48 bg-white dark:bg-black border-gray-200 dark:border-zinc-800"
            >
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  handleQuickView(row.original);
                }}
                className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
              >
                <Eye className="w-4 h-4 mr-2" />
                Quick View
              </DropdownMenuItem>
              {canRoleUpdate && (
                <DropdownMenuItem
                  disabled={isTenantRoleEditLocked(row.original)}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleEditRole(row.original);
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <Edit className="w-4 h-4 mr-2" />
                  Edit Role
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  handleViewUsers(row.original.name);
                }}
                className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
              >
                <Users className="w-4 h-4 mr-2" />
                View Members
              </DropdownMenuItem>
              {canRoleDelete && (
                <DropdownMenuItem
                  disabled={isTenantRoleDeleteLocked(row.original)}
                  onClick={(e) => {
                    e.stopPropagation();
                    openDeleteDialog(row.original);
                  }}
                  className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete Role
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [canRoleDelete, canRoleUpdate],
  );

  return (
    <>
      <PageHeader
        title={activeTab?.label || "Roles"}
        breadcrumbs={[
          { label: "Team", onClick: () => console.log("Navigate") },
          { label: activeTab?.label || "Roles" },
        ]}
        actions={
          canRoleCreate
            ? [
                {
                  label: "Create Role",
                  icon: Plus,
                  onClick: () => navigateTo("/team/create-role"),
                  variant: "primary" as const,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search roles..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>

              <Select value={userCountFilter} onValueChange={setUserCountFilter}>
                <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
                  <SelectValue placeholder="All User Counts" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All User Counts</SelectItem>
                  <SelectItem value="0-5">0-5 Members</SelectItem>
                  <SelectItem value="6-15">6-15 Members</SelectItem>
                  <SelectItem value="16+">16+ Members</SelectItem>
                </SelectContent>
              </Select>

              <Select value={sortBy} onValueChange={setSortBy}>
                <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
                  <SelectValue placeholder="All Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="name">Name</SelectItem>
                  <SelectItem value="users">Member Count</SelectItem>
                  <SelectItem value="permissions">Permissions</SelectItem>
                  <SelectItem value="date">Created Date</SelectItem>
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
                          onCheckedChange={(value) => column.toggleVisibility(!!value)}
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
          data={filteredRoles}
          onTableReady={(t) => setTable(t)}
          onRowClick={(role) => handleQuickView(role)}
          loading={loading}
          loadingText="Refreshing roles..."
          manualPagination
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          mobileCard={(role) => (
            <Card className="p-3">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: `color-mix(in srgb, ${role.color} 13%, transparent)` }}
                  >
                    <Shield className="w-4 h-4" style={{ color: role.color }} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">
                      {role.name}
                    </div>
                    <div className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {role.description}
                    </div>
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 flex-shrink-0 text-gray-600 dark:text-zinc-400"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        handleQuickView(role);
                      }}
                    >
                      <Eye className="w-4 h-4 mr-2" /> Quick View
                    </DropdownMenuItem>
                    {canRoleUpdate && (
                      <DropdownMenuItem
                        disabled={isTenantRoleEditLocked(role)}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEditRole(role);
                        }}
                      >
                        <Edit className="w-4 h-4 mr-2" /> Edit Role
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        handleViewUsers(role.name);
                      }}
                    >
                      <Users className="w-4 h-4 mr-2" /> View Members
                    </DropdownMenuItem>
                    {canRoleDelete && (
                      <DropdownMenuItem
                        disabled={isTenantRoleDeleteLocked(role)}
                        onClick={(e) => {
                          e.stopPropagation();
                          openDeleteDialog(role);
                        }}
                        className="text-red-600 dark:text-red-400"
                      >
                        <Trash2 className="w-4 h-4 mr-2" /> Delete Role
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1 text-gray-600 dark:text-zinc-400">
                    <Users className="w-3 h-3" />
                    <span>{role.userCount}</span>
                  </div>
                  <span className="text-gray-400">&middot;</span>
                  <div className="flex flex-wrap gap-1">
                    {role.permissions.slice(0, 1).map((permission) => (
                      <span
                        key={permission.key}
                        className="inline-flex items-center px-1.5 py-0.5 rounded text-xs bg-gray-100 dark:bg-zinc-900 text-gray-700 dark:text-zinc-300"
                      >
                        {permission.label}
                      </span>
                    ))}
                    {role.permissions.length > 1 && (
                      <span className="text-gray-600 dark:text-zinc-400">
                        +{role.permissions.length - 1}
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-gray-600 dark:text-zinc-400">
                  {role.createdDate}
                </span>
              </div>
            </Card>
          )}
          emptyState={
            <div className="flex flex-col items-center py-16">
              <Shield className="h-10 w-10 text-gray-300 dark:text-zinc-700 mb-3" />
              <h3 className="text-sm font-medium text-gray-900 dark:text-white mb-1">
                No roles found
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-500">
                Try adjusting your filters
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {filteredRoles.length} of {totalRows} roles
            </div>
          }
        />
      </div>

      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
          <SheetHeader variant="brand">
            <SheetTitle>
              {quickViewRole?.name}
            </SheetTitle>
            <SheetDescription className="sr-only">
              Quick view of role details
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto">
            {quickViewRole && (
              <div className="p-6 space-y-6">
                <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
                  <div
                    className="w-20 h-20 rounded-lg flex items-center justify-center mb-3"
                    style={{ backgroundColor: `color-mix(in srgb, ${quickViewRole.color} 13%, transparent)` }}
                  >
                    <Shield
                      className="w-10 h-10"
                      style={{ color: quickViewRole.color }}
                    />
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                    {quickViewRole.name}
                  </h3>
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                    {quickViewRole.description}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-gray-500" />
                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                      {quickViewRole.userCount} members
                    </span>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-medium text-gray-500 dark:text-zinc-500 uppercase tracking-wider mb-3">
                    Permissions
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {quickViewRole.permissions.map((permission) => (
                      <Badge
                        key={permission.key}
                        variant="secondary"
                        className="bg-gray-100 dark:bg-zinc-900 text-gray-700 dark:text-zinc-300"
                      >
                        {permission.label}
                      </Badge>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-medium text-gray-500 dark:text-zinc-500 uppercase tracking-wider mb-3">
                    Details
                  </h4>
                  <div className="space-y-3">
                    <div className="flex justify-between">
                      <span className="text-sm text-gray-500 dark:text-zinc-500">
                        Created
                      </span>
                      <span className="text-sm text-gray-900 dark:text-white">
                        {quickViewRole.createdDate}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-sm text-gray-500 dark:text-zinc-500">
                        Members
                      </span>
                      <span className="text-sm text-gray-900 dark:text-white">
                        {quickViewRole.userCount}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {quickViewRole && (
            <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
              <Button
                className="w-full"
                variant="outline"
                onClick={() => handleViewUsers(quickViewRole.name)}
              >
                View Full Details
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-full border border-white/40 bg-white/15 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-white" />
              </div>
              <DialogTitle>Delete Role</DialogTitle>
            </div>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <strong className="text-white">
                {deletingRole?.name}
              </strong>
              ? This action cannot be undone.
              {deletingRole && deletingRole.userCount > 0 && (
                <span className="mt-2 block rounded-md bg-white px-2 py-1 text-red-600">
                  Warning: {deletingRole.userCount} member(s) are currently assigned
                  to this role.
                </span>
              )}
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
    </>
  );
}
