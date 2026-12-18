import type { SortingState } from "@tanstack/react-table";
import type { ListAppointmentsSort } from "@/services/appointments.service";

const DEFAULT_SORT: ListAppointmentsSort = {
  field: "appointmentDate",
  direction: "DESC",
};

export function hasPermissionSlug(
  permissionSlugs: Set<string>,
  requiredPermission: string,
): boolean {
  if (permissionSlugs.has(requiredPermission)) {
    return true;
  }

  for (const slug of permissionSlugs) {
    if (slug.endsWith(`:${requiredPermission}`)) {
      return true;
    }
  }

  return false;
}

export function getConsultationActionVisibility(input: {
  status: string;
  canManageAppointments: boolean;
  canRescheduleAppointments: boolean;
}) {
  const canStartConsultation =
    input.canManageAppointments &&
    (input.status === "Waiting" || input.status === "Checked-In");

  const canMarkComplete =
    input.canManageAppointments && input.status === "In-Progress";

  const canCancel =
    input.canRescheduleAppointments &&
    input.status !== "Completed" &&
    input.status !== "Cancelled" &&
    input.status !== "No-Show";

  return {
    canStartConsultation,
    canMarkComplete,
    canCancel,
  };
}

export function mapConsultationsSortingToApi(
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

  if (primary.id === "type") {
    return { field: "visitType", direction };
  }

  if (primary.id === "startTime") {
    return { field: "startTime", direction };
  }

  return DEFAULT_SORT;
}

export function isConsultationsColumnServerSortable(columnId: string): boolean {
  return (
    columnId === "status" || columnId === "type" || columnId === "startTime"
  );
}
