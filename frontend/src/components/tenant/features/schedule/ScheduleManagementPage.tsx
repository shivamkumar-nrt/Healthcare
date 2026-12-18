"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import {
  Search,
  MoreHorizontal,
  Edit,
  Eye,
  Settings2,
  Clock,
  CalendarClock,
  Plus,
  Timer,
  Archive,
} from "lucide-react";
import type { ColumnDef, SortingState, Table } from "@tanstack/react-table";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { getScheduleRouteBase, getAvatarColor } from "@/components/tenant/features/schedule/schedule-utils";
import { getScheduleCategoryBadgeClass } from "@/components/tenant/features/schedule/schedule-category.helpers";
import {
  type ScheduleBranchMeta,
  type ScheduleDepartmentMeta,
  type ScheduleItem,
  schedulesService,
} from "@/services/schedules.service";
import {
  type Session,
  getSlotCount,
  getTotalBookableSlots,
  getTotalCapacity,
} from "@/components/tenant/features/schedule/components/WeeklyScheduleCalendar";
import { useAuth } from "@/contexts/AuthContext";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface DoctorSchedule {
  id: string;
  doctorId: string;
  doctorName: string;
  department: string;
  departmentId: string;
  branch: string;
  branchId: string;
  specialization: string;
  avatar: string;
  color: string;
  sessions: Session[];
}


function formatTime(value: string) {
  const [hours, minutes] = value.split(":");
  const hour = Number(hours);
  const suffix = hour >= 12 ? "PM" : "AM";
  const displayHour = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
  return `${displayHour}:${minutes} ${suffix}`;
}

function mapSchedule(item: ScheduleItem): DoctorSchedule {
  return {
    id: item.id,
    doctorId: item.doctor.id,
    doctorName: item.doctor.fullName,
    department: item.department.name,
    departmentId: item.department.id,
    branch: item.branch.name,
    branchId: item.branch.id,
    specialization: item.doctor.specialization ?? "",
    avatar: item.doctor.avatar,
    color: getAvatarColor(item.doctor.id),
    sessions: item.sessions as Session[],
  };
}

function getWorkingDays(sessions: Session[]) {
  const days = [
    ...new Set(
      sessions
        .filter((session) => session.status === "active")
        .map((session) => session.day),
    ),
  ];
  const dayOrder = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ];
  const shortMap: Record<string, string> = {
    Monday: "Mon",
    Tuesday: "Tue",
    Wednesday: "Wed",
    Thursday: "Thu",
    Friday: "Fri",
    Saturday: "Sat",
    Sunday: "Sun",
  };

  return days
    .sort((left, right) => dayOrder.indexOf(left) - dayOrder.indexOf(right))
    .map((day) => shortMap[day] ?? day)
    .join(", ");
}

