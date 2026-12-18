import assert from "node:assert/strict";
import test from "node:test";
import type { ConsultRequest } from "../../../../services/ipd-consults.service.ts";
import {
  addressee,
  consultActions,
  consultStatusLabel,
  consultTone,
  emptyRaiseConsultForm,
  formatWait,
  raiseConsultErrors,
  raiseConsultPayload,
  sortForAdmission,
} from "./consults.helpers.ts";

const request = (over: Partial<ConsultRequest> = {}): ConsultRequest => ({
  id: "c1",
  admissionId: "adm-1",
  admissionNumber: "IPD-2026-000012",
  patientId: "pat-1",
  patientName: "Aarav Sharma",
  wardName: "Medical Ward",
  bedNumber: "B4",
  departmentId: "cardio",
  departmentName: "Cardiology",
  doctorId: null,
  doctorName: null,
  urgency: "Urgent",
  reason: "Rate control in new AF",
  status: "Pending",
  requestedByUserId: "dr-ward",
  requestedByName: "Anil Ward",
  requestedAt: "2026-12-10T10:00:00.000Z",
  dueAt: "2026-12-10T14:00:00.000Z",
  waitingMinutes: 30,
  isOverdue: false,
  acceptedAt: null,
  respondedByUserId: null,
  respondedByName: null,
  respondedAt: null,
  responseNote: null,
  visitId: null,
  clinicalNoteId: null,
  canRespond: false,
  isMine: false,
  ...over,
});

test("waiting time reads in the largest units that make sense", () => {
  assert.equal(formatWait(0), "0 min");
  assert.equal(formatWait(45), "45 min");
  assert.equal(formatWait(60), "1 h");
  assert.equal(formatWait(190), "3 h 10 min");
  assert.equal(formatWait(24 * 60), "1 d");
  assert.equal(formatWait(52 * 60 + 15), "2 d 4 h");
  assert.equal(formatWait(-5), "0 min");
});

test("the addressee names whoever was asked", () => {
  assert.equal(addressee({ doctorName: null, departmentName: "Cardiology" }), "Cardiology");
  assert.equal(addressee({ doctorName: "Neha Mehta", departmentName: null }), "Neha Mehta");
  assert.equal(
    addressee({ doctorName: "Neha Mehta", departmentName: "Cardiology" }),
    "Neha Mehta (Cardiology)",
  );
  assert.equal(addressee({ doctorName: null, departmentName: null }), "Unassigned");
});

test("lateness outranks urgency in the row's tone", () => {
  assert.equal(consultTone(request({ urgency: "Routine", isOverdue: true })), "late");
  assert.equal(consultTone(request({ urgency: "Emergency" })), "emergency");
  assert.equal(consultTone(request({ urgency: "Urgent" })), "urgent");
  assert.equal(consultTone(request({ urgency: "Routine" })), "routine");
});

test("a closed consult goes quiet, however late it was", () => {
  assert.equal(
    consultTone(request({ status: "Completed", isOverdue: true, urgency: "Emergency" })),
    "closed",
  );
});

test("statuses read as the ward says them", () => {
  assert.equal(consultStatusLabel(request()), "Waiting");
  assert.equal(
    consultStatusLabel(request({ status: "Accepted", respondedByName: "Neha Mehta" })),
    "Accepted by Neha Mehta",
  );
  assert.equal(consultStatusLabel(request({ status: "Completed" })), "Answered");
  assert.equal(consultStatusLabel(request({ status: "Cancelled" })), "Withdrawn");
});

test("the specialist it is addressed to can accept, decline and complete", () => {
  assert.deepEqual(
    consultActions(request({ canRespond: true }), { respond: true, request: true }),
    { accept: true, decline: true, complete: true, withdraw: false },
  );
});

test("accepting is only offered once", () => {
  const actions = consultActions(request({ status: "Accepted", canRespond: true }), {
    respond: true,
    request: false,
  });
  assert.equal(actions.accept, false);
  assert.equal(actions.complete, true);
});

test("nobody outside the addressee is offered an answer", () => {
  assert.deepEqual(
    consultActions(request({ canRespond: false }), { respond: true, request: true }),
    { accept: false, decline: false, complete: false, withdraw: false },
  );
});

test("holding the permission is not enough without being asked, and vice versa", () => {
  const asked = request({ canRespond: true });
  assert.equal(consultActions(asked, { respond: false, request: false }).accept, false);
});

test("only the asker may withdraw, and only while it is open", () => {
  assert.equal(
    consultActions(request({ isMine: true }), { respond: false, request: true }).withdraw,
    true,
  );
  assert.equal(
    consultActions(request({ isMine: true, status: "Completed" }), {
      respond: false,
      request: true,
    }).withdraw,
    false,
  );
});

test("a closed consult offers nothing", () => {
  for (const status of ["Completed", "Declined", "Cancelled"] as const) {
    assert.deepEqual(
      consultActions(request({ status, canRespond: true, isMine: true }), {
        respond: true,
        request: true,
      }),
      { accept: false, decline: false, complete: false, withdraw: false },
    );
  }
});

test("open consults come first on the admission, then newest", () => {
  const sorted = sortForAdmission([
    request({ id: "old-done", status: "Completed", requestedAt: "2026-12-01T00:00:00.000Z" }),
    request({ id: "new-done", status: "Declined", requestedAt: "2026-12-09T00:00:00.000Z" }),
    request({ id: "open-old", status: "Pending", requestedAt: "2026-12-05T00:00:00.000Z" }),
    request({ id: "open-new", status: "Accepted", requestedAt: "2026-12-10T00:00:00.000Z" }),
  ]);
  assert.deepEqual(
    sorted.map((r) => r.id),
    ["open-new", "open-old", "new-done", "old-done"],
  );
});

test("the raise form wants an addressee and a question", () => {
  const blank = emptyRaiseConsultForm();
  assert.deepEqual(Object.keys(raiseConsultErrors(blank)).sort(), ["department", "reason"]);
  assert.deepEqual(
    Object.keys(raiseConsultErrors({ ...blank, target: "doctor", reason: "Advise on AF" })),
    ["doctor"],
  );
  assert.deepEqual(
    raiseConsultErrors({ ...blank, departmentId: "cardio", reason: "Advise on AF" }),
    {},
  );
});

test("the payload carries only the addressee the form is set to", () => {
  assert.deepEqual(
    raiseConsultPayload({
      target: "department",
      departmentId: "cardio",
      doctorId: "dr-left-over",
      urgency: "Urgent",
      reason: "  Advise on AF ",
    }),
    { urgency: "Urgent", reason: "Advise on AF", departmentId: "cardio" },
  );
  assert.deepEqual(
    raiseConsultPayload({
      target: "doctor",
      departmentId: "cardio-left-over",
      doctorId: "dr-mehta",
      urgency: "Emergency",
      reason: "Advise on AF",
    }),
    { urgency: "Emergency", reason: "Advise on AF", doctorId: "dr-mehta" },
  );
});
