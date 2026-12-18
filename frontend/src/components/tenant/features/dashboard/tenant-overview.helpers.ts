import type { TenantDashboardOverviewResponse } from "@/services/tenant-dashboard.service";

export interface NormalizedTenantDashboardOverviewData {
  summary: {
    todayAppointments: number;
    totalPatients: number;
    monthlyRevenue: number;
    activeDoctors: number;
    totalStaff: number;
  };
  banner: {
    completedToday: number;
    inProgressToday: number;
    upcomingToday: number;
  };
  revenueTrend: Array<{
    month: string;
    revenue: number;
    patients: number;
  }>;
  weeklyAppointments: Array<{
    day: string;
    booked: number;
    completed: number;
    cancelled: number;
  }>;
  departmentDistribution: Array<{
    name: string;
    value: number;
    color: string;
  }>;
  todaySchedule: Array<{
    id: string;
    time: string;
    patient: string;
    doctor: string;
    department: string;
    type: string;
    status: string;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    detail: string;
    time: string;
    type: string;
  }>;
  topDoctors: Array<{
    userId: string;
    name: string;
    department: string;
    patients: number;
    rating: number;
    revenue: number;
  }>;
  footerStats: {
    outstandingAmount: number;
    newPatientsThisWeek: number;
    cancellationRate: number;
    averageDoctorRating: number;
  };
}

function toFiniteNumber(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  const parsed = Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export const EMPTY_TENANT_DASHBOARD_OVERVIEW_DATA: NormalizedTenantDashboardOverviewData =
  {
    summary: {
      todayAppointments: 0,
      totalPatients: 0,
      monthlyRevenue: 0,
      activeDoctors: 0,
      totalStaff: 0,
    },
    banner: {
      completedToday: 0,
      inProgressToday: 0,
      upcomingToday: 0,
    },
    revenueTrend: [],
    weeklyAppointments: [],
    departmentDistribution: [],
    todaySchedule: [],
    recentActivity: [],
    topDoctors: [],
    footerStats: {
      outstandingAmount: 0,
      newPatientsThisWeek: 0,
      cancellationRate: 0,
      averageDoctorRating: 0,
    },
  };

export function normalizeTenantDashboardOverviewData(
  input?: TenantDashboardOverviewResponse | null,
): NormalizedTenantDashboardOverviewData {
  if (!input) {
    return EMPTY_TENANT_DASHBOARD_OVERVIEW_DATA;
  }

  return {
    summary: {
      todayAppointments: toFiniteNumber(input.summary?.todayAppointments),
      totalPatients: toFiniteNumber(input.summary?.totalPatients),
      monthlyRevenue: toFiniteNumber(input.summary?.monthlyRevenue),
      activeDoctors: toFiniteNumber(input.summary?.activeDoctors),
      totalStaff: toFiniteNumber(input.summary?.totalStaff),
    },
    banner: {
      completedToday: toFiniteNumber(input.banner?.completedToday),
      inProgressToday: toFiniteNumber(input.banner?.inProgressToday),
      upcomingToday: toFiniteNumber(input.banner?.upcomingToday),
    },
    revenueTrend: Array.isArray(input.revenueTrend)
      ? input.revenueTrend.map((item) => ({
          month: item?.month ?? "",
          revenue: toFiniteNumber(item?.revenue),
          patients: toFiniteNumber(item?.patients),
        }))
      : [],
    weeklyAppointments: Array.isArray(input.weeklyAppointments)
      ? input.weeklyAppointments.map((item) => ({
          day: item?.day ?? "",
          booked: toFiniteNumber(item?.booked),
          completed: toFiniteNumber(item?.completed),
          cancelled: toFiniteNumber(item?.cancelled),
        }))
      : [],
    departmentDistribution: Array.isArray(input.departmentDistribution)
      ? input.departmentDistribution.map((item) => ({
          name: item?.name ?? "",
          value: toFiniteNumber(item?.value),
          color: item?.color ?? "#6b7280",
        }))
      : [],
    todaySchedule: Array.isArray(input.todaySchedule)
      ? input.todaySchedule.map((item) => ({
          id: item?.id ?? "",
          time: item?.time ?? "",
          patient: item?.patient ?? "",
          doctor: item?.doctor ?? "",
          department: item?.department ?? "",
          type: item?.type ?? "",
          status: item?.status ?? "Upcoming",
        }))
      : [],
    recentActivity: Array.isArray(input.recentActivity)
      ? input.recentActivity.map((item) => ({
          id: item?.id ?? "",
          action: item?.action ?? "",
          detail: item?.detail ?? "",
          time: item?.time ?? "",
          type: item?.type ?? "appointment",
        }))
      : [],
    topDoctors: Array.isArray(input.topDoctors)
      ? input.topDoctors.map((item) => ({
          userId: item?.userId ?? "",
          name: item?.name ?? "",
          department: item?.department ?? "",
          patients: toFiniteNumber(item?.patients),
          rating: toFiniteNumber(item?.rating),
          revenue: toFiniteNumber(item?.revenue),
        }))
      : [],
    footerStats: {
      outstandingAmount: toFiniteNumber(input.footerStats?.outstandingAmount),
      newPatientsThisWeek: toFiniteNumber(input.footerStats?.newPatientsThisWeek),
      cancellationRate: toFiniteNumber(input.footerStats?.cancellationRate),
      averageDoctorRating: toFiniteNumber(input.footerStats?.averageDoctorRating),
    },
  };
}
