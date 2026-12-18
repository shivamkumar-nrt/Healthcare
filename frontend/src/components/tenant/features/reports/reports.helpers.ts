import type {
  ReportsAnalyticsData,
  ReportsStatCard,
} from "@/services/reports.service";

const emptyStats: ReportsStatCard[] = [];

export const EMPTY_REPORTS_ANALYTICS: ReportsAnalyticsData = {
  stats: {
    overview: emptyStats,
    revenue: emptyStats,
    patients: emptyStats,
    appointments: emptyStats,
    lab: emptyStats,
    pharmacy: emptyStats,
    procedures: emptyStats,
    communications: emptyStats,
    audit: emptyStats,
  },
  monthlyRevenue: [],
  revenueByDept: [],
  dailyRevenue: [],
  patientTrends: [],
  patientDemographics: [],
  topConditions: [],
  appointmentData: [],
  appointmentsByType: [],
  doctorPerformance: [],
  labTestVolume: [],
  labTAT: [],
  labCategoryBreakdown: [],
  sampleRejectionRate: [],
};

function arrayOrEmpty<T>(value: T[] | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

export function normalizeReportsAnalyticsData(
  input?: Partial<ReportsAnalyticsData> | null,
): ReportsAnalyticsData {
  return {
    stats: {
      overview: arrayOrEmpty(input?.stats?.overview),
      revenue: arrayOrEmpty(input?.stats?.revenue),
      patients: arrayOrEmpty(input?.stats?.patients),
      appointments: arrayOrEmpty(input?.stats?.appointments),
      lab: arrayOrEmpty(input?.stats?.lab),
      pharmacy: arrayOrEmpty(input?.stats?.pharmacy),
      procedures: arrayOrEmpty(input?.stats?.procedures),
      communications: arrayOrEmpty(input?.stats?.communications),
      audit: arrayOrEmpty(input?.stats?.audit),
    },
    monthlyRevenue: arrayOrEmpty(input?.monthlyRevenue),
    revenueByDept: arrayOrEmpty(input?.revenueByDept),
    dailyRevenue: arrayOrEmpty(input?.dailyRevenue),
    patientTrends: arrayOrEmpty(input?.patientTrends),
    patientDemographics: arrayOrEmpty(input?.patientDemographics),
    topConditions: arrayOrEmpty(input?.topConditions),
    appointmentData: arrayOrEmpty(input?.appointmentData),
    appointmentsByType: arrayOrEmpty(input?.appointmentsByType),
    doctorPerformance: arrayOrEmpty(input?.doctorPerformance),
    labTestVolume: arrayOrEmpty(input?.labTestVolume),
    labTAT: arrayOrEmpty(input?.labTAT),
    labCategoryBreakdown: arrayOrEmpty(input?.labCategoryBreakdown),
    sampleRejectionRate: arrayOrEmpty(input?.sampleRejectionRate),
  };
}
