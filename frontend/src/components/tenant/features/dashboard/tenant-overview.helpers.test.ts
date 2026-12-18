import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  EMPTY_TENANT_DASHBOARD_OVERVIEW_DATA,
  normalizeTenantDashboardOverviewData,
} from "./tenant-overview.helpers.ts";

test("normalizeTenantDashboardOverviewData returns defaults for empty payload", () => {
  const result = normalizeTenantDashboardOverviewData();
  assert.deepEqual(result, EMPTY_TENANT_DASHBOARD_OVERVIEW_DATA);
});

test("normalizeTenantDashboardOverviewData normalizes missing and null fields safely", () => {
  const result = normalizeTenantDashboardOverviewData({
    summary: {
      todayAppointments: null,
      totalPatients: 12,
      monthlyRevenue: undefined,
      activeDoctors: 4,
      totalStaff: null,
    },
    banner: null,
    revenueTrend: [{ month: "Apr", revenue: null, patients: 24 }],
    weeklyAppointments: [{ day: "Mon", booked: undefined, completed: 4, cancelled: null }],
    departmentDistribution: [{ name: null, value: undefined, color: null }],
    todaySchedule: [{ id: null, time: null, patient: "Aarav", doctor: null, department: null, type: null, status: null }],
    recentActivity: [{ id: null, action: null, detail: null, time: null, type: null }],
    topDoctors: [{ userId: null, name: null, department: null, patients: null, rating: undefined, revenue: "1200" as never }],
    footerStats: { outstandingAmount: null, newPatientsThisWeek: 3, cancellationRate: undefined, averageDoctorRating: null },
  });

  assert.equal(result.summary.todayAppointments, 0);
  assert.equal(result.summary.totalPatients, 12);
  assert.equal(result.banner.completedToday, 0);
  assert.equal(result.revenueTrend[0]?.revenue, 0);
  assert.equal(result.weeklyAppointments[0]?.booked, 0);
  assert.equal(result.departmentDistribution[0]?.color, "#6b7280");
  assert.equal(result.todaySchedule[0]?.doctor, "");
  assert.equal(result.recentActivity[0]?.type, "appointment");
  assert.equal(result.topDoctors[0]?.revenue, 1200);
  assert.equal(result.footerStats.newPatientsThisWeek, 3);
});

test("normalizeTenantDashboardOverviewData preserves live recent activity types", () => {
  const result = normalizeTenantDashboardOverviewData({
    recentActivity: [
      {
        id: "payment:1",
        action: "Payment received",
        detail: "INR 1,500 - INV-1 - Aarav Sharma",
        time: "Just now",
        type: "payment",
      },
      {
        id: "patient:1",
        action: "New patient registered",
        detail: "Aarav Sharma",
        time: "5 min ago",
        type: "new",
      },
    ],
  } as never);

  assert.deepEqual(
    result.recentActivity.map((activity) => activity.type),
    ["payment", "new"],
  );
});

test("TenantDashboardHomePage does not carry static visible dashboard data", () => {
  const componentPath = path.join(
    import.meta.dirname,
    "TenantDashboardHomePage.tsx",
  );
  const source = fs.readFileSync(componentPath, "utf8");

  assert.match(source, /tenantDashboardService\.getOverview/);
  assert.doesNotMatch(source, /Mock data/);
  assert.doesNotMatch(source, /const recentActivities = \[/);
  assert.doesNotMatch(source, /const topDoctors = \[/);
  assert.doesNotMatch(source, /Kavita Menon|Rahul Verma|Dr\. Rajesh Kumar/);
});
