import { ApiEndpoints } from '@/config/api';
import { clientApi } from '@/lib/client-api';

export interface DashboardMetric {
  value: number;
}

export interface DashboardComparison {
  change: number;
  changePercent: number;
}

export interface DashboardOverviewData {
  generatedAt: string;
  stats: {
    totalTenants: DashboardMetric;
    activeSubscriptions: DashboardMetric;
    monthlyRevenue: DashboardMetric;
    totalUsers: DashboardMetric;
  };
  comparisons: {
    totalTenants: DashboardComparison;
    activeSubscriptions: DashboardComparison;
    monthlyRevenue: DashboardComparison;
    totalUsers: DashboardComparison;
  };
  revenueTrend: Array<{
    month: string;
    revenue: number;
    subscriptions: number;
  }>;
  planDistribution: Array<{
    name: string;
    value: number;
    color: string;
  }>;
  recentActivity: Array<{
    tenant: string;
    action: string;
    time: string;
    type: 'upgrade' | 'new' | 'payment' | 'renewal' | 'warning';
  }>;
  topTenants: Array<{
    name: string;
    plan: string;
    users: number;
    mrr: number;
    status: 'active' | 'trial' | 'inactive';
  }>;
}

export const dashboardService = {
  getOverview: async (): Promise<DashboardOverviewData> => {
    return clientApi<DashboardOverviewData>(ApiEndpoints.Dashboard.Overview);
  },
};

