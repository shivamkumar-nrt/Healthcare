import type {
  ConsultRequest,
  ConsultStatus,
  ConsultUrgency,
} from "@/services/ipd-consults.service";

/**
 * Reading a consult request, kept out of the components so the wording and the
 * ordering are testable without rendering a ward.
 */

/** "45 min", "3 h 10 min", "2 d 4 h" - how long somebody has been waiting. */
export function formatWait(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 60) return `${m} min`;
  const hours = Math.floor(m / 60);
  if (hours < 24) {
    const rest = m % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours ? `${days} d ${restHours} h` : `${days} d`;
}

/** Who was asked: a named doctor, a department, or both. */
export function addressee(
  request: Pick<ConsultRequest, "doctorName" | "departmentName">,
): string {
  if (request.doctorName && request.departmentName) {
    return `${request.doctorName} (${request.departmentName})`;
  }
  return request.doctorName ?? request.departmentName ?? "Unassigned";
}

export type ConsultTone = "late" | "emergency" | "urgent" | "routine" | "closed";

/** One tone for a row: lateness wins, then urgency; closed rows go quiet. */
export function consultTone(
  request: Pick<ConsultRequest, "status" | "urgency" | "isOverdue">,
): ConsultTone {
  if (!isOpenConsult(request.status)) return "closed";
  if (request.isOverdue) return "late";
  const byUrgency: Record<ConsultUrgency, ConsultTone> = {
    Emergency: "emergency",
    Urgent: "urgent",
    Routine: "routine",
  };
  return byUrgency[request.urgency] ?? "routine";
}

export const isOpenConsult = (status: ConsultStatus): boolean =>
  status === "Pending" || status === "Accepted";

/** The status as the ward reads it. */
export function consultStatusLabel(
  request: Pick<ConsultRequest, "status" | "respondedByName">,
): string {
  switch (request.status) {
    case "Pending":
      return "Waiting";
    case "Accepted":
      return request.respondedByName
        ? `Accepted by ${request.respondedByName}`
        : "Accepted";
    case "Completed":
      return "Answered";
    case "Declined":
      return "Declined";
    case "Cancelled":
      return "Withdrawn";
    default:
      return request.status;
  }
}

export interface ConsultActions {
  accept: boolean;
  decline: boolean;
  complete: boolean;
  withdraw: boolean;
}

/**
 * The buttons a row offers. The server is the authority on each of these; this
 * only avoids offering a button that would be refused.
 */
export function consultActions(
  request: Pick<ConsultRequest, "status" | "canRespond" | "isMine">,
  permissions: { respond: boolean; request: boolean },
): ConsultActions {
  const open = isOpenConsult(request.status);
  const answerer = open && request.canRespond && permissions.respond;
  return {
    accept: answerer && request.status === "Pending",
    decline: answerer,
    complete: answerer,
    withdraw: open && request.isMine && permissions.request,
  };
}

/** Open first, then the rest newest first: what still needs doing comes up top. */
export function sortForAdmission(requests: ConsultRequest[]): ConsultRequest[] {
  return [...requests].sort((a, b) => {
    const openA = isOpenConsult(a.status) ? 0 : 1;
    const openB = isOpenConsult(b.status) ? 0 : 1;
    if (openA !== openB) return openA - openB;
    return Date.parse(b.requestedAt) - Date.parse(a.requestedAt);
  });
}

export interface RaiseConsultForm {
  target: "department" | "doctor";
  departmentId: string;
  doctorId: string;
  urgency: ConsultUrgency;
  reason: string;
}

export const emptyRaiseConsultForm = (): RaiseConsultForm => ({
  target: "department",
  departmentId: "",
  doctorId: "",
  urgency: "Routine",
  reason: "",
});

/**
 * Field errors, keyed by what the field is (`department`, `doctor`) rather
 * than by its value's name, so a message is never mistaken for an id.
 */
export function raiseConsultErrors(
  form: RaiseConsultForm,
): Partial<Record<"department" | "doctor" | "reason", string>> {
  const errors: Partial<Record<"department" | "doctor" | "reason", string>> = {};
  if (form.target === "department" && !form.departmentId) {
    errors.department = "Choose the department you are asking.";
  }
  if (form.target === "doctor" && !form.doctorId) {
    errors.doctor = "Choose the doctor you are asking.";
  }
  if (form.reason.trim().length < 5) {
    errors.reason = "Say what you want the consultant to answer.";
  }
  return errors;
}

/** What to send: only the addressee the form is set to. */
export function raiseConsultPayload(form: RaiseConsultForm) {
  return {
    urgency: form.urgency,
    reason: form.reason.trim(),
    ...(form.target === "department"
      ? { departmentId: form.departmentId }
      : { doctorId: form.doctorId }),
  };
}
