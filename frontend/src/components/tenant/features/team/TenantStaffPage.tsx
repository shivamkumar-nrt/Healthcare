"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  UserPlus,
  MoreHorizontal,
  Edit,
  Trash2,
  Ban,
  CheckCircle,
  Settings2,
  Eye,
  Stethoscope,
  Building2,
  AlertTriangle,
  Send,
  UserCheck,
  UserX,
  PencilLine,
} from "lucide-react";
import { ColumnDef, SortingState, Table } from "@tanstack/react-table";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useSearchParams } from "next/navigation";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { QuickViewStaff } from "@/components/tenant/features/team/components/QuickViewStaff";
import { StaffFormModal } from "@/components/tenant/features/team/staff-wizard/StaffFormModal";
import { StaffInviteModal } from "@/components/tenant/features/team/staff-wizard/StaffInviteModal";
import { StaffStatusBadge } from "@/components/tenant/features/team/components/StaffStatusBadge";
import { RoleChangeRequestsPanel } from "@/components/tenant/features/team/components/RoleChangeRequestsPanel";
import { useAuth } from "@/contexts/AuthContext";
import { isTenantAdminRoleName } from "@/lib/tenant-admin-role";
import {
  isAwaitingMemberOnboarding,
  mapUserDetailToStaffRow,
  mapUserListItemToStaffRow,
  StaffRow,
} from "@/components/tenant/features/team/staff-model";
import {
  StaffOnboardingReviewDialog,
  type StaffOnboardingReviewAction,
} from "@/components/tenant/features/team/components/StaffOnboardingReviewDialog";
import {
  AssignableDepartment,
  AssignableRole,
  ListUsersSort,
  type UserItem,
  usersService,
} from "@/services/users.service";

const SORT_FIELD_MAP: Record<string, ListUsersSort["field"]> = {
  name: "profile.firstName",
  role: "role.name",
  department: "profile.department",
  designation: "profile.designation",
  specialization: "profile.specialization",
  status: "isActive",
  lastActive: "updatedAt",
};

export interface TenantStaffPageProps {
  /**
   * Opens the wizard as soon as the list mounts.
   *
   * The old create/view/edit routes now render this list with one of these set,
   * so existing deep links — the setup guide's "add staff" call to action, a
   * global search result, a bookmarked edit URL — still land somewhere useful
   * instead of 404ing once the pages themselves are gone.
   */
  initialFormMode?: "create";
  initialFormStaffId?: string;
}

