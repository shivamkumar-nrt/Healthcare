import assert from "node:assert/strict";
import test from "node:test";
import {
  accessVerdict,
  acquisitionPreview,
  caseFormProblem,
  casePayload,
  defaultReportRange,
  earlierPrecautions,
  emptyCaseForm,
  emptyIsolationForm,
  endIsolationProblem,
  isolationFormProblem,
  isolationPayload,
  isolationText,
  isRealDay,
  precautionClass,
  rateText,
  reportRangeProblem,
  reviewProblem,
  stayDayOf,
} from "./infection.helpers.ts";

const CONTEXT = { admissionDate: "2026-12-05", today: "2026-12-11" };

test("isolation form: precaution and reason are required, a running precaution is refused", () => {
  const form = emptyIsolationForm();
  assert.equal(isolationFormProblem(form), "Choose a precaution.");
  assert.equal(isolationFormProblem({ ...form, precaution: "Contact" }), "Say why the patient is being isolated.");
  assert.equal(isolationFormProblem({ ...form, precaution: "Contact", reason: "  ok " }), "Say why the patient is being isolated.");
  assert.equal(
    isolationFormProblem({ ...form, precaution: "Contact", reason: "MRSA in wound swab" }, ["Contact"]),
    "Contact precautions are already in force.",
  );
  assert.equal(isolationFormProblem({ ...form, precaution: "Airborne", reason: "Suspected TB" }, ["Contact"]), null);
  assert.equal(
    isolationFormProblem({ ...form, precaution: "Droplet", reason: "x".repeat(501) }),
    "The reason is too long.",
  );
});

test("isolation payload trims and leaves out an empty organism", () => {
  assert.deepEqual(isolationPayload({ precaution: "Contact", organism: "  ", reason: " MRSA swab " }), {
    precaution: "Contact",
    reason: "MRSA swab",
  });
  assert.deepEqual(isolationPayload({ precaution: "Contact", organism: " MRSA ", reason: "swab" }), {
    precaution: "Contact",
    reason: "swab",
    organism: "MRSA",
  });
});

test("lifting isolation needs a reason", () => {
  assert.equal(endIsolationProblem(" "), "Say why isolation is lifted.");
  assert.equal(endIsolationProblem("Three negative screens"), null);
});

test("isolation text joins precautions and is empty when none", () => {
  assert.equal(isolationText(["Contact", "Airborne"]), "Contact · Airborne");
  assert.equal(isolationText([]), null);
  assert.equal(isolationText(undefined), null);
  assert.match(precautionClass("Airborne"), /rose/);
  assert.match(precautionClass("Unknown"), /gray/);
});

test("case form follows the server's rules", () => {
  const form = emptyCaseForm(CONTEXT.today);
  assert.equal(form.onsetDate, "2026-12-11");
  assert.equal(caseFormProblem(form, CONTEXT), "Choose the infection.");
  assert.equal(caseFormProblem({ ...form, infectionType: "Other" }, CONTEXT), "Name the infection.");
  assert.equal(caseFormProblem({ ...form, infectionType: "Other", otherType: "Fungal UTI" }, CONTEXT), null);
  assert.equal(caseFormProblem({ ...form, infectionType: "SSI", onsetDate: "" }, CONTEXT), "Give the date the infection began.");
  assert.equal(caseFormProblem({ ...form, infectionType: "SSI", onsetDate: "2026-02-30" }, CONTEXT), "Give the date the infection began.");
  assert.equal(caseFormProblem({ ...form, infectionType: "SSI", onsetDate: "2026-12-12" }, CONTEXT), "Onset cannot be in the future.");
  assert.equal(caseFormProblem({ ...form, infectionType: "SSI", onsetDate: "2026-11-05" }, CONTEXT), null);
  assert.equal(
    caseFormProblem({ ...form, infectionType: "SSI", onsetDate: "2026-11-04" }, CONTEXT),
    "Onset cannot be more than 30 days before admission.",
  );
});

test("case payload sends the other name only for Other, and trims", () => {
  assert.deepEqual(
    casePayload({ infectionType: "CAUTI", otherType: "ignored", organism: " E. coli ", onsetDate: "2026-12-09", notes: " " }),
    { infectionType: "CAUTI", onsetDate: "2026-12-09", organism: "E. coli" },
  );
  assert.deepEqual(
    casePayload({ infectionType: "Other", otherType: " Fungal UTI ", organism: "", onsetDate: "2026-12-09", notes: "Day 6" }),
    { infectionType: "Other", onsetDate: "2026-12-09", otherType: "Fungal UTI", notes: "Day 6" },
  );
});

test("day-3 rule: admission day is day 1, hospital-acquired from day 3", () => {
  assert.equal(stayDayOf("2026-12-05", "2026-12-05"), 1);
  assert.equal(stayDayOf("2026-12-05", "2026-12-07"), 3);
  assert.match(acquisitionPreview("2026-12-05", "2026-12-06") ?? "", /Stay day 2: present on admission/);
  assert.equal(acquisitionPreview("2026-12-05", "2026-12-07"), "Stay day 3: counts as hospital-acquired.");
  assert.equal(acquisitionPreview("2026-12-05", "2026-12-01"), "Began before admission: present on admission.");
  assert.equal(acquisitionPreview("2026-12-05", ""), null);
  // Across a month end, by calendar days.
  assert.equal(stayDayOf("2026-11-30", "2026-12-02"), 3);
});

test("review: ruling out needs a reason, confirming does not", () => {
  assert.equal(reviewProblem("", ""), "Choose Confirmed or Ruled out.");
  assert.equal(reviewProblem("Confirmed", ""), null);
  assert.equal(reviewProblem("Ruled out", " "), "Say why the case is ruled out.");
  assert.equal(reviewProblem("Ruled out", "Culture negative"), null);
});

test("reports: range, rates and the Access target", () => {
  assert.deepEqual(defaultReportRange("2026-12-11"), { from: "2026-11-12", to: "2026-12-11" });
  assert.equal(reportRangeProblem("2026-11-12", "2026-12-11"), null);
  assert.equal(reportRangeProblem("2026-12-12", "2026-12-11"), "The start date is after the end date.");
  assert.equal(reportRangeProblem("", "2026-12-11"), "Choose both dates.");
  // 366 days counted inclusively is the most a report covers.
  assert.equal(reportRangeProblem("2025-12-11", "2026-12-11"), null);
  assert.equal(reportRangeProblem("2025-12-10", "2026-12-11"), "A report covers at most 366 days.");
  assert.equal(rateText(null), "—");
  assert.equal(rateText(4), "4.0");
  assert.equal(accessVerdict(null), "none");
  assert.equal(accessVerdict(60), "met");
  assert.equal(accessVerdict(59.9), "below");
  assert.equal(isRealDay("2026-12-11"), true);
});

test("earlier precautions leave out those still in force", () => {
  const history = [
    { id: "a", precaution: "Contact", active: true },
    { id: "b", precaution: "Airborne", active: false },
  ];
  assert.deepEqual(earlierPrecautions(history).map((p) => p.id), ["b"]);
  assert.deepEqual(earlierPrecautions([]), []);
});
