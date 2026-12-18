"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useEffect, useState } from "react";
import {
  Search,
  Shield,
  MoreVertical,
  Edit,
  Trash2,
  Users,
  Plus,
  Settings2,
  Eye,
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
import { QuickViewRole } from "@/components/admin/pages/users/QuickViewRole";
import { ListRolesSort, RoleItem, rolesService } from "@/services/roles.service";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface Role {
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

interface PermissionDisplay {
  key: string;
  label: string;
  description: string;
}

const ROLE_COLORS = [
  "#0ea5e9",
  "#14b8a6",
  "#f97316",
  "#22c55e",
  "#ef4444",
  "#8b5cf6",
  "#06b6d4",
  "#eab308",
  "#ec4899",
  "#6366f1",
];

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

const mapRole = (role: RoleItem): Role => {
  const permissionMap = new Map<string, PermissionDisplay>();

  role.permissions.forEach((permission) => {
    const label = `${titleCase(permission.feature)} ${titleCase(permission.permission)}`;
    permissionMap.set(permission.slug, {
      key: permission.slug,
      label,
      description: toText(permission.description, label),
    });
  });

  const permissionBadges = [...permissionMap.values()];

  return {
    id: role.id,
    name: role.name,
    description: toText(role.description, "No description"),
    isPrimary: role.isPrimary,
    permissions: permissionBadges,
    permissionCount: permissionBadges.length,
    userCount: role.userCount ?? 0,
    color: hashRoleColor(role.name),
    createdDate: formatDate(role.createdAt),
    createdAt: role.createdAt,
  };
};

export function RolesPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canRoleCreate = can("role", "create");
  const canRoleUpdate = can("role", ["update", "edit"]);
  const canRoleDelete = can("role", "delete");

  const router = useRouter();
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [roleTypeFilter, setRoleTypeFilter] = useState("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [table, setTable] = useState<Table<Role> | null>(null);
  const [quickViewRole, setQuickViewRole] = useState<Role | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const resolveSort = useCallback(
    (state: SortingState): ListRolesSort | undefined => {
      const activeSort = state[0];
      if (!activeSort) return undefined;
      const direction = activeSort.desc ? "DESC" : "ASC";

      switch (activeSort.id) {
        case "name":
          return { field: "name", direction };
        case "createdDate":
          return { field: "createdAt", direction };
        default:
          return undefined;
      }
    },
    [],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchQuery, roleTypeFilter, sorting]);

  const fetchRoles = useCallback(async () => {
    try {
      setLoading(true);
      const data = await rolesService.getRoles(
        {
          search: debouncedSearchQuery,
          isPrimary: roleTypeFilter as "all" | "primary" | "custom",
        },
        { page: currentPage, pageSize },
        resolveSort(sorting),
      );
      setRoles(data.data.map(mapRole));
      setTotalRows(data.meta.totalItems ?? data.data.length);
      setTotalPages(data.meta.totalPages ?? 1);
      if (data.meta.currentPage && data.meta.currentPage !== currentPage) {
        setCurrentPage(data.meta.currentPage);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load roles",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearchQuery, pageSize, resolveSort, roleTypeFilter, sorting]);

  useEffect(() => {
    void fetchRoles();
  }, [fetchRoles]);

  const resetFilters = () => {
    setSearchQuery("");
    setDebouncedSearchQuery("");
    setRoleTypeFilter("all");
    setSorting([]);
    setCurrentPage(1);
    setPageSize(10);
  };

  const handleQuickView = (role: Role) => {
    setQuickViewRole(role);
    setIsQuickViewOpen(true);
  };

  const handleViewUsers = (roleName: string) => {
    setIsQuickViewOpen(false);
    router.push(`/users?role=${encodeURIComponent(roleName)}`);
  };

  const handleEditRole = (roleId: string) => {
    router.push(`/users/roles/${roleId}/edit`);
  };

  const handleDeleteRole = async (role: Role) => {
    const confirmed = await confirmAction({
      title: `Delete role "${role.name}"?`,
      description: "This cannot be undone.",
      confirmLabel: "Delete",
    });

    if (!confirmed) {
      return;
    }

    try {
      await rolesService.deleteRole(role.id);
      toast.success("Role deleted successfully");
      if (quickViewRole?.id === role.id) {
        setIsQuickViewOpen(false);
        setQuickViewRole(null);
      }
      await fetchRoles();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete role",
      );
    }
  };

  const columns: ColumnDef<Role>[] = [
    {
      accessorKey: "name",
      header: "Role",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
            style={{ backgroundColor: `${row.original.color}20` }}
          >
            <Shield className="w-5 h-5" style={{ color: row.original.color }} />
          </div>
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.name}
            </p>
          </div>
        </div>
      ),
      enableSorting: false,
      enableHiding: true,
    },
    {
      accessorKey: "description",
      header: "Description",
      cell: ({ row }) => (
        <p className="text-sm text-gray-600 dark:text-zinc-400 max-w-xs truncate">
          {row.original.description}
        </p>
      ),
      enableSorting: false,
      enableHiding: true,
    },
    {
      accessorKey: "userCount",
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
      accessorKey: "permissions",
      header: "Permissions",
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1.5 max-w-xs">
          {row.original.permissions.slice(0, 2).map((permission, index) => (
            <span
              key={permission.key || index}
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
              {canRoleUpdate && (
                <DropdownMenuItem
                  disabled={row.original.isPrimary === 1}
                  onClick={() => handleEditRole(row.original.id)}
                >
                  <Edit className="w-4 h-4 mr-2" />
                  {row.original.isPrimary === 1 ? "Predefined Role" : "Edit Role"}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={() => handleViewUsers(row.original.name)}
              >
                <Users className="w-4 h-4 mr-2" />
                View All Users
              </DropdownMenuItem>
              {canRoleDelete && (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  disabled={row.original.isPrimary === 1}
                  onClick={() => handleDeleteRole(row.original)}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  {row.original.isPrimary === 1 ? "Predefined Role" : "Delete Role"}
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
        title="Roles"
        breadcrumbs={[
          {
            label: "Accounts",
            onClick: () => console.log("Navigate to Accounts"),
          },
          { label: "Roles" },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void fetchRoles(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh roles",
            disabled: loading,
          },
          ...(canRoleCreate
            ? [
                {
                  label: "Create Role",
                  icon: Plus,
                  onClick: () => router.push("/users/roles/create"),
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
                  placeholder="Search roles..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>

              <Select value={roleTypeFilter} onValueChange={setRoleTypeFilter}>
                <SelectTrigger className="w-full md:w-[180px] h-9">
                  <SelectValue placeholder="All Role Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Role Types</SelectItem>
                  <SelectItem value="primary">Predefined</SelectItem>
                  <SelectItem value="custom">Custom</SelectItem>
                </SelectContent>
              </Select>

              <Button
                variant="outline"
                className="w-full md:w-auto h-9"
                onClick={resetFilters}
              >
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
                    >
                      <Settings2 className="w-4 h-4 mr-2" />
                      View
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-[200px]">
                    {table
                      .getAllColumns()
                      .filter((column) => column.getCanHide())
                      .map((column) => {
                        return (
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
                        );
                      })}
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
          data={roles}
          onRowClick={handleQuickView}
          loading={loading}
          loadingText="Refreshing roles..."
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
          mobileCard={(role) => (
            <Card className="p-3 cursor-pointer" onClick={() => handleQuickView(role)}>
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: `${role.color}20` }}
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
                    {canRoleUpdate && (
                      <DropdownMenuItem
                        disabled={role.isPrimary === 1}
                        onClick={() => handleEditRole(role.id)}
                      >
                        <Edit className="w-4 h-4 mr-2" />
                        {role.isPrimary === 1 ? "Predefined Role" : "Edit Role"}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => handleViewUsers(role.name)}>
                      <Users className="w-4 h-4 mr-2" />
                      Manage Users
                    </DropdownMenuItem>
                    {canRoleDelete && (
                      <DropdownMenuItem
                        className="text-red-600 dark:text-red-400"
                        disabled={role.isPrimary === 1}
                        onClick={() => handleDeleteRole(role)}
                      >
                        <Trash2 className="w-4 h-4 mr-2" />
                        {role.isPrimary === 1 ? "Predefined Role" : "Delete Role"}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-1 text-gray-600 dark:text-zinc-400">
                    <Users className="w-3 h-3" />
                    <span>{role.userCount}</span>
                  </div>
                  <span className="text-gray-400">|</span>
                  <div className="flex flex-wrap gap-1">
                    {role.permissions.slice(0, 1).map((permission, index) => (
                      <span
                        key={permission.key || index}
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
            <div className="p-12 text-center">
              <Shield className="w-12 h-12 mx-auto mb-3 text-gray-400" />
              <p className="text-gray-600 dark:text-zinc-400">
                {loading ? "Loading roles..." : "No roles found"}
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {roles.length} of {totalRows} roles
            </div>
          }
        />
      </div>

      <QuickViewRole
        role={quickViewRole}
        open={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onViewUsers={handleViewUsers}
      />
    </>
  );
}
