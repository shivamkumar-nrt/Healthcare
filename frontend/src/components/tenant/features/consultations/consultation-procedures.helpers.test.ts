import { strict as assert } from "node:assert";
import test from "node:test";
import {
  buildAppointmentProcedureSyncPayload,
  buildExpandedPackageDrafts,
  canEditConsultationProcedure,
  createEmptyConsultationProcedureDraft,
  getProceduresMissingSchedule,
  mapLinkedProcedureToDraft,
} from "./consultation-procedures.helpers.ts";

test("createEmptyConsultationProcedureDraft applies consultation defaults", () => {
  const draft = createEmptyConsultationProcedureDraft({
    doctorId: "doctor-1",
    doctorName: "Dr. Test",
    branchId: "branch-1",
    branchName: "Main Branch",
    scheduledDate: "2026-04-23",
  });

  assert.equal(draft.doctorId, "doctor-1");
  assert.equal(draft.branchId, "branch-1");
  assert.equal(draft.scheduledDate, "2026-04-23");
  assert.equal(draft.status, "Scheduled");
  assert.equal(draft.consentStatus, "Pending");
});

test("mapLinkedProcedureToDraft preserves persisted identifiers", () => {
  const draft = mapLinkedProcedureToDraft({
    scheduledCaseId: "scheduled-1",
    sourceAppointmentId: "appointment-1",
    procedureId: "procedure-1",
    procedureCode: "PROC-001",
    procedureName: "Echo Guided Procedure",
    departmentName: "Cardiology",
    patientId: "patient-1",
    patientName: "Ravi",
    doctorId: "doctor-1",
    doctorName: "Dr. Test",
    branchId: "branch-1",
    branchName: "Main Branch",
    roomId: "room-1",
    roomLabel: "Room A",
    scheduledDate: "2026-04-23",
    scheduledTime: "10:00",
    status: "Scheduled",
    consentStatus: "Pending",
    anesthesiaType: "Local",
    anesthesiologist: "Dr. Ana",
    specialInstructions: "Monitor fasting",
    createdAt: "2026-04-23T09:00:00.000Z",
    updatedAt: "2026-04-23T09:00:00.000Z",
  });

  assert.equal(draft.scheduledCaseId, "scheduled-1");
  assert.equal(draft.roomId, "room-1");
  assert.equal(draft.anesthesiaType, "Local");
});

test("mapLinkedProcedureToDraft maps deferred package booking rows", () => {
  const draft = mapLinkedProcedureToDraft({
    scheduledCaseId: null,
    sourceAppointmentId: "appointment-1",
    procedureBookingId: "procedure-booking-1",
    packageItemIndex: 1,
    bookingType: "package",
    packageId: "package-1",
    packageName: "Smoke Hysteroscopy Package",
    isDeferredBooking: true,
    procedureId: "procedure-1",
    procedureCode: "PROC-001",
    procedureName: "Diagnostic Hysteroscopy",
    departmentName: null,
    patientId: "patient-1",
    patientName: "Anil",
    doctorId: "doctor-1",
    doctorName: "Dr. Test",
    branchId: "branch-1",
    branchName: "Main Branch",
    roomId: null,
    roomLabel: null,
    scheduledDate: "2026-05-26",
    scheduledTime: "12:15",
    status: "Scheduled",
    consentStatus: "Pending",
    anesthesiaType: "None",
    anesthesiologist: null,
    specialInstructions: null,
    createdAt: "2026-05-26T06:00:00.000Z",
    updatedAt: "2026-05-26T06:00:00.000Z",
  });

  assert.equal(draft.draftId, "procedure-booking-1-1");
  assert.equal(draft.packageItemIndex, 1);
  assert.equal(draft.packageName, "Smoke Hysteroscopy Package");
  assert.equal(draft.procedureName, "Diagnostic Hysteroscopy");
  assert.equal(draft.scheduledDate, "");
  assert.equal(draft.scheduledTime, "");
  assert.equal(draft.isDeferredBooking, true);
  assert.equal(canEditConsultationProcedure(draft), true);
});

test("buildAppointmentProcedureSyncPayload trims optional text fields", () => {
  const payload = buildAppointmentProcedureSyncPayload([
    {
      draftId: "draft-1",
      scheduledCaseId: "scheduled-1",
      procedureId: "procedure-1",
      doctorId: "doctor-1",
      branchId: "branch-1",
      roomId: "room-1",
      roomLabel: "Room A",
      scheduledDate: "2026-04-23",
      scheduledTime: "10:00",
      consentStatus: " Pending ",
      status: "Scheduled",
      anesthesiaType: "Local",
      anesthesiologist: "  Dr. Ana  ",
      specialInstructions: "  Monitor fasting  ",
    },
  ]);

  assert.deepEqual(payload, {
    items: [
      {
        scheduledCaseId: "scheduled-1",
        procedureId: "procedure-1",
        doctorId: "doctor-1",
        branchId: "branch-1",
        roomId: "room-1",
        roomLabel: "Room A",
        scheduledDate: "2026-04-23",
        scheduledTime: "10:00",
        consentStatus: "Pending",
        status: "Scheduled",
        anesthesiaType: "Local",
        anesthesiologist: "Dr. Ana",
        specialInstructions: "Monitor fasting",
      },
    ],
  });
});

