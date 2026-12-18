import type { AdmissionResponseDto } from "@/services/ipd-admissions.service";

type Row = Pick<
  AdmissionResponseDto,
  | "id"
  | "patientName"
  | "status"
  | "admissionType"
  | "admittedOn"
  | "dischargedOn"
  | "expectedDischarge"
  | "departmentName"
  | "ward"
  | "bedNumber"
  | "provisionalDiagnosis"
>;

export interface TrendPoint {
  date: string;
  admissions: number;
  discharges: number;
}

export interface ActivityItem {
  id: string;
  kind: "admitted" | "discharged";
  title: string;
  detail: string;
  at: string;
}

/** The local calendar date of an instant, as YYYY-MM-DD. */
export function localDay(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const isDischargeStatus = (status: string) => status !== "Active";

/**
 * Everything the IPD dashboard shows, worked out from one branch's admissions.
 * Dates are the user's local calendar days, the same days the screens show.
 */
export function buildDashboardStats(admissions: Row[], now: Date = new Date()) {
  const today = localDay(now);
  const active = admissions.filter((a) => a.status === "Active");

  const admittedToday = admissions.filter((a) => localDay(a.admittedOn) === today);
  const dischargedToday = admissions.filter(
    (a) => isDischargeStatus(a.status) && a.dischargedOn && localDay(a.dischargedOn) === today,
  );
  const dueForDischarge = active.filter((a) => a.expectedDischarge && a.expectedDischarge.slice(0, 10) <= today);

  const stayDays = active.map((a) => {
    const start = Date.parse(localDay(a.admittedOn));
    const end = Date.parse(today);
    return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
  });
  const avgStayDays = stayDays.length
    ? Math.round((stayDays.reduce((sum, d) => sum + d, 0) / stayDays.length) * 10) / 10
    : 0;

  const trend: TrendPoint[] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const day = new Date(now);
    day.setDate(day.getDate() - offset);
    const key = localDay(day);
    trend.push({
      date: day.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
      admissions: admissions.filter((a) => localDay(a.admittedOn) === key).length,
      discharges: admissions.filter(
        (a) => isDischargeStatus(a.status) && a.dischargedOn && localDay(a.dischargedOn) === key,
      ).length,
    });
  }

  const byDepartment = new Map<string, number>();
  for (const a of active) {
    const name = a.departmentName?.trim() || "No department";
    byDepartment.set(name, (byDepartment.get(name) ?? 0) + 1);
  }
  const departments = [...byDepartment.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

  const events: ActivityItem[] = [];
  for (const a of admissions) {
    events.push({
      id: `${a.id}-in`,
      kind: "admitted",
      title: a.admissionType === "Emergency" ? "Emergency admission" : "New admission",
      detail: `${a.patientName} — ${a.ward} / ${a.bedNumber}`,
      at: a.admittedOn,
    });
    if (isDischargeStatus(a.status) && a.dischargedOn) {
      events.push({
        id: `${a.id}-out`,
        kind: "discharged",
        title: a.status === "LAMA" ? "Left against advice" : a.status === "Transferred" ? "Referred out" : "Discharged",
        detail: `${a.patientName} — ${a.ward} / ${a.bedNumber}`,
        at: a.dischargedOn,
      });
    }
  }
  events.sort((x, y) => Date.parse(y.at) - Date.parse(x.at));

  return {
    activeCount: active.length,
    admittedToday: admittedToday.length,
    admittedTodayEmergency: admittedToday.filter((a) => a.admissionType === "Emergency").length,
    admittedTodayPlanned: admittedToday.filter((a) => a.admissionType !== "Emergency").length,
    dischargedToday: dischargedToday.length,
    dueForDischarge: dueForDischarge.length,
    avgStayDays,
    trend,
    departments,
    recentActivity: events.slice(0, 6),
  };
}

/** "5 min ago", "3 h ago", "2 d ago". */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}
