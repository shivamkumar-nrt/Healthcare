import test from "node:test";
import assert from "node:assert/strict";
import { returnCreateSchema, returnEvaluateSchema } from "./return.validation.ts";
import {
  getReturnRowActions,
  RETURN_PERMISSIONS,
  toEvaluatePayload,
  toReturnPayload,
} from "./return.helpers.ts";

const allow = (...slugs: string[]) => (slug: string) => slugs.includes(slug);

test("return create needs an issue and a reason", () => {
  const ok = { issueId: "i1", reason: "TEMP_BREACH", condition: "", remarks: "" };
  assert.equal(returnCreateSchema.safeParse(ok).success, true);
  assert.equal(returnCreateSchema.safeParse({ ...ok, issueId: "" }).success, false);
  assert.equal(returnCreateSchema.safeParse({ ...ok, reason: "" }).success, false);
  assert.equal(
    returnCreateSchema.safeParse({ ...ok, condition: "x".repeat(2001) }).success,
    false,
  );
});

test("return payload drops blank optional text", () => {
  assert.deepEqual(
    toReturnPayload({ issueId: "i1", reason: "R", condition: " ", remarks: " ok " }),
    { issueId: "i1", reason: "R", remarks: "ok" },
  );
});

const evalBase = {
  outcome: "QUARANTINE" as const,
  evaluation: "Seal intact",
  disposalReasonCode: "",
  disposalCategory: "",
};

test("evaluation note is required (min 3 chars)", () => {
  assert.equal(returnEvaluateSchema.safeParse(evalBase).success, true);
  assert.equal(
    returnEvaluateSchema.safeParse({ ...evalBase, evaluation: "ab" }).success,
    false,
  );
  assert.equal(
    returnEvaluateSchema.safeParse({ ...evalBase, evaluation: "   " }).success,
    false,
  );
});

test("DISPOSAL_PENDING requires a disposal reason, other outcomes do not", () => {
  const disposal = { ...evalBase, outcome: "DISPOSAL_PENDING" as const };
  const missing = returnEvaluateSchema.safeParse(disposal);
  assert.equal(missing.success, false);
  if (!missing.success) {
    assert.equal(missing.error.issues[0].path[0], "disposalReasonCode");
  }
  assert.equal(
    returnEvaluateSchema.safeParse({ ...disposal, disposalReasonCode: "HAEMOLYSED" })
      .success,
    true,
  );
  assert.equal(
    returnEvaluateSchema.safeParse({ ...evalBase, outcome: "AVAILABLE" }).success,
    true,
  );
  assert.equal(
    returnEvaluateSchema.safeParse({ ...evalBase, outcome: "RESTOCK" }).success,
    false,
  );
});

test("evaluate payload only carries disposal fields for DISPOSAL_PENDING", () => {
  assert.deepEqual(
    toEvaluatePayload({ ...evalBase, disposalReasonCode: "STALE", disposalCategory: "X" }),
    { outcome: "QUARANTINE", evaluation: "Seal intact" },
  );
  assert.deepEqual(
    toEvaluatePayload({
      ...evalBase,
      outcome: "DISPOSAL_PENDING",
      disposalReasonCode: "HAEMOLYSED",
      disposalCategory: " bag ",
    }),
    {
      outcome: "DISPOSAL_PENDING",
      evaluation: "Seal intact",
      disposalReasonCode: "HAEMOLYSED",
      disposalCategory: "bag",
    },
  );
});

test("evaluate action only for PENDING_EVALUATION with return:update", () => {
  const can = allow(RETURN_PERMISSIONS.update);
  assert.deepEqual(getReturnRowActions("PENDING_EVALUATION", can), ["view", "evaluate"]);
  assert.deepEqual(getReturnRowActions("EVALUATED", can), ["view"]);
  assert.deepEqual(getReturnRowActions("PENDING_EVALUATION", allow()), ["view"]);
});
