import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  EMPTY_OPD_DASHBOARD_DATA,
  getPatientInitials,
  normalizeOpdDashboardData,
} from "./opd-dashboard.helpers.ts";

describe("opd dashboard helpers", () => {
  test("returns empty defaults when payload is missing", () => {
    const normalized = normalizeOpdDashboardData();

    assert.deepEqual(normalized, EMPTY_OPD_DASHBOARD_DATA);
  });

  test("normalizes numeric values and preserves provided sections", () => {
    const normalized = normalizeOpdDashboardData({
      appointmentDate: "2026-03-26",
      kpis: {
        totalToday: 12,
        inQueue: 4,
        inProgress: 2,
        avgWaitMinutes: Number.NaN,
        todayRevenue: 15200,
      },
      secondaryStats: {
        completedToday: 7,
        followUpsDue: 3,
        noShows: 1,
        teleconsultsToday: 2,
      },
      patientFlow7Days: [{ date: "26 Mar", appointments: 12, walkins: 2, teleconsult: 1 }],
      visitTypeBreakdown: [{ name: "Follow-up", value: 5, color: "#00ff00" }],
      departmentLoad: [{ dept: "Cardiology", patients: 6 }],
      recentActivity: [
        {
          id: "appointment:1",
          action: "Consultation completed",
          detail: "Dr. Rajesh Kumar — Aarav Sharma (Cardiology)",
          time: "10 min ago",
          type: "completed",
        },
      ],
      todayConsultations: [
        {
          id: "appointment-1",
          tokenNo: "T-001",
          patientId: "patient-1",
          patientName: "Aarav Sharma",
          patientAge: 41,
          patientGender: "Male",
          doctorId: "doctor-1",
          doctorName: "Dr. Rajesh Kumar",
          department: "Cardiology",
          type: "Follow-up",
          mode: "In-Person",
          status: "Completed",
          fee: 1500,
        },
      ],
    });

    assert.equal(normalized.appointmentDate, "2026-03-26");
    assert.equal(normalized.kpis.avgWaitMinutes, 0);
    assert.equal(
      normalized.visitTypeBreakdown.find((item) => item.name === "Follow-up")?.value,
      5,
    );
    assert.equal(normalized.departmentLoad.length, 1);
    assert.equal(normalized.recentActivity.length, 1);
    assert.equal(normalized.todayConsultations.length, 1);
  });

  test("builds patient initials safely", () => {
    assert.equal(getPatientInitials("Aarav Sharma"), "AS");
    assert.equal(getPatientInitials(""), "NA");
  });
});