test("buildAppointmentProcedureSyncPayload skips incomplete deferred booking placeholders", () => {
  const payload = buildAppointmentProcedureSyncPayload([
    {
      draftId: "procedure-booking-1",
      procedureBookingId: "procedure-booking-1",
      packageItemIndex: 1,
      bookingType: "package",
      packageId: "package-1",
      packageName: "Smoke Hysteroscopy Package",
      isDeferredBooking: true,
      procedureId: "",
      doctorId: "doctor-1",
      branchId: "branch-1",
      scheduledDate: "2026-05-26",
      scheduledTime: "12:15",
      consentStatus: "Pending",
      status: "Scheduled",
      anesthesiaType: "None",
      anesthesiologist: "",
      specialInstructions: "",
    },
  ]);

  assert.deepEqual(payload, { items: [] });
});

test("buildAppointmentProcedureSyncPayload includes scheduled deferred bookings after procedure selection", () => {
  const payload = buildAppointmentProcedureSyncPayload([
    {
      draftId: "procedure-booking-1",
      procedureBookingId: "procedure-booking-1",
      packageItemIndex: 1,
      bookingType: "package",
      packageId: "package-1",
      packageName: "Smoke Hysteroscopy Package",
      isDeferredBooking: true,
      procedureId: "procedure-1",
      doctorId: "doctor-1",
      branchId: "branch-1",
      scheduledDate: "2026-05-26",
      scheduledTime: "12:15",
      consentStatus: "Pending",
      status: "Scheduled",
      anesthesiaType: "None",
      anesthesiologist: "",
      specialInstructions: "",
    },
  ]);

  assert.equal(payload.items.length, 1);
  assert.equal(payload.items[0].procedureBookingId, "procedure-booking-1");
  assert.equal(payload.items[0].packageItemIndex, 1);
  assert.equal(payload.items[0].procedureId, "procedure-1");
  assert.equal(payload.items[0].doctorId, "doctor-1");
});

test("buildExpandedPackageDrafts expands a package into per-procedure drafts with shared scheduling", () => {
  const drafts = buildExpandedPackageDrafts({
    packageId: "package-1",
    packageName: "Wound Care Bundle",
    departmentName: "Surgery",
    procedures: [
      { procedureId: "proc-1", name: "Wound debridement", code: "WD-01" },
      { procedureId: "proc-2", name: "Dressing change", code: "DC-02" },
      { procedureId: "", name: "Dropped (no id)", code: "X" },
    ],
    doctorId: "doctor-1",
    doctorName: "Dr. Kapoor",
    branchId: "branch-1",
    branchName: "Main Branch",
    roomId: "room-1",
    roomLabel: "OT-1",
    scheduledDate: "2026-06-24",
    scheduledTime: "10:00",
    consentStatus: "Pending",
    status: "Scheduled",
    anesthesiaType: "None",
    anesthesiologist: "",
    specialInstructions: "",
  });

  assert.equal(drafts.length, 2); // line without a procedureId is dropped
  assert.equal(drafts[0].procedureId, "proc-1");
  assert.equal(drafts[0].packageItemIndex, 1);
  assert.equal(drafts[1].procedureId, "proc-2");
  assert.equal(drafts[1].packageItemIndex, 2);
  assert.equal(drafts[0].bookingType, "package");
  assert.equal(drafts[0].packageId, "package-1");
  assert.equal(drafts[0].packageName, "Wound Care Bundle");
  assert.equal(drafts[0].scheduledDate, "2026-06-24");
  assert.equal(drafts[0].scheduledTime, "10:00");
  assert.equal(drafts[0].roomId, "room-1");
  assert.equal(drafts[0].doctorId, "doctor-1");
  assert.notEqual(drafts[0].draftId, drafts[1].draftId);
});

test("canEditConsultationProcedure blocks checked-out, cancelled and not-available rows", () => {
  assert.equal(canEditConsultationProcedure({ status: "Scheduled" }), true);
  assert.equal(
    canEditConsultationProcedure({
      status: "Scheduled",
      isDeferredBooking: true,
    }),
    true,
  );
  assert.equal(canEditConsultationProcedure({ status: "Checked Out" }), false);
  assert.equal(canEditConsultationProcedure({ status: "Not Available" }), false);
  assert.equal(canEditConsultationProcedure({ status: "Cancelled" }), false);
});

test("getProceduresMissingSchedule returns procedure rows without date or time", () => {
  const missing = getProceduresMissingSchedule([
    {
      draftId: "deferred-1",
      procedureBookingId: "booking-1",
      packageItemIndex: 1,
      isDeferredBooking: true,
      procedureId: "procedure-1",
      doctorId: "doctor-1",
      branchId: "branch-1",
      scheduledDate: "",
      scheduledTime: "",
      consentStatus: "Pending",
      status: "Scheduled",
      anesthesiaType: "None",
      anesthesiologist: "",
      specialInstructions: "",
    },
    {
      draftId: "scheduled-1",
      procedureId: "procedure-2",
      doctorId: "doctor-1",
      branchId: "branch-1",
      scheduledDate: "2026-05-26",
      scheduledTime: "12:15",
      consentStatus: "Pending",
      status: "Scheduled",
      anesthesiaType: "None",
      anesthesiologist: "",
      specialInstructions: "",
    },
    {
      draftId: "placeholder-1",
      procedureId: "",
      doctorId: "doctor-1",
      branchId: "branch-1",
      scheduledDate: "",
      scheduledTime: "",
      consentStatus: "Pending",
      status: "Scheduled",
      anesthesiaType: "None",
      anesthesiologist: "",
      specialInstructions: "",
    },
  ]);

  assert.deepEqual(
    missing.map((item) => item.draftId),
    ["deferred-1"],
  );
});
