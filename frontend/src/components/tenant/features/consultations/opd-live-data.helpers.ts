import type {
  AppointmentPatientSidebarHistory,
  AppointmentPrescriptionDetail,
} from "@/services/appointments.service";
import type { LabOrder } from "@/services/lab.service";

export interface PreviousVitalsRecord {
  date: string;
  bp: string;
  pulse: number;
  temp: number;
  spo2: number;
  weight: number;
  height: number;
  respiratoryRate: number;
  painScore: number;
  recordedBy: string;
}

export interface SummaryPrescriptionRow {
  id: string;
  medication: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
  type: string;
}

export interface SummaryLabOrderRow {
  id: string;
  testName: string;
  priority: string;
  status: string;
  specimen: string;
  result: string | null;
  lab: string;
}

function formatVitalsDate(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }

  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function derivePreviousVitalsFromHistory(
  history: AppointmentPatientSidebarHistory | null | undefined,
  currentAppointmentId: string,
  /**
   * The current visit's date. The timeline also holds visits after it, so
   * "last visit" is limited to ones on or before it (27-10-2026).
   */
  currentDate?: string,
): PreviousVitalsRecord | null {
  const previousVisit = history?.timeline.find(
    (item) =>
      item.kind === "visit" &&
      item.appointmentId !== currentAppointmentId &&
      (!currentDate ||
        String(item.appointmentDate ?? "").slice(0, 10) <= currentDate) &&
      Boolean(item.vitals),
  );

  if (!previousVisit?.vitals) {
    return null;
  }

  return {
    date: formatVitalsDate(previousVisit.appointmentDate),
    bp: previousVisit.vitals.bp,
    pulse: previousVisit.vitals.pulse,
    temp: previousVisit.vitals.temp,
    spo2: previousVisit.vitals.spo2,
    weight: previousVisit.vitals.weight,
    height: previousVisit.vitals.height,
    respiratoryRate: previousVisit.vitals.respiratoryRate,
    painScore: previousVisit.vitals.painScore,
    recordedBy: previousVisit.vitals.recordedBy || "",
  };
}

export function mapPrescriptionDetailToSummaryRows(
  detail: AppointmentPrescriptionDetail | null | undefined,
): SummaryPrescriptionRow[] {
  return (detail?.items ?? []).map((item, index) => ({
    id: item.id || `rx-${index + 1}`,
    medication: item.medication,
    dosage: item.dosage || "",
    frequency: item.frequency || "",
    duration: item.duration || "",
    instructions: item.instructions || item.rawText || "",
    type: item.type || "",
  }));
}

export function mapLabOrdersToSummaryRows(
  orders: LabOrder[],
): SummaryLabOrderRow[] {
  return orders.flatMap((order) =>
    order.tests.map((test) => ({
      id: `${order.id}-${test.testId}`,
      testName: test.testName || test.shortName,
      priority: order.priority,
      status: test.status,
      specimen: order.sampleId || "N/A",
      result:
        test.results
          ?.map((result) => `${result.paramName}: ${result.value}`)
          .join(", ") || null,
      lab: order.collectedBy || "In-house Lab",
    })),
  );
}
