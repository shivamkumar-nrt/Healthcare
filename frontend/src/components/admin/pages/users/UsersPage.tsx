"use client";

import { Routes } from "@/config/routes";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  UserPlus,
  MoreVertical,
  Edit,
  Trash2,
  Ban,
  CheckCircle,
  Settings2,
  Eye,
  RotateCcw,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { useSearchParams, useRouter } from "next/navigation";
import { ColumnDef, SortingState, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/admin/ui/DataTable";
import { QuickViewUser } from "@/components/admin/pages/users/QuickViewUser";
import {
  AssignableRole,
  ListUsersSort,
  UserListEntity,
  usersService,
} from "@/services/users.service";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  roleId: string;
  phone: string;
  status: string;
  lastActive: string;
  joinedDate: string;
  avatar: string;
  /** Platform owner (Admin Owner): cannot be deactivated or deleted. */
  isOwner: boolean;
}

const toInitials = (fullName: string) =>
  fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

const formatDate = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
};

const toUserView = (user: UserListEntity): User => {
  const firstName = user.profile?.firstName || "";
  const lastName = user.profile?.lastName || "";
  const fullName = `${firstName} ${lastName}`.trim() || user.email;

  return {
    id: user.id,
    name: fullName,
    email: user.email,
    role: user.role?.name || "Unassigned",
    roleId: user.roleId || "",
    phone: user.profile?.phoneNumber || "",
    status: user.isActive ? "Active" : "Inactive",
    lastActive: formatDate(user.updatedAt),
    joinedDate: formatDate(user.createdAt),
    avatar: toInitials(fullName),
    isOwner: user.isTenantOwner === true,
  };
};

