"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Clock,
  Edit,
  Eye,
  FileText,
  MoreHorizontal,
  Search,
  Stethoscope,
  UserCheck,
  Video,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import { useAuth } from "@/contexts/AuthContext";
import {
  QuickViewConsultation,
} from "@/components/tenant/features/consultations/components/QuickViewConsultation";
import {
  mapAppointmentToConsultation,
  type ConsultationRecord,
} from "@/components/tenant/features/consultations/consultation-records.helpers";
import { displayOptionalText } from "@/lib/display-value";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import {
  appointmentsService,
  type AppointmentConsultationListItem,
} from "@/services/appointments.service";
import { getPatientById, type PatientDetail } from "@/services/patients.service";
import {
  buildPatientAppointmentsFilters,
  isPatientAppointmentsColumnServerSortable,
  mapPatientAppointmentsSortingToApi,
} from "./patient-appointments.helpers";
import { usePatientDetailModal } from "./patient-detail-modal-context";
import {
  resolveStatusTone,
  statusToneBadge,
  type StatusTone,
} from "@/lib/status-tone";
import { getScheduleCategoryBadgeClass } from "@/components/tenant/features/schedule/schedule-category.helpers";
import { displayRef, joinRefs } from "@/lib/display-ref";

interface PatientAppointmentRow extends ConsultationRecord {
  visitType: AppointmentConsultationListItem["visitType"];
}

/**
 * This screen names the appointment states differently from the OPD calendar
 * (Checked-In and In-Progress against the calendar's Waiting and Engaged), so
 * it keeps its own six rather than borrowing that vocabulary. What it no longer
 * keeps is its own colours: each state maps to a tone, which resolves to the
 * product's deep palette and carries its own dark shades.
 */
const statusTones: Record<string, StatusTone> = {
  Waiting: "warning",
  "Checked-In": "brand",
  "In-Progress": "info",
  Completed: "success",
  Cancelled: "danger",
  "No-Show": "neutral",
};

/** A patient who did not turn up reads as "Not Available", as on the OPD calendar. */
function statusLabel(status: string): string {
  return status === "No-Show" ? "Not Available" : status;
}

function mapAppointmentRow(
  appointment: AppointmentConsultationListItem,
): PatientAppointmentRow {
  return {
    ...mapAppointmentToConsultation(appointment),
    visitType: appointment.visitType,
  };
}

