import type {
  JourneyDiagnosis,
  JourneyMedication,
  JourneySidebar,
  JourneyVitals,
} from "@/services/patient-journey.service";
import type {
  PatientPortalData,
  PatientPortalEmrCondition,
  PatientPortalEmrMedication,
} from "@/services/patient-portal.service";
import { buildSafetyFlags } from "./patient-home.helpers";

/**
 * The portal rail shows the clinic's Patient Detail cards. Where the portal's
 * own EMR feed also knows something (conditions, medicines), the two lists are
 * merged by name, so nothing the clinic recorded is dropped and nothing shows
 * twice.
 */

const nameKey = (value: string) => value.trim().toLowerCase();

/** The clinic's latest reading as label/value lines, blanks left out. */
export function clinicVitalLines(
  vitals: JourneyVitals | null,
): Array<{ label: string; value: string }> {
  if (!vitals) return [];
  return [
    {
      label: "BP",
      value: vitals.bp
        ? `${vitals.bp}${vitals.previousBp ? ` (was ${vitals.previousBp})` : ""}`
        : "",
    },
    { label: "Pulse", value: vitals.pulse ? `${vitals.pulse} bpm` : "" },
    { label: "Temp", value: vitals.temp ?? "" },
    {
      label: "Weight",
      value: vitals.weight
        ? `${vitals.weight} kg${
            vitals.weightDelta
              ? ` (${vitals.weightDelta > 0 ? "+" : ""}${vitals.weightDelta} kg)`
              : ""
          }`
        : "",
    },
    { label: "Height", value: vitals.height ? `${vitals.height} cm` : "" },
  ].filter((line) => line.value);
}

const TIER_LABEL: Record<string, string> = {
  MILD: "Mild",
  MODERATE: "Moderate",
  SEVERE: "Severe",
};

export interface RailDiagnosis {
  name: string;
  /** Severity (clinic) or status (EMR), shown as the chip. */
  status: string;
  detail: string;
}

export function mergeDiagnoses(
  clinic: JourneyDiagnosis[],
  emr: Pick<
    PatientPortalEmrCondition,
    "name" | "status" | "severity" | "diagnosedDate"
  >[],
): RailDiagnosis[] {
  const rows: RailDiagnosis[] = clinic.map((diagnosis) => {
    const graded = diagnosis.gradeTrend.filter((point) => point.grade !== null);
    return {
      name: diagnosis.name,
      status: TIER_LABEL[diagnosis.severityTier] ?? diagnosis.severityTier,
      detail: graded.length
        ? [
            diagnosis.gradeScale,
            `${graded[0].grade} → ${graded[graded.length - 1].grade}`,
          ]
            .filter(Boolean)
            .join(" ")
        : "",
    };
  });
  const seen = new Set(rows.map((row) => nameKey(row.name)));
  for (const condition of emr) {
    if (seen.has(nameKey(condition.name))) continue;
    seen.add(nameKey(condition.name));
    rows.push({
      name: condition.name,
      status: condition.status,
      detail: [
        condition.severity,
        condition.diagnosedDate ? `since ${condition.diagnosedDate}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  return rows;
}

export function mergeMedications(
  clinic: JourneyMedication[],
  emr: Pick<PatientPortalEmrMedication, "name" | "dosage" | "frequency">[],
): Array<{ name: string; regimen: string }> {
  const rows = clinic.map((medication) => ({
    name: medication.name,
    regimen: medication.regimen ?? "Active",
  }));
  const seen = new Set(rows.map((row) => nameKey(row.name)));
  for (const medication of emr) {
    if (seen.has(nameKey(medication.name))) continue;
    seen.add(nameKey(medication.name));
    rows.push({
      name: medication.name,
      regimen: medication.dosage || medication.frequency || "Active",
    });
  }
  return rows;
}

/**
 * The clinic's own record for the clinic in view: the one the portal was
 * opened for (`?tenantSlug=`), else the first.
 */
export function pickPortalClinicRecord<T extends { tenantId: string }>(
  records: T[],
  clinics: Array<{ id: string; slug: string }>,
  preferredTenantSlug: string | null,
): T | null {
  const preferredId = clinics.find(
    (clinic) => clinic.slug === preferredTenantSlug,
  )?.id;
  return (
    records.find((record) => record.tenantId === preferredId) ??
    records[0] ??
    null
  );
}

export interface PortalHealthSummary {
  /** The patient's record and every consultation's allergies. */
  allergies: string[];
  /** Conditions on record, then the active diagnoses, once each. */
  conditions: string[];
  /** The active diagnoses as Home's rail lists them. */
  diagnoses: RailDiagnosis[];
  /** The clinic's medicine list merged with the active prescribed ones. */
  medications: Array<{ name: string; regimen: string }>;
}

/**
 * One health summary for every screen that shows one - Home's rail and the
 * Profile's "Health summary" - so they cannot disagree. The Profile used to
 * read only the registration record (`patient.allergies`,
 * `patient.currentMedications`), which is empty when everything was recorded
 * in a consultation: Home showed "Dust, Latex" and 11 medicines, the Profile
 * "None recorded" and 0 (A207, A209).
 */
export function buildPortalHealthSummary(
  portalData: PatientPortalData,
  sidebar: Pick<JourneySidebar, "diagnoses" | "medications"> | null,
): PortalHealthSummary {
  const diagnoses = mergeDiagnoses(
    sidebar?.diagnoses ?? [],
    portalData.emr.conditions.filter(
      (condition) => condition.status !== "Resolved",
    ),
  );
  const medications = mergeMedications(
    sidebar?.medications ?? [],
    portalData.emr.medications.filter(
      (medication) => medication.status === "Active",
    ),
  );

  const conditions: string[] = [];
  const seen = new Set<string>();
  for (const name of [
    ...portalData.patient.medicalHistory,
    ...diagnoses.map((diagnosis) => diagnosis.name),
  ]) {
    const label = name?.trim();
    if (!label || seen.has(nameKey(label))) continue;
    seen.add(nameKey(label));
    conditions.push(label);
  }

  return {
    allergies: buildSafetyFlags(portalData).allergies,
    conditions,
    diagnoses,
    medications,
  };
}
