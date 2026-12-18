export interface SummaryInput {
  units: number;
  components: {
    available: number;
    reserved: number;
    issued: number;
    quarantine: number;
    expired: number;
    disposalPending: number;
    disposed: number;
    nearExpiry: number | null;
  };
  wastage: { count: number; volumeMl: number };
  pendingRequests: number;
  today: { collections: number; issues: number; transfusions: number };
  activeDonors: number;
}

export interface SummaryStat {
  label: string;
  /** `null` means "not configured"; the UI must never render it as 0. */
  value: number | null;
  hint?: string;
  color?: string;
  /** Tab the figure belongs to, when one exists. */
  href?: string;
}

/** Summary totals in display order. Near expiry stays `null` until configured. */
export function buildSummaryStats(summary: SummaryInput): SummaryStat[] {
  const c = summary.components;
  return [
    { label: "Units", value: summary.units, href: "/blood-bank/inventory" },
    { label: "Available", value: c.available, color: "#10b981", href: "/blood-bank/inventory" },
    { label: "Reserved", value: c.reserved, color: "#3b82f6", href: "/blood-bank/inventory" },
    { label: "Issued", value: c.issued, color: "#3b82f6", href: "/blood-bank/inventory" },
    { label: "Quarantine", value: c.quarantine, color: "#f59e0b", href: "/blood-bank/inventory" },
    { label: "Near expiry", value: c.nearExpiry, color: "#f97316", href: "/blood-bank/inventory" },
    { label: "Expired", value: c.expired, color: "#ef4444", href: "/blood-bank/inventory" },
    { label: "Disposal pending", value: c.disposalPending, color: "#f97316", href: "/blood-bank/inventory" },
    { label: "Disposed", value: c.disposed, color: "#6b7280", href: "/blood-bank/inventory" },
    {
      label: "Wastage",
      value: summary.wastage.count,
      hint: `${summary.wastage.volumeMl} mL`,
      color: "#ef4444",
    },
    { label: "Pending requests", value: summary.pendingRequests, color: "#f59e0b" },
    { label: "Collections today", value: summary.today.collections, href: "/blood-bank/collections" },
    { label: "Issues today", value: summary.today.issues },
    { label: "Transfusions today", value: summary.today.transfusions },
    { label: "Active donors", value: summary.activeDonors, href: "/blood-bank/donors" },
  ];
}

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** `2026-09` -> `Sep 26`; anything else is returned unchanged. */
export function formatMonthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const index = Number(match[2]) - 1;
  if (index < 0 || index > 11) return month;
  return `${MONTH_NAMES[index]} ${match[1].slice(2)}`;
}

export interface MonthPoint {
  month: string;
  count: number;
  volumeMl?: number;
}

/** Chronological chart rows keyed for recharts. */
export function toTrendRows(
  points: MonthPoint[] | null | undefined,
): Array<{ month: string; label: string; count: number }> {
  return [...(points ?? [])]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((point) => ({
      month: point.month,
      label: formatMonthLabel(point.month),
      count: point.count,
    }));
}

export function hasTrendData(points: MonthPoint[] | null | undefined): boolean {
  return (points ?? []).some((point) => point.count > 0);
}

export interface GroupRowInput {
  bloodGroup: string;
  available: number;
  reserved: number;
  nearExpiry: number | null;
  critical: boolean;
  pendingRequests: number;
}

/** Only the API decides a group is critical; with no threshold we say so instead. */
export function describeGroupStock(
  row: GroupRowInput,
  thresholdConfigured: boolean,
): { critical: boolean; note: string | null } {
  if (!thresholdConfigured) {
    return { critical: false, note: "Threshold not configured" };
  }
  return { critical: row.critical, note: null };
}

export function formatNullableCount(value: number | null | undefined): string {
  return typeof value === "number" ? String(value) : "Not configured";
}

export function formatPercent(value: number | null | undefined): string {
  return typeof value === "number" ? `${Math.round(value * 100)}%` : "—";
}
