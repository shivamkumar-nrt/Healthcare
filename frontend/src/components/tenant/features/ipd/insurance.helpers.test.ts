import assert from "node:assert/strict";
import test from "node:test";
import type {
  AdmissionInsuranceDocument,
  CoveragePosition,
  LiabilitySplit,
} from "../../../../services/ipd-insurance.service.ts";
import {
  canSubmitPreAuth,
  coverageSummary,
  describeLiability,
  dischargeWarning,
  formatMoney,
  groupDocuments,
  liabilityLines,
  preAuthErrors,
  preAuthPayload,
  statusLabel,
  statusTone,
} from "./insurance.helpers.ts";

const doc = (
  over: Partial<AdmissionInsuranceDocument> = {},
): AdmissionInsuranceDocument => ({
  id: "d1",
  kind: "pre-authorization",
  reference: "PA-1",
  status: "SUBMITTED",
  requestedAmount: 100000,
  approvedAmount: null,
  settledAmount: null,
  submittedAt: null,
  decisionAt: null,
  remarks: null,
  ...over,
});

const split = (over: Partial<LiabilitySplit> = {}): LiabilitySplit => ({
  chargesTotal: 0,
  insurerApproved: 0,
  insurerSettled: 0,
  depositsHeld: 0,
  patientPayable: 0,
  aboveApproved: 0,
  ...over,
});

const position = (over: Partial<CoveragePosition> = {}): CoveragePosition => ({
  requested: 0,
  approved: 0,
  settled: 0,
  pending: 0,
  rejected: 0,
  expired: 0,
  ...over,
});

test("money reads as rupees, in the Indian grouping", () => {
  assert.equal(formatMoney(185000), "₹1,85,000");
  assert.equal(formatMoney(0), "₹0");
  assert.equal(formatMoney(1234.5), "₹1,234.50");
  assert.equal(formatMoney(-500), "-₹500");
});

test("status tones separate a verdict from a question", () => {
  assert.equal(statusTone("APPROVED"), "approved");
  assert.equal(statusTone("PARTIALLY_APPROVED"), "approved");
  assert.equal(statusTone("QUERY"), "pending");
  assert.equal(statusTone("REJECTED"), "rejected");
  assert.equal(statusTone("EXPIRED"), "rejected");
  assert.equal(statusTone("SETTLED"), "settled");
  assert.equal(statusTone("DRAFT"), "draft");
  assert.equal(statusTone("CANCELLED"), "draft");
});

test("an unknown status is not silently treated as approved", () => {
  assert.equal(statusTone("SOMETHING_NEW"), "pending");
  assert.equal(statusTone(""), "pending");
});

test("status labels are readable, and a query says so", () => {
  assert.equal(statusLabel("QUERY"), "Query raised");
  assert.equal(statusLabel("UNDER_REVIEW"), "Under review");
  assert.equal(statusLabel("PARTIALLY_APPROVED"), "Partly approved");
  assert.equal(statusLabel("APPROVED"), "Approved");
});

test("documents group in the order a cashless stay happens in", () => {
  const groups = groupDocuments([
    doc({ id: "c1", kind: "cashless-claim", reference: "CC-1" }),
    doc({ id: "r1", kind: "reimbursement-claim", reference: "RC-1" }),
    doc({ id: "p1", kind: "pre-authorization", reference: "PA-1" }),
    doc({ id: "a1", kind: "discharge-authorization", reference: "DA-1" }),
  ]);
  assert.deepEqual(
    groups.map((g) => g.kind),
    [
      "pre-authorization",
      "discharge-authorization",
      "cashless-claim",
      "reimbursement-claim",
    ],
  );
});

test("empty groups are left out, not shown as empty sections", () => {
  const groups = groupDocuments([doc({ kind: "pre-authorization" })]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].label, "Pre-authorisation");
});

test("the newest document in a group comes first", () => {
  const groups = groupDocuments([
    doc({ id: "p1", reference: "PA-1" }),
    doc({ id: "p2", reference: "PA-2" }),
  ]);
  assert.deepEqual(
    groups[0].documents.map((d) => d.reference),
    ["PA-2", "PA-1"],
  );
});

test("nothing to show gives no groups at all", () => {
  assert.deepEqual(groupDocuments([]), []);
});

test("the liability rows end on what the patient is asked for", () => {
  const lines = liabilityLines(
    split({
      chargesTotal: 120000,
      insurerApproved: 80000,
      depositsHeld: 10000,
      patientPayable: 30000,
      aboveApproved: 40000,
    }),
  );
  assert.deepEqual(
    lines.map((l) => [l.label, l.amount]),
    [
      ["Charges so far", 120000],
      ["Insurer approved", -80000],
      ["Deposit held", -10000],
      ["Patient to pay", 30000],
    ],
  );
  assert.equal(lines.at(-1)?.emphasis, true);
  assert.match(String(lines.at(-1)?.hint), /₹40,000 of the bill is above/);
});

