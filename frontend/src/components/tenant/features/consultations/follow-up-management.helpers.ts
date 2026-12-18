import type {
  AppointmentFollowUpItem,
  FollowUpWorkflowStatus,
} from "../../../../services/appointments.service";
import { displayRef } from "@/lib/display-ref";

export type FollowUpStatusLabel =
  | "Scheduled"
  | "Completed"
  | "Overdue"
  | "Rescheduled"
  | "Cancelled"
  | "No-Show";

export interface FollowUpListItem extends Omit<
  AppointmentFollowUpItem,
  "status"
> {
  status: FollowUpStatusLabel;
}

export function getFollowUpPatientDisplayId(followUp: {
  patientNumber?: string | null;
  patientId: string;
}): string {
  return displayRef(followUp.patientNumber, followUp.patientId) ?? "—";
}

export function getFollowUpConsultationDisplayId(followUp: {
  consultationDisplayId?: string | null;
  consultationId: string;
}): string {
  return displayRef(followUp.consultationDisplayId, followUp.consultationId) ?? "—";
}

export function toFollowUpStatusLabel(
  status: FollowUpWorkflowStatus,
): FollowUpStatusLabel {
  switch (status) {
    case "completed":
      return "Completed";
    case "overdue":
      return "Overdue";
    case "rescheduled":
      return "Rescheduled";
    case "cancelled":
      return "Cancelled";
    case "no_show":
      return "No-Show";
    case "scheduled":
    default:
      return "Scheduled";
  }
}

export function toFollowUpListItem(
  item: AppointmentFollowUpItem,
): FollowUpListItem {
  return {
    ...item,
    patientNumber: displayRef(item.patientNumber, item.patientId) ?? "—",
    consultationDisplayId:
      displayRef(item.consultationDisplayId, item.consultationId) ?? "—",
    notes: item.notes ?? "",
    chiefComplaint: item.chiefComplaint ?? "",
    status: toFollowUpStatusLabel(item.status),
  };
}

export function filterFollowUps(
  followUps: FollowUpListItem[],
  filters: {
    searchQuery: string;
    statusFilter: string;
    doctorFilter: string;
    periodFilter: string;
  },
): FollowUpListItem[] {
  let data = followUps;

  if (filters.searchQuery) {
    const q = filters.searchQuery.toLowerCase();
    data = data.filter(
      (followUp) =>
        followUp.patientName.toLowerCase().includes(q) ||
        followUp.patientId.toLowerCase().includes(q) ||
        getFollowUpPatientDisplayId(followUp).toLowerCase().includes(q) ||
        followUp.consultationId.toLowerCase().includes(q) ||
        getFollowUpConsultationDisplayId(followUp).toLowerCase().includes(q) ||
        followUp.doctorName.toLowerCase().includes(q) ||
        followUp.diagnosis.some((diagnosis) =>
          diagnosis.toLowerCase().includes(q),
        ),
    );
  }

  if (filters.statusFilter !== "all") {
    data = data.filter((followUp) => followUp.status === filters.statusFilter);
  }
  if (filters.doctorFilter !== "all") {
    data = data.filter(
      (followUp) => followUp.doctorName === filters.doctorFilter,
    );
  }

  if (filters.periodFilter === "overdue") {
    data = data.filter((followUp) => followUp.daysUntil < 0);
  } else if (filters.periodFilter === "today") {
    data = data.filter((followUp) => followUp.daysUntil === 0);
  } else if (filters.periodFilter === "this-week") {
    data = data.filter(
      (followUp) => followUp.daysUntil >= 0 && followUp.daysUntil <= 7,
    );
  } else if (filters.periodFilter === "this-month") {
    data = data.filter(
      (followUp) => followUp.daysUntil >= 0 && followUp.daysUntil <= 30,
    );
  } else if (filters.periodFilter === "next-month") {
    data = data.filter(
      (followUp) => followUp.daysUntil > 30 && followUp.daysUntil <= 60,
    );
  }

  return data;
}

/**
 * The reminder text a follow-up row hands to WhatsApp.
 *
 * Deliberately plain and short. It goes out over the staff member's own
 * WhatsApp, so it has to read like something a person at the clinic would type,
 * not a system notification — and it must survive being seen by whoever else
 * looks at that phone, which is why it carries no diagnosis, no complaint and
 * no clinical detail. Name, date, doctor and clinic is the whole of it.
 *
 * The date is formatted here rather than passed in so the message cannot drift
 * from a different formatter later; `en-IN` matches how the rest of the screen
 * renders follow-up dates.
 */
export function buildFollowUpWhatsAppMessage(
  followUp: Pick<
    FollowUpListItem,
    "patientName" | "followUpDate" | "followUpTime" | "doctorName"
  >,
  clinicName?: string | null,
): string {
  const parsed = new Date(`${followUp.followUpDate}T00:00:00`);
  const date = Number.isNaN(parsed.getTime())
    ? followUp.followUpDate
    : parsed.toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });

  const when = followUp.followUpTime?.trim()
    ? `${date} at ${followUp.followUpTime.trim()}`
    : date;

  const from = clinicName?.trim() ? `\n\n— ${clinicName.trim()}` : "";

  return (
    `Hello ${followUp.patientName}, this is a reminder about your follow-up ` +
    `with ${followUp.doctorName} on ${when}. ` +
    `Please reply here if you need to reschedule.${from}`
  );
}

function escapeCsvValue(value: string): string {
  if (/[",\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }

  return value;
}

export function buildFollowUpsCsv(followUps: FollowUpListItem[]): string {
  const header = [
    "Patient",
    "Patient ID",
    "Follow-up Date",
    "Doctor",
    "Consultation ID",
    "Diagnosis",
    "Mode",
    "Status",
  ];

  const rows = followUps.map((followUp) => [
    followUp.patientName,
    getFollowUpPatientDisplayId(followUp),
    followUp.followUpDate,
    followUp.doctorName,
    getFollowUpConsultationDisplayId(followUp),
    followUp.diagnosis.join("; "),
    followUp.mode,
    followUp.status,
  ]);

  return [header, ...rows]
    .map((row) =>
      row.map((cell) => escapeCsvValue(String(cell ?? ""))).join(","),
    )
    .join("\n");
}
