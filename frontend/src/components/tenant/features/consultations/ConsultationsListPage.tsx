"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useCallback, useEffect, useState, useMemo } from "react";
import {
  Search,
  Stethoscope,
  MoreHorizontal,
  Eye,
  Play,
  CheckCircle,
  XCircle,
  Clock,
  Video,
  UserCheck,
  AlertTriangle,
  Calendar,
  Download,
  Pill,
  FlaskConical,
  Receipt,
  Ban,
  Hash,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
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
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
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
import {
  HeaderDatePicker,
  formatHeaderDateKey,
} from "@/components/tenant/dashboard/components/HeaderDatePicker";

import { ColumnDef, Table } from "@tanstack/react-table";
import type { SortingState } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { QuickViewConsultation } from "@/components/tenant/features/consultations/components/QuickViewConsultation";
import {
  mapAppointmentToConsultation,
  type ConsultationRecord,
} from "@/components/tenant/features/consultations/consultation-records";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  appointmentsService,
} from "@/services/appointments.service";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { resolveAppointmentDropReason } from "@/components/tenant/features/schedule/ScheduleCalendarStatus.helpers";
import { AppointmentDropReasonField } from "@/components/tenant/features/schedule/AppointmentDropReasonField";
import {
  getConsultationActionVisibility,
  hasPermissionSlug,
  isConsultationsColumnServerSortable,
  mapConsultationsSortingToApi,
} from "@/components/tenant/features/consultations/consultations-list.helpers";
import { statusToneBadge } from "@/lib/status-tone";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import {
  resolveStatusTone,
  statusToneGround,
  statusToneText,
  type StatusTone,
} from "@/lib/status-tone";
import { displayRef } from "@/lib/display-ref";

interface Vitals {
  bp: string;
  pulse: number;
  temp: number;
  spo2: number;
  weight: number;
  height: number;
}

type Consultation = ConsultationRecord;

/**
 * The same six states the patient appointment list shows, coloured the same
 * way — Checked-In takes the brand plum on both, which is what the purple it
 * used to use was reaching for.
 */
const statusTones: Record<string, StatusTone> = {
  Completed: "success",
  "In-Progress": "info",
  Waiting: "warning",
  "Checked-In": "brand",
  Cancelled: "danger",
  "No-Show": "neutral",
};

const statusIcons: Record<string, LucideIcon> = {
  Completed: CheckCircle,
  "In-Progress": Play,
  Waiting: Clock,
  "Checked-In": UserCheck,
  Cancelled: XCircle,
  "No-Show": Ban,
};

function consultationStatusConfig(status: string) {
  const tone = resolveStatusTone(status, statusTones);
  return {
    bg: statusToneGround(tone),
    text: statusToneText(tone),
    icon: statusIcons[status] ?? Clock,
  };
}

/**
 * Follow-up deliberately takes the calendar's own follow-up colour rather than a
 * tone: it is the same fact about the same visit, and it should not be one
 * colour on the calendar card and another on this list.
 */
const typeConfig: Record<string, string> = {
  "New Visit": statusToneBadge("brand"),
  "Follow-up":
    "bg-[var(--cal-nature-follow-up)]/10 text-[var(--cal-nature-follow-up-fg)] border-[var(--cal-nature-follow-up-line)]",
  "Walk-in": statusToneBadge("info"),
  Emergency: statusToneBadge("danger"),
};

function mapStatusFilterToApi(status: string) {
  if (status === "Waiting") return "scheduled";
  if (status === "Checked-In") return "checked_in";
  if (status === "In-Progress") return "in_consultation";
  if (status === "Completed") return "completed";
  if (status === "Cancelled") return "cancelled";
  if (status === "No-Show") return "no_show";
  return undefined;
}

