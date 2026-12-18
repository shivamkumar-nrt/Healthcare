import { z } from "zod";
import type { PatientSupportTicketStatus } from "@/services/patient-support.service";

/** Mirrors CreatePatientSupportTicketDto on the backend. */
export const patientSupportRequestSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(3, "Add a short subject (at least 3 characters)")
    .max(200, "Keep the subject under 200 characters"),
  message: z
    .string()
    .trim()
    .min(10, "Describe the issue in a little more detail")
    .max(5000, "Keep the message under 5000 characters"),
});

export type PatientSupportRequestValues = z.infer<
  typeof patientSupportRequestSchema
>;

export const patientSupportReplySchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Write a reply first")
    .max(5000, "Keep the reply under 5000 characters"),
});

export type PatientSupportReplyValues = z.infer<typeof patientSupportReplySchema>;

export const PATIENT_SUPPORT_STATUS: Record<
  PatientSupportTicketStatus,
  { label: string; className: string }
> = {
  open: {
    label: "Open",
    className:
      "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]",
  },
  in_progress: {
    label: "In progress",
    className: "bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-400",
  },
  resolved: {
    label: "Resolved",
    className:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400",
  },
  closed: {
    label: "Closed",
    className: "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400",
  },
};

/**
 * Which backend validation message belongs to which form field. The backend
 * answers class-validator messages naming the property ("subject must be...").
 */
export function supportFieldForError(
  message: string,
): keyof PatientSupportRequestValues | null {
  const lower = message.toLowerCase();
  if (lower.includes("subject")) return "subject";
  if (lower.includes("message")) return "message";
  return null;
}

/** A closed request takes no replies; the patient raises a new one. */
export function canReplyToSupportTicket(status: PatientSupportTicketStatus) {
  return status !== "closed";
}
