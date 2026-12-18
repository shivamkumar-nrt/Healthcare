import assert from "node:assert/strict";
import test from "node:test";

import { buildDashboardStats, timeAgo } from "./dashboard-stats";

const NOW = new Date(2026, 9, 7, 15, 0, 0); // 7 Oct 2026, 15:00 local

const at = (day: number, hour = 10) => new Date(2026, 9, day, hour, 0, 0).toISOString();

function row(over: Record<string, unknown>) {
  return {
    id: "a",
    patientName: "Aarav Sharma",
    status: "Active",
    admissionType: "Planned",
    admittedOn: at(7),
    dischargedOn: null,
    expectedDischarge: null,
    departmentName: null,
    ward: "General Ward",
    bedNumber: "B1",
    provisionalDiagnosis: "Dengue",
    ...over,
  } as Parameters<typeof buildDashboardStats>[0][number];
}

test("an empty branch shows zeros, not sample numbers", () => {
  const stats = buildDashboardStats([], NOW);
  assert.equal(stats.activeCount, 0);
  assert.equal(stats.admittedToday, 0);
  assert.equal(stats.avgStayDays, 0);
  assert.equal(stats.trend.length, 7);
  assert.ok(stats.trend.every((p) => p.admissions === 0 && p.discharges === 0));
  assert.deepEqual(stats.departments, []);
  assert.deepEqual(stats.recentActivity, []);
});

test("today's admissions split into emergency and planned", () => {
  const stats = buildDashboardStats(
    [
      row({ id: "1", admissionType: "Emergency" }),
      row({ id: "2", admissionType: "Planned" }),
      row({ id: "3", admissionType: "Referral" }),
      row({ id: "4", admittedOn: at(5) }),
    ],
    NOW,
  );
  assert.equal(stats.admittedToday, 3);
  assert.equal(stats.admittedTodayEmergency, 1);
  assert.equal(stats.admittedTodayPlanned, 2);
  assert.equal(stats.activeCount, 4);
});

test("discharges today count every way an admission can end", () => {
  const stats = buildDashboardStats(
    [
      row({ id: "1", status: "Discharged", dischargedOn: at(7, 9) }),
      row({ id: "2", status: "LAMA", dischargedOn: at(7, 11) }),
      row({ id: "3", status: "Discharged", dischargedOn: at(6, 11) }),
    ],
    NOW,
  );
  assert.equal(stats.dischargedToday, 2);
  assert.equal(stats.activeCount, 0);
});

test("due for discharge counts today and overdue, not future or unset", () => {
  const stats = buildDashboardStats(
    [
      row({ id: "1", expectedDischarge: "2026-10-05" }),
      row({ id: "2", expectedDischarge: "2026-10-07" }),
      row({ id: "3", expectedDischarge: "2026-10-09" }),
      row({ id: "4", expectedDischarge: null }),
      row({ id: "5", status: "Discharged", expectedDischarge: "2026-10-01", dischargedOn: at(6) }),
    ],
    NOW,
  );
  assert.equal(stats.dueForDischarge, 2);
});

test("average stay counts calendar days, both ends", () => {
  const stats = buildDashboardStats(
    [row({ id: "1", admittedOn: at(7) }), row({ id: "2", admittedOn: at(5) })],
    NOW,
  );
  assert.equal(stats.avgStayDays, 2); // (1 + 3) / 2
});

test("the 7-day trend ends today and counts each day separately", () => {
  const stats = buildDashboardStats(
    [
      row({ id: "1", admittedOn: at(7) }),
      row({ id: "2", admittedOn: at(7, 8) }),
      row({ id: "3", admittedOn: at(1), status: "Discharged", dischargedOn: at(4) }),
      row({ id: "4", admittedOn: at(30 - 25) }),
    ],
    NOW,
  );
  const last = stats.trend[6];
  assert.equal(last.admissions, 2);
  assert.equal(stats.trend[0].date, new Date(2026, 9, 1).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }));
  assert.equal(stats.trend[0].admissions, 1);
  assert.equal(stats.trend[3].discharges, 1);
});

test("departments cover active patients only, biggest first", () => {
  const stats = buildDashboardStats(
    [
      row({ id: "1", departmentName: "Cardiology" }),
      row({ id: "2", departmentName: "Cardiology" }),
      row({ id: "3", departmentName: "Orthopedics" }),
      row({ id: "4", departmentName: null }),
      row({ id: "5", departmentName: "Urology", status: "Discharged", dischargedOn: at(6) }),
    ],
    NOW,
  );
  assert.deepEqual(stats.departments, [
    { name: "Cardiology", value: 2 },
    { name: "No department", value: 1 },
    { name: "Orthopedics", value: 1 },
  ]);
});

test("recent activity lists admissions and discharges newest first, six at most", () => {
  const rows = Array.from({ length: 5 }, (_, i) =>
    row({ id: `p${i}`, admittedOn: at(7, 1 + i), patientName: `P${i}` }),
  );
  rows.push(row({ id: "x", status: "Discharged", admittedOn: at(3), dischargedOn: at(7, 14), patientName: "Gone" }));
  rows.push(row({ id: "y", admittedOn: at(7, 13), admissionType: "Emergency", patientName: "Late" }));
  const { recentActivity } = buildDashboardStats(rows, NOW);
  assert.equal(recentActivity.length, 6);
  assert.deepEqual(
    recentActivity.slice(0, 2).map((e) => [e.kind, e.detail.split(" — ")[0]]),
    [["discharged", "Gone"], ["admitted", "Late"]],
  );
  assert.equal(recentActivity[1].title, "Emergency admission");
});

test("time ago reads naturally", () => {
  assert.equal(timeAgo(new Date(2026, 9, 7, 14, 59, 40).toISOString(), NOW), "just now");
  assert.equal(timeAgo(new Date(2026, 9, 7, 14, 30).toISOString(), NOW), "30 min ago");
  assert.equal(timeAgo(new Date(2026, 9, 7, 9).toISOString(), NOW), "6 h ago");
  assert.equal(timeAgo(new Date(2026, 9, 4, 15).toISOString(), NOW), "3 d ago");
});
