import type { SortingState } from "@tanstack/react-table";
import type {
  ListAppointmentsFilters,
  ListAppointmentsSort,
} from "@/services/appointments.service";

export interface PatientAppointmentsFilterState {
  patientId: string;
  searchQuery: string;
  statusFilter: string;
  visitTypeFilter: string;
  doctorId: string;
  dateFrom: string;
  dateTo: string;
}

const DEFAULT_SORT: ListAppointmentsSort = {
  field: "appointmentDate",
  direction: "DESC",
};

export function buildPatientAppointmentsPath(patientId: string) {
  return `/patients/all-patients/${patientId}/appointments`;
}

export function mapPatientAppointmentStatusToApi(status: string) {
  if (status === "Waiting") return "scheduled";
  if (status === "Checked-In") return "checked_in";
  if (status === "In-Progress") return "in_consultation";
  if (status === "Completed") return "completed";
  if (status === "Cancelled") return "cancelled";
  if (status === "No-Show") return "no_show";
  return undefined;
}

export function mapPatientAppointmentsSortingToApi(
  sorting: SortingState,
): ListAppointmentsSort {
  const primary = sorting[0];
  if (!primary) {
    return DEFAULT_SORT;
  }

  const direction: ListAppointmentsSort["direction"] = primary.desc
    ? "DESC"
    : "ASC";

  if (primary.id === "status") {
    return { field: "status", direction };
  }

  if (primary.id === "visitType") {
    return { field: "visitType", direction };
  }

  if (primary.id === "startTime") {
    return { field: "startTime", direction };
  }

  if (primary.id === "appointmentDate") {
    return { field: "appointmentDate", direction };
  }

  return DEFAULT_SORT;
}

export function isPatientAppointmentsColumnServerSortable(columnId: string) {
  return (
    columnId === "appointmentDate" ||
    columnId === "status" ||
    columnId === "visitType" ||
    columnId === "startTime"
  );
}

export function buildPatientAppointmentsFilters(
  state: PatientAppointmentsFilterState,
): ListAppointmentsFilters {
  return {
    patientId: state.patientId,
    search: state.searchQuery.trim() || undefined,
    status: mapPatientAppointmentStatusToApi(state.statusFilter),
    visitType:
      state.visitTypeFilter !== "all" ? state.visitTypeFilter : undefined,
    doctorId: state.doctorId !== "all" ? state.doctorId : undefined,
    dateFrom: state.dateFrom || undefined,
    dateTo: state.dateTo || undefined,
  };
}