test("a deposit row only appears when a deposit is held", () => {
  const lines = liabilityLines(split({ chargesTotal: 5000, patientPayable: 5000 }));
  assert.equal(
    lines.some((l) => l.label === "Deposit held"),
    false,
  );
});

test("a self-paying stay is not told it is above an approval", () => {
  const lines = liabilityLines(
    split({ chargesTotal: 9000, patientPayable: 9000, aboveApproved: 9000 }),
  );
  // Nothing was ever approved, so "above the approval" would be nonsense.
  assert.equal(lines.at(-1)?.hint, undefined);
});

test("the one-line summary says who is paying", () => {
  assert.equal(describeLiability(split(), false), "Self-paying");
  assert.equal(
    describeLiability(split({ chargesTotal: 4000, patientPayable: 4000 }), false),
    "Self-paying — ₹4,000 to pay",
  );
  assert.equal(
    describeLiability(split({ chargesTotal: 4000, patientPayable: 4000 }), true),
    "Nothing approved by the insurer yet",
  );
  assert.equal(
    describeLiability(
      split({ chargesTotal: 40000, insurerApproved: 40000 }),
      true,
    ),
    "Fully covered — ₹40,000 approved",
  );
  assert.equal(
    describeLiability(
      split({ chargesTotal: 50000, insurerApproved: 40000, patientPayable: 10000 }),
      true,
    ),
    "₹40,000 approved, ₹10,000 to pay",
  );
});

test("coverage summaries list only what there is", () => {
  assert.equal(coverageSummary(position()), "Nothing raised");
  assert.equal(
    coverageSummary(position({ pending: 2, approved: 80000 })),
    "2 pending, ₹80,000 approved",
  );
  assert.equal(
    coverageSummary(position({ settled: 76000, rejected: 1, expired: 1 })),
    "₹76,000 settled, 1 rejected, 1 expired",
  );
});

test("the pre-auth form will not submit without a procedure and an estimate", () => {
  const errors = preAuthErrors({ procedure: "  ", estimatedAmount: "", diagnosis: "" });
  assert.equal(errors.procedure, "Say what is being done.");
  assert.equal(errors.estimatedAmount, "Give the estimate.");
  assert.equal(canSubmitPreAuth({ procedure: "", estimatedAmount: "", diagnosis: "" }), false);
});

test("an estimate of zero or a word is refused before the server sees it", () => {
  for (const amount of ["0", "-5", "lots"]) {
    const errors = preAuthErrors({ procedure: "X", estimatedAmount: amount, diagnosis: "" });
    assert.match(String(errors.estimatedAmount), /amount above zero/);
  }
});

test("a filled form submits and drops a blank diagnosis", () => {
  const form = { procedure: "  Appendicectomy ", estimatedAmount: "185000", diagnosis: "   " };
  assert.equal(canSubmitPreAuth(form), true);
  assert.deepEqual(preAuthPayload(form), {
    procedure: "Appendicectomy",
    estimatedAmount: 185000,
  });
});

test("a diagnosis the clerk typed is sent as a correction", () => {
  assert.deepEqual(
    preAuthPayload({
      procedure: "Appendicectomy",
      estimatedAmount: "1000",
      diagnosis: " Perforated appendix ",
    }),
    {
      procedure: "Appendicectomy",
      estimatedAmount: 1000,
      diagnosis: "Perforated appendix",
    },
  );
});

test("a self-paying stay carries no discharge warning", () => {
  assert.equal(
    dischargeWarning({ policy: null, dischargeReadiness: { ready: false, blockers: ["x"] } }),
    null,
  );
});

test("one outstanding thing is named; several are counted", () => {
  const policy = {
    id: "l1",
    insurerName: "Star Health",
    tpaName: null,
    memberId: "M1",
    policyNumber: "P1",
    claimTypeName: "Cashless",
    verificationStatus: "VERIFIED",
  };
  assert.equal(
    dischargeWarning({
      policy,
      dischargeReadiness: { ready: false, blockers: ["A pre-authorisation is still pending."] },
    }),
    "A pre-authorisation is still pending.",
  );
  assert.equal(
    dischargeWarning({
      policy,
      dischargeReadiness: { ready: false, blockers: ["a", "b", "c"] },
    }),
    "3 things are outstanding with the insurer",
  );
  assert.equal(
    dischargeWarning({ policy, dischargeReadiness: { ready: true, blockers: [] } }),
    null,
  );
});
