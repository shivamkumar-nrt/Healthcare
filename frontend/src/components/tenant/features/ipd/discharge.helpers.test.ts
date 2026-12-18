import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildClearanceCertificateHtml,
  buildDischargeSummaryHtml,
  emptyMedicine,
  formFromSummary,
  mergeDictation,
  outcomeLabel,
  payloadFromForm,
  signProblem,
} from "./discharge.helpers.ts";

const summary = {
  id: "s1",
  finalDiagnosis: "Viral fever <script>alert(1)</script>",
  hospitalCourse: "Line one\nLine two",
  proceduresDone: null,
  conditionAtDischarge: "Improved" as const,
  dischargeMedications: [
    { name: "Tab. Para", dose: "650 mg", route: "Oral", frequency: "BD", duration: "3 days", instructions: "After food <b>" },
  ],
  followUp: "OPD in 5 days",
  instructions: null,
  redFlags: null,
  status: "Signed" as const,
  authorName: "Dr A",
  signedByName: "Dr A",
  signedAt: "2026-10-07T10:00:00.000Z",
  addenda: [{ id: "a1", authorName: "Dr B", text: "Follow-up now 7 days", createdAt: "2026-10-08T10:00:00.000Z" }],
};
const admission = {
  patientName: "Asha <img src=x>",
  patientUhid: "000123",
  patientAge: 40,
  patientGender: "Female",
  admissionNumber: "ADM-1",
  ward: "General",
  bedNumber: "G-1",
  doctorName: "Dr A",
  admittedOn: "2026-10-05T04:00:00.000Z",
  dischargedOn: "2026-10-07T10:00:00.000Z",
  status: "Discharged" as const,
  timeOfDeath: null,
  causeOfDeath: null,
};

describe("discharge summary form", () => {
  it("starts from the draft when nothing is saved, and from the saved summary otherwise", () => {
    const draft = { finalDiagnosis: "Fever", hospitalCourse: "Course", dischargeMedications: [emptyMedicine()] };
    assert.equal(formFromSummary(null, draft).finalDiagnosis, "Fever");
    assert.equal(formFromSummary(summary, draft).finalDiagnosis, summary.finalDiagnosis);
  });

  it("drops blank medicine rows and trims text before saving", () => {
    const form = {
      ...formFromSummary(summary),
      finalDiagnosis: "  Fever  ",
      dischargeMedications: [emptyMedicine(), { ...emptyMedicine(), name: " Tab. X " }],
    };
    const payload = payloadFromForm(form);
    assert.equal(payload.finalDiagnosis, "Fever");
    assert.deepEqual(payload.dischargeMedications?.map((m) => m.name), ["Tab. X"]);
  });

  it("leaves the condition out until one is chosen", () => {
    assert.equal("conditionAtDischarge" in payloadFromForm(formFromSummary(null)), false);
  });

  it("says what is missing before signing", () => {
    assert.match(signProblem(formFromSummary(null)) ?? "", /diagnosis/);
    assert.match(signProblem({ ...formFromSummary(null), finalDiagnosis: "x" }) ?? "", /condition/);
    assert.equal(signProblem(formFromSummary(summary)), null);
  });

  it("names outcomes in plain words", () => {
    assert.equal(outcomeLabel("Transferred"), "Referred out");
    assert.equal(outcomeLabel("LAMA"), "Left against advice");
    assert.equal(outcomeLabel("Expired"), "Expired");
  });
});

describe("printable discharge summary", () => {
  const html = buildDischargeSummaryHtml(admission, summary);
  it("escapes everything typed by people", () => {
    assert.equal(html.includes("<script>"), false);
    assert.equal(html.includes("<img"), false);
    assert.equal(html.includes("After food <b>"), false);
    assert.ok(html.includes("&lt;script&gt;"));
  });
  it("keeps line breaks, medicines, addenda and the signature", () => {
    assert.ok(html.includes("Line one<br>Line two"));
    assert.ok(html.includes("Tab. Para"));
    assert.ok(html.includes("Follow-up now 7 days"));
    assert.ok(html.includes("Signed by <b>Dr A</b>"));
  });
  it("marks an unsigned summary as a draft and shows death details for an expired patient", () => {
    assert.ok(buildDischargeSummaryHtml(admission, { ...summary, status: "Draft", signedByName: null, signedAt: null }).includes("DRAFT"));
    const dead = buildDischargeSummaryHtml(
      { ...admission, status: "Expired", timeOfDeath: "2026-10-07T08:00:00.000Z", causeOfDeath: "Cardiac arrest" },
      summary,
    );
    assert.ok(dead.includes("Cardiac arrest"));
  });
});

