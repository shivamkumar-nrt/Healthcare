import { isUuid, joinRefs, stripInternalRefs } from "@/lib/display-ref";

export type AuditDetailView = "activity" | "login-history" | "data-changes";

const TITLES: Record<AuditDetailView, string> = {
  activity: "Activity Details",
  "login-history": "Login Details",
  "data-changes": "Data Change Details",
};

/** The drawer heading for the tab it was opened from. */
export function auditDetailHeading(
  view: AuditDetailView,
  entry: { action?: string | null; resource?: string | null; userName?: string | null },
): { title: string; description: string } {
  const subject = view === "login-history" ? entry.userName : entry.resource;
  return { title: TITLES[view], description: joinRefs([entry.action, subject]) };
}

export interface AuditChangeRow {
  key: string;
  label: string;
  before: string;
  after: string;
  changed: boolean;
}

/** `id`, `roomTypeId`, `branch_id`: links between records, never shown. */
const ID_FIELD = /^id$|Id$|_id$/;

function shown(value: unknown): string {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "string" && isUuid(value)) return "—";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return stripInternalRefs(text) || "—";
}

/** Before/after rows for the Data Changes table, with ids and uuids left out. */
export function auditChangeRows(
  oldValue: Record<string, unknown> | null | undefined,
  newValue: Record<string, unknown> | null | undefined,
): AuditChangeRow[] {
  const keys = new Set([...Object.keys(oldValue ?? {}), ...Object.keys(newValue ?? {})]);
  return Array.from(keys)
    .filter((key) => !ID_FIELD.test(key))
    .map((key) => {
      const before = shown(oldValue?.[key]);
      const after = shown(newValue?.[key]);
      return {
        key,
        label: key.replace(/_/g, " ").replace(/([A-Z])/g, " $1").trim().replace(/^./, (c) => c.toUpperCase()),
        before,
        after,
        changed: JSON.stringify(oldValue?.[key]) !== JSON.stringify(newValue?.[key]),
      };
    })
    .filter((row) => row.before !== "—" || row.after !== "—");
}