export function TenantStaffPage({
  initialFormMode,
  initialFormStaffId,
}: TenantStaffPageProps = {}) {
  const searchParams = useSearchParams();
  const { user, can } = useAuth();
  // Each action is shown only to users the server would allow it for, so
  // nobody clicks it just to be told "Permission denied". Resending an invite
  // is guarded by the create permission on the server.
  const canCreate = can("staff", "create");
  const canUpdate = can("staff", "update");
  const canDelete = can("staff", "delete");
  // Role change requests are answered by Directors alone.
  const isDirector =
    user?.userType === "TENANT" && isTenantAdminRoleName(user.role?.name);
  // No `navigateTo` here any more: staff create, view and edit all happen in the
  // wizard modal rather than on their own pages.
  const { activeTab, isHeaderPinned, setIsHeaderPinned } =
    useTenantDashboardContext();

  const initialRoleFilter = searchParams.get("role") ?? "all";
  const initialStaffTypeFilter = searchParams.get("type") ?? "all";

  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState(initialRoleFilter);
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [staffTypeFilter, setStaffTypeFilter] = useState(
    initialStaffTypeFilter,
  );
  const [table, setTable] = useState<Table<StaffRow> | null>(null);
  const [quickViewStaff, setQuickViewStaff] = useState<StaffRow | null>(null);
  /** The full record behind the quick view, for status-specific details. */
  const [quickViewDetail, setQuickViewDetail] = useState<UserItem | null>(null);
  const [quickViewBusy, setQuickViewBusy] = useState(false);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [isFormModalOpen, setIsFormModalOpen] = useState(
    Boolean(initialFormStaffId),
  );
  /** A new member is registered by invitation; the full wizard edits. */
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(
    Boolean(initialFormMode) && !initialFormStaffId,
  );
  /** An invited member opened for editing: only their basics exist yet. */
  const [invitedStaffId, setInvitedStaffId] = useState<string | null>(null);
  /** Null while the form is open for a new staff member. */
  const [editingStaffId, setEditingStaffId] = useState<string | null>(
    initialFormStaffId ?? null,
  );
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deletingStaff, setDeletingStaff] = useState<StaffRow | null>(null);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [roles, setRoles] = useState<AssignableRole[]>([]);
  const [departments, setDepartments] = useState<AssignableDepartment[]>([]);
  const quickViewRequestIdRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    debouncedSearchQuery,
    roleFilter,
    departmentFilter,
    statusFilter,
    sorting,
  ]);

  useEffect(() => {
    const loadMetadata = async () => {
      try {
        const [roleItems, departmentItems] = await Promise.all([
          usersService.getAssignableRoles(),
          usersService.getAssignableDepartments(),
        ]);
        setRoles(roleItems);
        setDepartments(departmentItems);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load staff filters",
        );
      }
    };

    void loadMetadata();
  }, []);

  const selectedRoleId = useMemo(
    () => roles.find((role) => role.name === roleFilter)?.id,
    [roleFilter, roles],
  );

  const selectedDepartmentId = useMemo(
    () =>
      departments.find((department) => department.name === departmentFilter)
        ?.id,
    [departmentFilter, departments],
  );

  const resolveSort = useCallback(
    (currentSorting: SortingState): ListUsersSort | undefined => {
      const activeSort = currentSorting[0];
      if (!activeSort) {
        return { field: "createdAt", direction: "DESC" };
      }

      const field = SORT_FIELD_MAP[activeSort.id];
      if (!field) {
        return { field: "createdAt", direction: "DESC" };
      }

      return {
        field,
        direction: activeSort.desc ? "DESC" : "ASC",
      };
    },
    [],
  );

  const fetchStaff = useCallback(async () => {
    try {
      setLoading(true);
      const response = await usersService.getUsers(
        {
          search: debouncedSearchQuery,
          roleId: selectedRoleId,
          departmentId: selectedDepartmentId,
          status: statusFilter as "all" | "active" | "inactive",
        },
        { page: currentPage, pageSize },
        resolveSort(sorting),
      );

      setStaff(response.data.map(mapUserListItemToStaffRow));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
      if (
        response.meta.currentPage &&
        response.meta.currentPage !== currentPage
      ) {
        setCurrentPage(response.meta.currentPage);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load staff",
      );
    } finally {
      setLoading(false);
    }
  }, [
    currentPage,
    debouncedSearchQuery,
    pageSize,
    resolveSort,
    selectedDepartmentId,
    selectedRoleId,
    sorting,
    statusFilter,
  ]);

  useEffect(() => {
    void fetchStaff();
  }, [fetchStaff]);

  const filteredStaff = useMemo(() => {
    if (staffTypeFilter === "all") {
      return staff;
    }

    return staff.filter((member) => member.staffType === staffTypeFilter);
  }, [staff, staffTypeFilter]);

  const handleQuickView = useCallback(async (member: StaffRow) => {
    setQuickViewStaff(member);
    setQuickViewDetail(null);
    setIsQuickViewOpen(true);
    const requestId = quickViewRequestIdRef.current + 1;
    quickViewRequestIdRef.current = requestId;

    try {
      const user = await usersService.getUserById(member.id);
      if (quickViewRequestIdRef.current !== requestId) {
        return;
      }

      setQuickViewStaff(mapUserDetailToStaffRow(user));
      setQuickViewDetail(user);
    } catch (error) {
      if (quickViewRequestIdRef.current !== requestId) {
        return;
      }

      toast.error(
        error instanceof Error ? error.message : "Failed to load staff details",
      );
    }
  }, []);

  const handleQuickViewClose = useCallback(() => {
    quickViewRequestIdRef.current += 1;
    setIsQuickViewOpen(false);
  }, []);

  /**
   * Opens the registration wizard. Passing null starts a new staff member; an id
   * loads that member for editing. Both replace what used to be separate pages.
   */
  const openStaffForm = useCallback(
    (staffId: string | null) => {
      handleQuickViewClose();
      // Someone still at "Invited" has filled nothing in, so the short form
      // they were invited with is what Edit opens; the full wizard waits for
      // their submission.
      const isInvited =
        staffId !== null &&
        staff.find((member) => member.id === staffId)?.status === "Invited";
      if (staffId === null || isInvited) {
        setInvitedStaffId(staffId);
        setIsInviteModalOpen(true);
        return;
      }
      setEditingStaffId(staffId);
      setIsFormModalOpen(true);
    },
    [handleQuickViewClose, staff],
  );

  const openDeleteDialog = useCallback((member: StaffRow) => {
    setDeletingStaff(member);
    setIsDeleteDialogOpen(true);
  }, []);

  const handleDelete = async () => {
    if (!deletingStaff) {
      return;
    }

    try {
      await usersService.deleteUser(deletingStaff.id);
      toast.success("Staff member deleted successfully");
      setIsDeleteDialogOpen(false);
      setDeletingStaff(null);
      await fetchStaff();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to delete staff member",
      );
    }
  };

  const handleToggleStatus = useCallback(
    async (member: StaffRow) => {
      try {
        await usersService.updateUserStatus(
          member.id,
          member.status !== "Active",
        );
        toast.success(
          member.status === "Active"
            ? "Staff member deactivated successfully"
            : "Staff member activated successfully",
        );
        await fetchStaff();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to update staff status",
        );
      }
    },
    [fetchStaff],
  );

  const handleResendInvite = useCallback(async (member: StaffRow) => {
    try {
      const result = await usersService.resendInvite(member.id);
      if (result.emailSent) {
        toast.success(`A new onboarding link was sent to ${member.email}`);
      } else {
        toast.warning(
          "A new link was created, but the email could not be sent",
          { description: result.emailError ?? undefined },
        );
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to resend the invite",
      );
    }
  }, []);

  /** A submitted onboarding being sent back or rejected, awaiting its note. */
  const [reviewing, setReviewing] = useState<{
    member: StaffRow;
    action: StaffOnboardingReviewAction;
  } | null>(null);

  const handleReviewOnboarding = useCallback(
    async (note: string) => {
      if (!reviewing) return;
      const { member, action } = reviewing;
      try {
        const result =
          action === "correction"
            ? await usersService.requestOnboardingCorrection(member.id, note)
            : await usersService.rejectOnboarding(member.id, note);
        const done =
          action === "correction"
            ? `${member.name}'s onboarding was sent back for correction`
            : `${member.name}'s onboarding was rejected`;
        if (result.emailSent) {
          toast.success(done);
        } else {
          toast.warning(`${done}, but the email could not be sent`, {
            description: result.emailError ?? undefined,
          });
        }
        setReviewing(null);
        handleQuickViewClose();
        await fetchStaff();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not save the review",
        );
      }
    },
    [fetchStaff, handleQuickViewClose, reviewing],
  );

  /**
   * Approves a submitted onboarding once the administrator confirms it
   * (QA A229: it went through on a single click). False when they back out.
   */
  const handleApproveOnboarding = useCallback(
    async (member: StaffRow): Promise<boolean> => {
      const confirmed = await confirmAction({
        title: `Approve onboarding for ${member.name}?`,
        description:
          "Their profile is approved and they can sign in with their work email.",
        confirmLabel: "Approve",
        destructive: false,
      });
      if (!confirmed) return false;
      try {
        await usersService.approveOnboarding(member.id);
        toast.success(`${member.name} can now sign in`);
        await fetchStaff();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to approve onboarding",
        );
      }
      return true;
    },
    [fetchStaff],
  );

  const columns: ColumnDef<StaffRow>[] = useMemo(
    () => [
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
              <p className="text-sm text-gray-900 dark:text-white">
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
            {row.original.pharmacyOnly && (
              <span className="block text-xs text-gray-500 dark:text-zinc-400">
                Pharmacy app only
              </span>
            )}
          </span>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "department",
        header: "Department",
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-500" />
            <span className="text-sm text-gray-900 dark:text-white">
              {row.original.department || "—"}
            </span>
          </div>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "designation",
        header: "Designation",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.designation || "—"}
          </span>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "specialization",
        header: "Specialization",
        cell: ({ row }) =>
          row.original.specialization ? (
            <div className="flex items-center gap-1.5">
              <Stethoscope className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
              <span className="text-sm text-gray-900 dark:text-white">
                {row.original.specialization}
              </span>
            </div>
          ) : (
            <span className="text-sm text-gray-400 dark:text-zinc-600">—</span>
          ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StaffStatusBadge status={row.original.status} />,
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
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  openStaffForm(row.original.id);
                }}
                className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
              >
                <Eye className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {canUpdate ? (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    openStaffForm(row.original.id);
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <Edit className="w-4 h-4 mr-2" />
                  Edit Staff
                </DropdownMenuItem>
              ) : null}
              {canCreate && isAwaitingMemberOnboarding(row.original.status) ? (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleResendInvite(row.original);
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <Send className="w-4 h-4 mr-2" />
                  Resend Invite
                </DropdownMenuItem>
              ) : null}
              {canUpdate && row.original.status === "Awaiting approval" ? (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleApproveOnboarding(row.original);
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <UserCheck className="w-4 h-4 mr-2" />
                  Approve Onboarding
                </DropdownMenuItem>
              ) : null}
              {canUpdate && row.original.status === "Awaiting approval" ? (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    setReviewing({ member: row.original, action: "correction" });
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <PencilLine className="w-4 h-4 mr-2" />
                  Send for Correction
                </DropdownMenuItem>
              ) : null}
              {canUpdate && row.original.status === "Awaiting approval" ? (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    setReviewing({ member: row.original, action: "reject" });
                  }}
                  className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 cursor-pointer"
                >
                  <UserX className="w-4 h-4 mr-2" />
                  Reject Onboarding
                </DropdownMenuItem>
              ) : null}
              {canUpdate &&
              (row.original.status === "Active" ||
                row.original.status === "Inactive") ? (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleToggleStatus(row.original);
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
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
              ) : null}
              {canDelete ? (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    openDeleteDialog(row.original);
                  }}
                  className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete Staff
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [
      canCreate,
      canUpdate,
      canDelete,
      handleQuickView,
      handleToggleStatus,
      handleResendInvite,
      handleApproveOnboarding,
      openStaffForm,
      openDeleteDialog,
    ],
  );

  return (
    <>
      <PageHeader
        title={activeTab?.label || "Staff"}
        breadcrumbs={[
          {
            label: "Team",
            onClick: () => console.log("Navigate"),
          },
          { label: activeTab?.label || "Staff" },
        ]}
        actions={[
          ...(canCreate
            ? [
                {
                  label: "Add Staff",
                  icon: UserPlus,
                  onClick: () => openStaffForm(null),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search staff by name, email, department..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>

              <Select
                value={staffTypeFilter}
                onValueChange={setStaffTypeFilter}
              >
                <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
                  <SelectValue placeholder="All Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="Doctor">Doctors</SelectItem>
                  <SelectItem value="Nurse">Nurses</SelectItem>
                  <SelectItem value="Staff">Staff</SelectItem>
                </SelectContent>
              </Select>

              <Select value={roleFilter} onValueChange={setRoleFilter}>
                <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
                  <SelectValue placeholder="All Roles" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Roles</SelectItem>
                  {roles.map((role) => (
                    <SelectItem key={role.id} value={role.name}>
                      {role.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={departmentFilter}
                onValueChange={setDepartmentFilter}
              >
                <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
                  <SelectValue placeholder="All Departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Departments</SelectItem>
                  {departments.map((department) => (
                    <SelectItem key={department.id} value={department.name}>
                      {department.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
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

      <div className="p-4 space-y-4">
        {isDirector ? (
          <RoleChangeRequestsPanel onChanged={() => void fetchStaff()} />
        ) : null}
        <DataTable
          columns={columns}
          data={filteredStaff}
          onTableReady={(t) => setTable(t)}
          onRowClick={(member) => handleQuickView(member)}
          loading={loading}
          loadingText="Refreshing staff..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          mobileCard={(member) => (
            <Card className="p-3">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Avatar className="w-8 h-8 flex-shrink-0">
                    <AvatarFallback
                      className="text-white text-xs"
                      style={{ backgroundColor: "var(--brand-primary)" }}
                    >
                      {member.avatar}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-900 dark:text-white truncate">
                      {member.name}
                    </div>
                    <div className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {member.designation || "—"} &middot;{" "}
                      {member.department || "—"}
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
                        handleQuickView(member);
                      }}
                    >
                      <Eye className="w-4 h-4 mr-2" />
                      Quick View
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={(e) => {
                        e.stopPropagation();
                        openStaffForm(member.id);
                      }}
                    >
                      <Eye className="w-4 h-4 mr-2" />
                      View Details
                    </DropdownMenuItem>
                    {canUpdate ? (
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.stopPropagation();
                          openStaffForm(member.id);
                        }}
                      >
                        <Edit className="w-4 h-4 mr-2" />
                        Edit Staff
                      </DropdownMenuItem>
                    ) : null}
                    {canCreate && isAwaitingMemberOnboarding(member.status) ? (
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleResendInvite(member);
                        }}
                      >
                        <Send className="w-4 h-4 mr-2" />
                        Resend Invite
                      </DropdownMenuItem>
                    ) : null}
                    {canUpdate && member.status === "Awaiting approval" ? (
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleApproveOnboarding(member);
                        }}
                      >
                        <UserCheck className="w-4 h-4 mr-2" />
                        Approve Onboarding
                      </DropdownMenuItem>
                    ) : null}
                    {canUpdate && member.status === "Awaiting approval" ? (
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.stopPropagation();
                          setReviewing({ member, action: "correction" });
                        }}
                      >
                        <PencilLine className="w-4 h-4 mr-2" />
                        Send for Correction
                      </DropdownMenuItem>
                    ) : null}
                    {canUpdate && member.status === "Awaiting approval" ? (
                      <DropdownMenuItem
                        className="text-red-600 dark:text-red-400"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReviewing({ member, action: "reject" });
                        }}
                      >
                        <UserX className="w-4 h-4 mr-2" />
                        Reject Onboarding
                      </DropdownMenuItem>
                    ) : null}
                    {canUpdate &&
                    (member.status === "Active" ||
                      member.status === "Inactive") ? (
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleStatus(member);
                        }}
                      >
                        {member.status === "Active" ? (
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
                    ) : null}
                    {canDelete ? (
                      <DropdownMenuItem
                        onClick={(e) => {
                          e.stopPropagation();
                          openDeleteDialog(member);
                        }}
                        className="text-red-600 dark:text-red-400"
                      >
                        <Trash2 className="w-4 h-4 mr-2" />
                        Delete Staff
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-3">
                  <span className="text-gray-600 dark:text-zinc-400">
                    {member.role}
                    {member.pharmacyOnly && " · Pharmacy app only"}
                  </span>
                  <StaffStatusBadge status={member.status} compact />
                </div>
                <span className="text-gray-600 dark:text-zinc-400">
                  {member.lastActive}
                </span>
              </div>
            </Card>
          )}
          emptyState={
            <div className="flex flex-col items-center py-16">
              <UserPlus className="h-10 w-10 text-gray-300 dark:text-zinc-700 mb-3" />
              <h3 className="text-sm font-medium text-gray-900 dark:text-white mb-1">
                No staff found
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-500 mb-4">
                {searchQuery ||
                roleFilter !== "all" ||
                departmentFilter !== "all" ||
                statusFilter !== "all" ||
                staffTypeFilter !== "all"
                  ? "Try adjusting your filters"
                  : "Add your first staff member to get started"}
              </p>
              {canCreate &&
                !searchQuery &&
                roleFilter === "all" &&
                departmentFilter === "all" &&
                statusFilter === "all" &&
                staffTypeFilter === "all" && (
                  <Button
                    size="sm"
                    onClick={() => openStaffForm(null)}
                    className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
                  >
                    <UserPlus className="w-4 h-4 mr-1.5" />
                    Add Staff
                  </Button>
                )}
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {filteredStaff.length} of {totalRows} staff members
            </div>
          }
        />
      </div>

      <QuickViewStaff
        staff={quickViewStaff}
        detail={quickViewDetail}
        open={isQuickViewOpen}
        onClose={handleQuickViewClose}
        onViewFull={openStaffForm}
        busy={quickViewBusy}
        onResendInvite={
          canCreate
            ? (member) => {
                setQuickViewBusy(true);
                void handleResendInvite(member).finally(() =>
                  setQuickViewBusy(false),
                );
              }
            : undefined
        }
        onApprove={
          canUpdate
            ? (member) => {
                setQuickViewBusy(true);
                // Backing out of the confirmation keeps the quick view open.
                void handleApproveOnboarding(member)
                  .then((approved) => {
                    if (approved) handleQuickViewClose();
                  })
                  .finally(() => setQuickViewBusy(false));
              }
            : undefined
        }
        onRequestCorrection={
          canUpdate
            ? (member) => setReviewing({ member, action: "correction" })
            : undefined
        }
        onReject={
          canUpdate
            ? (member) => setReviewing({ member, action: "reject" })
            : undefined
        }
      />

      <StaffOnboardingReviewDialog
        action={reviewing?.action ?? null}
        staffName={reviewing?.member.name ?? ""}
        onClose={() => setReviewing(null)}
        onConfirm={handleReviewOnboarding}
      />


      <StaffFormModal
        open={isFormModalOpen}
        onOpenChange={setIsFormModalOpen}
        staffId={editingStaffId}
        onSaved={() => void fetchStaff()}
      />

      <StaffInviteModal
        open={isInviteModalOpen}
        onOpenChange={setIsInviteModalOpen}
        onInvited={() => void fetchStaff()}
        staffId={invitedStaffId}
      />

      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-full border border-white/40 bg-white/15 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-white" />
              </div>
              <DialogTitle>Delete Staff Member</DialogTitle>
            </div>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <strong className="text-white">
                {deletingStaff?.name}
              </strong>
              ? This action cannot be undone. All associated records including
              appointments and schedules will be permanently removed.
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
