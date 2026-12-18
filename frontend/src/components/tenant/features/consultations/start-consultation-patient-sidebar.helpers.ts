import type { AppointmentPatientSidebarTimelineItem } from "@/services/appointments.service";

export interface GroupedPatientSidebarTimeline {
  upcomingBookings: AppointmentPatientSidebarTimelineItem[];
  pastVisits: AppointmentPatientSidebarTimelineItem[];
}

export function groupPatientSidebarTimeline(
  items: AppointmentPatientSidebarTimelineItem[],
): GroupedPatientSidebarTimeline {
  return {
    upcomingBookings: items.filter((item) => item.kind === "upcoming_booking"),
    pastVisits: items.filter((item) => item.kind === "visit"),
  };
}

export function mapPatientSidebarStatusLabel(
  status: AppointmentPatientSidebarTimelineItem["status"],
): string {
  switch (status) {
    case "scheduled":
      return "Waiting";
    case "checked_in":
      return "Checked-In";
    case "in_consultation":
      return "In-Progress";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "no_show":
      return "No-Show";
    default:
      return "Waiting";
  }
}

export function mapPatientSidebarPaymentLabel(
  paymentStatus: string | null,
): string | null {
  switch (paymentStatus) {
    case "paid":
      return "Paid";
    case "partial":
      return "Partial";
    case "pending":
      return "Pending";
    case "refunded_pending":
      return "Refund Pending";
    case "cancelled":
      return "Cancelled";
    default:
      return paymentStatus;
  }
}

export function formatPatientSidebarDate(value: string | null): string {
  if (!value) {
    return "Not available";
  }

  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatPatientSidebarTimeRange(
  startTime: string | null,
  endTime: string | null,
): string {
  const formattedStart = formatPatientSidebarClock(startTime);
  const formattedEnd = formatPatientSidebarClock(endTime);

  if (!formattedStart && !formattedEnd) {
    return "Time not recorded";
  }

  if (!formattedEnd) {
    return formattedStart ?? "Time not recorded";
  }

  return `${formattedStart} - ${formattedEnd}`;
}

export function formatPatientSidebarClock(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const [hoursValue, minutesValue] = value.split(":");
  const hours = Number(hoursValue);
  const minutes = Number(minutesValue);

  if (
    Number.isNaN(hours) ||
    Number.isNaN(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return value;
  }

  const normalizedHours = hours % 12 || 12;
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${String(normalizedHours).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${suffix}`;
}
