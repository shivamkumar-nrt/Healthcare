import type {
  PrescriptionTemplate,
  PrescriptionTemplateDiagnosis,
  PrescriptionTemplateItem,
} from "@/services/prescription-templates.service";
import { diagnosisKey } from "./start-consultation-diagnosis.helpers";

/**
 * Prescription templates on the consultation page (18-11-2026): which ones a
 * consultation's diagnoses bring up, and what selecting one adds. Templates
 * are made in Medical Masters. Pure, so the rules are tested without the page.
 */

export const TEMPLATE_SUGGESTION_LIMIT = 3;

/**
 * The templates saved for any of this consultation's diagnoses, in the order
 * the server sent them (most recently used first), at most three.
 */
export function matchingTemplates(
  templates: readonly PrescriptionTemplate[],
  diagnoses: readonly PrescriptionTemplateDiagnosis[],
  limit = TEMPLATE_SUGGESTION_LIMIT,
): PrescriptionTemplate[] {
  const keys = new Set(
    diagnoses
      .filter((diagnosis) => diagnosis.code.trim() || diagnosis.description.trim())
      .map(diagnosisKey),
  );
  if (keys.size === 0) return [];
  return templates
    .filter((template) =>
      template.diagnoses.some((diagnosis) => keys.has(diagnosisKey(diagnosis))),
    )
    .slice(0, limit);
}

/** How a medicine is recognised as already prescribed: its id, else its name. */
function medicineKeys(row: {
  medication: string;
  medicineId?: string | null;
}): string[] {
  const keys: string[] = [];
  if (row.medicineId) keys.push(`id:${row.medicineId}`);
  const name = row.medication.trim().toLowerCase();
  if (name) keys.push(`name:${name}`);
  return keys;
}

/**
 * What applying a template adds to the rows already on the page: its
 * medicines not yet prescribed, and how many were skipped as duplicates.
 * Nothing already entered is changed or removed.
 */
export function mergeTemplateRows(
  existing: ReadonlyArray<{ medication: string; medicineId?: string | null }>,
  items: readonly PrescriptionTemplateItem[],
): { toAdd: PrescriptionTemplateItem[]; skipped: number } {
  const seen = new Set(existing.flatMap(medicineKeys));
  const toAdd: PrescriptionTemplateItem[] = [];
  let skipped = 0;
  for (const item of items) {
    const keys = medicineKeys(item);
    if (keys.length === 0) continue;
    if (keys.some((key) => seen.has(key))) {
      skipped += 1;
      continue;
    }
    keys.forEach((key) => seen.add(key));
    toAdd.push(item);
  }
  return { toAdd, skipped };
}
