import type {
  AppointmentPrescriptionDetail,
  AppointmentStatusHistoryEvent,
  ConsultationRecordExtras,
} from "@/services/appointments.service";
import type { LabOrder } from "@/services/lab.service";
import { mapApiStatusToUiStatus } from "@/components/tenant/features/schedule/appointment-status.helpers";

const SYMPTOMS_MARKER = "[START_CONSULTATION_SYMPTOMS]";
const ALLERGIES_MARKER = "[START_CONSULTATION_ALLERGIES]";
const FOLLOW_UP_NOTES_MARKER = "[START_CONSULTATION_FOLLOW_UP_NOTES]";
// The Examination tab, saved with the notes since 06-10-2026.
const EXAMINATION_MARKER = "[START_CONSULTATION_EXAMINATION]";
const ADDITIONAL_NOTES_MARKERS = [
  SYMPTOMS_MARKER,
  ALLERGIES_MARKER,
  FOLLOW_UP_NOTES_MARKER,
  EXAMINATION_MARKER,
] as const;

export interface ViewConsultationTimelineEvent {
  /** When it happened (ISO); every event here carries a recorded time. */
  at: string;
  time: string;
  event: string;
  /** Who did it, when the record says; null rather than a guess. */
  actor: string | null;
  type: "info" | "action" | "system" | "alert";
}

export interface ViewConsultationLabOrderItem {
  id: string;
  testName: string;
  priority: string;
  status: string;
  specimen: string | null;
  result: string | null;
  lab: string | null;
  /** Each result line as the lab entered it, with its unit, range and flag. */
  results: Array<{
    paramName: string;
    value: string;
    unit: string | null;
    refRange: string | null;
    flag: string | null;
  }>;
  orderedAt: string | null;
  reportUrl: string | null;
  reportName: string | null;
  /** The lab order this test is on — what "Mark report received" acts on. */
  orderId: string;
  /** The lab has a report the doctor can mark received. */
  canAcknowledge: boolean;
  reportAcknowledgedAt: string | null;
  reportAcknowledgedByName: string | null;
}

/** Order statuses at which the lab has a report for the doctor. */
const LAB_REPORT_READY_STATUSES = new Set([
  "Completed",
  "Report Ready",
  "Report Sent",
  "Delivered",
]);

export interface ViewConsultationNoteSections {
  clinicalNotes: string;
  symptoms: string[];
  allergies: string[];
  followUpNotes: string;
  /** The Examination tab, findings and any grading sentence added to it. */
  examination: string;
}

export interface ViewConsultationPatientSummaryInput {
  allergies?: string[] | null;
  medicalHistory?: string[] | null;
  currentMedications?: string[] | null;
}