function formatAppointmentDate(value: string) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function PatientAppointmentsPage() {
  const params = useParams<{ id?: string }>();
  const patientId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();
  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [appointments, setAppointments] = useState<PatientAppointmentRow[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 300);
  const [statusFilter, setStatusFilter] = useState("all");
  const [visitTypeFilter, setVisitTypeFilter] = useState("all");
  const [doctorFilter, setDoctorFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [doctorOptions, setDoctorOptions] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [pageCount, setPageCount] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [loadingPatient, setLoadingPatient] = useState(true);
  const [loadingAppointments, setLoadingAppointments] = useState(true);
  const [isReloading, setIsReloading] = useState(false);
  const [quickViewAppointment, setQuickViewAppointment] =
    useState<PatientAppointmentRow | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);

  useEffect(() => {
    setPageIndex(0);
  }, [
    debouncedSearchQuery,
    statusFilter,
    visitTypeFilter,
    doctorFilter,
    dateFrom,
    dateTo,
  ]);

  useEffect(() => {
    let isActive = true;

    async function loadDoctorOptions() {
      try {
        const response = await appointmentsService.getAppointmentDoctors();
        if (!isActive) {
          return;
        }

        setDoctorOptions(
          response.map((doctor) => ({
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
    let isActive = true;

    async function loadPatient() {
      if (!patientId) {
        if (isActive) {
          setPatient(null);
          setLoadingPatient(false);
        }
        return;
      }

      try {
        setLoadingPatient(true);
        const detail = await getPatientById(patientId);
        if (isActive) {
          setPatient(detail);
        }
      } catch (error) {
        if (isActive) {
          setPatient(null);
          toast.error(
            error instanceof Error ? error.message : "Failed to load patient",
          );
        }
      } finally {
        if (isActive) {
          setLoadingPatient(false);
        }
      }
    }

    void loadPatient();

    return () => {
      isActive = false;
    };
  }, [patientId]);

  const loadAppointments = useCallback(async () => {
    if (!patientId) {
      setAppointments([]);
      setTotalRows(0);
      setPageCount(1);
      setLoadingAppointments(false);
      return;
    }

    try {
      setLoadingAppointments(true);
      const response = await appointmentsService.getAppointments(
        buildPatientAppointmentsFilters({
          patientId,
          searchQuery: debouncedSearchQuery,
          statusFilter,
          visitTypeFilter,
          doctorId: doctorFilter,
          dateFrom,
          dateTo,
        }),
        { page: pageIndex + 1, pageSize },
        mapPatientAppointmentsSortingToApi(sorting),
      );

      setAppointments(response.data.map(mapAppointmentRow));
      setTotalRows(response.meta?.totalItems ?? response.data.length);
      setPageCount(Math.max(1, response.meta?.totalPages ?? 1));
    } catch (error) {
      setAppointments([]);
      setTotalRows(0);
      setPageCount(1);
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load patient appointments",
      );
    } finally {
      setLoadingAppointments(false);
    }
  }, [
    dateFrom,
    dateTo,
    debouncedSearchQuery,
    doctorFilter,
    pageIndex,
    pageSize,
    patientId,
    sorting,
    statusFilter,
    visitTypeFilter,
  ]);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  const handleQuickView = useCallback((appointment: PatientAppointmentRow) => {
    setQuickViewAppointment(appointment);
    setIsQuickViewOpen(true);
  }, []);

  const handleEditAppointment = useCallback(
    (appointmentId: string) => {
      setIsQuickViewOpen(false);
      navigateTo(`/opd/appointments/${appointmentId}/edit`);
    },
    [navigateTo],
  );

  // The quick view offers "view" to a role that may read the consultation
  // record (EMR or View EMR) and "start consultation" only to the EMR.
  const { canOpenConsultationRecord, canViewConsultationRecord } =
    useClinicalRecordAccess();
  // Editing saves through PATCH /appointments/:id, which takes booking;
  // without it the menu offers Quick View alone.
  const { can } = useAuth();
  const canEditAppointment = can("opd.appointment", "booking");

  const handleViewFull = useCallback(
    (appointmentId: string) => {
      setIsQuickViewOpen(false);
      navigateTo(`/opd/consultations/${appointmentId}/view`);
    },
    [navigateTo],
  );

  const handleStartConsultation = useCallback(
    (appointmentId: string) => {
      setIsQuickViewOpen(false);
      navigateTo(`/opd/consultations/${appointmentId}/start`);
    },
    [navigateTo],
  );

  const columns: ColumnDef<PatientAppointmentRow, unknown>[] = useMemo(
    () => [
      {
        accessorKey: "appointmentDate",
        header: "Date",
        enableSorting: isPatientAppointmentsColumnServerSortable(
          "appointmentDate",
        ),
        cell: ({ row }) => (
          <div className="min-w-0">
            <div
              className="text-sm text-gray-900 dark:text-white whitespace-nowrap"
              style={{ fontWeight: 500 }}
            >
              {formatAppointmentDate(row.original.date)}
            </div>
            <div className="text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">
              {displayRef(row.original.displayId)}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "doctorName",
        header: "Doctor",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="min-w-0">
            <div
              className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap"
              style={{ fontWeight: 500 }}
            >
              {displayOptionalText(row.original.doctorName)}
            </div>
            <div className="text-xs text-gray-400 dark:text-zinc-500 whitespace-nowrap">
              {displayOptionalText(row.original.department)}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "visitType",
        header: "Visit Type",
        enableSorting: isPatientAppointmentsColumnServerSortable("visitType"),
        cell: ({ row }) => (
          <span
            className={`inline-flex rounded-md border px-1.5 py-0 text-[0.625rem] whitespace-nowrap ${
              getScheduleCategoryBadgeClass(row.original.visitType) ||
              getScheduleCategoryBadgeClass("OPD")
            }`}
          >
            {row.original.visitType}
          </span>
        ),
      },
      {
        accessorKey: "mode",
        header: "Mode",
        enableSorting: false,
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
        enableSorting: isPatientAppointmentsColumnServerSortable("startTime"),
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <span className="text-sm text-gray-700 dark:text-zinc-300">
              {row.original.startTime || "-"}
            </span>
            {row.original.duration ? (
              <span className="text-xs text-gray-400 dark:text-zinc-500 ml-1">
                ({row.original.duration})
              </span>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        enableSorting: isPatientAppointmentsColumnServerSortable("status"),
        cell: ({ row }) => (
          <span
            className={`inline-flex rounded-md border px-1.5 py-0 text-[0.625rem] whitespace-nowrap ${
              statusToneBadge(
                resolveStatusTone(row.original.status, statusTones),
              )
            }`}
          >
            {statusLabel(row.original.status)}
          </span>
        ),
      },
      {
        accessorKey: "fee",
        header: "Fee",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <span className="text-sm text-gray-700 dark:text-zinc-300">
              {"\u20B9"}
              {row.original.fee.toLocaleString("en-IN")}
            </span>
            <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
              {displayOptionalText(row.original.paymentStatus)}
            </div>
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-gray-400 dark:text-zinc-500"
                onClick={(event) => event.stopPropagation()}
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-48 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800"
            >
              <DropdownMenuItem
                className="text-sm text-gray-700 dark:text-zinc-300"
                onClick={(event) => {
                  event.stopPropagation();
                  handleQuickView(row.original);
                }}
              >
                <Eye className="w-4 h-4 mr-2" />
                Quick View
              </DropdownMenuItem>
              {canEditAppointment ? (
                <DropdownMenuItem
                  className="text-sm text-gray-700 dark:text-zinc-300"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleEditAppointment(row.original.id);
                  }}
                >
                  <Edit className="w-4 h-4 mr-2" />
                  Edit Appointment
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [handleEditAppointment, handleQuickView, canEditAppointment],
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="flex-1 relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search appointments by token, doctor, complaint..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>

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
              <SelectItem value="No-Show">Not Available</SelectItem>
            </SelectContent>
          </Select>

          <Select value={visitTypeFilter} onValueChange={setVisitTypeFilter}>
            <SelectTrigger className="w-full md:w-[170px] h-9 text-sm">
              <SelectValue placeholder="Visit Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="OPD">OPD</SelectItem>
              <SelectItem value="Surgery">Surgery</SelectItem>
              <SelectItem value="Teleconsultation">Teleconsultation</SelectItem>
              <SelectItem value="Procedure">Procedure</SelectItem>
            </SelectContent>
          </Select>

          <Select value={doctorFilter} onValueChange={setDoctorFilter}>
            <SelectTrigger className="w-full md:w-[190px] h-9 text-sm">
              <SelectValue placeholder="Doctor" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Doctors</SelectItem>
              {doctorOptions.map((doctor) => (
                <SelectItem key={doctor.id} value={doctor.id}>
                  {doctor.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-col md:flex-row gap-3">
          <Input
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            className="h-9 text-sm md:w-[180px]"
            aria-label="From date"
          />
          <Input
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            className="h-9 text-sm md:w-[180px]"
            aria-label="To date"
          />
          <Button
            variant="outline"
            className="h-9 text-xs uppercase"
            onClick={() => {
              setSearchQuery("");
              setStatusFilter("all");
              setVisitTypeFilter("all");
              setDoctorFilter("all");
              setDateFrom("");
              setDateTo("");
            }}
          >
            Reset
          </Button>
        </div>
      </div>
    </Card>
  );

  if (loadingPatient) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-sm text-gray-600 dark:text-zinc-400">
          Loading patient appointments...
        </div>
      </div>
    );
  }

  if (!patientId || !patient) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <h2
            className="text-xl text-gray-900 dark:text-white mb-2"
            style={{ fontWeight: 600 }}
          >
            Patient Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The patient you&apos;re looking for doesn&apos;t exist.
          </p>
          <Button onClick={() => navigateTo("/patients/all-patients")}>
            Back to Patients
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Appointments"
        breadcrumbs={[
          { label: "Patients", onClick: () => navigateTo("/patients") },
          {
            label: "All Patients",
            onClick: () => navigateTo("/patients/all-patients"),
          },
          {
            label: patient.name,
            onClick: () => navigateTo(`/patients/all-patients/${patient.id}`),
          },
          { label: "Appointments" },
        ]}
        actions={[
          {
            label: "Patient Profile",
            icon: FileText,
            onClick: () => openPatientDetail(patient.id, patient.name),
            variant: "outline",
          },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={async () => {
          setIsReloading(true);
          try {
            await loadAppointments();
          } finally {
            setIsReloading(false);
          }
        }}
        isReloading={isReloading}
        reloadTooltip="Refresh"
        description={
          loadingAppointments
            ? `Loading appointments for ${patient.name}...`
            : `${totalRows} appointment${totalRows !== 1 ? "s" : ""} found`
        }
      />

      <div className="p-4">
        <DataTable
          columns={columns}
          data={appointments}
          onRowClick={handleQuickView}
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
          loading={loadingAppointments}
          loadingText="Refreshing appointments..."
          mobileCard={(appointment) => (
            <div className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 500 }}
                  >
                    {formatAppointmentDate(appointment.date)}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-zinc-400">
                    {joinRefs([appointment.displayId, appointment.visitType])}
                  </div>
                </div>
                <span
                  className={`inline-flex rounded-md border px-1.5 py-0 text-[0.5625rem] ${
                    statusToneBadge(
                      resolveStatusTone(appointment.status, statusTones),
                    )
                  }`}
                >
                  {statusLabel(appointment.status)}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-2 flex-wrap text-[0.6875rem] text-gray-600 dark:text-zinc-400">
                <span className="flex items-center gap-1">
                  <Stethoscope className="w-3 h-3" />
                  {appointment.doctorName}
                </span>
                <span>&middot;</span>
                <span className="flex items-center gap-1">
                  {appointment.mode === "Video" ? (
                    <Video className="w-3 h-3 text-[var(--brand-primary)]" />
                  ) : (
                    <UserCheck className="w-3 h-3" />
                  )}
                  {appointment.mode}
                </span>
                <span>&middot;</span>
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {appointment.startTime || "-"}
                </span>
              </div>
              <div className="mt-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">
                {appointment.chiefComplaint || "No chief complaint recorded"}
              </div>
            </div>
          )}
          emptyState={
            <div className="flex flex-col items-center py-16">
              <Calendar className="h-10 w-10 text-gray-300 dark:text-zinc-700 mb-3" />
              <h3 className="text-sm font-medium text-gray-900 dark:text-white mb-1">
                No appointments found
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-500">
                Try adjusting your filters or date range.
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {appointments.length} of {totalRows} appointments
            </div>
          }
        />
      </div>

      <QuickViewConsultation
        consultation={quickViewAppointment}
        open={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onViewFull={canViewConsultationRecord ? handleViewFull : undefined}
        onStartConsultation={
          canOpenConsultationRecord ? handleStartConsultation : undefined
        }
      />
    </>
  );
}
