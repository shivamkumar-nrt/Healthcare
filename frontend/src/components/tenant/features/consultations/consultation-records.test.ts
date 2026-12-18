import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { mapAppointmentToConsultation } from "./consultation-records.helpers.ts";

describe("consultation-records mapper", () => {
  test("never uses the appointment uuid as the display id", () => {
    const mapped = mapAppointmentToConsultation({
      id: "01a19bd1-d73b-7054-9d8c-a61cd980cb10",
      tokenNumber: null,
      patientId: "patient-1",
      patientName: "Aarav Sharma",
      appointmentDate: "2026-03-26",
      startTime: "09:00",
      endTime: "09:20",
      status: "scheduled",
    } as never);

    assert.equal(mapped.displayId, "—");
  });

  test("maps core appointment fields into consultation record", () => {
    const mapped = mapAppointmentToConsultation({
      id: "appointment-1",
      tokenNumber: "T-001",
      patientId: "patient-1",
      patientNumber: "P-001",
      patientName: "Aarav Sharma",
      patientAge: 41,
      patientGender: "male",
      doctorId: "doctor-1",
      doctorName: "Dr. Rajesh Kumar",
      departmentName: "Cardiology",
      branchName: "Main Branch",
      appointmentDate: "2026-03-26",
      startTime: "09:00",
      endTime: "09:20",
      visitType: "OPD",
      status: "completed",
      reason: "Follow-up blood pressure review",
      notes: "Patient stable",
      fee: 950,
      paymentStatus: "Pending",
      vitalsSummary: null,
      prescriptionCount: 2,
    } as never);

    assert.equal(mapped.displayId, "T-001");
    assert.equal(mapped.type, "Follow-up");
    assert.equal(mapped.mode, "In-Person");
    assert.equal(mapped.status, "Completed");
    assert.equal(mapped.duration, "20 min");
    assert.equal(mapped.fee, 950);
    assert.equal(mapped.paymentStatus, "Pending");
    assert.equal(mapped.prescriptions, 2);
  });

  // A212: the EMR checks the doctor's slots for a follow-up date, which
  // needs the visit's branch and its visit type as the API names them.
  test("keeps the branch id and the API visit type for the availability check", () => {
    const mapped = mapAppointmentToConsultation({
      id: "appointment-3",
      tokenNumber: "T-003",
      patientId: "patient-1",
      patientNumber: "P-001",
      patientName: "Aarav Sharma",
      patientAge: 41,
      patientGender: "male",
      doctorId: "doctor-1",
      doctorName: "Dr. Rajesh Kumar",
      departmentName: "Cardiology",
      branchId: "branch-1",
      branchName: "Main Branch",
      appointmentDate: "2026-03-26",
      startTime: "09:00",
      endTime: "09:20",
      visitType: "Teleconsultation",
      status: "in_consultation",
      reason: null,
      notes: null,
      vitalsSummary: null,
    } as never);

    assert.equal(mapped.branchId, "branch-1");
    assert.equal(mapped.apiVisitType, "Teleconsultation");
  });

  test("uses safe fallbacks for missing/unknown values", () => {
    const mapped = mapAppointmentToConsultation({
      id: "appointment-2",
      tokenNumber: null,
      patientId: "patient-2",
      patientNumber: "P-002",
      patientName: "Neha Kapoor",
      patientAge: null,
      patientGender: null,
      doctorId: "doctor-2",
      doctorName: "Dr. Sneha Nair",
      departmentName: "General Medicine",
      branchName: "Main Branch",
      appointmentDate: "2026-03-26",
      startTime: "invalid-time",
      endTime: "09:20",
      visitType: "Teleconsultation",
      status: "unknown_status",
      reason: "",
      notes: "",
      vitalsSummary: null,
      prescriptionCount: 0,
    } as never);

    assert.equal(mapped.tokenNo, "—");
    assert.equal(mapped.patientAge, 0);
    assert.equal(mapped.patientGender, "Unknown");
    assert.equal(mapped.mode, "Video");
    assert.equal(mapped.status, "Waiting");
    assert.equal(mapped.duration, null);
    assert.equal(mapped.type, "New Visit");
    // No invoice on the record: say so, never a made-up "Pending".
    assert.equal(mapped.paymentStatus, "No invoice");
    assert.equal(mapped.apiStatus, "unknown_status");
    assert.deepEqual(mapped.services, []);
    assert.equal(mapped.visitNature, "New Consultation");
  });
});
