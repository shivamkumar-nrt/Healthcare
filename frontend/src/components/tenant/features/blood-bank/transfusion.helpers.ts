// Pure transfusion logic (no React, no `@/` value imports) so `node --test` can load it.
import type { ObservationFormValues } from "./transfusion.validation";

export const TRANSFUSION_PERMISSIONS = {
  read: "tenant:blood_bank.transfusion:read",
  create: "tenant:blood_bank.transfusion:create",
  update: "tenant:blood_bank.transfusion:update",
  reactionRead: "tenant:blood_bank.reaction:read",
  reactionCreate: "tenant:blood_bank.reaction:create",
  reactionUpdate: "tenant:blood_bank.reaction:update",
} as const;

export const TRANSFUSION_STATUSES = [
  "STARTED",
  "COMPLETED",
  "STOPPED",
  "REACTION",
] as const;

export type TransfusionTab = "transfusions" | "reactions";

export function parseTransfusionTab(value: string | null | undefined): TransfusionTab {
  return value === "reactions" ? "reactions" : "transfusions";
}

export type TransfusionAction =
  | "view"
  | "observe"
  | "complete"
  | "stop"
  | "reportReaction";

/** Observe / complete / stop need a STARTED transfusion; a reaction can be reported from any status. */
export function getTransfusionActions(
  status: string,
  can: (slug: string) => boolean,
): TransfusionAction[] {
  const actions: TransfusionAction[] = ["view"];
  if (status === "STARTED" && can(TRANSFUSION_PERMISSIONS.update)) {
    actions.push("observe", "complete", "stop");
  }
  if (can(TRANSFUSION_PERMISSIONS.reactionCreate)) actions.push("reportReaction");
  return actions;
}

/** The fixed vitals fields in the form, in display order. */
export const VITAL_FIELDS = [
  { key: "temperature", label: "Temperature", unit: "°C", numeric: true },
  { key: "pulse", label: "Pulse", unit: "/min", numeric: true },
  { key: "bloodPressure", label: "Blood pressure", unit: "mmHg", numeric: false },
  { key: "respiratoryRate", label: "Respiratory rate", unit: "/min", numeric: true },
  { key: "spo2", label: "SpO2", unit: "%", numeric: true },
] as const;

export type VitalKey = (typeof VITAL_FIELDS)[number]["key"];

/** Builds the free-form observation object; empty fields are left out and numeric ones sent as numbers. */
export function toObservation(
  values: ObservationFormValues,
): Record<string, string | number> {
  const observation: Record<string, string | number> = {};
  for (const field of VITAL_FIELDS) {
    const raw = values[field.key].trim();
    if (raw === "") continue;
    observation[field.key] = field.numeric ? Number(raw) : raw;
  }
  const note = values.note.trim();
  if (note) observation.note = note;
  return observation;
}

export function toObservationPayload(values: ObservationFormValues) {
  return {
    observation: toObservation(values),
    ...(values.recordedAt ? { recordedAt: new Date(values.recordedAt).toISOString() } : {}),
  };
}

export interface MonitoringRow {
  key: string;
  recordedAt: string | null;
  readings: Array<{ label: string; value: string }>;
  note: string | null;
}

const META_KEYS = new Set(["recordedAt", "recordedByUserId", "note"]);

/** Turns stored entries (observation + metadata) into table rows, oldest first. Unknown keys are shown, not dropped. */
export function buildMonitoringRows(
  entries: Array<Record<string, unknown>>,
): MonitoringRow[] {
  const labels = new Map<string, { label: string; unit: string }>(
    VITAL_FIELDS.map((field) => [field.key, { label: field.label, unit: field.unit }]),
  );
  return entries
    .map((entry, index) => {
      const recordedAt =
        typeof entry.recordedAt === "string" ? entry.recordedAt : null;
      const readings = Object.entries(entry)
        .filter(([key, value]) => !META_KEYS.has(key) && value !== null && value !== "")
        .map(([key, value]) => {
          const meta = labels.get(key);
          const text = typeof value === "object" ? JSON.stringify(value) : String(value);
          return {
            label: meta?.label ?? key,
            value: meta?.unit ? `${text} ${meta.unit}` : text,
          };
        });
      return {
        key: `${recordedAt ?? "entry"}-${index}`,
        recordedAt,
        readings,
        note: typeof entry.note === "string" && entry.note ? entry.note : null,
      };
    })
    .sort((a, b) => (a.recordedAt ?? "").localeCompare(b.recordedAt ?? ""));
}

/** `datetime-local` value (no zone) for "now", for default form values. */
export function nowLocalDateTime(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

/** `datetime-local` value to an ISO instant; empty stays undefined so the server defaults to now. */
export function localDateTimeToIso(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}
