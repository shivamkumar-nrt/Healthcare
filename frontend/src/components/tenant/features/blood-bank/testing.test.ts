import test from "node:test";
import assert from "node:assert/strict";
import { computeTestProgress } from "./testing.helpers.ts";
import { reasonSchema, testResultFormSchema } from "./testing.validation.ts";

const t = (
  testType: string,
  resultStatus: string,
  verified = false,
) => ({ testType, resultStatus, verifiedAt: verified ? "2026-10-05T10:00:00Z" : null });

const REQUIRED = ["HIV", "HBSAG", "HCV"];

test("none configured: never releasable, backend-style reason", () => {
  const progress = computeTestProgress([t("HIV", "ACCEPTABLE", true)], []);
  assert.equal(progress.configured, false);
  assert.equal(progress.canRelease, false);
  assert.match(progress.blockedReason ?? "", /No mandatory unit tests are configured/);
});

test("missing tests: nothing recorded", () => {
  const progress = computeTestProgress([], REQUIRED);
  assert.equal(progress.recorded, 0);
  assert.ok(progress.rows.every((row) => row.state === "MISSING"));
  assert.equal(progress.canRelease, false);
  assert.match(progress.blockedReason ?? "", /3 mandatory tests still need/);
});

test("pending placeholder rows do not count as recorded", () => {
  const progress = computeTestProgress(
    [t("HIV", "PENDING"), t("HBSAG", "ACCEPTABLE", true), t("HCV", "PENDING")],
    REQUIRED,
  );
  assert.equal(progress.rows[0].state, "PENDING");
  assert.equal(progress.recorded, 1);
  assert.equal(progress.verified, 1);
  assert.equal(progress.canRelease, false);
});

test("unverified acceptable results block release until verified", () => {
  const progress = computeTestProgress(
    [t("HIV", "ACCEPTABLE", true), t("HBSAG", "ACCEPTABLE"), t("HCV", "ACCEPTABLE", true)],
    REQUIRED,
  );
  assert.equal(progress.summary, "3/3 recorded · 2/3 verified");
  assert.equal(progress.canRelease, false);
  assert.match(progress.blockedReason ?? "", /1 acceptable result still need verification/);
});

test("reactive result: adverse and not releasable even if the rest is verified", () => {
  const progress = computeTestProgress(
    [t("HIV", "REACTIVE"), t("HBSAG", "ACCEPTABLE", true), t("HCV", "ACCEPTABLE", true)],
    REQUIRED,
  );
  assert.equal(progress.hasAdverse, true);
  assert.equal(progress.rows[0].state, "ADVERSE");
  assert.equal(progress.canRelease, false);
  assert.match(progress.blockedReason ?? "", /cannot be released/);
});

test("rejected result outside the mandatory list still blocks release", () => {
  const progress = computeTestProgress(
    [
      t("HIV", "ACCEPTABLE", true),
      t("HBSAG", "ACCEPTABLE", true),
      t("HCV", "ACCEPTABLE", true),
      t("MALARIA", "REJECTED"),
    ],
    REQUIRED,
  );
  assert.equal(progress.hasAdverse, true);
  assert.equal(progress.canRelease, false);
});

test("cancelled results are ignored; a re-recorded acceptable one counts", () => {
  const progress = computeTestProgress(
    [t("HIV", "CANCELLED"), t("HIV", "ACCEPTABLE", true), t("HBSAG", "ACCEPTABLE", true), t("HCV", "ACCEPTABLE", true)],
    REQUIRED,
  );
  assert.equal(progress.canRelease, true);
  assert.equal(progress.blockedReason, null);
  assert.equal(progress.summary, "3/3 recorded · 3/3 verified");
});

test("test result form validation", () => {
  const valid = {
    testType: "HIV",
    result: "Non reactive",
    resultStatus: "ACCEPTABLE",
    remarks: "",
    labReference: "",
  };
  assert.equal(testResultFormSchema.safeParse(valid).success, true);
  assert.equal(testResultFormSchema.safeParse({ ...valid, testType: "" }).success, false);
  assert.equal(testResultFormSchema.safeParse({ ...valid, result: "   " }).success, false);
  assert.equal(testResultFormSchema.safeParse({ ...valid, resultStatus: "PENDING" }).success, false);
  assert.equal(testResultFormSchema.safeParse({ ...valid, labReference: "x".repeat(81) }).success, false);
});

test("reject / cancel reason needs 3 to 1000 characters", () => {
  assert.equal(reasonSchema.safeParse({ reason: "no" }).success, false);
  assert.equal(reasonSchema.safeParse({ reason: "Hemolysed sample" }).success, true);
  assert.equal(reasonSchema.safeParse({ reason: "x".repeat(1001) }).success, false);
});
