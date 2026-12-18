import { BLOOD_GROUPS, humanizeStatus, type BloodGroup } from "./blood-bank.helpers";

export const MASTER_TYPES = [
  "COMPONENT",
  "TEST_TYPE",
  "DONATION_TYPE",
  "COLLECTION_TYPE",
  "DEFERRAL_REASON",
  "REQUEST_PRIORITY",
  "RETURN_REASON",
  "TRANSFER_REASON",
  "DISPOSAL_REASON",
  "WASTAGE_REASON",
  "REACTION_CATEGORY",
] as const;
export type MasterType = (typeof MASTER_TYPES)[number];

export const masterTypeLabel = (type: string) => humanizeStatus(type);

export const SETTINGS_TABS = ["general", "banks", "masters", "rules"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/**
 * The tab named by `?tab=`, falling back to General for an unknown value, and
 * for "banks" when the caller cannot read blood banks (the tab is not shown).
 */
export function parseSettingsTab(
  value: string | null | undefined,
  canSeeBanks: boolean,
): SettingsTab {
  const tab = SETTINGS_TABS.find((candidate) => candidate === value);
  if (!tab) return "general";
  return tab === "banks" && !canSeeBanks ? "general" : tab;
}

export const DISPOSAL_REASON_CLASSES = [
  "EXPIRED",
  "REACTIVE",
  "DAMAGED",
  "STORAGE_FAILURE",
  "RETURNED_UNUSABLE",
] as const;
export const WASTAGE_REASON_CLASSES = [
  "EXPIRED",
  "DAMAGED",
  "PROCESSING",
  "STORAGE",
  "RETURNED_UNUSABLE",
] as const;

/** Report classes a reason master may carry; empty for every other type. */
export function reasonClassesFor(type: string): readonly string[] {
  if (type === "DISPOSAL_REASON") return DISPOSAL_REASON_CLASSES;
  if (type === "WASTAGE_REASON") return WASTAGE_REASON_CLASSES;
  return [];
}

export const INTERVAL_UNITS = ["DAYS", "WEEKS", "MONTHS"] as const;
export type IntervalUnitValue = (typeof INTERVAL_UNITS)[number];

/** "Donors can donate again 3 months after their last donation." */
export function describeDonationInterval(
  value: number,
  unit: IntervalUnitValue,
): string {
  if (!Number.isInteger(value) || value < 1) {
    return "Enter an interval of at least 1 to see how this rule reads.";
  }
  const noun = unit.slice(0, -1).toLowerCase();
  const span = `${value} ${value === 1 ? noun : `${noun}s`}`;
  return `Donors can donate again ${span} after their last donation.`;
}

export interface MasterOptionSource {
  code: string;
  name: string;
  isActive: boolean;
  sortOrder?: number;
}

/** Active masters only, ordered for display; the code is what other records store. */
export function buildMasterOptions(
  rows: MasterOptionSource[],
): Array<{ value: string; label: string }> {
  return rows
    .filter((row) => row.isActive)
    .sort(
      (a, b) =>
        (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.code.localeCompare(b.code),
    )
    .map((row) => ({ value: row.code, label: row.name }));
}

/**
 * Keeps already-selected codes visible even when their master has since been
 * deactivated, so saving the form cannot silently drop them.
 */
export function withSelectedOptions(
  options: Array<{ value: string; label: string }>,
  selected: string[],
): Array<{ value: string; label: string }> {
  const known = new Set(options.map((option) => option.value));
  const extra = selected
    .filter((code) => !known.has(code))
    .map((code) => ({ value: code, label: `${code} (inactive)` }));
  return [...options, ...extra];
}

export function toggleCode(list: string[], code: string): string[] {
  return list.includes(code) ? list.filter((item) => item !== code) : [...list, code];
}

export type CompatibilityMatrix = Record<string, string[]>;

export function emptyMatrix(): CompatibilityMatrix {
  return Object.fromEntries(BLOOD_GROUPS.map((group) => [group, []]));
}

/** Always one row per recipient group, in canonical order, whatever the API returned. */
export function normalizeMatrix(
  matrix: CompatibilityMatrix | null | undefined,
): CompatibilityMatrix | null {
  if (!matrix) return null;
  return Object.fromEntries(
    BLOOD_GROUPS.map((recipient) => {
      const accepted = new Set(matrix[recipient] ?? []);
      return [recipient, BLOOD_GROUPS.filter((donor) => accepted.has(donor))];
    }),
  );
}

export function toggleMatrixCell(
  matrix: CompatibilityMatrix,
  recipient: BloodGroup,
  donor: BloodGroup,
): CompatibilityMatrix {
  const current = matrix[recipient] ?? [];
  const next = current.includes(donor)
    ? current.filter((group) => group !== donor)
    : BLOOD_GROUPS.filter((group) => group === donor || current.includes(group));
  return { ...matrix, [recipient]: next };
}

/** Recipient groups with no accepted donor group: nothing could be cross-matched for them. */
export function recipientsWithoutDonors(matrix: CompatibilityMatrix): string[] {
  return BLOOD_GROUPS.filter((group) => (matrix[group] ?? []).length === 0);
}

/** "" clears the setting (null); anything else must already be a valid number. */
export function parseNullableNumber(value: string): number | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : Number(trimmed);
}

export function numberToField(value: number | null | undefined): string {
  return typeof value === "number" ? String(value) : "";
}

/**
 * Builds a master's `config` from the form while keeping keys this form does not
 * own (for example a TEST_TYPE's `mandatory`).
 */
export function buildMasterConfig(
  type: string,
  fields: { shelfLifeHours: string; reasonClass: string },
  existing: Record<string, unknown> = {},
): Record<string, unknown> {
  const config = { ...existing };
  if (type === "COMPONENT") {
    const hours = parseNullableNumber(fields.shelfLifeHours);
    if (hours === null) delete config.shelfLifeHours;
    else config.shelfLifeHours = hours;
  }
  if (reasonClassesFor(type).length > 0) {
    if (fields.reasonClass) config.reasonClass = fields.reasonClass;
    else delete config.reasonClass;
  }
  return config;
}
