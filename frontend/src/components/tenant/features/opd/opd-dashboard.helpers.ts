import type {
  AppointmentDashboardConsultationItem,
  AppointmentDashboardDepartmentLoadItem,
  AppointmentDashboardPatientFlowPoint,
  AppointmentDashboardRecentActivityItem,
  AppointmentDashboardResponse,
  AppointmentDashboardVisitTypeBreakdownItem,
} from "@/services/appointments.service";

export interface NormalizedOpdDashboardData {
  appointmentDate: string;
  kpis: {
    totalToday: number;
    inQueue: number;
    inProgress: number;
    avgWaitMinutes: number;
    todayRevenue: number;
  };
  secondaryStats: {
    completedToday: number;
    followUpsDue: number;
    noShows: number;
    teleconsultsToday: number;
  };
  patientFlow7Days: AppointmentDashboardPatientFlowPoint[];
  visitTypeBreakdown: AppointmentDashboardVisitTypeBreakdownItem[];
  departmentLoad: AppointmentDashboardDepartmentLoadItem[];
  recentActivity: AppointmentDashboardRecentActivityItem[];
  todayConsultations: AppointmentDashboardConsultationItem[];
}

const DEFAULT_COLORS: Record<
  AppointmentDashboardVisitTypeBreakdownItem["name"],
  string
> = {
  "New Visit": "var(--brand-primary)",
  "Follow-up": "#10b981",
  "Walk-in": "#f59e0b",
  Emergency: "#ef4444",
  Teleconsult: "#8b5cf6",
};

const EMPTY_BREAKDOWN: AppointmentDashboardVisitTypeBreakdownItem[] = [
  { name: "New Visit", value: 0, color: DEFAULT_COLORS["New Visit"] },
  { name: "Follow-up", value: 0, color: DEFAULT_COLORS["Follow-up"] },
  { name: "Walk-in", value: 0, color: DEFAULT_COLORS["Walk-in"] },
  { name: "Emergency", value: 0, color: DEFAULT_COLORS.Emergency },
  { name: "Teleconsult", value: 0, color: DEFAULT_COLORS.Teleconsult },
];

export const EMPTY_OPD_DASHBOARD_DATA: NormalizedOpdDashboardData = {
  appointmentDate: "",
  kpis: {
    totalToday: 0,
    inQueue: 0,
    inProgress: 0,
    avgWaitMinutes: 0,
    todayRevenue: 0,
  },
  secondaryStats: {
    completedToday: 0,
    followUpsDue: 0,
    noShows: 0,
    teleconsultsToday: 0,
  },
  patientFlow7Days: [],
  visitTypeBreakdown: EMPTY_BREAKDOWN,
  departmentLoad: [],
  recentActivity: [],
  todayConsultations: [],
};

function toFiniteNumber(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  const parsed = Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeOpdDashboardData(
  input?: AppointmentDashboardResponse | null,
): NormalizedOpdDashboardData {
  if (!input) {
    return EMPTY_OPD_DASHBOARD_DATA;
  }

  const breakdownByName = new Map(
    (input.visitTypeBreakdown ?? []).map((item) => [item.name, item]),
  );

  return {
    appointmentDate: input.appointmentDate ?? "",
    kpis: {
      totalToday: toFiniteNumber(input.kpis?.totalToday),
      inQueue: toFiniteNumber(input.kpis?.inQueue),
      inProgress: toFiniteNumber(input.kpis?.inProgress),
      avgWaitMinutes: toFiniteNumber(input.kpis?.avgWaitMinutes),
      todayRevenue: toFiniteNumber(input.kpis?.todayRevenue),
    },
    secondaryStats: {
      completedToday: toFiniteNumber(input.secondaryStats?.completedToday),
      followUpsDue: toFiniteNumber(input.secondaryStats?.followUpsDue),
      noShows: toFiniteNumber(input.secondaryStats?.noShows),
      teleconsultsToday: toFiniteNumber(input.secondaryStats?.teleconsultsToday),
    },
    patientFlow7Days: Array.isArray(input.patientFlow7Days)
      ? input.patientFlow7Days
      : [],
    visitTypeBreakdown: EMPTY_BREAKDOWN.map((fallback) => {
      const found = breakdownByName.get(fallback.name);
      if (!found) {
        return fallback;
      }
      return {
        name: found.name,
        value: toFiniteNumber(found.value),
        color: found.color || fallback.color,
      };
    }),
    departmentLoad: Array.isArray(input.departmentLoad)
      ? input.departmentLoad
      : [],
    recentActivity: Array.isArray(input.recentActivity)
      ? input.recentActivity
      : [],
    todayConsultations: Array.isArray(input.todayConsultations)
      ? input.todayConsultations
      : [],
  };
}

export function getPatientInitials(name: string): string {
  const initials = name
    .split(" ")
    .map((part) => part.trim().charAt(0))
    .filter(Boolean)
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return initials || "NA";
}
