"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useEffect, useState, useMemo } from "react";
import {
  Search,
  MoreHorizontal,
  Edit,
  Eye,
  Trash2,
  Plus,
  Clock,
  Timer,
  CalendarOff,
  CalendarDays,
  Stethoscope,
  CheckCircle2,
  XCircle,
  AlertCircle,
  CalendarClock,
  Settings2,
  Check,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
} from "@/components/ui/sheet-styles";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { schedulesService } from "@/services/schedules.service";
import type {
  ScheduleDoctorMeta,
  ScheduleLeave,
} from "@/services/schedules.service";
import { hasPermissionSlug } from "@/lib/tenant-permissions";
import {
  collectScheduleIssueMessages,
  scheduleFormSchema,
  toSchedulePayload,
} from "@/components/tenant/features/schedule/schedule-form";
import { toast } from "sonner";
import {
  WeeklyScheduleCalendar,
  Session,
  getSlotCount,
  getTotalBookableSlots,
  getTotalCapacity,
} from "@/components/tenant/features/schedule/components/WeeklyScheduleCalendar";
import { ColumnDef, Table } from "@tanstack/react-table";
import { getScheduleCategoryBadgeClass } from "@/components/tenant/features/schedule/schedule-category.helpers";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import {
  resolveStatusTone,
  statusToneBadge,
  type StatusTone,
} from "@/lib/status-tone";

interface LeaveRequest {
  id: string;
  startDate: string;
  endDate: string;
  leaveType: "Sick Leave" | "Personal Leave" | "Vacation" | "Conference" | "Emergency" | "Other";
  reason: string;
  status: "Pending" | "Approved" | "Rejected";
  appliedOn: string;
  reviewedBy?: string;
  reviewedOn?: string;
  notes?: string;
}


const LEAVE_TYPE_COLORS: Record<string, string> = {
  "Sick Leave": "bg-red-500/10 text-red-500 border-red-500/20",
  "Personal Leave": "bg-blue-500/10 text-blue-500 border-blue-500/20",
  Vacation: "bg-green-500/10 text-green-500 border-green-500/20",
  Conference: "bg-purple-500/10 text-purple-500 border-purple-500/20",
  Emergency: "bg-orange-500/10 text-orange-500 border-orange-500/20",
  Other: "bg-gray-500/10 text-gray-500 border-gray-500/20",
};

/** A leave request's outcome — severity, so tones fit exactly. */
const LEAVE_STATUS_TONES: Record<string, StatusTone> = {
  Pending: "warning",
  Approved: "success",
  Rejected: "danger",
};

const STATUS_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Pending: AlertCircle,
  Approved: CheckCircle2,
  Rejected: XCircle,
};