describe("laying a dictation over the summary form", () => {
  const form = {
    ...formFromSummary(summary),
    finalDiagnosis: "Dengue (from the chart)",
    hospitalCourse: "Course from signed notes",
    followUp: "",
  };
  const nothingSaid = { finalDiagnosis: "", hospitalCourse: "", proceduresDone: "", conditionAtDischarge: null, medicines: [], followUp: "", instructions: "", redFlags: "" };

  it("keeps everything the form already holds when nothing was dictated", () => {
    assert.deepEqual(mergeDictation(form, nothingSaid), form);
  });

  it("overwrites only the fields that were dictated", () => {
    const merged = mergeDictation(form, { ...nothingSaid, followUp: " Review in 5 days ", conditionAtDischarge: "Stable" });
    assert.equal(merged.followUp, "Review in 5 days");
    assert.equal(merged.conditionAtDischarge, "Stable");
    assert.equal(merged.finalDiagnosis, "Dengue (from the chart)");
    assert.equal(merged.hospitalCourse, "Course from signed notes");
  });

  it("replaces the medicine list only when a list was dictated", () => {
    const dictated = [{ name: "Tab. X", dose: "1", route: "Oral", frequency: "OD", duration: "3 days", instructions: "" }];
    assert.deepEqual(mergeDictation(form, { ...nothingSaid, medicines: dictated }).dischargeMedications, dictated);
    assert.deepEqual(mergeDictation(form, nothingSaid).dischargeMedications, form.dischargeMedications);
  });
});

describe("buildClearanceCertificateHtml", () => {
  const certificate = {
    certificateNumber: "CLR-IPD-2026-000012",
    issuedAt: "2026-12-08T10:00:00.000Z",
    issuedByName: "Priya Menon",
    admissionNumber: "IPD-2026-000012",
    patientName: "Ramesh Kumar",
    patientNumber: "P-0007",
    admittedOn: "2026-12-01T05:00:00.000Z",
    dischargedOn: "2026-12-08T09:00:00.000Z",
    outcome: "Discharged",
    ward: "General Ward - Male",
    bed: "B2",
    doctorName: "Asha Rao",
    billNumber: "BILL-2026-000031",
    billedAmount: 48500,
    paidAmount: 48500,
    depositHeld: 0,
    settled: true,
  };

  it("states plainly that nothing is outstanding", () => {
    const html = buildClearanceCertificateHtml(certificate);
    assert.match(html, /CLR-IPD-2026-000012/);
    assert.match(html, /account for this admission is settled in full/);
    assert.match(html, /BILL-2026-000031/);
    assert.match(html, /Priya Menon/);
    assert.match(html, /Ramesh Kumar \(P-0007\)/);
  });

  it("prints a deposit that still has to be refunded", () => {
    const html = buildClearanceCertificateHtml({ ...certificate, depositHeld: 5000 });
    assert.match(html, /still held as a deposit and is refundable/);
  });

  it("says nothing about a deposit when there is none, or only paise", () => {
    assert.doesNotMatch(buildClearanceCertificateHtml(certificate), /refundable/);
    assert.doesNotMatch(
      buildClearanceCertificateHtml({ ...certificate, depositHeld: 0.003 }),
      /refundable/,
    );
  });

  it("says so when no bill was ever raised", () => {
    const html = buildClearanceCertificateHtml({ ...certificate, billNumber: null });
    assert.match(html, /No bill was raised/);
  });

  it("escapes a name that would otherwise inject markup", () => {
    const html = buildClearanceCertificateHtml({
      ...certificate,
      patientName: '<script>alert("x")</script>',
    });
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /&lt;script&gt;/);
  });
});
