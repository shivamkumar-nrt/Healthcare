import test from "node:test";
import assert from "node:assert/strict";
import {
  ALLOWED_HEADLINE,
  BLOCKED_HEADLINE,
  buildEligibilityView,
  describeInterval,
  describeRemainingDays,
  eligibleOutcomeGate,
  parseIntervalSnapshot,
  type EligibilityCheckInput,
} from "./eligibility.helpers.ts";

const blocked: EligibilityCheckInput = {
  allowed: false,
  message: "Donor is currently not eligible for donation. Next eligible date is 2026-12-01.",
  lastDonationDate: "2026-09-01",
  totalDonations: 4,
  nextEligibleDate: "2026-12-01",
  remainingDays: 57,
  rule: { intervalValue: 3, intervalUnit: "MONTHS" },
  checks: [
    { code: "DONOR_ACTIVE", passed: true, message: "Donor is active" },
    { code: "DONATION_INTERVAL", passed: false, message: "Within 3 months of last donation" },
  ],
};

test("interval phrasing", () => {
  assert.equal(describeInterval(3, "MONTHS"), "3 months");
  assert.equal(describeInterval(1, "WEEKS"), "1 week");
  assert.equal(describeInterval(56, "DAYS"), "56 days");
  assert.equal(describeInterval(null, null), "Not configured");
});

test("remaining days phrasing", () => {
  assert.equal(describeRemainingDays(57), "57 days remaining");
  assert.equal(describeRemainingDays(1), "1 day remaining");
  assert.equal(describeRemainingDays(0), "Eligible today");
  assert.equal(describeRemainingDays(-3), "Eligible today");
  assert.equal(describeRemainingDays(null), "—");
});

test("blocked view carries the copy, facts and failed checks", () => {
  const view = buildEligibilityView(blocked);
  assert.equal(view.allowed, false);
  assert.equal(view.headline, BLOCKED_HEADLINE);
  assert.equal(view.headline, "Donor is currently not eligible for donation.");
  assert.equal(view.detail, blocked.message);
  assert.deepEqual(
    view.facts.map((f) => [f.label, f.value]),
    [
      ["Last donation", "2026-09-01"],
      ["Donation count", "4"],
      ["Configured interval", "3 months"],
      ["Next eligible date", "2026-12-01"],
      ["Remaining", "57 days remaining"],
    ],
  );
  assert.deepEqual(view.failedChecks.map((c) => c.code), ["DONATION_INTERVAL"]);
  assert.deepEqual(view.passedChecks.map((c) => c.code), ["DONOR_ACTIVE"]);
});

test("allowed view has the green headline and no remaining row value", () => {
  const view = buildEligibilityView({
    ...blocked,
    allowed: true,
    message: null,
    remainingDays: 0,
    checks: [blocked.checks[0]],
  });
  assert.equal(view.headline, ALLOWED_HEADLINE);
  assert.equal(view.failedChecks.length, 0);
  assert.equal(view.facts.find((f) => f.label === "Remaining")?.value, null);
});

test("no rule configured is stated, not hidden", () => {
  const view = buildEligibilityView({ ...blocked, rule: null });
  assert.equal(view.facts.find((f) => f.label === "Configured interval")?.value, "Not configured");
});

test("eligible outcome gate ignores assessment-stage checks only", () => {
  assert.deepEqual(eligibleOutcomeGate(null), { allowed: true, reason: null });
  const onlyAssessment: EligibilityCheckInput = {
    ...blocked,
    checks: [{ code: "ASSESSMENT_PRESENT", passed: false, message: "No assessment" }],
  };
  assert.equal(eligibleOutcomeGate(onlyAssessment).allowed, true);
  const gate = eligibleOutcomeGate(blocked);
  assert.equal(gate.allowed, false);
  assert.equal(gate.reason, "Within 3 months of last donation");
});

test("interval snapshot parsing tolerates missing and malformed data", () => {
  const empty = parseIntervalSnapshot(null);
  assert.equal(empty.checks.length, 0);
  assert.equal(empty.allowed, null);
  const snap = parseIntervalSnapshot({
    intervalValue: 3,
    intervalUnit: "MONTHS",
    lastDonationDate: "2026-09-01",
    nextEligibleDate: "2026-12-01",
    remainingDays: 57,
    allowed: false,
    checks: [{ code: "X", passed: false, message: "m" }, 5, { code: "Y" }],
  });
  assert.equal(snap.intervalValue, 3);
  assert.equal(snap.allowed, false);
  assert.deepEqual(snap.checks, [{ code: "X", passed: false, message: "m" }]);
});
