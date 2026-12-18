export interface AppointmentDashboardQueryFilters {
  appointmentDate?: string;
  branchId?: string;
}

export function buildAppointmentDashboardQuery(
  filters: AppointmentDashboardQueryFilters = {},
): string {
  const params = new URLSearchParams();

  if (filters.appointmentDate) {
    params.set("appointmentDate", filters.appointmentDate);
  }

  if (filters.branchId) {
    params.set("branchId", filters.branchId);
  }

  const queryString = params.toString();
  return queryString ? `?${queryString}` : "";
}
