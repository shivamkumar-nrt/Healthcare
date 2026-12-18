import test from "node:test";
import assert from "node:assert/strict";
import {
  allowedReactionStatuses,
  reactionCreateSchema,
  reactionUpdateSchema,
} from "./reaction.validation.ts";
import {
  getReactionRowActions,
  toReactionPayload,
  toReactionUpdatePayload,
} from "./reaction.helpers.ts";

const allow = (...slugs: string[]) => (slug: string) => slugs.includes(slug);
const create = {
  transfusionId: "t1",
  occurredAt: "2020-01-01T10:00",
  category: "",
  notes: "",
};

test("reaction create requires transfusion and a past occurred-at", () => {
  assert.equal(reactionCreateSchema.safeParse(create).success, true);
  assert.equal(reactionCreateSchema.safeParse({ ...create, transfusionId: "" }).success, false);
  assert.equal(reactionCreateSchema.safeParse({ ...create, occurredAt: "" }).success, false);
  assert.equal(
    reactionCreateSchema.safeParse({ ...create, occurredAt: "2999-01-01T10:00" }).success,
    false,
  );
  assert.equal(
    reactionCreateSchema.safeParse({ ...create, notes: "x".repeat(4001) }).success,
    false,
  );
});

test("reaction create payload omits blanks and sends an ISO instant", () => {
  const payload = toReactionPayload({ ...create, category: "FEBRILE", notes: " n " });
  assert.equal(payload.category, "FEBRILE");
  assert.equal(payload.notes, "n");
  assert.ok(payload.occurredAt.endsWith("Z"));
  const bare = toReactionPayload(create);
  assert.equal("category" in bare, false);
  assert.equal("notes" in bare, false);
});

test("forward-only status options", () => {
  assert.deepEqual(allowedReactionStatuses("REPORTED"), [
    "REPORTED",
    "UNDER_INVESTIGATION",
    "RESOLVED",
  ]);
  assert.deepEqual(allowedReactionStatuses("UNDER_INVESTIGATION"), [
    "UNDER_INVESTIGATION",
    "RESOLVED",
  ]);
  assert.deepEqual(allowedReactionStatuses("RESOLVED"), ["RESOLVED"]);
});

test("update refuses going backwards", () => {
  const result = reactionUpdateSchema.safeParse({
    current: "UNDER_INVESTIGATION",
    investigationStatus: "REPORTED",
    resolution: "",
  });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.error.issues[0].path[0], "investigationStatus");
  }
  assert.equal(
    reactionUpdateSchema.safeParse({
      current: "REPORTED",
      investigationStatus: "UNDER_INVESTIGATION",
      resolution: "",
    }).success,
    true,
  );
});

test("RESOLVED needs a resolution", () => {
  const missing = reactionUpdateSchema.safeParse({
    current: "UNDER_INVESTIGATION",
    investigationStatus: "RESOLVED",
    resolution: "  ",
  });
  assert.equal(missing.success, false);
  if (!missing.success) assert.equal(missing.error.issues[0].path[0], "resolution");
  const ok = reactionUpdateSchema.safeParse({
    current: "UNDER_INVESTIGATION",
    investigationStatus: "RESOLVED",
    resolution: "Closed after review",
  });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.deepEqual(toReactionUpdatePayload(ok.data), {
      investigationStatus: "RESOLVED",
      resolution: "Closed after review",
    });
  }
});

test("update action hidden for RESOLVED rows and without permission", () => {
  const can = allow("tenant:blood_bank.reaction:update");
  assert.deepEqual(getReactionRowActions("REPORTED", can), ["view", "update"]);
  assert.deepEqual(getReactionRowActions("UNDER_INVESTIGATION", can), ["view", "update"]);
  assert.deepEqual(getReactionRowActions("RESOLVED", can), ["view"]);
  assert.deepEqual(getReactionRowActions("REPORTED", allow()), ["view"]);
});