export function ConsultationsListPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading, can } = useAuth();

  const [consultations, setConsultations] = useState<Consultation[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [doctorFilter, setDoctorFilter] = useState("all");
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const appointmentDate = useMemo(
    () => formatHeaderDateKey(selectedDate),
    [selectedDate],
  );
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 300);
  const [doctorOptions, setDoctorOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [table, setTable] = useState<Table<Consultation> | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [pageCount, setPageCount] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [quickViewConsultation, setQuickViewConsultation] = useState<Consultation | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [cancellingConsultation, setCancellingConsultation] = useState<Consultation | null>(null);
  const [cancelReasonOption, setCancelReasonOption] = useState("");
  const [cancelReasonOther, setCancelReasonOther] = useState("");
  const [isReloading, setIsReloading] = useState(false);

  useEffect(() => {
    let isActive = true;

    async function loadDoctorOptions() {
      try {
        const response = await appointmentsService.getAppointmentDoctors();
        if (!isActive) {
          return;
        }
        setDoctorOptions(
          response.map((doctor: any) => ({
            id: doctor.id,
            name: doctor.fullName,
          })),
        );
      } catch {
        if (isActive) {
          setDoctorOptions([]);
        }
      }
    }

    void loadDoctorOptions();

    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    setPageIndex(0);
  }, [appointmentDate, debouncedSearchQuery, doctorFilter, statusFilter, typeFilter]);

  const loadConsultations = useCallback(
    async (showFailureToast = true) => {
      try {
        setIsLoading(true);
        const response = await appointmentsService.getConsultationsList(
          {
            appointmentDate,
            search: debouncedSearchQuery.trim() || undefined,
            status: mapStatusFilterToApi(statusFilter),
            doctorId: doctorFilter !== "all" ? doctorFilter : undefined,
            // The list self-scopes a doctor to their own bookings unless told
            // otherwise, which made the "All Doctors" choice above do nothing:
            // a doctor who opened and completed a colleague's consultation from
            // the shared calendar then found this list empty. The filter now
            // drives the query it claims to.
            includeAllDoctors: true,
            consultationType: typeFilter !== "all" ? typeFilter : undefined,
          },
          { page: pageIndex + 1, pageSize },
          mapConsultationsSortingToApi(sorting),
        );

        setConsultations(response.data.map(mapAppointmentToConsultation));
        setTotalRows(response.meta?.totalItems ?? response.data.length);
        setPageCount(Math.max(1, response.meta?.totalPages ?? 1));
      } catch {
        setConsultations([]);
        setTotalRows(0);
        setPageCount(1);
        if (showFailureToast) {
          toast.error("Failed to load consultations");
        }
      } finally {
        setIsLoading(false);
      }
    },
    [
      appointmentDate,
      debouncedSearchQuery,
      doctorFilter,
      pageIndex,
      pageSize,
      sorting,
      statusFilter,
      typeFilter,
    ],
  );

  useEffect(() => {
    void loadConsultations();
  }, [loadConsultations]);

  const doctors = useMemo(() => doctorOptions, [doctorOptions]);
  const departments = useMemo(() => [...new Set(consultations.map((c) => c.department))].sort(), [consultations]);
  const canManageAppointments = useMemo(
    () =>
      !permissionsLoading &&
      hasPermissionSlug(permissionSlugs, "tenant:opd.appointment:booking"),
    [permissionSlugs, permissionsLoading],
  );
  // Mark Complete and Cancel both go through the status endpoint (Booking).
  const canUpdateAppointmentStatus = canManageAppointments;
  // Starting a consultation is the EMR; Quick View and the full record only
  // read it (EMR or View EMR).
  const {
    canOpenConsultationRecord: canStartConsultation,
    canViewConsultationRecord,
  } = useClinicalRecordAccess();
  const canExportConsultations =
    can("opd.appointment", "booking") ||
    can("opd.consultation", ["emr", "view"]);

  const handleQuickView = (consultation: Consultation) => {
    setQuickViewConsultation(consultation);
    setIsQuickViewOpen(true);
  };

  const handleViewFull = (consultationId: string) => {
    setIsQuickViewOpen(false);
    navigateTo(`/opd/consultations/${consultationId}/view`);
  };

  const handleStartConsultation = (consultationId: string) => {
    setIsQuickViewOpen(false);
    navigateTo(`/opd/consultations/${consultationId}/start`);
  };

  const handleExportConsultations = async () => {
    try {
      await appointmentsService.downloadConsultationsExport(
        {
          appointmentDate,
          search: debouncedSearchQuery.trim() || undefined,
          status: mapStatusFilterToApi(statusFilter),
          doctorId: doctorFilter !== "all" ? doctorFilter : undefined,
          // Matches the on-screen list — an export that quietly covered fewer
          // rows than the table above it would be worse than no export.
          includeAllDoctors: true,
          consultationType: typeFilter !== "all" ? typeFilter : undefined,
        },
        mapConsultationsSortingToApi(sorting),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to export consultations",
      );
    }
  };

  const handleCancel = (consultation: Consultation) => {
    setCancellingConsultation(consultation);
    setCancelReasonOption("");
    setCancelReasonOther("");
    setIsCancelDialogOpen(true);
  };

  const closeCancelDialog = () => {
    setIsCancelDialogOpen(false);
    setCancellingConsultation(null);
    setCancelReasonOption("");
    setCancelReasonOther("");
  };

  // The API refuses a cancel without a reason. This used to send `{ status }`
  // alone and turn the resulting 400 into a generic "Failed to cancel".
  const cancelReason = resolveAppointmentDropReason(
    cancelReasonOption,
    cancelReasonOther,
  );

  const confirmCancel = async () => {
    if (!cancellingConsultation) {
      closeCancelDialog();
      return;
    }
    if (!cancelReason) {
      toast.error("Please give a reason for cancelling.");
      return;
    }
    try {
      await appointmentsService.updateAppointmentStatus(cancellingConsultation.id, {
        status: "cancelled",
        cancellationReason: cancelReason,
      });
      // Re-read rather than guess: cancelling does not refund anything by
      // itself, so the row must show what the invoice now says.
      void loadConsultations(false);
      toast.success(`Consultation ${cancellingConsultation.displayId} cancelled`);
    } catch (error) {
      // Say what the server said. A bare "Failed to cancel" is what kept the
      // missing-reason 400 invisible on this screen.
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : "Failed to cancel consultation",
      );
      return;
    }
    closeCancelDialog();
  };

  const handleMarkComplete = async (consultation: Consultation) => {
    try {
      await appointmentsService.updateAppointmentStatus(consultation.id, {
        status: "completed",
      });
      // Completing a visit does not collect its fee; re-read the invoice.
      void loadConsultations(false);
      toast.success(`Consultation ${consultation.displayId} marked as completed`);
    } catch {
      toast.error("Failed to update consultation status");
    }
  };

  const filteredConsultations = useMemo(() => consultations, [consultations]);

  // Stats
  const stats = {
    total: consultations.length,
    waiting: consultations.filter((c) => c.status === "Waiting" || c.status === "Checked-In").length,
    inProgress: consultations.filter((c) => c.status === "In-Progress").length,
    completed: consultations.filter((c) => c.status === "Completed").length,
  };
  const shouldShowConsultationShimmer = isLoading && consultations.length === 0;

  const columns: ColumnDef<Consultation, any>[] = [
      {
        accessorKey: "tokenNo",
        header: "Token",
        enableSorting: isConsultationsColumnServerSortable("tokenNo"),
        cell: ({ row }) => (
          <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>
            {row.original.tokenNo}
          </span>
        ),
      },
      {
        accessorKey: "patientName",
        header: "Patient",
        enableSorting: isConsultationsColumnServerSortable("patientName"),
        cell: ({ row }) => {
          const c = row.original;
          const initials = c.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
          return (
            <div className="flex items-center gap-2.5">
              <Avatar className="h-8 w-8 shrink-0">
                <AvatarFallback
                  className="text-white text-[0.625rem]"
                  style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
                >
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <div className="text-sm text-gray-900 dark:text-white whitespace-nowrap" style={{ fontWeight: 500 }}>
                  {c.patientName}
                </div>
                <div className="text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">
                  {c.patientCode} &middot; {c.patientAge}y / {c.patientGender.charAt(0)}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "doctorName",
        header: "Doctor",
        enableSorting: isConsultationsColumnServerSortable("doctorName"),
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div className="min-w-0">
              <div className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap" style={{ fontWeight: 500 }}>
                {c.doctorName}
              </div>
              <div className="text-xs text-gray-400 dark:text-zinc-500 whitespace-nowrap">{c.department}</div>
            </div>
          );
        },
      },
      {
        accessorKey: "type",
        header: "Type",
        enableSorting: isConsultationsColumnServerSortable("type"),
        cell: ({ row }) => {
          const t = row.original.type;
          const cls = typeConfig[t] || typeConfig["New Visit"];
          return (
            <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${cls}`}>
              {t}
            </Badge>
          );
        },
      },
      {
        accessorKey: "mode",
        header: "Mode",
        enableSorting: isConsultationsColumnServerSortable("mode"),
        cell: ({ row }) => (
          <div className="flex items-center gap-1 text-xs text-gray-600 dark:text-zinc-400 whitespace-nowrap">
            {row.original.mode === "Video" ? (
              <Video className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
            ) : (
              <UserCheck className="w-3.5 h-3.5 text-gray-400" />
            )}
            {row.original.mode}
          </div>
        ),
      },
      {
        accessorKey: "startTime",
        header: "Time",
        enableSorting: isConsultationsColumnServerSortable("startTime"),
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div className="whitespace-nowrap">
              <span className="text-sm text-gray-700 dark:text-zinc-300">
                {c.startTime || "—"}
              </span>
              {c.duration && (
                <span className="text-xs text-gray-400 dark:text-zinc-500 ml-1">
                  ({c.duration})
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "status",
        header: "Status",
        enableSorting: isConsultationsColumnServerSortable("status"),
        cell: ({ row }) => {
          const s = row.original.status;
          const sc = consultationStatusConfig(s);
          const Icon = sc.icon;
          return (
            <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${sc.bg} ${sc.text}`}>
              <Icon className="w-3 h-3 mr-0.5" />
              {s}
            </Badge>
          );
        },
      },
      {
        accessorKey: "fee",
        header: "Fee",
        enableSorting: isConsultationsColumnServerSortable("fee"),
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div className="whitespace-nowrap">
              <span className="text-sm text-gray-700 dark:text-zinc-300">
                {"\u20B9"}{c.fee.toLocaleString("en-IN")}
              </span>
              <div>
                <Badge
                  variant="outline"
                  className={`text-[0.5625rem] px-1 py-0 ${
                    c.paymentStatus === "Paid"
                      ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                      : c.paymentStatus === "Refunded" ||
                          c.paymentStatus === "No invoice"
                      ? "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700"
                      : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                  }`}
                >
                  {c.paymentStatus}
                </Badge>
              </div>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => {
          const c = row.original;
          const actionVisibility = getConsultationActionVisibility({
            status: c.status,
            canManageAppointments: canUpdateAppointmentStatus,
            canRescheduleAppointments: canUpdateAppointmentStatus,
          });
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-gray-400 dark:text-zinc-500"
                  onClick={(e) => e.stopPropagation()}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
                {canViewConsultationRecord && (
                  <>
                    <DropdownMenuItem
                      className="text-sm text-gray-700 dark:text-zinc-300 cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleQuickView(c);
                      }}
                    >
                      <Eye className="w-4 h-4 mr-2" />
                      Quick View
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-sm text-gray-700 dark:text-zinc-300 cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleViewFull(c.id);
                      }}
                    >
                      <Eye className="w-4 h-4 mr-2" />
                      View Full Record
                    </DropdownMenuItem>
                  </>
                )}
                {canStartConsultation &&
                  actionVisibility.canStartConsultation && (
                  <DropdownMenuItem
                    className="text-sm text-gray-700 dark:text-zinc-300 cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleStartConsultation(c.id);
                    }}
                  >
                    <Stethoscope className="w-4 h-4 mr-2" />
                    Start Consultation
                  </DropdownMenuItem>
                )}
                {actionVisibility.canMarkComplete && (
                  <DropdownMenuItem
                    className="text-sm text-gray-700 dark:text-zinc-300 cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMarkComplete(c);
                    }}
                  >
                    <CheckCircle className="w-4 h-4 mr-2" />
                    Mark Complete
                  </DropdownMenuItem>
                )}
                {actionVisibility.canCancel && (
                  <DropdownMenuItem
                    className="text-sm text-red-600 dark:text-red-400 cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCancel(c);
                    }}
                  >
                    <XCircle className="w-4 h-4 mr-2" />
                    Cancel
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ];

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        {/* Search */}
        <div className="flex-1 relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search consultations..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>

        {/* Status Filter */}
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Waiting">Waiting</SelectItem>
            <SelectItem value="Checked-In">Checked-In</SelectItem>
            <SelectItem value="In-Progress">In-Progress</SelectItem>
            <SelectItem value="Completed">Completed</SelectItem>
            <SelectItem value="Cancelled">Cancelled</SelectItem>
            <SelectItem value="No-Show">No-Show</SelectItem>
          </SelectContent>
        </Select>

        {/* Type Filter */}
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="All Types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="New Visit">New Visit</SelectItem>
            <SelectItem value="Follow-up">Follow-up</SelectItem>
            <SelectItem value="Walk-in">Walk-in</SelectItem>
            <SelectItem value="Emergency">Emergency</SelectItem>
          </SelectContent>
        </Select>

        {/* Doctor Filter */}
        <Select value={doctorFilter} onValueChange={setDoctorFilter}>
          <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
            <SelectValue placeholder="Doctor" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Doctors</SelectItem>
            {doctors.map((doctor) => (
              <SelectItem key={doctor.id} value={doctor.id}>{doctor.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Consultations"
        breadcrumbs={[
          { label: "OPD", onClick: () => navigateTo("/opd/dashboard") },
          { label: "Consultations", onClick: () => navigateTo("/opd/consultations") },
          { label: "All Consultations" },
        ]}
        actions={(
          <div className="flex flex-wrap items-center justify-end gap-3">
            <HeaderDatePicker
              date={selectedDate}
              onChange={setSelectedDate}
            />
            {canExportConsultations ? (
              <Button
                variant="outline"
                size="sm"
                className="flex items-center justify-center uppercase text-xs"
                onClick={handleExportConsultations}
              >
                <Download className="w-3.5 h-3.5" />
                <span className="leading-none">Export</span>
              </Button>
            ) : null}
          </div>
        )}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={async () => {
          setIsReloading(true);
          try {
            await loadConsultations();
          } finally {
            setIsReloading(false);
          }
        }}
        isReloading={isReloading}
        description={`${filteredConsultations.length} consultation${filteredConsultations.length !== 1 ? "s" : ""} found`}
      />

      {shouldShowConsultationShimmer ? (
        <ConsultationsListShimmer />
      ) : (
        <>
          {/* Today's Stats */}
          <div className="px-4 pt-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <StatCard label="Total" value={stats.total} icon={Calendar} color="text-gray-600 dark:text-zinc-300" bg="bg-gray-50 dark:bg-zinc-900" />
              <StatCard label="Waiting" value={stats.waiting} icon={Clock} color="text-amber-600 dark:text-amber-400" bg="bg-amber-50 dark:bg-amber-900/10" />
              <StatCard label="In-Progress" value={stats.inProgress} icon={Play} color="text-blue-600 dark:text-blue-400" bg="bg-blue-50 dark:bg-blue-900/10" />
              <StatCard label="Completed" value={stats.completed} icon={CheckCircle} color="text-green-600 dark:text-green-400" bg="bg-green-50 dark:bg-green-900/10" />
            </div>
          </div>

          <div className="p-4">
            <DataTable
              columns={columns}
              data={filteredConsultations}
              onTableReady={setTable}
              onRowClick={canViewConsultationRecord ? handleQuickView : undefined}
              getRowId={(row) => row.id}
              manualPagination
              manualSorting
              pageIndex={pageIndex}
              pageSize={pageSize}
              pageCount={pageCount}
              totalRows={totalRows}
              onPageChange={setPageIndex}
              onPageSizeChange={setPageSize}
              onSortingChange={setSorting}
              loading={isLoading}
              loadingText="Loading consultations..."
              mobileCard={(consultation) => {
            const c = consultation;
            const initials = c.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
            const sc = consultationStatusConfig(c.status);
            const Icon = sc.icon;
            const tCls = typeConfig[c.type] || typeConfig["New Visit"];
            return (
              <div className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <Avatar className="h-9 w-9">
                      <AvatarFallback
                        className="text-white text-[0.625rem]"
                        style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
                      >
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                        {c.patientName}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-zinc-400">
                        {c.tokenNo} &middot; {c.patientAge}y / {c.patientGender.charAt(0)}
                      </div>
                    </div>
                  </div>
                  <Badge variant="outline" className={`text-[0.5625rem] px-1.5 py-0 ${sc.bg} ${sc.text}`}>
                    <Icon className="w-2.5 h-2.5 mr-0.5" />
                    {c.status}
                  </Badge>
                </div>
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  <span className="text-[0.6875rem] text-gray-600 dark:text-zinc-400">{c.doctorName}</span>
                  <span className="text-gray-300 dark:text-zinc-600">&middot;</span>
                  <Badge variant="outline" className={`text-[0.5625rem] px-1 py-0 ${tCls}`}>{c.type}</Badge>
                  <span className="text-gray-300 dark:text-zinc-600">&middot;</span>
                  <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {c.startTime || "Not started"}
                  </span>
                </div>
                <div className="mt-1.5 text-[0.6875rem] text-gray-400 dark:text-zinc-500 truncate">
                  {c.chiefComplaint}
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <div className="flex items-center gap-3 text-[0.6875rem] text-gray-500">
                    {c.prescriptions > 0 && (
                      <span className="flex items-center gap-0.5"><Pill className="w-3 h-3" />{c.prescriptions}</span>
                    )}
                    {c.labOrders > 0 && (
                      <span className="flex items-center gap-0.5"><FlaskConical className="w-3 h-3" />{c.labOrders}</span>
                    )}
                  </div>
                  <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>
                    {"\u20B9"}{c.fee.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            );
              }}
            />
          </div>
        </>
      )}

      {/* Quick View */}
      <QuickViewConsultation
        consultation={quickViewConsultation}
        open={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onViewFull={handleViewFull}
        onStartConsultation={
          canStartConsultation ? handleStartConsultation : undefined
        }
      />

      {/* Cancel Confirmation Dialog */}
      <Dialog
        open={isCancelDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeCancelDialog();
        }}
      >
        <DialogContent className="bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-white" />
              Cancel Consultation
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to cancel consultation{" "}
              <span style={{ fontWeight: 600 }}>{displayRef(cancellingConsultation?.displayId, cancellingConsultation?.id)}</span> for{" "}
              <span style={{ fontWeight: 600 }}>{cancellingConsultation?.patientName}</span>?
              This action cannot be undone, and the reason is kept on the appointment.
            </DialogDescription>
          </DialogHeader>
          <AppointmentDropReasonField
            idPrefix="consultations-cancel"
            status="Cancelled"
            option={cancelReasonOption}
            other={cancelReasonOther}
            onOptionChange={setCancelReasonOption}
            onOtherChange={setCancelReasonOther}
          />
          <DialogFooter>
            <Button
              variant="outline"
              onClick={closeCancelDialog}
              className="border-gray-200 dark:border-zinc-700"
            >
              Keep Active
            </Button>
            <Button
              variant="destructive"
              onClick={confirmCancel}
              disabled={!cancelReason}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <XCircle className="w-4 h-4 mr-1.5" />
              Cancel Consultation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function StatCard({ label, value, icon: Icon, color, bg }: { label: string; value: number; icon: any; color: string; bg: string }) {
  return (
    <div className={`flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-zinc-800 ${bg}`}>
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center ${bg}`}>
        <Icon className={`w-4.5 h-4.5 ${color}`} />
      </div>
      <div>
        <p className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{value}</p>
        <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{label}</p>
      </div>
    </div>
  );
}

function ConsultationsListShimmer() {
  return (
    <div className="px-4 pb-4 pt-4 space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={`consultations-kpi-shimmer-${idx}`}
            className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-3 space-y-2"
          >
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-6 w-12" />
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={`consultations-row-shimmer-${idx}`} className="grid grid-cols-5 gap-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}