export function UsersPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can, user: currentUser } = useAuth();
  const canUserCreate = can("user", "create");
  const canUserUpdate = can("user", ["update", "edit"]);
  const canUserDelete = can("user", "delete");

  const [users, setUsers] = useState<User[]>([]);
  const [roles, setRoles] = useState<AssignableRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [table, setTable] = useState<Table<User> | null>(null);
  const [quickViewUser, setQuickViewUser] = useState<User | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [sorting, setSorting] = useState<SortingState>([]);

  const urlRoleFilter = searchParams.get("role");

  const resolveSort = useCallback(
    (state: SortingState): ListUsersSort | undefined => {
      const activeSort = state[0];
      if (!activeSort) return undefined;

      const direction = activeSort.desc ? "DESC" : "ASC";

      switch (activeSort.id) {
        case "name":
          return { field: "profile.firstName", direction };
        case "role":
          return { field: "role.name", direction };
        case "status":
          return { field: "isActive", direction };
        case "lastActive":
          return { field: "updatedAt", direction };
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
  }, [debouncedSearchQuery, roleFilter, sorting, statusFilter]);

  const fetchUsers = useCallback(async () => {
    try {
      setLoading(true);
      const data = await usersService.getUsers(
        {
          search: debouncedSearchQuery,
          roleId: roleFilter,
          status: statusFilter as "all" | "active" | "inactive",
        },
        {
          page: currentPage,
          pageSize,
        },
        resolveSort(sorting),
      );
      setUsers(data.data.map(toUserView));
      setTotalRows(data.meta.totalItems ?? data.data.length);
      setTotalPages(data.meta.totalPages ?? 1);
      if (data.meta.currentPage && data.meta.currentPage !== currentPage) {
        setCurrentPage(data.meta.currentPage);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [
    currentPage,
    debouncedSearchQuery,
    pageSize,
    resolveSort,
    roleFilter,
    sorting,
    statusFilter,
  ]);

  const resetFilters = () => {
    setSearchQuery("");
    setDebouncedSearchQuery("");
    setRoleFilter("all");
    setStatusFilter("all");
    setSorting([]);
    setCurrentPage(1);
    setPageSize(10);
  };

  const fetchRoles = useCallback(async () => {
    try {
      const rolesData = await usersService.getAssignableRoles();
      setRoles(rolesData);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load roles");
    }
  }, []);

  useEffect(() => {
    void Promise.all([fetchUsers(), fetchRoles()]);
  }, [fetchRoles, fetchUsers]);

  useEffect(() => {
    if (!urlRoleFilter || roles.length === 0) {
      return;
    }
    const matchedRole = roles.find(
      (role) => role.name.toLowerCase() === urlRoleFilter.toLowerCase(),
    );
    if (matchedRole) {
      setRoleFilter(matchedRole.id);
    }
  }, [roles, urlRoleFilter]);

  const handleQuickView = (user: User) => {
    setQuickViewUser(user);
    setIsQuickViewOpen(true);
  };

  const handleViewFull = (userId: string) => {
    setIsQuickViewOpen(false);
    router.push(Routes.View(Routes.Users, userId));
  };

  const handleEditUser = (userId: string) => {
    router.push(Routes.Edit(Routes.Users, userId));
  };

  const handleToggleStatus = async (user: User) => {
    if (user.id === currentUser?.id && user.status === "Active") {
      toast.error("You cannot deactivate your own account.");
      return;
    }

    const nextIsActive = user.status !== "Active";
    if (
      !nextIsActive &&
      !(await confirmAction({
        title: `Deactivate user "${user.name}"?`,
        description: "They can no longer sign in until reactivated.",
        confirmLabel: "Deactivate",
      }))
    ) {
      return;
    }

    try {
      await usersService.updateUserStatus(user.id, nextIsActive);
      toast.success(`User ${nextIsActive ? "activated" : "deactivated"} successfully`);
      await fetchUsers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update status");
    }
  };

  const handleDeleteUser = async (user: User) => {
    if (
      !(await confirmAction({
        title: `Delete user "${user.name}"?`,
        description: "This cannot be undone.",
        confirmLabel: "Delete",
      }))
    ) {
      return;
    }

    try {
      await usersService.deleteUser(user.id);
      toast.success("User deleted successfully");
      if (quickViewUser?.id === user.id) {
        setQuickViewUser(null);
        setIsQuickViewOpen(false);
      }
      await fetchUsers();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete user");
    }
  };

  const filteredUsers = useMemo(() => users, [users]);

  const columns: ColumnDef<User>[] = [
    {
      accessorKey: "name",
      header: "Name",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <Avatar className="w-8 h-8">
            <AvatarFallback
              className="text-white text-xs"
              style={{ backgroundColor: "var(--brand-primary)" }}
            >
              {row.original.avatar}
            </AvatarFallback>
          </Avatar>
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.name}
            </p>
            <p className="text-xs text-gray-600 dark:text-zinc-400">
              {row.original.email}
            </p>
          </div>
        </div>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "role",
      header: "Role",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {row.original.role}
        </span>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
            row.original.status === "Active"
              ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400"
              : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400"
          }`}
        >
          {row.original.status === "Active" ? (
            <CheckCircle className="w-3 h-3" />
          ) : (
            <Ban className="w-3 h-3" />
          )}
          {row.original.status}
        </span>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "lastActive",
      header: "Last Active",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">
          {row.original.lastActive}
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
              <DropdownMenuItem onClick={() => handleViewFull(row.original.id)}>
                <Eye className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {canUserUpdate && (
                <DropdownMenuItem onClick={() => handleEditUser(row.original.id)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit User
                </DropdownMenuItem>
              )}
              {canUserUpdate &&
                row.original.id !== currentUser?.id &&
                !(row.original.isOwner && row.original.status === "Active") && (
                <DropdownMenuItem onClick={() => handleToggleStatus(row.original)}>
                  {row.original.status === "Active" ? (
                    <>
                      <Ban className="w-4 h-4 mr-2" />
                      Deactivate
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-4 h-4 mr-2" />
                      Activate
                    </>
                  )}
                </DropdownMenuItem>
              )}
              {canUserDelete && !row.original.isOwner && (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => handleDeleteUser(row.original)}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete User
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
        title="Users"
        breadcrumbs={[
          {
            label: "Accounts",
            onClick: () => console.log("Navigate to Accounts"),
          },
          { label: "Users" },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void fetchUsers(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh users",
            disabled: loading,
          },
          ...(canUserCreate
            ? [
                {
                  label: "Add User",
                  icon: UserPlus,
                  onClick: () => router.push(Routes.Create(Routes.Users)),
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
                  placeholder="Search users..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>

              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="w-full md:w-[180px] h-9">
                  <SelectValue placeholder="All Roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Roles</SelectItem>
                  {roles.map((role) => (
                    <SelectItem key={role.id} value={role.id}>
                      {role.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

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
          data={filteredUsers}
          onRowClick={handleQuickView}
          loading={loading}
          loadingText="Refreshing users..."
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
          mobileCard={(user) => (
            <Card className="p-3 cursor-pointer" onClick={() => handleQuickView(user)}>
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Avatar className="w-8 h-8 flex-shrink-0">
                    <AvatarFallback
                      className="text-white text-xs"
                      style={{ backgroundColor: "var(--brand-primary)" }}
                    >
                      {user.avatar}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-900 dark:text-white truncate">
                      {user.name}
                    </div>
                    <div className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {user.email}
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
                    <DropdownMenuItem onClick={() => handleQuickView(user)}>
                      <Eye className="w-4 h-4 mr-2" />
                      Quick View
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleViewFull(user.id)}>
                      <Eye className="w-4 h-4 mr-2" />
                      View Details
                    </DropdownMenuItem>
                    {canUserUpdate && (
                      <DropdownMenuItem onClick={() => handleEditUser(user.id)}>
                        <Edit className="w-4 h-4 mr-2" />
                        Edit User
                      </DropdownMenuItem>
                    )}
                    {canUserUpdate &&
                      user.id !== currentUser?.id &&
                      !(user.isOwner && user.status === "Active") && (
                      <DropdownMenuItem onClick={() => handleToggleStatus(user)}>
                        {user.status === "Active" ? (
                          <>
                            <Ban className="w-4 h-4 mr-2" />
                            Deactivate
                          </>
                        ) : (
                          <>
                            <CheckCircle className="w-4 h-4 mr-2" />
                            Activate
                          </>
                        )}
                      </DropdownMenuItem>
                    )}
                    {canUserDelete && !user.isOwner && (
                      <DropdownMenuItem
                        className="text-red-600 dark:text-red-400"
                        onClick={() => handleDeleteUser(user)}
                      >
                        <Trash2 className="w-4 h-4 mr-2" />
                        Delete User
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-3">
                  <span className="text-gray-600 dark:text-zinc-400">
                    {user.role}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium ${
                      user.status === "Active"
                        ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400"
                        : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400"
                    }`}
                  >
                    {user.status === "Active" ? (
                      <CheckCircle className="w-3 h-3" />
                    ) : (
                      <Ban className="w-3 h-3" />
                    )}
                    {user.status}
                  </span>
                </div>
                <span className="text-gray-600 dark:text-zinc-400">
                  {user.lastActive}
                </span>
              </div>
            </Card>
          )}
          emptyState={
            <div className="p-12 text-center">
              <p className="text-gray-600 dark:text-zinc-400">
                {loading ? "Loading users..." : "No users found"}
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {filteredUsers.length} of {totalRows} users
            </div>
          }
        />
      </div>

      <QuickViewUser
        user={quickViewUser}
        open={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onViewFull={handleViewFull}
      />
    </>
  );
}