function formatDate(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function formatTime(t: string) {
  const [h, m] = t.split(":");
  const hr = parseInt(h, 10);
  const ampm = hr >= 12 ? "PM" : "AM";
  const hr12 = hr === 0 ? 12 : hr > 12 ? hr - 12 : hr;
  return `${hr12}:${m} ${ampm}`;
}

function getDaysBetween(start: string, end: string) {
  const s = new Date(start + "T00:00:00");
  const e = new Date(end + "T00:00:00");
  const diff = Math.ceil((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return diff;
}

function getWorkingDays(sessions: Session[]) {
  const days = [...new Set(sessions.filter((s) => s.status === "active").map((s) => s.day))];
  const dayOrder = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  days.sort((a, b) => dayOrder.indexOf(a) - dayOrder.indexOf(b));
  const shortMap: Record<string, string> = {
    Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu",
    Friday: "Fri", Saturday: "Sat", Sunday: "Sun",
  };
  return days.map((d) => shortMap[d] || d);
}

function mapScheduleLeave(leave: ScheduleLeave): LeaveRequest {
  return {
    id: leave.id,
    startDate: leave.startDate,
    endDate: leave.endDate,
    leaveType: leave.leaveType,
    reason: leave.reason,
    status: leave.status,
    appliedOn: leave.appliedOn,
    reviewedBy: leave.reviewedBy || undefined,
    reviewedOn: leave.reviewedOn || undefined,
    notes: leave.notes || undefined,
  };
}

/**
 * The sessions as the server would store them, for comparison.
 *
 * Ids are dropped: a session added here carries a client-side `ses-<timestamp>`
 * id that the server never sees, so comparing ids would report a change the
 * moment a session was re-added identically. Order is dropped too — the
 * calendar re-sorts on every edit.
 */
function toComparableSessions(sessions: Session[]): string {
  return JSON.stringify(
    sessions
      .map((session) =>
        [
          session.day,
          session.startTime,
          session.endTime,
          session.type,
          session.slotDuration,
          session.maxPatientsPerSlot,
          session.status,
        ].join("|"),
      )
      .sort(),
  );
}

export function DoctorMySchedulePage() {
  const { activeBranch, activeTab, isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { user, permissionSlugs, permissionsLoading } = useAuth();

  const [doctorSchedule, setDoctorSchedule] = useState<any | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  /** The saved schedule this page writes back to, and the sessions as last saved. */
  const [scheduleRecord, setScheduleRecord] = useState<{
    id: string;
    departmentId: string;
    branchId: string;
  } | null>(null);
  const [savedSessions, setSavedSessions] = useState<Session[]>([]);
  /**
   * The current user's own row in the schedule doctor picker, loaded only when
   * they have no schedule yet — it carries the department a first save needs.
   * Absent means this user cannot hold a schedule at all, and the save actions
   * stay hidden rather than offering a write the server would refuse.
   */
  const [doctorMeta, setDoctorMeta] = useState<ScheduleDoctorMeta | null>(null);
  const [saving, setSaving] = useState(false);
  // Derive innerTab from activeTab.id (sidebar tab controls which view)
  const innerTab = activeTab?.id === "leaves" ? "leaves" : "schedule";
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [table, setTable] = useState<Table<LeaveRequest> | null>(null);
  const [quickViewLeave, setQuickViewLeave] = useState<LeaveRequest | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    const doctorId = user?.id;
    if (!doctorId) {
      return;
    }

    schedulesService
      .getSchedules(
        { doctorId, archived: false },
        { page: 1, pageSize: 1 },
        { field: "createdAt", direction: "DESC" },
      )
      .then(async (response) => {
        if (!mounted) return;
        const schedule = response.data[0] ?? null;
        setDoctorSchedule(
          schedule
            ? {
                doctorId: schedule.doctor.id,
                doctorName: schedule.doctor.fullName,
                avatar: schedule.doctor.avatar,
                color: "var(--brand-primary)",
                department: schedule.department.name,
                specialization: schedule.doctor.specialization ?? "",
                sessions: schedule.sessions,
              }
            : null,
        );
        const loadedSessions = (schedule?.sessions ?? []) as Session[];
        setSessions(loadedSessions);
        setSavedSessions(loadedSessions);
        setScheduleRecord(
          schedule
            ? {
                id: schedule.id,
                departmentId: schedule.department.id,
                branchId: schedule.branch.id,
              }
            : null,
        );

        if (schedule) {
          setDoctorMeta(null);
          return;
        }

        // No schedule yet, so a save has to create one — and that needs the
        // department this user belongs to. The picker is also the authority on
        // whether they may hold a schedule at all: a user it does not list is
        // not a doctor, and no save is offered.
        try {
          const doctors = await schedulesService.getScheduleDoctors(
            activeBranch?.id,
          );
          if (!mounted) return;
          setDoctorMeta(doctors.find((doctor) => doctor.id === doctorId) ?? null);
        } catch {
          if (!mounted) return;
          setDoctorMeta(null);
        }
      })
      .catch((error) => {
        if (!mounted) return;
        setDoctorSchedule(null);
        setSessions([]);
        setSavedSessions([]);
        setScheduleRecord(null);
        setDoctorMeta(null);
        toast.error(
          error instanceof Error ? error.message : "Failed to load schedule",
        );
      });

    schedulesService
      .getScheduleLeaves({ doctorId })
      .then((items) => {
        if (!mounted) return;
        setLeaves(items.map(mapScheduleLeave));
      })
      .catch((error) => {
        if (!mounted) return;
        setLeaves([]);
        // The server's own message, not a generic line: this load has failed for
        // reasons the user can act on (no permission, a rejected filter), and the
        // generic wording hid every one of them behind the same sentence.
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load leave requests",
        );
      });

    return () => {
      mounted = false;
    };
  }, [activeBranch?.id, user?.id]);

  const canUpdateSchedule =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:schedule:update");
  const canCreateSchedule =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:schedule:create");
  // A first save creates; every later one updates. Either way the branch is the
  // schedule's own — the top-bar branch only decides where a *new* one lands.
  const saveTarget = useMemo(() => {
    if (scheduleRecord) {
      return canUpdateSchedule
        ? {
            scheduleId: scheduleRecord.id,
            departmentId: scheduleRecord.departmentId,
            branchId: scheduleRecord.branchId,
          }
        : null;
    }

    if (!canCreateSchedule || !doctorMeta?.departmentId) {
      return null;
    }

    return {
      scheduleId: null,
      departmentId: doctorMeta.departmentId,
      branchId: activeBranch?.id ?? doctorMeta.branchId ?? "",
    };
  }, [activeBranch?.id, canCreateSchedule, canUpdateSchedule, doctorMeta, scheduleRecord]);

  const hasUnsavedSessions =
    toComparableSessions(sessions) !== toComparableSessions(savedSessions);

  const handleResetSessions = () => {
    setSessions(savedSessions);
  };

  const handleSaveSessions = async () => {
    if (!saveTarget || !user?.id) {
      return;
    }

    const parsed = scheduleFormSchema.safeParse({
      doctorId: user.id,
      departmentId: saveTarget.departmentId,
      branchId: saveTarget.branchId,
      sessions,
    });

    if (!parsed.success) {
      const [first, ...rest] = collectScheduleIssueMessages(
        parsed.error.issues,
        sessions,
      );
      toast.error(first ?? "Please review the schedule before saving", {
        description: rest.length > 0 ? rest.join("\n") : undefined,
      });
      return;
    }

    try {
      setSaving(true);
      const payload = toSchedulePayload(parsed.data);
      const saved = saveTarget.scheduleId
        ? await schedulesService.updateSchedule(saveTarget.scheduleId, payload)
        : await schedulesService.createSchedule(payload);

      const nextSessions = (saved.sessions ?? []) as Session[];
      setSessions(nextSessions);
      setSavedSessions(nextSessions);
      setScheduleRecord({
        id: saved.id,
        departmentId: saved.department.id,
        branchId: saved.branch.id,
      });
      setDoctorSchedule({
        doctorId: saved.doctor.id,
        doctorName: saved.doctor.fullName,
        avatar: saved.doctor.avatar,
        color: "var(--brand-primary)",
        department: saved.department.name,
        specialization: saved.doctor.specialization ?? "",
        sessions: saved.sessions,
      });
      toast.success("Schedule saved");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save schedule",
      );
    } finally {
      setSaving(false);
    }
  };

  // Stats
  const activeSessions = sessions.filter((s) => s.status === "active");
  const totalBookableSlots = getTotalBookableSlots(sessions);
  const totalCapacity = getTotalCapacity(sessions);
  const workingDays = getWorkingDays(sessions);
  const sessionTypes = [...new Set(sessions.map((s) => s.type))];

  // Leave stats
  const pendingLeaves = leaves.filter((l) => l.status === "Pending").length;
  const approvedLeaves = leaves.filter((l) => l.status === "Approved").length;
  const upcomingLeaves = leaves.filter(
    (l) => l.status === "Approved" && new Date(l.startDate + "T00:00:00") >= new Date()
  ).length;

  // Filtered leaves
  const filteredLeaves = useMemo(() => {
    return leaves.filter((leave) => {
      const matchesSearch =
        searchQuery === "" ||
        leave.reason.toLowerCase().includes(searchQuery.toLowerCase()) ||
        leave.leaveType.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus = statusFilter === "all" || leave.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [leaves, searchQuery, statusFilter]);

  const handleDeleteLeave = (id: string) => {
    schedulesService
      .cancelScheduleLeave(id)
      .then(() => {
        setLeaves((prev) => prev.filter((l) => l.id !== id));
        toast.success("Leave cancelled");
      })
      .catch((error) => {
        const message =
          error instanceof Error ? error.message : "Failed to cancel leave";
        toast.error(message);
      });
  };

  const handleQuickView = (leave: LeaveRequest) => {
    setQuickViewLeave(leave);
    setIsQuickViewOpen(true);
  };

  // Leave DataTable columns
  const leaveColumns: ColumnDef<LeaveRequest>[] = useMemo(
    () => [
      {
        accessorKey: "startDate",
        header: "Date Range",
        cell: ({ row }) => {
          const days = getDaysBetween(row.original.startDate, row.original.endDate);
          return (
            <div>
              <p className="text-sm text-gray-900 dark:text-white whitespace-nowrap">
                {formatDate(row.original.startDate)}
                {row.original.startDate !== row.original.endDate && (
                  <> — {formatDate(row.original.endDate)}</>
                )}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-500">
                {days} {days === 1 ? "day" : "days"}
              </p>
            </div>
          );
        },
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "leaveType",
        header: "Type",
        cell: ({ row }) => (
          <Badge className={`text-[0.625rem] px-1.5 py-0 ${LEAVE_TYPE_COLORS[row.original.leaveType] || ""}`}>
            {row.original.leaveType}
          </Badge>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "reason",
        header: "Reason",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300 line-clamp-1 max-w-[250px] whitespace-nowrap overflow-hidden text-ellipsis">
            {row.original.reason}
          </span>
        ),
        enableSorting: false,
        enableHiding: true,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const StatusIcon = STATUS_ICONS[row.original.status];
          return (
            <div className="flex items-center gap-1.5">
              <StatusIcon className="w-3.5 h-3.5" />
              <Badge className={`text-[0.625rem] px-1.5 py-0 ${statusToneBadge(resolveStatusTone(row.original.status, LEAVE_STATUS_TONES))}`}>
                {row.original.status}
              </Badge>
            </div>
          );
        },
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "appliedOn",
        header: "Applied On",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400 whitespace-nowrap">
            {formatDate(row.original.appliedOn)}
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
            <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
              <DropdownMenuItem
                onClick={(e) => { e.stopPropagation(); handleQuickView(row.original); }}
                className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
              >
                <Eye className="w-4 h-4 mr-2" />
                Quick View
              </DropdownMenuItem>
              {row.original.status === "Pending" && (
                <>
                  <DropdownMenuItem
                    onClick={(e) => { e.stopPropagation(); navigateTo(`/tenant-dashboard/my-schedule/leaves/${row.original.id}/edit`); }}
                    className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                  >
                    <Edit className="w-4 h-4 mr-2" />
                    Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={(e) => { e.stopPropagation(); handleDeleteLeave(row.original.id); }}
                    className="text-red-500 hover:bg-red-50 dark:hover:bg-zinc-900 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4 mr-2" />
                    Cancel Leave
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    []
  );

  return (
    <>
      <PageHeader
        title={activeTab?.label || "My Schedule"}
        breadcrumbs={[
          { label: "My Schedule" },
          { label: activeTab?.label || "Weekly Schedule" },
        ]}
        actions={
          innerTab === "leaves"
            ? [
                {
                  label: "Apply Leave",
                  icon: Plus,
                  onClick: () => navigateTo("/tenant-dashboard/my-schedule/leaves/apply"),
                  variant: "primary",
                },
              ]
            : saveTarget
              ? [
                  {
                    label: "Reset",
                    icon: RotateCcw,
                    onClick: handleResetSessions,
                    variant: "outline",
                    disabled: saving || !hasUnsavedSessions,
                  },
                  {
                    label: saving ? "Saving Changes" : "Save Changes",
                    icon: saving ? Loader2 : Check,
                    onClick: () => void handleSaveSessions(),
                    variant: "primary",
                    disabled: saving || !hasUnsavedSessions,
                  },
                ]
              : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* Doctor Info Card */}
        {doctorSchedule && (
          <Card className="p-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="flex items-center gap-3 flex-1">
                <Avatar className="w-12 h-12">
                  <AvatarFallback
                    className="text-white text-sm"
                    style={{ backgroundColor: doctorSchedule.color }}
                  >
                    {doctorSchedule.avatar}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {doctorSchedule.doctorName}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-500">
                    {doctorSchedule.department} &middot; {doctorSchedule.specialization}
                  </p>
                </div>
              </div>

              {/* Mini Stats */}
              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-50 dark:bg-zinc-900 rounded-lg border border-gray-100 dark:border-zinc-800">
                  <CalendarDays className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500">Working Days</p>
                    <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                      {workingDays.join(", ")}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-50 dark:bg-zinc-900 rounded-lg border border-gray-100 dark:border-zinc-800">
                  <Clock className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500">Sessions</p>
                    <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                      {activeSessions.length} active
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-50 dark:bg-zinc-900 rounded-lg border border-gray-100 dark:border-zinc-800">
                  <Timer className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500">Weekly Slots</p>
                    <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                      {totalBookableSlots} slots
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-50 dark:bg-zinc-900 rounded-lg border border-gray-100 dark:border-zinc-800">
                  <Stethoscope className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500">Capacity</p>
                    <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                      {totalCapacity} pts/week
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* Inner Tab Switcher */}
        <div className="flex items-center gap-0 border-b border-gray-200 dark:border-zinc-800">
          <button
            onClick={() => navigateTo("/tenant-dashboard/my-schedule/weekly")}
            className={`px-4 py-2 text-sm transition-colors relative ${
              innerTab === "schedule"
                ? "text-gray-900 dark:text-white"
                : "text-gray-500 dark:text-zinc-500 hover:text-gray-900 dark:hover:text-white"
            }`}
            style={innerTab === "schedule" ? { fontWeight: 600 } : undefined}
          >
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4" />
              Weekly Schedule
            </div>
            {innerTab === "schedule" && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5" style={{ backgroundColor: "var(--brand-primary)" }} />
            )}
          </button>
          <button
            onClick={() => navigateTo("/tenant-dashboard/my-schedule/leaves")}
            className={`px-4 py-2 text-sm transition-colors relative ${
              innerTab === "leaves"
                ? "text-gray-900 dark:text-white"
                : "text-gray-500 dark:text-zinc-500 hover:text-gray-900 dark:hover:text-white"
            }`}
            style={innerTab === "leaves" ? { fontWeight: 600 } : undefined}
          >
            <div className="flex items-center gap-2">
              <CalendarOff className="w-4 h-4" />
              Leaves & Time Off
              {pendingLeaves > 0 && (
                <span className="text-[0.625rem] px-1.5 py-0 rounded-full bg-amber-500/10 text-amber-600 border border-amber-500/20">
                  {pendingLeaves}
                </span>
              )}
            </div>
            {innerTab === "leaves" && (
              <div className="absolute bottom-0 left-0 right-0 h-0.5" style={{ backgroundColor: "var(--brand-primary)" }} />
            )}
          </button>
        </div>

        {/* ─── Schedule Tab ─── */}
        {innerTab === "schedule" && (
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
            {/* Session Types Legend */}
            <div className="px-4 md:px-6 py-3 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 dark:text-zinc-500">Session Types:</span>
                {sessionTypes.map((type) => (
                  <Badge key={type} className={`text-[0.625rem] px-1.5 py-0 ${getScheduleCategoryBadgeClass(type)}`}>
                    {type}
                  </Badge>
                ))}
              </div>
              <span className="text-xs text-gray-400 dark:text-zinc-600">
                Click on any time slot to add a new session. Click a session to edit.
              </span>
            </div>

            {/* Weekly Calendar */}
            <div className="px-4 md:px-6 py-4">
              <WeeklyScheduleCalendar
                sessions={sessions}
                onSessionsChange={setSessions}
              />
            </div>
          </div>
        )}

        {/* ─── Leaves Tab ─── */}
        {innerTab === "leaves" && (
          <>
            {/* Leave Stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Card className="p-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                    <AlertCircle className="w-4 h-4 text-amber-500" />
                  </div>
                  <div>
                    <p className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{pendingLeaves}</p>
                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">Pending</p>
                  </div>
                </div>
              </Card>
              <Card className="p-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center">
                    <CheckCircle2 className="w-4 h-4 text-green-500" />
                  </div>
                  <div>
                    <p className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{approvedLeaves}</p>
                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">Approved</p>
                  </div>
                </div>
              </Card>
              <Card className="p-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                    <CalendarDays className="w-4 h-4 text-[var(--brand-primary)]" />
                  </div>
                  <div>
                    <p className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{upcomingLeaves}</p>
                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">Upcoming</p>
                  </div>
                </div>
              </Card>
              <Card className="p-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center">
                    <CalendarOff className="w-4 h-4 text-gray-500 dark:text-zinc-500" />
                  </div>
                  <div>
                    <p className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{leaves.length}</p>
                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">Total Leaves</p>
                  </div>
                </div>
              </Card>
            </div>

            {/* Filter Bar */}
            <Card className="p-4">
              <div className="flex flex-col md:flex-row gap-3">
                <div className="flex-1 relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <Input
                    placeholder="Search by reason, leave type..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 h-9 text-sm"
                  />
                </div>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
                    <SelectValue placeholder="All Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="Pending">Pending</SelectItem>
                    <SelectItem value="Approved">Approved</SelectItem>
                    <SelectItem value="Rejected">Rejected</SelectItem>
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

            {/* Leaves DataTable */}
            <DataTable
              columns={leaveColumns}
              data={filteredLeaves}
              onTableReady={(t) => setTable(t)}
              onRowClick={(leave) => handleQuickView(leave)}
              mobileCard={(leave) => (
                <Card className="p-3">
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge className={`text-[0.625rem] px-1.5 py-0 ${LEAVE_TYPE_COLORS[leave.leaveType] || ""}`}>
                          {leave.leaveType}
                        </Badge>
                        <Badge className={`text-[0.625rem] px-1.5 py-0 ${statusToneBadge(resolveStatusTone(leave.status, LEAVE_STATUS_TONES))}`}>
                          {leave.status}
                        </Badge>
                      </div>
                      <p className="text-sm text-gray-900 dark:text-white">
                        {formatDate(leave.startDate)}
                        {leave.startDate !== leave.endDate && <> — {formatDate(leave.endDate)}</>}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mt-0.5 line-clamp-1">{leave.reason}</p>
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
                          onClick={(e) => { e.stopPropagation(); handleQuickView(leave); }}
                        >
                          <Eye className="w-4 h-4 mr-2" />
                          Quick View
                        </DropdownMenuItem>
                        {leave.status === "Pending" && (
                          <>
                            <DropdownMenuItem
                              onClick={(e) => { e.stopPropagation(); navigateTo(`/tenant-dashboard/my-schedule/leaves/${leave.id}/edit`); }}
                            >
                              <Edit className="w-4 h-4 mr-2" />
                              Edit
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={(e) => { e.stopPropagation(); handleDeleteLeave(leave.id); }}
                              className="text-red-500"
                            >
                              <Trash2 className="w-4 h-4 mr-2" />
                              Cancel
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </Card>
              )}
              emptyState={
                <div className="flex flex-col items-center py-16">
                  <CalendarOff className="h-10 w-10 text-gray-300 dark:text-zinc-700 mb-3" />
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1">
                    No leaves found
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-4">
                    {searchQuery || statusFilter !== "all"
                      ? "Try adjusting your filters"
                      : "Your leave requests will appear here"}
                  </p>
                  <Button
                    size="sm"
                    onClick={() => navigateTo("/tenant-dashboard/my-schedule/leaves/apply")}
                    style={{ backgroundColor: "var(--brand-primary)" }}
                    className="text-white"
                  >
                    <Plus className="w-4 h-4 mr-1" />
                    Apply Leave
                  </Button>
                </div>
              }
            />
          </>
        )}
      </div>

      {/* Quick View Sheet for Leave */}
      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
          {quickViewLeave && (() => {
            const leave = quickViewLeave;
            const days = getDaysBetween(leave.startDate, leave.endDate);
            const StatusIcon = STATUS_ICONS[leave.status];
            return (
              <>
                <SheetHeader variant="brand">
                  <div className="flex items-center justify-between">
                    <div>
                      <SheetTitle>
                        Leave Details
                      </SheetTitle>
                      <p className="text-xs text-white/80 mt-0.5">
                        Applied on {formatDate(leave.appliedOn)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusIcon className="w-4 h-4 text-white/90" />
                      <Badge className={`text-xs px-2 py-0.5 ${statusToneBadge(resolveStatusTone(leave.status, LEAVE_STATUS_TONES))} ${SHEET_BRAND_HEADER_CHIP_CLASS}`}>
                        {leave.status}
                      </Badge>
                    </div>
                  </div>
                </SheetHeader>

                <div className="px-4 py-4 space-y-5 flex-1 overflow-y-auto">
                  {/* Date Range */}
                  <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-4 border border-gray-100 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <CalendarDays className="w-4 h-4 text-gray-400 dark:text-zinc-500" />
                      <span className="text-xs text-gray-500 dark:text-zinc-500">Date Range</span>
                    </div>
                    <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                      {formatDate(leave.startDate)}
                      {leave.startDate !== leave.endDate && <> — {formatDate(leave.endDate)}</>}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                      {days} {days === 1 ? "day" : "days"}
                    </p>
                  </div>

                  {/* Leave Type */}
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Leave Type</p>
                    <Badge className={`text-xs px-2 py-0.5 ${LEAVE_TYPE_COLORS[leave.leaveType] || ""}`}>
                      {leave.leaveType}
                    </Badge>
                  </div>

                  {/* Reason */}
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Reason</p>
                    <p className="text-sm text-gray-900 dark:text-white leading-relaxed">
                      {leave.reason}
                    </p>
                  </div>

                  {/* Review Info */}
                  {leave.reviewedBy && (
                    <div className="border-t border-gray-200 dark:border-zinc-800 pt-4">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-2">Review Details</p>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-gray-500 dark:text-zinc-500">Reviewed By</span>
                          <span className="text-sm text-gray-900 dark:text-white">{leave.reviewedBy}</span>
                        </div>
                        {leave.reviewedOn && (
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-gray-500 dark:text-zinc-500">Reviewed On</span>
                            <span className="text-sm text-gray-900 dark:text-white">{formatDate(leave.reviewedOn)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Notes */}
                  {leave.notes && (
                    <div className="bg-amber-50 dark:bg-amber-500/5 border border-amber-200 dark:border-amber-500/20 rounded-lg p-3">
                      <p className="text-xs text-amber-600 dark:text-amber-400 mb-1" style={{ fontWeight: 500 }}>Note from Admin</p>
                      <p className="text-sm text-amber-700 dark:text-amber-300">{leave.notes}</p>
                    </div>
                  )}
                </div>

                {/* Footer */}
                {leave.status === "Pending" && (
                  <div className="flex-shrink-0 px-4 py-3 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black flex gap-2">
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        setIsQuickViewOpen(false);
                        navigateTo(`/tenant-dashboard/my-schedule/leaves/${leave.id}/edit`);
                      }}
                    >
                      <Edit className="w-4 h-4 mr-1" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      className="flex-1 text-red-500 border-red-200 dark:border-red-500/20 hover:bg-red-50 dark:hover:bg-red-500/5"
                      onClick={() => {
                        handleDeleteLeave(leave.id);
                        setIsQuickViewOpen(false);
                      }}
                    >
                      <Trash2 className="w-4 h-4 mr-1" />
                      Cancel Leave
                    </Button>
                  </div>
                )}
              </>
            );
          })()}
        </SheetContent>
      </Sheet>
    </>
  );
}