export function ScheduleManagementPage() {
  const pathname = usePathname();
  const { can } = useAuth();
  const canCreate = can("schedule", "create");
  const canUpdate = can("schedule", "update");
  // Archiving is PATCH /schedules/:id/archive, guarded by schedule:delete.
  const canArchive = can("schedule", "delete");
  const basePath = getScheduleRouteBase(pathname);
  const {
    activeBranch,
    activeTab,
    isHeaderPinned,
    setIsHeaderPinned,
    navigateTo,
  } = useTenantDashboardContext();
  const [table, setTable] = useState<Table<DoctorSchedule> | null>(null);
  const [items, setItems] = useState<DoctorSchedule[]>([]);
  const [departments, setDepartments] = useState<ScheduleDepartmentMeta[]>([]);
  const [branches, setBranches] = useState<ScheduleBranchMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [branchFilter, setBranchFilter] = useState("all");
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [pageCount, setPageCount] = useState(0);
  const [totalRows, setTotalRows] = useState(0);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [quickViewSchedule, setQuickViewSchedule] = useState<DoctorSchedule | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);

  useEffect(() => {
    if (activeBranch?.id) {
      setBranchFilter(activeBranch.id);
      setPageIndex(0);
    }
  }, [activeBranch?.id]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPageIndex(0);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const loadMetadata = async () => {
      try {
        const [departmentItems, branchItems] = await Promise.all([
          schedulesService.getScheduleDepartments(),
          schedulesService.getScheduleBranches(),
        ]);
        setDepartments(departmentItems);
        setBranches(branchItems);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load schedule filters",
        );
      }
    };

    void loadMetadata();
  }, []);

  useEffect(() => {
    const loadSchedules = async () => {
      try {
        setLoading(true);
        const sort = sorting[0]
          ? ({
              field:
                sorting[0].id === "doctorName"
                  ? "doctorName"
                  : sorting[0].id === "department"
                    ? "departmentName"
                    : sorting[0].id === "branch"
                      ? "branchName"
                      : sorting[0].id === "updatedAt"
                        ? "updatedAt"
                        : "createdAt",
              direction: sorting[0].desc ? "DESC" : "ASC",
            } as const)
          : undefined;

        const response = await schedulesService.getSchedules(
          {
            search: debouncedSearch || undefined,
            departmentId: departmentFilter,
            branchId: branchFilter,
            archived: false,
          },
          {
            page: pageIndex + 1,
            pageSize,
          },
          sort,
        );

        setItems(response.data.map(mapSchedule));
        setPageCount(response.meta.totalPages ?? 0);
        setTotalRows(response.meta.totalItems ?? response.data.length);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load schedules",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadSchedules();
  }, [branchFilter, debouncedSearch, departmentFilter, pageIndex, pageSize, sorting]);

  const openQuickView = (schedule: DoctorSchedule) => {
    setQuickViewSchedule(schedule);
    setIsQuickViewOpen(true);
  };

  const handleArchive = useCallback(async (schedule: DoctorSchedule) => {
    const confirmed = await confirmAction({
      title: `Archive schedule for ${schedule.doctorName}?`,
      description: "The schedule stops taking new bookings and leaves this list.",
      confirmLabel: "Archive",
    });
    if (!confirmed) {
      return;
    }

    try {
      await schedulesService.archiveSchedule(schedule.id);
      toast.success("Schedule archived successfully");
      setItems((current) => current.filter((item) => item.id !== schedule.id));
      setTotalRows((current) => Math.max(current - 1, 0));
      if (quickViewSchedule?.id === schedule.id) {
        setIsQuickViewOpen(false);
        setQuickViewSchedule(null);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to archive schedule",
      );
    }
  }, [quickViewSchedule]);

  const columns: ColumnDef<DoctorSchedule>[] = useMemo(
    () => [
      {
        accessorKey: "doctorName",
        header: "Doctor",
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <Avatar className="w-8 h-8">
              <AvatarFallback
                className="text-white text-xs"
                style={{ backgroundColor: row.original.color }}
              >
                {row.original.avatar}
              </AvatarFallback>
            </Avatar>
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {row.original.doctorName}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-500">
                {row.original.specialization || row.original.branch}
              </p>
            </div>
          </div>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "department",
        header: "Department",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.department}
          </span>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "branch",
        header: "Branch",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.branch}
          </span>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        id: "workingDays",
        header: "Working Days",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {getWorkingDays(row.original.sessions)}
          </span>
        ),
        enableSorting: false,
        enableHiding: true,
      },
      {
        id: "sessions",
        header: "Sessions",
        cell: ({ row }) => {
          const active = row.original.sessions.filter(
            (session) => session.status === "active",
          ).length;
          const total = row.original.sessions.length;
          return (
            <div className="flex items-center gap-1.5">
              <span className="text-sm text-gray-900 dark:text-white">{active}</span>
              <span className="text-sm text-gray-500 dark:text-zinc-500">/ {total}</span>
            </div>
          );
        },
        enableSorting: false,
        enableHiding: true,
      },
      {
        id: "bookableSlots",
        header: "Bookable Slots",
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <Timer className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
            <span className="text-sm text-gray-900 dark:text-white">
              {getTotalBookableSlots(row.original.sessions)}
            </span>
            <span className="text-sm text-gray-500 dark:text-zinc-500">/ week</span>
          </div>
        ),
        enableSorting: false,
        enableHiding: true,
      },
      {
        id: "sessionTypes",
        header: "Types",
        cell: ({ row }) => {
          const types = [...new Set(row.original.sessions.map((session) => session.type))];
          return (
            <div className="flex items-center gap-1">
              {types.map((type) => (
                <Badge
                  key={type}
                  className={`text-[0.625rem] px-1.5 py-0 ${getScheduleCategoryBadgeClass(type) || "bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400"}`}
                >
                  {type}
                </Badge>
              ))}
            </div>
          );
        },
        enableSorting: false,
        enableHiding: true,
      },
      {
        id: "weeklyCapacity",
        header: "Capacity",
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <span className="text-sm text-gray-900 dark:text-white">
              {getTotalCapacity(row.original.sessions)}
            </span>
            <span className="text-sm text-gray-500 dark:text-zinc-500">patients</span>
          </div>
        ),
        enableSorting: false,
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
              {canUpdate ? (
                <DropdownMenuItem
                  onClick={(event) => {
                    event.stopPropagation();
                    navigateTo(`${basePath}/${row.original.id}`);
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <Edit className="w-4 h-4 mr-2" />
                  Edit Schedule
                </DropdownMenuItem>
              ) : null}
              {canArchive ? (
                <DropdownMenuItem
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleArchive(row.original);
                  }}
                  className="text-red-600 hover:bg-red-50 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <Archive className="w-4 h-4 mr-2" />
                  Archive Schedule
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [basePath, handleArchive, navigateTo, canUpdate, canArchive],
  );

  return (
    <>
      <PageHeader
        title={activeTab?.label || "Schedules"}
        breadcrumbs={[
          { label: pathname.startsWith("/administration") ? "Administration" : "Team" },
          { label: activeTab?.label || "Schedules" },
        ]}
        actions={[
          ...(canCreate
            ? [
                {
                  label: "Create Schedule",
                  icon: Plus,
                  onClick: () => navigateTo(`${basePath}/create`),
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
                  placeholder="Search by doctor name, department, specialization..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>
              <Select
                value={departmentFilter}
                onValueChange={(value) => {
                  setDepartmentFilter(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
                  <SelectValue placeholder="All Departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Departments</SelectItem>
                  {departments.map((department) => (
                    <SelectItem key={department.id} value={department.id}>
                      {department.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={branchFilter}
                onValueChange={(value) => {
                  setBranchFilter(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
                  <SelectValue placeholder="All Branches" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Branches</SelectItem>
                  {branches.map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name}
                    </SelectItem>
                  ))}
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

      <div className="p-4 space-y-4">
        <DataTable
          columns={columns}
          data={items}
          onTableReady={setTable}
          onRowClick={openQuickView}
          manualPagination
          manualSorting
          pageIndex={pageIndex}
          pageSize={pageSize}
          pageCount={pageCount}
          totalRows={totalRows}
          onPageChange={setPageIndex}
          onPageSizeChange={setPageSize}
          onSortingChange={setSorting}
          loading={loading}
          mobileCard={(schedule) => (
            <Card className="p-3">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Avatar className="w-8 h-8 flex-shrink-0">
                    <AvatarFallback
                      className="text-white text-xs"
                      style={{ backgroundColor: schedule.color }}
                    >
                      {schedule.avatar}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-gray-900 dark:text-white truncate">
                      {schedule.doctorName}
                    </div>
                    <div className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {schedule.department} &middot; {schedule.branch}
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
                      <MoreHorizontal className="w-4 h-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={(event) => {
                        event.stopPropagation();
                        openQuickView(schedule);
                      }}
                    >
                      <Eye className="w-4 h-4 mr-2" />
                      Quick View
                    </DropdownMenuItem>
                    {canUpdate ? (
                      <DropdownMenuItem
                        onClick={(event) => {
                          event.stopPropagation();
                          navigateTo(`${basePath}/${schedule.id}`);
                        }}
                      >
                        <Edit className="w-4 h-4 mr-2" />
                        Edit Schedule
                      </DropdownMenuItem>
                    ) : null}
                    {canArchive ? (
                      <DropdownMenuItem
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleArchive(schedule);
                        }}
                        className="text-red-600"
                      >
                        <Archive className="w-4 h-4 mr-2" />
                        Archive Schedule
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-gray-500 dark:text-zinc-500">
                    {getTotalBookableSlots(schedule.sessions)} bookable slots
                  </span>
                  <span className="text-gray-500 dark:text-zinc-500">
                    &middot; {getTotalCapacity(schedule.sessions)} patients/week
                  </span>
                </div>
              </div>
            </Card>
          )}
          emptyState={
            <div className="flex flex-col items-center py-16">
              <CalendarClock className="h-10 w-10 text-gray-300 dark:text-zinc-700 mb-3" />
              <h3 className="text-sm text-gray-900 dark:text-white mb-1">
                No schedules found
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-500 mb-4">
                {searchQuery || departmentFilter !== "all" || branchFilter !== "all"
                  ? "Try adjusting your filters"
                  : "Doctor schedules will appear here"}
              </p>
            </div>
          }
        />
      </div>

      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full gap-0 sm:max-w-md bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 flex flex-col h-full overflow-hidden">
          {quickViewSchedule && (
            <>
              <SheetHeader variant="brand">
                <div className="flex items-center gap-3">
                  <Avatar className="w-10 h-10 ring-1 ring-white/30">
                    <AvatarFallback
                      className="text-white text-sm"
                      style={{ backgroundColor: quickViewSchedule.color }}
                    >
                      {quickViewSchedule.avatar}
                    </AvatarFallback>
                  </Avatar>
                  <div>
                    <SheetTitle>
                      {quickViewSchedule.doctorName}
                    </SheetTitle>
                    <p className="text-xs text-white/80">
                      {quickViewSchedule.department} &middot; {quickViewSchedule.branch}
                    </p>
                  </div>
                </div>
              </SheetHeader>

              <div className="px-4 py-4 space-y-4 flex-1 overflow-y-auto">
                <div className="grid grid-cols-3 gap-3">
                  <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 text-center">
                    <p className="text-lg text-gray-900 dark:text-white">
                      {
                        quickViewSchedule.sessions.filter(
                          (session) => session.status === "active",
                        ).length
                      }
                    </p>
                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                      Sessions
                    </p>
                  </div>
                  <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 text-center">
                    <p className="text-lg text-gray-900 dark:text-white">
                      {getTotalBookableSlots(quickViewSchedule.sessions)}
                    </p>
                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                      Bookable Slots
                    </p>
                  </div>
                  <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 text-center">
                    <p className="text-lg text-gray-900 dark:text-white">
                      {getTotalCapacity(quickViewSchedule.sessions)}
                    </p>
                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                      Patients/Week
                    </p>
                  </div>
                </div>

                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-3">
                    Schedule Sessions
                  </p>
                  <div className="space-y-3">
                    {[
                      "Monday",
                      "Tuesday",
                      "Wednesday",
                      "Thursday",
                      "Friday",
                      "Saturday",
                      "Sunday",
                    ]
                      .filter((day) =>
                        quickViewSchedule.sessions.some((session) => session.day === day),
                      )
                      .map((day) => (
                        <div key={day}>
                          <p className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5">
                            {day}
                          </p>
                          <div className="space-y-1.5">
                            {quickViewSchedule.sessions
                              .filter((session) => session.day === day)
                              .sort((left, right) =>
                                left.startTime.localeCompare(right.startTime),
                              )
                              .map((session) => {
                                const slotCount = getSlotCount(session);
                                return (
                                  <div
                                    key={session.id}
                                    className={`rounded-md px-3 py-2 border ${
                                      session.status === "inactive"
                                        ? "opacity-50 border-dashed border-gray-300 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900"
                                        : "border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between">
                                      <div className="flex items-center gap-2">
                                        <Clock className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                                        <span className="text-xs text-gray-900 dark:text-white">
                                          {formatTime(session.startTime)} - {formatTime(session.endTime)}
                                        </span>
                                      </div>
                                      <Badge
                                        className={`text-[0.625rem] px-1.5 py-0 ${getScheduleCategoryBadgeClass(session.type)}`}
                                      >
                                        {session.type}
                                      </Badge>
                                    </div>
                                    <div className="flex items-center gap-3 mt-1.5 ml-5.5">
                                      <span className="text-[0.625rem] text-gray-500 dark:text-zinc-500 flex items-center gap-1">
                                        <Timer className="w-3 h-3" />
                                        {session.slotDuration} min slots
                                      </span>
                                      <span className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                                        {slotCount} bookable slots
                                      </span>
                                      {session.maxPatientsPerSlot > 1 && (
                                        <span className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                                          {session.maxPatientsPerSlot} pts/slot
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>

              <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
                <Button
                  className="w-full"
                  variant="outline"
                  onClick={() => {
                    setIsQuickViewOpen(false);
                    navigateTo(`${basePath}/${quickViewSchedule.id}`);
                  }}
                >
                  View Full Details
                </Button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
