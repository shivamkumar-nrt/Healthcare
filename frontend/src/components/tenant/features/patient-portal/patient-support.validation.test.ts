import assert from "node:assert/strict";
import test from "node:test";

import {
  PATIENT_SUPPORT_STATUS,
  canReplyToSupportTicket,
  patientSupportReplySchema,
  patientSupportRequestSchema,
  supportFieldForError,
} from "./patient-support.validation";
import { supportRequesterOriginLabel } from "../../../../services/support-tickets.service";

test("support request needs a subject and a real description", () => {
  const empty = patientSupportRequestSchema.safeParse({
    subject: "  ",
    message: "",
  });
  assert.equal(empty.success, false);
  const fields = empty.success
    ? []
    : empty.error.issues.map((issue) => issue.path[0]);
  assert.deepEqual([...new Set(fields)].sort(), ["message", "subject"]);

  const ok = patientSupportRequestSchema.safeParse({
    subject: "  Invoice  ",
    message: "  The invoice PDF does not open  ",
  });
  assert.equal(ok.success, true);
  assert.deepEqual(ok.success && ok.data, {
    subject: "Invoice",
    message: "The invoice PDF does not open",
  });
});

test("support request limits match the backend DTO", () => {
  assert.equal(
    patientSupportRequestSchema.safeParse({
      subject: "x".repeat(201),
      message: "long enough message",
    }).success,
    false,
  );
  assert.equal(
    patientSupportRequestSchema.safeParse({
      subject: "Subject",
      message: "x".repeat(5001),
    }).success,
    false,
  );
});

test("reply must not be blank", () => {
  assert.equal(patientSupportReplySchema.safeParse({ message: "   " }).success, false);
  assert.equal(patientSupportReplySchema.safeParse({ message: "Thanks" }).success, true);
});

test("backend validation messages map back to their field", () => {
  assert.equal(
    supportFieldForError("subject must be longer than or equal to 3 characters"),
    "subject",
  );
  assert.equal(
    supportFieldForError("message must be shorter than or equal to 5000 characters"),
    "message",
  );
  assert.equal(supportFieldForError("Too many attempts. Please wait"), null);
});

test("closed requests take no replies; every status has a label", () => {
  assert.equal(canReplyToSupportTicket("closed"), false);
  assert.equal(canReplyToSupportTicket("resolved"), true);
  for (const status of ["open", "in_progress", "resolved", "closed"] as const) {
    assert.ok(PATIENT_SUPPORT_STATUS[status].label);
  }
});

test("admin support list labels patient tickets with their clinic", () => {
  assert.equal(
    supportRequesterOriginLabel({
      requesterType: "patient",
      tenantName: "Twacha Clinic",
    }),
    "Patient · Twacha Clinic",
  );
  assert.equal(
    supportRequesterOriginLabel({ requesterType: "patient", tenantName: null }),
    "Patient",
  );
  assert.equal(
    supportRequesterOriginLabel({ requesterType: "staff", tenantName: "X" }),
    "Clinic staff",
  );
});
