import test from "node:test";
import assert from "node:assert/strict";
import {
  assessmentStepGate,
  donorStepGate,
  failedChecks,
  NOT_ELIGIBLE_MESSAGE,
  usableAssessments,
} from "./collection.helpers.ts";
import {
  abortReasonSchema,
  collectionFormSchema,
  toCreateCollectionPayload,
} from "./collection.validation.ts";

const allowed = { allowed: true, message: null, checks: [] };
const blocked = {
  allowed: false,
  message: "Donor is currently not eligible for donation. Next eligible date is 2026-11-01.",
  checks: [
    { code: "INTERVAL", passed: false, message: "Within donation interval." },
    { code: "DONOR_ACTIVE", passed: true, message: "Donor is active." },
  ],
};

test("donor step: blocked until donor and bank are chosen", () => {
  assert.equal(
    donorStepGate({ donorId: "", bloodBankId: "b", eligibility: allowed, checking: false }).canContinue,
    false,
  );
  assert.equal(
    donorStepGate({ donorId: "d", bloodBankId: "", eligibility: allowed, checking: false }).canContinue,
    false,
  );
});

test("donor step: waits for the eligibility check", () => {
  const gate = donorStepGate({ donorId: "d", bloodBankId: "b", eligibility: null, checking: true });
  assert.equal(gate.canContinue, false);
  const stale = donorStepGate({ donorId: "d", bloodBankId: "b", eligibility: allowed, checking: true });
  assert.equal(stale.canContinue, false);
});

test("donor step: a blocked donor can never continue and shows the backend wording", () => {
  const gate = donorStepGate({ donorId: "d", bloodBankId: "b", eligibility: blocked, checking: false });
  assert.equal(gate.canContinue, false);
  assert.match(gate.reason ?? "", /not eligible for donation/);
  const noMessage = donorStepGate({
    donorId: "d",
    bloodBankId: "b",
    eligibility: { ...blocked, message: null },
    checking: false,
  });
  assert.equal(noMessage.reason, NOT_ELIGIBLE_MESSAGE);
});

test("donor step: allowed donor continues", () => {
  const gate = donorStepGate({ donorId: "d", bloodBankId: "b", eligibility: allowed, checking: false });
  assert.deepEqual(gate, { canContinue: true, reason: null });
});

test("failedChecks lists only the failed checks", () => {
  assert.deepEqual(failedChecks(blocked).map((check) => check.code), ["INTERVAL"]);
  assert.deepEqual(failedChecks(null), []);
});

const now = new Date("2026-10-05T12:00:00Z");
const base = { status: "ELIGIBLE", consumedByCollectionId: null };

test("usableAssessments drops used, non-eligible and expired assessments", () => {
  const list = [
    { id: "fresh", ...base, assessedAt: "2026-10-05T08:00:00Z" },
    { id: "used", ...base, consumedByCollectionId: "c1", assessedAt: "2026-10-05T08:00:00Z" },
    { id: "deferred", ...base, status: "TEMPORARILY_DEFERRED", assessedAt: "2026-10-05T08:00:00Z" },
    { id: "old", ...base, assessedAt: "2026-10-01T08:00:00Z" },
  ];
  assert.deepEqual(usableAssessments(list, 24, now).map((a) => a.id), ["fresh"]);
  assert.deepEqual(usableAssessments(list, null, now).map((a) => a.id), ["fresh", "old"]);
});

test("assessment step requires an available selection", () => {
  assert.equal(assessmentStepGate("", []).canContinue, false);
  assert.match(assessmentStepGate("", []).reason ?? "", /eligibility workspace/);
  assert.equal(assessmentStepGate("", [{ id: "a" }]).canContinue, false);
  assert.equal(assessmentStepGate("x", [{ id: "a" }]).canContinue, false);
  assert.equal(assessmentStepGate("a", [{ id: "a" }]).canContinue, true);
});

const validForm = {
  donorId: "d",
  bloodBankId: "b",
  assessmentId: "a",
  donationType: "",
  collectionType: "",
  volumeMl: "450",
  collectedAt: "2026-10-05T10:00",
  equipmentReference: "",
  notes: "",
};

test("collection form accepts a valid payload and builds the request", () => {
  const parsed = collectionFormSchema.safeParse(validForm);
  assert.equal(parsed.success, true);
  const payload = toCreateCollectionPayload(validForm, "u1");
  assert.equal(payload.volumeMl, 450);
  assert.equal(payload.collectorUserId, "u1");
  assert.equal("notes" in payload, false);
});

test("collection form rejects bad volume, future time and missing ids", () => {
  const issuesFor = (overrides: Partial<typeof validForm>) => {
    const result = collectionFormSchema.safeParse({ ...validForm, ...overrides });
    return result.success ? [] : result.error.issues.map((issue) => String(issue.path[0]));
  };
  assert.ok(issuesFor({ volumeMl: "0" }).includes("volumeMl"));
  assert.ok(issuesFor({ volumeMl: "-5" }).includes("volumeMl"));
  assert.ok(issuesFor({ volumeMl: "abc" }).includes("volumeMl"));
  assert.ok(issuesFor({ volumeMl: "5001" }).includes("volumeMl"));
  assert.ok(issuesFor({ volumeMl: "" }).includes("volumeMl"));
  assert.ok(issuesFor({ collectedAt: "2999-01-01T00:00" }).includes("collectedAt"));
  assert.ok(issuesFor({ donorId: "" }).includes("donorId"));
  assert.ok(issuesFor({ assessmentId: "" }).includes("assessmentId"));
  assert.ok(issuesFor({ equipmentReference: "x".repeat(121) }).includes("equipmentReference"));
});

test("abort reason is required, trimmed and bounded", () => {
  assert.equal(abortReasonSchema.safeParse({ reason: "" }).success, false);
  assert.equal(abortReasonSchema.safeParse({ reason: "  ab " }).success, false);
  assert.equal(abortReasonSchema.safeParse({ reason: "Donor fainted" }).success, true);
  assert.equal(abortReasonSchema.safeParse({ reason: "x".repeat(1001) }).success, false);
});

test("withDomainParams adds only non-empty filters", async () => {
  const { withDomainParams } = await import("./collection.helpers.ts");
  const query = withDomainParams("page=2&limit=10", {
    status: "COMPLETED",
    bloodGroup: "",
    from: undefined,
    collector: "u1",
  });
  assert.equal(query, "page=2&limit=10&status=COMPLETED&collector=u1");
});
