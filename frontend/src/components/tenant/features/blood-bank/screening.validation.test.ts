import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyScreeningFormValues,
  screeningActions,
  screeningCancelSchema,
  screeningFormSchema,
  screeningResultSchema,
  toIsoInstant,
} from "./screening.validation.ts";

const valid = {
  ...emptyScreeningFormValues,
  donorId: "d-1",
  bloodBankId: "b-1",
  testType: "HB",
};

test("screening requires donor, blood bank and test type", () => {
  const result = screeningFormSchema.safeParse(emptyScreeningFormValues);
  assert.equal(result.success, false);
  const paths = result.success ? [] : result.error.issues.map((i) => i.path[0]);
  assert.deepEqual(paths.sort(), ["bloodBankId", "donorId", "testType"]);
  assert.equal(screeningFormSchema.safeParse(valid).success, true);
});

test("screening cannot be dated in the future", () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  assert.equal(
    screeningFormSchema.safeParse({ ...valid, screenedAt: future }).success,
    false,
  );
  const past = new Date(Date.now() - 3_600_000).toISOString();
  assert.equal(
    screeningFormSchema.safeParse({ ...valid, screenedAt: past }).success,
    true,
  );
});

test("sample id length is capped", () => {
  assert.equal(
    screeningFormSchema.safeParse({ ...valid, sampleId: "x".repeat(81) }).success,
    false,
  );
});

test("result: acceptable needs no text, reactive and rejected do", () => {
  assert.equal(
    screeningResultSchema.safeParse({ resultStatus: "ACCEPTABLE", result: "" }).success,
    true,
  );
  assert.equal(
    screeningResultSchema.safeParse({ resultStatus: "REACTIVE", result: "  " }).success,
    false,
  );
  assert.equal(
    screeningResultSchema.safeParse({ resultStatus: "REJECTED", result: "Low Hb" }).success,
    true,
  );
  assert.equal(
    screeningResultSchema.safeParse({ resultStatus: "PENDING", result: "" }).success,
    false,
  );
});

test("cancel requires a reason", () => {
  assert.equal(screeningCancelSchema.safeParse({ reason: " " }).success, false);
  assert.equal(screeningCancelSchema.safeParse({ reason: "Wrong donor" }).success, true);
});

test("verified and cancelled screenings expose no actions", () => {
  assert.deepEqual(screeningActions({ resultStatus: "PENDING", verified: false }), {
    canRecordResult: true,
    canVerify: false,
    canCancel: true,
  });
  assert.deepEqual(screeningActions({ resultStatus: "ACCEPTABLE", verified: false }), {
    canRecordResult: true,
    canVerify: true,
    canCancel: true,
  });
  const locked = { canRecordResult: false, canVerify: false, canCancel: false };
  assert.deepEqual(screeningActions({ resultStatus: "ACCEPTABLE", verified: true }), locked);
  assert.deepEqual(screeningActions({ resultStatus: "CANCELLED", verified: false }), locked);
});

test("toIsoInstant ignores blank and invalid input", () => {
  assert.equal(toIsoInstant(""), undefined);
  assert.equal(toIsoInstant("nope"), undefined);
  assert.match(toIsoInstant("2026-01-02T03:04") ?? "", /^\d{4}-\d{2}-\d{2}T/);
});

test("result: an optional lab report must be a PDF or image under 10 MB", () => {
  const base = { resultStatus: "ACCEPTABLE" as const, result: "" };
  const file = (type: string, size: number) =>
    ({ name: "report", type, size }) as unknown as File;

  assert.equal(screeningResultSchema.safeParse(base).success, true);
  assert.equal(
    screeningResultSchema.safeParse({ ...base, reportFile: null }).success,
    true,
  );
  for (const type of ["application/pdf", "image/png", "image/jpeg"]) {
    assert.equal(
      screeningResultSchema.safeParse({ ...base, reportFile: file(type, 1024) }).success,
      true,
    );
  }
  assert.equal(
    screeningResultSchema.safeParse({ ...base, reportFile: file("text/html", 1024) }).success,
    false,
  );
  assert.equal(
    screeningResultSchema.safeParse({ ...base, reportFile: file("application/pdf", 0) }).success,
    false,
  );
  assert.equal(
    screeningResultSchema.safeParse({
      ...base,
      reportFile: file("application/pdf", 10 * 1024 * 1024 + 1),
    }).success,
    false,
  );
});