function splitMarkerSection(value: string): string[] {
  return value
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseAdditionalNotes(value: string | null | undefined) {
  const normalizedValue = value?.trim() ?? "";

  if (!normalizedValue) {
    return {
      clinicalNotes: "",
      symptoms: [],
      allergies: [],
      followUpNotes: "",
      examination: "",
    };
  }

  const markerPositions = ADDITIONAL_NOTES_MARKERS.map((marker) => ({
    marker,
    index: normalizedValue.indexOf(marker),
  }))
    .filter((item) => item.index >= 0)
    .sort((left, right) => left.index - right.index);

  if (markerPositions.length === 0) {
    return {
      clinicalNotes: normalizedValue,
      symptoms: [],
      allergies: [],
      followUpNotes: "",
      examination: "",
    };
  }

  const sections = new Map<string, string>();
  const clinicalNotes = normalizedValue
    .slice(0, markerPositions[0]?.index ?? 0)
    .trim();

  markerPositions.forEach((item, index) => {
    const start = item.index + item.marker.length;
    const end = markerPositions[index + 1]?.index ?? normalizedValue.length;
    sections.set(item.marker, normalizedValue.slice(start, end).trim());
  });

  return {
    clinicalNotes,
    symptoms: splitMarkerSection(sections.get(SYMPTOMS_MARKER) ?? ""),
    allergies: splitMarkerSection(sections.get(ALLERGIES_MARKER) ?? ""),
    followUpNotes: sections.get(FOLLOW_UP_NOTES_MARKER) ?? "",
    examination: sections.get(EXAMINATION_MARKER) ?? "",
  };
}

function formatTimelineStamp(value: string): string {
  // A date without a time (a lab order's order date) is shown as the day
  // alone rather than at a midnight nobody recorded.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return formatTimelineDate(value) ?? value;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

/** A date-only value sorts at the start of that day in local time. */
function timelineSortKey(value: string): number {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00`).getTime()
    : new Date(value).getTime();
}

function formatTimelineDate(value: string | null | undefined): string | null {
  if (!value) {
    return null;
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

function collectUniqueItems(
  ...sources: Array<Array<string | null | undefined> | null | undefined>
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  sources.forEach((source) => {
    source?.forEach((item) => {
      const normalizedItem = item?.trim();
      if (!normalizedItem) {
        return;
      }

      const dedupeKey = normalizedItem.toLowerCase();
      if (seen.has(dedupeKey)) {
        return;
      }

      seen.add(dedupeKey);
      result.push(normalizedItem);
    });
  });

  return result;
}

export function getViewConsultationNoteSections(input: {
  consultationNotes: string;
  additionalNotes: string | null | undefined;
}): ViewConsultationNoteSections {
  const parsed = parseAdditionalNotes(input.additionalNotes);
  const fallbackClinicalNotes = input.consultationNotes.trim();

  return {
    clinicalNotes: parsed.clinicalNotes || fallbackClinicalNotes,
    symptoms: parsed.symptoms,
    allergies: parsed.allergies,
    followUpNotes: parsed.followUpNotes.trim(),
    examination: parsed.examination.trim(),
  };
}

/**
 * The lab module's own orders for this consultation, test by test, as they
 * stand: real priority, status, sample and results. Nothing is filled in when
 * the order does not say it.
 */
export function getViewConsultationLabOrders(
  orders: LabOrder[] | null | undefined,
): ViewConsultationLabOrderItem[] {
  return (orders ?? []).flatMap((order) =>
    (order.tests ?? []).map((test, index) => ({
      id: `${order.id}-${test.testId ?? index}`,
      testName: test.testName || test.shortName,
      priority: order.priority,
      // Once the order is reported on (or cancelled) its own status is the
      // answer; a test line can lag behind it.
      status:
        LAB_REPORT_READY_STATUSES.has(order.status) ||
        order.status === "Cancelled"
          ? order.status
          : test.status || order.status,
      specimen: order.sampleId?.trim() || null,
      result:
        test.results
          ?.filter((result) => result.value !== null && result.value !== "")
          .map((result) => `${result.paramName}: ${result.value}`)
          .join(", ") || null,
      lab: order.collectedBy?.trim() || null,
      results: (test.results ?? [])
        .filter((result) => result.value !== null && result.value !== "")
        .map((result) => ({
          paramName: result.paramName,
          value: String(result.value),
          unit: result.unit?.trim() || null,
          refRange: result.refRange?.trim() || null,
          flag: result.flag?.trim() || null,
        })),
      orderedAt: order.orderDate || null,
      // An uploaded report, else the one the lab generates once it is ready.
      reportUrl:
        order.reportFileUrl ||
        (LAB_REPORT_READY_STATUSES.has(order.status)
          ? `/api/v1/lab/orders/${order.id}/report/pdf`
          : null),
      reportName: order.reportFileName || null,
      orderId: order.id,
      canAcknowledge: LAB_REPORT_READY_STATUSES.has(order.status),
      reportAcknowledgedAt: order.reportAcknowledgedAt ?? null,
      reportAcknowledgedByName: order.reportAcknowledgedByName ?? null,
    })),

  );
}

export function buildViewConsultationPatientSummary(input: {
  sidebarPatient?: ViewConsultationPatientSummaryInput | null;
  prescriptionPatient?: ViewConsultationPatientSummaryInput | null;
  noteAllergies?: string[];
  timelineDiagnosis?: string[];
  timelineMedications?: string[];
  currentPrescriptionMedications?: string[];
}) {
  return {
    allergies: collectUniqueItems(
      input.sidebarPatient?.allergies,
      input.prescriptionPatient?.allergies,
      input.noteAllergies,
    ),
    medicalHistory: collectUniqueItems(
      input.sidebarPatient?.medicalHistory,
      input.prescriptionPatient?.medicalHistory,
    ),
    pastDiagnoses: collectUniqueItems(input.timelineDiagnosis),
    currentMedications: collectUniqueItems(
      input.sidebarPatient?.currentMedications,
      input.prescriptionPatient?.currentMedications,
      input.currentPrescriptionMedications,
      input.timelineMedications,
    ),
  };
}

const STATUS_EVENT_TEXT: Record<string, string> = {
  scheduled: "Moved back to Scheduled",
  confirmed: "Appointment confirmed",
  checked_in: "Patient checked in (Waiting)",
  in_consultation: "Consultation started (Engaged)",
  completed: "Consultation completed (Checked Out)",
  cancelled: "Appointment cancelled",
  no_show: "Marked Not Available",
};

function historyActor(event: AppointmentStatusHistoryEvent): string | null {
  if (event.actorName) return event.actorName;
  if (event.actorNamespace === "patient") return "Patient (online)";
  if (event.actorNamespace === "system") return "System";
  return null;
}

/**
 * When the consultation really ran, from the change log: the last time it was
 * started (Engaged) and the completion after that. The booking's own start and
 * end are the slot, not the consultation.
 */
export function getActualConsultationWindow(
  history: AppointmentStatusHistoryEvent[] | null | undefined,
): { startedAt: string | null; endedAt: string | null; minutes: number | null } {
  const events = (history ?? []).filter((event) => event.kind === "status");
  const startIndex = events
    .map((event) => event.status)
    .lastIndexOf("in_consultation");
  const startedAt = startIndex >= 0 ? events[startIndex]!.at : null;
  const ended = events
    .slice(startIndex >= 0 ? startIndex + 1 : 0)
    .find((event) => event.status === "completed");
  const endedAt = ended?.at ?? null;
  const minutes =
    startedAt && endedAt
      ? Math.max(
          0,
          Math.round(
            (new Date(endedAt).getTime() - new Date(startedAt).getTime()) /
              60000,
          ),
        )
      : null;
  return { startedAt, endedAt, minutes };
}

/**
 * The visit as it happened, oldest first. Every event comes from a record that
 * holds its own time: the booking change log (booked, each status change,
 * reschedules, with who did it), the vitals entry, the prescription's issue
 * time and the lab orders. Nothing is placed at the slot time by assumption.
 */
export function buildViewConsultationTimeline(input: {
  history: AppointmentStatusHistoryEvent[] | null;
  prescriptionDetail: AppointmentPrescriptionDetail | null;
  vitals: {
    bp?: string | null;
    recordedAt?: string | null;
    recordedBy?: string | null;
  } | null;
  labOrders: LabOrder[] | null;
  /** The consultation record's own parts; each event carries its stored time. */
  record?: ConsultationRecordExtras | null;
}): ViewConsultationTimelineEvent[] {
  const events: Omit<ViewConsultationTimelineEvent, "time">[] = [];

  for (const item of input.history ?? []) {
    if (item.kind === "booked") {
      events.push({
        at: item.at,
        event: "Appointment booked",
        actor: historyActor(item),
        type: "info",
      });
    } else if (item.kind === "rescheduled") {
      const when = [formatTimelineDate(item.appointmentDate), item.startTime]
        .filter(Boolean)
        .join(", ");
      events.push({
        at: item.at,
        event: when ? `Rescheduled to ${when}` : "Rescheduled",
        actor: historyActor(item),
        type: "info",
      });
    } else if (item.status) {
      const label =
        STATUS_EVENT_TEXT[item.status] ?? mapApiStatusToUiStatus(item.status);
      events.push({
        at: item.at,
        event:
          item.status === "cancelled" && item.cancellationReason
            ? `${label}: ${item.cancellationReason}`
            : label,
        actor: historyActor(item),
        type:
          item.status === "cancelled" || item.status === "no_show"
            ? "alert"
            : item.status === "completed"
              ? "system"
              : item.status === "in_consultation"
                ? "action"
                : "info",
      });
    }
  }

  if (input.vitals?.recordedAt) {
    events.push({
      at: input.vitals.recordedAt,
      event: `Vitals recorded${input.vitals.bp ? ` - BP ${input.vitals.bp}` : ""}`,
      actor: input.vitals.recordedBy || null,
      type: "action",
    });
  }

  const prescription = input.prescriptionDetail;
  const prescribedAt = prescription?.context.prescribedAt;
  if (prescription && prescribedAt) {
    const count = prescription.items?.length ?? 0;
    const diagnosis = prescription.diagnosis ?? [];
    const parts = [
      count > 0 ? `${count} medicine${count > 1 ? "s" : ""}` : null,
      diagnosis.length > 0 ? `diagnosis ${diagnosis.join(", ")}` : null,
      prescription.followUpDate
        ? `follow-up ${formatTimelineDate(prescription.followUpDate)}`
        : null,
    ].filter(Boolean);
    events.push({
      at: prescribedAt,
      event: `Prescription issued${parts.length ? ` (${parts.join("; ")})` : ""}`,
      // Who signed it, when the record says; the visit's doctor otherwise.
      actor:
        input.record?.prescription?.prescribedByName ||
        prescription.context.doctorName ||
        null,
      type: "action",
    });
  }

  for (const order of input.labOrders ?? []) {
    if (!order.orderDate) continue;
    const names = (order.tests ?? [])
      .map((test) => test.testName || test.shortName)
      .filter(Boolean);
    events.push({
      at: order.orderDate,
      event: `Lab order placed${names.length ? `: ${names.join(", ")}` : ""}`,
      actor: order.doctorName || null,
      type: "action",
    });
    if (order.reportUploadedAt) {
      events.push({
        at: order.reportUploadedAt,
        event: `Lab report uploaded${order.reportFileName ? `: ${order.reportFileName}` : ""}`,
        actor: order.verifiedBy || null,
        type: "system",
      });
    }
  }

  const record = input.record;
  const followUp = record?.followUpAppointment;
  if (followUp?.bookedAt) {
    const when = [
      formatTimelineDate(followUp.appointmentDate),
      followUp.startTime,
    ]
      .filter(Boolean)
      .join(", ");
    events.push({
      at: followUp.bookedAt,
      event: `Follow-up visit booked${when ? ` for ${when}` : ""}`,
      actor: null,
      type: "info",
    });
  }

  for (const referral of record?.referrals ?? []) {
    if (!referral.createdAt) continue;
    const target = [
      referral.targetDoctorName,
      referral.targetDepartmentName,
      referral.targetHospitalName,
    ]
      .filter(Boolean)
      .join(", ");
    events.push({
      at: referral.createdAt,
      event: `Referral ${referral.referralNumber} raised${target ? ` to ${target}` : ""}`,
      actor: referral.createdByName,
      type: referral.urgency.toLowerCase() === "emergency" ? "alert" : "action",
    });
  }

  for (const payment of record?.invoice?.payments ?? []) {
    if (!payment.paidAt) continue;
    if (
      payment.status &&
      !["success", "paid", "captured"].includes(payment.status.toLowerCase())
    ) {
      continue;
    }
    events.push({
      at: payment.paidAt,
      event: `Payment received: \u20B9${payment.amount.toLocaleString("en-IN")} by ${payment.method}`,
      actor: null,
      type: "system",
    });
  }

  return events
    .filter((event) => !Number.isNaN(timelineSortKey(event.at)))
    .sort((left, right) => timelineSortKey(left.at) - timelineSortKey(right.at))
    .map((event) => ({ ...event, time: formatTimelineStamp(event.at) }));
}
