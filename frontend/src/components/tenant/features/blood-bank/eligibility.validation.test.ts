import test from "node:test";
import assert from "node:assert/strict";
import {
  createAssessmentSchema,
  emptyAssessmentFormValues,
  toAssessmentPayload,
} from "./eligibility.validation.ts";

const schema = createAssessmentSchema(() => "2026-10-05");
const base = { ...emptyAssessmentFormValues, donorId: "d-1", bloodBankId: "b-1" };

function paths(values: unknown): string[] {
  const result = schema.safeParse(values);
  return result.success ? [] : result.error.issues.map((i) => String(i.path[0]));
}

test("requires donor and blood bank", () => {
  assert.deepEqual(paths(emptyAssessmentFormValues).sort(), ["bloodBankId", "donorId"]);
});

test("eligible and pending review need no reason", () => {
  assert.deepEqual(paths({ ...base, status: "ELIGIBLE" }), []);
  assert.deepEqual(paths({ ...base, status: "PENDING_REVIEW" }), []);
});

test("any deferral requires a reason", () => {
  assert.ok(
    paths({ ...base, status: "PERMANENTLY_DEFERRED", reason: " " }).includes("reason"),
  );
  assert.deepEqual(
    paths({ ...base, status: "PERMANENTLY_DEFERRED", reason: "Positive screening" }),
    [],
  );
});

test("temporary deferral requires a future deferred-until date", () => {
  const temp = { ...base, status: "TEMPORARILY_DEFERRED", reason: "Fever" };
  assert.ok(paths(temp).includes("deferredUntil"));
  assert.ok(paths({ ...temp, deferredUntil: "2026-10-05" }).includes("deferredUntil"));
  assert.ok(paths({ ...temp, deferredUntil: "2026-09-01" }).includes("deferredUntil"));
  assert.deepEqual(paths({ ...temp, deferredUntil: "2026-10-06" }), []);
});

test("deferred-until is not required or sent for other statuses", () => {
  const payload = toAssessmentPayload({
    ...base,
    status: "PERMANENTLY_DEFERRED",
    reason: "x",
    deferredUntil: "2030-01-01",
  });
  assert.equal("deferredUntil" in payload, false);
});

test("payload includes only filled optional fields", () => {
  const payload = toAssessmentPayload({
    ...base,
    status: "TEMPORARILY_DEFERRED",
    reason: " Fever ",
    deferredUntil: "2026-12-01",
    donationType: "WHOLE_BLOOD",
    screeningIds: ["s-1"],
  });
  assert.deepEqual(payload, {
    donorId: "d-1",
    bloodBankId: "b-1",
    status: "TEMPORARILY_DEFERRED",
    donationType: "WHOLE_BLOOD",
    reason: "Fever",
    deferredUntil: "2026-12-01",
    screeningIds: ["s-1"],
  });
});
