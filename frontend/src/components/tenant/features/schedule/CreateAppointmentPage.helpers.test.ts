import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  ensureAppointmentDoctorSchedule,
  isPermissionDeniedError,
  mapAppointmentDoctorsToQuickBook,
  normalizeAppointmentPaymentMethod,
  normalizeAppointmentTime,
  resolveAppointmentPageMetadata,
  resolveLoggedInDoctorId,
} from "./CreateAppointmentPage.helpers.ts";

describe("create appointment page helpers", () => {
  test("maps appointment doctor metadata into quick-book schedules", () => {
    const schedules = mapAppointmentDoctorsToQuickBook(
      [
        {
          id: "doctor-1",
          fullName: "Dr. Maya Rao",
          specialization: "Cardiology",
          departmentId: "dept-1",
          departmentName: "Cardiology",
          branchId: null,
          branchName: null,
          fee: 800,
          experience: 12,
          languages: ["English"],
          videoConsult: true,
        },
      ],
      "branch-1",
    );

    assert.deepEqual(schedules, [
      {
        doctorId: "doctor-1",
        doctorName: "Dr. Maya Rao",
        department: "Cardiology",
        departmentId: "dept-1",
        specialization: "Cardiology",
        color: "var(--brand-primary)",
        branchId: "branch-1",
        sessions: [],
      },
    ]);
  });

  test("ensures the edited appointment doctor remains selectable", () => {
    const schedules = ensureAppointmentDoctorSchedule(
      [
        {
          doctorId: "doctor-1",
          doctorName: "Dr. Maya Rao",
          department: "Department",
          specialization: "",
          color: "var(--brand-primary)",
          branchId: "branch-1",
          sessions: [],
        },
      ],
      {
        doctorId: "doctor-1",
        doctorName: "Dr. Maya Rao",
        departmentId: "dept-1",
        departmentName: "Cardiology",
        branchId: "branch-1",
        doctorSpecialization: "Cardiology",
      },
    );

    assert.deepEqual(schedules, [
      {
        doctorId: "doctor-1",
        doctorName: "Dr. Maya Rao",
        department: "Cardiology",
        departmentId: "dept-1",
        specialization: "Cardiology",
        color: "var(--brand-primary)",
        branchId: "branch-1",
        sessions: [],
      },
    ]);
  });

  test("detects permission-denied API failures for fallback handling", () => {
    assert.equal(
      isPermissionDeniedError(new Error("Permission denied")),
      true,
    );
    assert.equal(
      isPermissionDeniedError(new Error("Network error")),
      false,
    );
    assert.equal(isPermissionDeniedError("Permission denied"), false);
  });

  test("normalizes appointment edit time values for slot selection", () => {
    assert.equal(normalizeAppointmentTime("10:15:00"), "10:15");
    assert.equal(normalizeAppointmentTime("9:05"), "09:05");
    assert.equal(normalizeAppointmentTime(null), "");
  });

  test("normalizes appointment billing method values for edit prefill", () => {
    assert.equal(normalizeAppointmentPaymentMethod("upi"), "UPI");
    assert.equal(normalizeAppointmentPaymentMethod("Razorpay - Card"), "Card");
    assert.equal(normalizeAppointmentPaymentMethod("razorpay"), "UPI");
    assert.equal(
      normalizeAppointmentPaymentMethod("Bank Transfer"),
      "Bank Transfer",
    );
    assert.equal(normalizeAppointmentPaymentMethod("unknown"), undefined);
  });

  test("keeps doctor metadata when patient lookup fails", () => {
    const metadata = resolveAppointmentPageMetadata({
      doctorSchedulesResult: {
        status: "fulfilled",
        value: [
          {
            doctorId: "doctor-1",
            doctorName: "Dr. Maya Rao",
            department: "Cardiology",
            specialization: "Cardiology",
            color: "var(--brand-primary)",
            branchId: "branch-1",
            sessions: [],
          },
        ],
      },
      patientItemsResult: {
        status: "rejected",
        reason: new Error("Permission denied"),
      },
    });

    assert.equal(metadata.blockingError, null);
    assert.deepEqual(metadata.doctorSchedules, [
      {
        doctorId: "doctor-1",
        doctorName: "Dr. Maya Rao",
        department: "Cardiology",
        specialization: "Cardiology",
        color: "var(--brand-primary)",
        branchId: "branch-1",
        sessions: [],
      },
    ]);
    assert.equal(metadata.patientItems, undefined);
  });

  test("blocks the page when doctor metadata fails", () => {
    const metadata = resolveAppointmentPageMetadata({
      doctorSchedulesResult: {
        status: "rejected",
        reason: new Error("Permission denied"),
      },
      patientItemsResult: {
        status: "fulfilled",
        value: [],
      },
    });

    assert.equal(metadata.doctorSchedules, undefined);
    assert.deepEqual(metadata.patientItems, []);
    assert.equal(
      metadata.blockingError instanceof Error &&
        metadata.blockingError.message,
      "Permission denied",
    );
  });

  test("resolves the logged-in doctor when the current user is a doctor in the schedule list", () => {
    const doctorId = resolveLoggedInDoctorId({
      schedules: [
        {
          doctorId: "doctor-1",
          doctorName: "Dr. Maya Rao",
          department: "Cardiology",
          specialization: "Cardiology",
          color: "var(--brand-primary)",
          branchId: "branch-1",
          sessions: [],
        },
      ],
      userId: "doctor-1",
      roleName: "Doctor",
    });

    assert.equal(doctorId, "doctor-1");
  });

  test("does not lock the doctor selector for non-doctor users", () => {
    const doctorId = resolveLoggedInDoctorId({
      schedules: [
        {
          doctorId: "admin-1",
          doctorName: "Dr. Admin User",
          department: "Administration",
          specialization: "",
          color: "var(--brand-primary)",
          branchId: "branch-1",
          sessions: [],
        },
      ],
      userId: "admin-1",
      roleName: "Administrator",
    });

    assert.equal(doctorId, undefined);
  });
});
